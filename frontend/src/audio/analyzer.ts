/**
 * Turns microphone samples into musical events. Plain TypeScript with no browser API,
 * so the same code runs in the audio worker and in the tests.
 *
 *   samples -> onset  (a string was hit, with the exact time)
 *           -> note   (about 110 ms later: which pitch, or none)
 *           -> peaks  (about 200 ms later: the strongest partials, used for chords)
 *           -> frame  (continuous pitch and level, for the display)
 */
import { FFT, hann } from './fft';
import { Yin } from './yin';
import { hzToMidi } from '../lib/music';

/** Every number that may need tuning with a real guitar and room is here. */
export interface AnalyzerTuning {
  /** Lowest open string to expect, in Hz. */
  minHz: number;
  maxHz: number;
  /** Level under which everything is silence. The sound check sets it from the room. */
  gate: number;
  /** How much the spectrum must jump to count as a hit. Lower hears softer hits. */
  onsetSensitivity: number;
  /** Shortest time between two hits. */
  minGapSeconds: number;
  /** How periodic a frame must be, 0 to 1, for its pitch to count. */
  minClarity: number;
}

export const DEFAULT_TUNING: AnalyzerTuning = {
  minHz: 60,
  maxHz: 1400,
  gate: 0.0025,
  onsetSensitivity: 0.1,
  minGapSeconds: 0.075,
  minClarity: 0.72,
};

export interface Peak {
  hz: number;
  mag: number;
}

export type ListenEvent =
  | { type: 'onset'; id: number; time: number; strength: number; soft: boolean }
  | { type: 'note'; id: number; time: number; hz: number | null; clarity: number; level: number; sustain: number }
  | { type: 'peaks'; id: number; time: number; peaks: Peak[]; seconds: number }
  | { type: 'frame'; time: number; hz: number | null; clarity: number; level: number };

interface Pending {
  id: number;
  time: number;
  soft: boolean;
  pitches: { hz: number; clarity: number }[];
  bestClarity: number;
  peakLevel: number;
  noteSent: boolean;
  /** Time of the following hit: nothing after it belongs to this note. */
  until: number;
}

const FLUX_SIZE = 1024;
const FLUX_LAG = 4;
const PEAK_SIZE = 4096;
const FLUX_MIN_HZ = 70;
/** The metronome click lives above this, so it never counts as a hit even when the microphone hears it. */
const FLUX_MAX_HZ = 2200;
export const CLICK_HZ = 4000;

export class GuitarAnalyzer {
  tuning: AnalyzerTuning;
  private readonly emit: (e: ListenEvent) => void;
  private readonly factor: number;
  private readonly rate: number;
  private readonly hop: number;
  private readonly yin: Yin;
  private readonly fluxFft = new FFT(FLUX_SIZE);
  private readonly fluxWindow = hann(FLUX_SIZE);
  private readonly peakFft = new FFT(PEAK_SIZE);
  private readonly ring: Float32Array;
  private readonly fir: Float32Array;
  private readonly firBuf: Float32Array;
  private firPos = 0;
  private phase = 0;
  private count = 0;
  private sinceHop = 0;
  private hopIndex = 0;
  private startTime: number | null = null;
  /** Last few spectra. Comparing with three hops ago sums up a rise that spreads over the window. */
  private readonly history: Float32Array[];
  private flux: number[] = [];
  private lastOnset = -1;
  private lastStrength = 0;
  private nextId = 1;
  private pending: Pending[] = [];
  private hpX = 0;
  private hpY = 0;
  private stableMidi: number | null = null;
  private candidate: { midi: number; since: number; n: number } | null = null;
  private lastVoiced = -1;

  constructor(sampleRate: number, emit: (e: ListenEvent) => void, tuning: Partial<AnalyzerTuning> = {}) {
    this.tuning = { ...DEFAULT_TUNING, ...tuning };
    this.emit = emit;
    this.factor = Math.max(1, Math.round(sampleRate / 24000));
    this.rate = sampleRate / this.factor;
    this.hop = Math.round(this.rate * 0.0053);
    this.yin = new Yin(this.rate, this.tuning.minHz, this.tuning.maxHz);
    this.ring = new Float32Array(Math.ceil(this.rate * 1.5));
    const bins = FLUX_SIZE / 2;
    this.history = Array.from({ length: FLUX_LAG }, () => new Float32Array(bins));
    // Low-pass before decimation: windowed sinc with its cut at 0.42 of the new rate.
    const taps = this.factor === 1 ? 1 : 16 * this.factor + 1;
    this.fir = new Float32Array(taps);
    if (taps === 1) this.fir[0] = 1;
    else {
      const w = hann(taps);
      const fc = 0.42 / this.factor;
      let sum = 0;
      for (let i = 0; i < taps; i++) {
        const x = i - (taps - 1) / 2;
        this.fir[i] = (x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x)) * w[i];
        sum += this.fir[i];
      }
      for (let i = 0; i < taps; i++) this.fir[i] /= sum;
    }
    this.firBuf = new Float32Array(taps);
  }

  /** `time` is the clock time of the first sample of the block. */
  push(block: Float32Array, time: number): void {
    const firDelay = (this.fir.length - 1) / 2 / (this.rate * this.factor);
    // Re-anchor on every block, so a dropped block cannot shift later times.
    this.startTime = time - firDelay - (this.count * this.factor + this.phase) / (this.rate * this.factor);
    const taps = this.fir.length;
    for (let i = 0; i < block.length; i++) {
      this.firBuf[this.firPos] = block[i];
      this.firPos = (this.firPos + 1) % taps;
      if (++this.phase < this.factor) continue;
      this.phase = 0;
      let y = 0;
      for (let k = 0, p = this.firPos; k < taps; k++) {
        y += this.fir[k] * this.firBuf[p];
        if (++p === taps) p = 0;
      }
      // Removes rumble and any constant offset.
      const hp = y - this.hpX + 0.99 * this.hpY;
      this.hpX = y;
      this.hpY = hp;
      this.ring[this.count % this.ring.length] = hp;
      this.count++;
      if (++this.sinceHop >= this.hop) {
        this.sinceHop = 0;
        this.step();
      }
    }
  }

  private timeAt(sample: number): number {
    return (this.startTime ?? 0) + sample / this.rate;
  }

  private sampleAt(time: number): number {
    return Math.round((time - (this.startTime ?? 0)) * this.rate);
  }

  /** Samples [from, to), clipped to what the ring still holds. */
  private slice(from: number, to: number): Float32Array {
    const oldest = Math.max(0, this.count - this.ring.length);
    const a = Math.max(oldest, from);
    const b = Math.min(this.count, to);
    const out = new Float32Array(Math.max(0, b - a));
    for (let i = 0; i < out.length; i++) out[i] = this.ring[(a + i) % this.ring.length];
    return out;
  }

  private step(): void {
    this.hopIndex++;
    const now = this.timeAt(this.count);
    if (this.count < FLUX_SIZE) return;

    const seg = this.slice(this.count - FLUX_SIZE, this.count);
    let energy = 0;
    const recent = Math.round(this.rate * 0.02);
    for (let i = seg.length - recent; i < seg.length; i++) energy += seg[i] * seg[i];
    const level = Math.sqrt(energy / recent);

    this.detectOnset(seg, level, now);
    for (const p of this.pending) if (now <= p.until) p.peakLevel = Math.max(p.peakLevel, level);

    if (this.hopIndex % 2 === 0) this.trackPitch(level, now);
    this.finish(now, level);
  }

  private detectOnset(seg: Float32Array, level: number, now: number): void {
    const windowed = new Float32Array(FLUX_SIZE);
    for (let i = 0; i < FLUX_SIZE; i++) windowed[i] = seg[i] * this.fluxWindow[i];
    this.fluxFft.run(windowed);
    const lo = Math.ceil((FLUX_MIN_HZ * FLUX_SIZE) / this.rate);
    const hi = Math.floor((FLUX_MAX_HZ * FLUX_SIZE) / this.rate);
    let flux = 0;
    const old = this.history[0];
    const mag = new Float32Array(old.length);
    // Logarithmic compression makes soft and loud hits comparable. The gate sets what "soft" means.
    const scale = 1 / (this.tuning.gate * FLUX_SIZE * 0.25);
    for (let k = lo; k <= hi; k++) {
      const m = Math.log1p(this.fluxFft.magnitude(k) * scale);
      // Compared with the previous frame and its neighbours, so vibrato and bends do not look like hits.
      const before = Math.max(old[k - 1], old[k], old[k + 1]);
      if (m > before) flux += m - before;
      mag[k] = m;
    }
    this.history.shift();
    this.history.push(mag);
    flux /= hi - lo + 1;

    this.flux.push(flux);
    if (this.flux.length > 90) this.flux.shift();
    const f = this.flux;
    const c = f.length - 3;
    if (c < 4) return;
    const v = f[c];
    for (let i = c - 3; i <= c + 2; i++) if (f[i] > v) return;
    const sorted = [...f].sort((a, b) => a - b);
    const typical = sorted[Math.floor(sorted.length * 0.6)];
    if (v < typical * 1.6 + this.tuning.onsetSensitivity || level < this.tuning.gate) return;

    const time = this.refineOnset(this.count - 2 * this.hop - FLUX_SIZE / 2);
    const gap = time - this.lastOnset;
    if (gap < this.tuning.minGapSeconds) return;
    // The strings of one strum arrive spread out. A second hit this soon has to be nearly as strong as the first.
    if (gap < 0.15 && v < this.lastStrength * 0.6) return;
    this.lastStrength = v;
    this.openNote(time, v, false, now);
  }

  /** Finds the steepest rise of the envelope near a hit, to about 2 ms. */
  private refineOnset(centre: number): number {
    const ms = Math.round(this.rate / 1000);
    const from = centre - 22 * ms;
    const raw = this.slice(from, centre + 26 * ms);
    // A running mean with its null at the click's pitch, so a leaking metronome cannot pull the time towards the beat.
    const span = Math.max(1, Math.round(this.rate / CLICK_HZ));
    const x = new Float32Array(raw.length);
    let sum = 0;
    for (let i = 0; i < raw.length; i++) {
      sum += raw[i] - (i >= span ? raw[i - span] : 0);
      x[i] = sum / span;
    }
    const env: number[] = [];
    for (let i = 0; i + 2 * ms <= x.length; i += ms) {
      let e = 0;
      // First difference: favours the pick's snap over the ringing of the previous note.
      for (let j = i + 1; j < i + 2 * ms; j++) e += (x[j] - x[j - 1]) ** 2;
      env.push(Math.log(e / (2 * ms) + 1e-9));
    }
    let best = 22;
    let rise = -Infinity;
    for (let i = 4; i < env.length; i++) {
      const before = (env[i - 4] + env[i - 3] + env[i - 2]) / 3;
      const r = env[i] - before;
      if (r > rise) {
        rise = r;
        best = i;
      }
    }
    return this.timeAt(from + best * ms - (span - 1) / 2);
  }

  private openNote(time: number, strength: number, soft: boolean, now: number): Pending {
    for (const p of this.pending) p.until = Math.min(p.until, time - 0.004);
    this.finish(now, 0);
    const p: Pending = {
      id: this.nextId++, time, soft, pitches: [], bestClarity: 0, peakLevel: 0, noteSent: false, until: Infinity,
    };
    this.pending.push(p);
    this.lastOnset = time;
    this.emit({ type: 'onset', id: p.id, time, strength, soft });
    return p;
  }

  private trackPitch(level: number, now: number): void {
    const need = this.yin.needed;
    if (this.count < need) return;
    const est = level >= this.tuning.gate ? this.yin.detect(this.slice(this.count - need, this.count)) : null;
    const voiced = est && est.clarity >= this.tuning.minClarity ? est : null;
    this.emit({ type: 'frame', time: now, hz: voiced?.hz ?? null, clarity: est?.clarity ?? 0, level });

    const from = now - need / this.rate;
    const p = this.pending[this.pending.length - 1];
    if (p && !p.noteSent && est && from >= p.time + 0.012 && now <= p.until + 0.004) {
      p.bestClarity = Math.max(p.bestClarity, est.clarity);
      if (voiced) p.pitches.push(voiced);
    }
    if (voiced) this.trackLegato(hzToMidi(voiced.hz), now, from);
    else {
      this.candidate = null;
      if (now - this.lastVoiced > 0.25) this.stableMidi = null;
    }
    if (voiced) this.lastVoiced = now;
  }

  /** Hammer-ons, pull-offs and slides change the pitch without a pick attack. */
  private trackLegato(midi: number, now: number, windowStart: number): void {
    if (this.stableMidi !== null && Math.abs(midi - this.stableMidi) < 0.65) {
      this.stableMidi = 0.8 * this.stableMidi + 0.2 * midi;
      this.candidate = null;
      return;
    }
    if (!this.candidate || Math.abs(midi - this.candidate.midi) > 0.35) {
      this.candidate = { midi, since: now, n: 1 };
      return;
    }
    if (++this.candidate.n < 4) return;
    const from = this.stableMidi;
    this.stableMidi = this.candidate.midi;
    const since = this.candidate.since - (now - windowStart) * 0.55;
    this.candidate = null;
    if (from === null || since - this.lastOnset < 0.13) return;
    // An octave jump without a pick attack is nearly always the detector, not the player.
    const jump = Math.abs(midi - from);
    if (jump > 7.5) return;
    this.openNote(since, 0, true, now);
  }

  private finish(now: number, level: number): void {
    const keep: Pending[] = [];
    for (const p of this.pending) {
      const cut = p.until < Infinity;
      const age = Math.min(now, p.until) - p.time;
      if (!p.noteSent) {
        const enough = p.pitches.length >= 4;
        if (enough || cut || age > 0.19) {
          p.noteSent = true;
          const hz = median(p.pitches.map((x) => x.hz));
          this.emit({
            type: 'note', id: p.id, time: p.time,
            hz: p.pitches.length >= (cut ? 1 : 2) ? hz : null,
            clarity: p.bestClarity, level: p.peakLevel,
            sustain: p.peakLevel > 0 && !cut ? level / p.peakLevel : 1,
          });
        }
      }
      if (cut || age > 0.19) {
        const from = this.sampleAt(p.time + 0.014);
        const to = this.sampleAt(Math.min(p.time + 0.19, p.until));
        const seconds = (to - from) / this.rate;
        this.emit({ type: 'peaks', id: p.id, time: p.time, peaks: seconds > 0.05 ? this.findPeaks(from, to) : [], seconds });
      } else keep.push(p);
    }
    this.pending = keep;
  }

  private findPeaks(from: number, to: number): Peak[] {
    const x = this.slice(from, Math.min(to, from + PEAK_SIZE));
    const w = hann(x.length);
    let norm = 0;
    for (let i = 0; i < x.length; i++) {
      x[i] *= w[i];
      norm += w[i];
    }
    this.peakFft.run(x);
    const lo = Math.floor((this.tuning.minHz * 0.9 * PEAK_SIZE) / this.rate);
    const hi = Math.ceil((3000 * PEAK_SIZE) / this.rate);
    const m = new Float32Array(hi + 2);
    let top = 0;
    for (let k = lo - 1; k <= hi + 1; k++) {
      m[k] = (this.peakFft.magnitude(k) * 2) / norm;
      top = Math.max(top, m[k]);
    }
    const peaks: Peak[] = [];
    for (let k = lo; k <= hi; k++) {
      if (m[k] < top * 0.012 || m[k] <= m[k - 1] || m[k] < m[k + 1]) continue;
      const a = Math.log(m[k - 1] + 1e-12);
      const b = Math.log(m[k] + 1e-12);
      const c = Math.log(m[k + 1] + 1e-12);
      const d = (0.5 * (a - c)) / (a - 2 * b + c);
      peaks.push({ hz: ((k + d) * this.rate) / PEAK_SIZE, mag: Math.exp(b - 0.25 * (a - c) * d) });
    }
    return peaks.sort((p, q) => q.mag - p.mag).slice(0, 40);
  }
}

function median(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
}
