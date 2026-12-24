/** The one AudioContext, the guitar synth and the metronome click. */
import { CLICK_HZ } from './analyzer';
import { pluck } from './string-model';
import { midiToHz } from '../lib/music';
import { has, type Note } from '../lib/score';

export type Tone = 'clean' | 'crunch';

let context: AudioContext | null = null;

export function audioContext(): AudioContext {
  context ??= new AudioContext({ latencyHint: 'interactive' });
  return context;
}

/** Browsers only start sound after a click or a key press. */
export async function unlockAudio(): Promise<AudioContext> {
  const ctx = audioContext();
  if (ctx.state !== 'running') await ctx.resume();
  return ctx;
}

/** Time between scheduling a sound and hearing it. */
export const outputDelay = (ctx: AudioContext) => (ctx.outputLatency || 0) + (ctx.baseLatency || 0);

export class Synth {
  readonly ctx: AudioContext;
  private readonly out: GainNode;
  private readonly clean: GainNode;
  private readonly crunch: GainNode;
  private readonly clickBus: GainNode;
  private readonly cache = new Map<string, AudioBuffer>();
  private readonly live = new Set<AudioScheduledSourceNode>();
  tone: Tone = 'clean';

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 8, attack: 0.003, release: 0.15 });
    limiter.connect(ctx.destination);
    this.out = new GainNode(ctx, { gain: 0.9 });
    this.out.connect(limiter);
    this.clickBus = new GainNode(ctx, { gain: 0.5 });
    this.clickBus.connect(ctx.destination);

    // Clean: a little body and no harsh top.
    this.clean = new GainNode(ctx, { gain: 0.55 });
    const body = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 220, Q: 0.8, gain: 3 });
    const top = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 5200, Q: 0.5 });
    this.clean.connect(body).connect(top).connect(this.out);

    // Crunch: tighten the bass, clip, then a filter that sounds like a guitar speaker.
    this.crunch = new GainNode(ctx, { gain: 1 });
    const tight = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 90, Q: 0.6 });
    const drive = new GainNode(ctx, { gain: 7 });
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 1024 - 1) * 3;
      curve[i] = Math.tanh(x + 0.12) - Math.tanh(0.12);
    }
    const clip = new WaveShaperNode(ctx, { curve, oversample: '4x' });
    const cabLow = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 80, Q: 0.7 });
    const cabMid = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 2300, Q: 1, gain: 3 });
    const cabTop1 = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 4300, Q: 0.8 });
    const cabTop2 = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 5200, Q: 0.6 });
    const level = new GainNode(ctx, { gain: 0.2 });
    this.crunch.connect(tight).connect(drive).connect(clip).connect(cabLow).connect(cabMid).connect(cabTop1).connect(cabTop2).connect(level).connect(this.out);
  }

  private buffer(n: Note, midi: number, seconds: number, from: number | undefined): AudioBuffer {
    const length = Math.ceil(Math.min(seconds, 6) * 10) / 10;
    const key = [midi, length, n.techniques?.join(','), n.bendSemitones, from].join('|');
    let b = this.cache.get(key);
    if (!b) {
      const data = pluck({
        hz: midiToHz(midi), seconds: length, sampleRate: this.ctx.sampleRate, gain: has(n, 'accent') ? 0.42 : 0.32,
        palmMute: has(n, 'palmMute'), dead: has(n, 'deadNote'),
        soft: has(n, 'hammerOn') || has(n, 'pullOff') || has(n, 'slide'),
        slideFrom: has(n, 'slide') ? from : undefined, bend: n.bendSemitones, vibrato: has(n, 'vibrato'),
      });
      b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: this.ctx.sampleRate });
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.cache.set(key, b);
      if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value!);
    }
    return b;
  }

  /** `from`: semitones between the previous note of the string and this one, for slides. */
  play(n: Note, midi: number, when: number, seconds: number, from?: number, gain = 1): void {
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer(n, midi, seconds, from) });
    const env = new GainNode(this.ctx, { gain });
    const end = when + seconds;
    env.gain.setValueAtTime(gain, Math.max(when, end - 0.03));
    env.gain.linearRampToValueAtTime(0, end);
    src.connect(env).connect(this.tone === 'crunch' ? this.crunch : this.clean);
    src.start(when);
    src.stop(end + 0.01);
    this.track(src);
  }

  click(when: number, accent: boolean): void {
    const osc = new OscillatorNode(this.ctx, { frequency: CLICK_HZ });
    const env = new GainNode(this.ctx, { gain: 0 });
    const peak = accent ? 1 : 0.45;
    // A slow, round envelope keeps the click a pure tone, so the hit detector does not hear it.
    const n = 32;
    env.gain.setValueCurveAtTime(Float32Array.from({ length: n + 1 }, (_, i) => peak * Math.sin((Math.PI * i) / n) ** 2), when, 0.03);
    osc.connect(env).connect(this.clickBus);
    osc.start(when);
    osc.stop(when + 0.031);
    this.track(osc);
  }

  silence(): void {
    for (const s of this.live) {
      try {
        s.stop();
      } catch {
        // Already stopped.
      }
    }
    this.live.clear();
  }

  private track(s: AudioScheduledSourceNode): void {
    this.live.add(s);
    s.addEventListener('ended', () => this.live.delete(s));
  }
}

let sharedSynth: Synth | null = null;
export const synth = () => (sharedSynth ??= new Synth(audioContext()));
