/**
 * YIN pitch detector (de Cheveigné and Kawahara, 2002).
 * Needs `window + maxLag` samples. Returns the frequency and how periodic the sound was, 0 to 1.
 */
export interface PitchEstimate {
  hz: number;
  clarity: number;
}

export class Yin {
  readonly window: number;
  readonly minLag: number;
  readonly maxLag: number;
  readonly needed: number;
  private readonly d: Float32Array;
  private readonly sampleRate: number;

  constructor(sampleRate: number, minHz: number, maxHz: number, windowSeconds = 0.043) {
    this.sampleRate = sampleRate;
    this.window = Math.round(sampleRate * windowSeconds);
    this.minLag = Math.max(2, Math.floor(sampleRate / maxHz) - 1);
    this.maxLag = Math.ceil(sampleRate / minHz) + 2;
    this.needed = this.window + this.maxLag;
    this.d = new Float32Array(this.maxLag + 1);
  }

  detect(x: Float32Array): PitchEstimate | null {
    const { window: W, maxLag, minLag, d } = this;
    if (x.length < this.needed) return null;
    let sum = 0;
    d[0] = 1;
    for (let lag = 1; lag <= maxLag; lag++) {
      let acc = 0;
      for (let i = 0; i < W; i++) {
        const diff = x[i] - x[i + lag];
        acc += diff * diff;
      }
      sum += acc;
      d[lag] = sum > 0 ? (acc * lag) / sum : 1;
    }
    // First dip under the threshold, else the deepest one.
    let best = -1;
    for (let lag = minLag; lag < maxLag; lag++) {
      if (d[lag] < 0.15) {
        while (lag + 1 < maxLag && d[lag + 1] < d[lag]) lag++;
        best = lag;
        break;
      }
    }
    if (best < 0) {
      best = minLag;
      for (let lag = minLag; lag < maxLag; lag++) if (d[lag] < d[best]) best = lag;
    }
    const a = d[best - 1];
    const b = d[best];
    const c = d[best + 1];
    const denom = a - 2 * b + c;
    const shift = denom > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
    return { hz: this.sampleRate / (best + shift), clarity: Math.max(0, Math.min(1, 1 - b)) };
  }
}
