/**
 * Plucked string (Karplus-Strong), as plain samples.
 * The live synth, the test recordings and the offline sample all use this one function.
 */
export interface PluckOptions {
  hz: number;
  seconds: number;
  sampleRate: number;
  gain?: number;
  palmMute?: boolean;
  dead?: boolean;
  /** Hammer-ons, pull-offs and slides arrive without a new pick attack. */
  soft?: boolean;
  /** Pitch the note glides from, in semitones relative to the target. */
  slideFrom?: number;
  bend?: number;
  vibrato?: boolean;
  /** 0 to 0.5: where the pick hits, as a share of the string. */
  pickPosition?: number;
  /** 0 to 1: thick strings are darker. */
  brightness?: number;
  seed?: number;
}

function random(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pluck(o: PluckOptions): Float32Array {
  const { hz, seconds, sampleRate } = o;
  const n = Math.max(1, Math.round(seconds * sampleRate));
  const out = new Float32Array(n);
  const rnd = random(o.seed ?? Math.round(hz * 100));
  const lowest = hz * 2 ** (Math.min(0, o.slideFrom ?? 0) / 12) * 0.97;
  const size = Math.ceil(sampleRate / lowest) + 4;
  const line = new Float32Array(size);
  const period = sampleRate / hz;

  // Excitation: one period of softened noise with the notch a pick leaves.
  const len = Math.floor(period);
  const burst = new Float32Array(len);
  const bright = o.dead ? 0.35 : o.palmMute ? 0.4 : (o.brightness ?? 0.75) * (o.soft ? 0.55 : 1);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += bright * (rnd() * 2 - 1 - lp);
    burst[i] = lp;
  }
  const notch = Math.max(1, Math.round(len * (o.pickPosition ?? 0.16)));
  let mean = 0;
  const shaped = burst.map((v, i) => v - 0.9 * burst[(i - notch + len) % len]);
  for (const v of shaped) mean += v / len;
  let peak = 1e-6;
  for (let i = 0; i < len; i++) {
    shaped[i] -= mean;
    peak = Math.max(peak, Math.abs(shaped[i]));
  }

  // T60: how long the string rings. Thin strings die sooner.
  const t60 = o.dead ? 0.07 : o.palmMute ? 0.28 : Math.max(1.6, 6.5 - hz / 130);
  // One-pole low-pass in the loop: high partials fade first, much faster on the thick strings.
  const damping = o.dead ? 0.85 : o.palmMute ? 0.72 : Math.min(0.5, 0.5 * (82 / hz) ** 0.66);
  const loss = 10 ** ((-3 * period) / (t60 * sampleRate));
  const level = (o.gain ?? 1) * (o.soft ? 0.6 : 1);

  let write = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let semis = 0;
    if (o.slideFrom) semis += o.slideFrom * Math.max(0, 1 - t / 0.06);
    if (o.bend) semis += o.bend * Math.min(1, Math.max(0, (t - 0.06) / 0.18));
    if (o.vibrato && t > 0.18) semis += 0.28 * Math.sin(2 * Math.PI * 5.4 * (t - 0.18)) * Math.min(1, (t - 0.18) / 0.2);
    // The damping filter itself adds delay.
    const delay = (semis ? period / 2 ** (semis / 12) : period) - damping / (1 - damping);
    const pos = write - delay + size * 2;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    // Cubic read, so that high notes keep their brightness and their tuning.
    const a = line[(i0 - 1) % size];
    const b = line[i0 % size];
    const c = line[(i0 + 1) % size];
    const d = line[(i0 + 2) % size];
    const read = b + 0.5 * frac * (c - a + frac * (2 * a - 5 * b + 4 * c - d + frac * (3 * (b - c) + d - a)));
    const filtered = (1 - damping) * read + damping * prev;
    prev = filtered;
    const x = (i < len ? shaped[i] / peak : 0) + filtered * loss;
    line[write] = x;
    write = (write + 1) % size;
    out[i] = x * level;
  }
  const attack = Math.round(sampleRate * (o.soft ? 0.006 : 0.0008));
  for (let i = 0; i < Math.min(attack, n); i++) out[i] *= i / attack;
  const release = Math.min(n, Math.round(sampleRate * 0.02));
  for (let i = 0; i < release; i++) out[n - 1 - i] *= i / release;
  return out;
}
