/** Plays a score as sound, with mistakes on purpose. */
import { pluck } from '../../src/audio/string-model';
import { CLICK_HZ } from '../../src/audio/analyzer';
import { midiToHz } from '../../src/lib/music';
import { has, midiOf, type Note, type Score } from '../../src/lib/score';

export interface RenderOptions {
  sampleRate?: number;
  speed?: number;
  lead?: number;
  tail?: number;
  /** Constant noise level, as RMS. */
  noise?: number;
  /** Small room between the amp and the microphone. */
  room?: boolean;
  /** 0 is clean; 3 is a crunchy amp. */
  drive?: number;
  /** Everything out of tune by this much. */
  cents?: number;
  /** Random timing error, in seconds. */
  jitter?: number;
  gain?: number;
  /** Change, delete or add notes. Return null to leave the note out. */
  edit?: (n: Note, i: number) => (Note & { shift?: number }) | null;
  extra?: { string: number; fret: number; time: number; duration: number }[];
  /** Metronome leaking from the speakers into the microphone. */
  click?: boolean;
  /** Speaker with a 4-inch cone heard by a laptop: little below this frequency. */
  thinBelowHz?: number;
  seed?: number;
}

export function noise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

export function renderTake(score: Score, o: RenderOptions = {}): { samples: Float32Array; sampleRate: number; lead: number } {
  const sr = o.sampleRate ?? 48000;
  const speed = o.speed ?? 1;
  const lead = o.lead ?? 1;
  const total = Math.ceil((lead + score.length / speed + (o.tail ?? 0.6)) * sr);
  const mix = new Float32Array(total);
  const rnd = noise(o.seed ?? 7);
  const detune = Array.from({ length: 6 }, () => rnd() * 6);
  type Hit = Note & { shift?: number };
  const notes: Hit[] = score.notes.map((n, i) => (o.edit ? o.edit(n, i) : n)).filter((n): n is Hit => !!n);
  for (const e of o.extra ?? []) notes.push({ id: 'x', string: e.string, fret: e.fret, startTime: e.time, duration: e.duration });

  const human = new Map<number, number>();
  for (const n of notes) {
    if (!human.has(n.startTime)) human.set(n.startTime, rnd() * (o.jitter ?? 0));
    const midi = midiOf(score, n) + ((o.cents ?? 0) + detune[n.string - 1]) / 100;
    const prev = notes.filter((p) => p.string === n.string && p.startTime < n.startTime).at(-1);
    const strum = has(n, 'letRing') ? (6 - n.string) * 0.006 : (6 - n.string) * 0.0015;
    const at = lead + n.startTime / speed + (n.shift ?? 0) + human.get(n.startTime)! + strum - 0.004;
    const wave = pluck({
      hz: midiToHz(midi), seconds: n.duration / speed, sampleRate: sr, gain: 0.28 + 0.05 * rnd(),
      palmMute: has(n, 'palmMute'), dead: has(n, 'deadNote'), soft: has(n, 'hammerOn') || has(n, 'pullOff') || has(n, 'slide'),
      slideFrom: has(n, 'slide') && prev ? prev.fret - n.fret : undefined, bend: n.bendSemitones, vibrato: has(n, 'vibrato'),
      pickPosition: 0.12 + 0.05 * (rnd() + 1), seed: Math.floor((rnd() + 1) * 1e6) + 1,
    });
    const start = Math.round(at * sr);
    for (let i = 0; i < wave.length && start + i < total; i++) if (start + i >= 0) mix[start + i] += wave[i];
  }

  if (o.drive) {
    let y = 0;
    for (let i = 0; i < total; i++) {
      y += 0.45 * (Math.tanh(mix[i] * (1 + o.drive * 3)) * 0.5 - y);
      mix[i] = y;
    }
  }
  if (o.thinBelowHz) {
    const a = Math.exp((-2 * Math.PI * o.thinBelowHz) / sr);
    for (let pass = 0; pass < 2; pass++) {
      let px = 0;
      let py = 0;
      for (let i = 0; i < total; i++) {
        const y = a * (py + mix[i] - px);
        px = mix[i];
        py = y;
        mix[i] = y;
      }
    }
  }
  if (o.room) {
    // Early reflections and a short tail: a bedroom, with the amp a couple of metres away.
    const dry = mix.slice();
    for (const [ms, g] of [[7, 0.45], [13, 0.32], [19, 0.28], [29, 0.2]]) {
      const d = Math.round((ms * sr) / 1000);
      for (let i = d; i < total; i++) mix[i] += g * dry[i - d];
    }
    for (const [ms, g] of [[37, 0.45], [43, 0.42]]) {
      const d = Math.round((ms * sr) / 1000);
      const comb = new Float32Array(total);
      for (let i = 0; i < total; i++) comb[i] = dry[i] + (i >= d ? g * comb[i - d] : 0);
      for (let i = d; i < total; i++) mix[i] += 0.25 * comb[i - d] * g;
    }
  }
  if (o.click) {
    const beat = 60 / score.bpm / speed;
    for (let b = 0; b * beat < score.length / speed; b++) {
      const s = Math.round((lead + b * beat) * sr);
      for (let i = 0; i < sr * 0.03 && s + i < total; i++) {
        const t = i / sr;
        mix[s + i] += 0.12 * Math.sin(2 * Math.PI * CLICK_HZ * t) * Math.sin((Math.PI * t) / 0.03) ** 2;
      }
    }
  }
  const level = (o.noise ?? 0.0004) * Math.sqrt(3);
  const gain = o.gain ?? 1;
  for (let i = 0; i < total; i++) mix[i] = mix[i] * gain + rnd() * level;
  return { samples: mix, sampleRate: sr, lead };
}
