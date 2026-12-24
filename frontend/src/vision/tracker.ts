/**
 * Follows the neck from frame to frame.
 *
 * It keeps the picture in which the player marked the neck, picks small distinctive patches on the fretboard,
 * and finds them again in every new frame (Lucas-Kanade with the patch turned and scaled as the neck is).
 * Patches are always compared with that first picture, so small errors do not add up.
 */
import { apply, invert, multiply, type Mat3, type Point } from './geometry';

export interface Gray {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

const HALF = 6;
const LEVELS = 3;
const MAX_FEATURES = 90;

function half(g: Gray): Gray {
  const w = g.width >> 1;
  const h = g.height >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const a = 2 * y * g.width;
    const b = a + g.width;
    for (let x = 0; x < w; x++) out[y * w + x] = (g.data[a + 2 * x] + g.data[a + 2 * x + 1] + g.data[b + 2 * x] + g.data[b + 2 * x + 1] + 2) >> 2;
  }
  return { width: w, height: h, data: out };
}

const pyramid = (g: Gray): Gray[] => {
  const p = [g];
  while (p.length < LEVELS) p.push(half(p[p.length - 1]));
  return p;
};

function sample(g: Gray, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= g.width - 1 || y >= g.height - 1) return -1;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const o = j * g.width + i;
  const d = g.data;
  return (d[o] * (1 - fx) + d[o + 1] * fx) * (1 - fy) + (d[o + g.width] * (1 - fx) + d[o + g.width + 1] * fx) * fy;
}

interface Template {
  v: Float32Array;
  gx: Float32Array;
  gy: Float32Array;
  /** Inverse of the gradient matrix. */
  inv: [number, number, number];
  norm: number;
}

interface Feature {
  x: number;
  y: number;
  levels: (Template | null)[];
}

const SIDE = 2 * HALF + 1;

function template(g: Gray, x: number, y: number): Template | null {
  const v = new Float32Array(SIDE * SIDE);
  const gx = new Float32Array(SIDE * SIDE);
  const gy = new Float32Array(SIDE * SIDE);
  let mean = 0;
  for (let j = -HALF, k = 0; j <= HALF; j++) {
    for (let i = -HALF; i <= HALF; i++, k++) {
      const c = sample(g, x + i, y + j);
      const l = sample(g, x + i - 1, y + j);
      const r = sample(g, x + i + 1, y + j);
      const u = sample(g, x + i, y + j - 1);
      const d = sample(g, x + i, y + j + 1);
      if (c < 0 || l < 0 || r < 0 || u < 0 || d < 0) return null;
      v[k] = c;
      gx[k] = (r - l) / 2;
      gy[k] = (d - u) / 2;
      mean += c;
    }
  }
  mean /= v.length;
  let norm = 0;
  let a = 0;
  let b = 0;
  let c = 0;
  for (let k = 0; k < v.length; k++) {
    v[k] -= mean;
    norm += v[k] * v[k];
    a += gx[k] * gx[k];
    b += gx[k] * gy[k];
    c += gy[k] * gy[k];
  }
  const det = a * c - b * b;
  if (det < 1e4 || norm < 500) return null;
  return { v, gx, gy, inv: [c / det, -b / det, a / det], norm: Math.sqrt(norm) };
}

export interface TrackResult {
  /** Neck coordinates to picture, both as shares of the frame's width and height. */
  transform: Mat3;
  /** 0 to 1. */
  confidence: number;
  lost: boolean;
}

/** A picture with a known neck position, and the patches picked from it. */
interface Keyframe {
  features: Feature[];
  /** Neck coordinates to pixels in that picture. */
  neck: Mat3;
}

export class NeckTracker {
  /** The frame the player marked. */
  private marked: Keyframe | null = null;
  /** A later frame, for when the light has changed. Only taken while the marked one is clearly found. */
  private recent: Keyframe | null = null;
  private neck: Mat3 | null = null;
  private previous: Mat3 | null = null;
  private size = { w: 0, h: 0 };
  private badFrames = 0;
  private poses = 0;
  private frames = 0;
  private confidence = 0;
  private readonly patch = new Float32Array(SIDE * SIDE);
  private seed = 1;

  get ready(): boolean {
    return this.marked !== null;
  }

  /** `toUnit` maps neck coordinates to shares of the frame. `avoid` are hands, which are not the neck. */
  mark(frame: Gray, toUnit: Mat3, avoid: Point[][] = []): boolean {
    this.size = { w: frame.width, h: frame.height };
    const neck = multiply([frame.width, 0, 0, 0, frame.height, 0, 0, 0, 1], toUnit);
    const key = this.keyframe(pyramid(frame), neck, avoid);
    if (!key) return false;
    this.marked = key;
    this.recent = null;
    this.neck = neck;
    this.previous = null;
    this.badFrames = 0;
    // Earned with the first frames in which it is found.
    this.confidence = 0;
    return true;
  }

  private keyframe(p: Gray[], neck: Mat3, avoid: Point[][]): Keyframe | null {
    const frame = p[0];
    const back = invert(neck);
    if (!back) return null;
    const boxes = avoid.map((h) => {
      const xs = h.map((q) => q.x * frame.width);
      const ys = h.map((q) => q.y * frame.height);
      return [Math.min(...xs) - 10, Math.min(...ys) - 10, Math.max(...xs) + 10, Math.max(...ys) + 10];
    });
    const corners = [apply(neck, -0.12, 0), apply(neck, -0.12, 1), apply(neck, 1.42, 0), apply(neck, 1.42, 1)];
    const x0 = Math.max(HALF + 2, Math.floor(Math.min(...corners.map((c) => c.x))));
    const x1 = Math.min(frame.width - HALF - 2, Math.ceil(Math.max(...corners.map((c) => c.x))));
    const y0 = Math.max(HALF + 2, Math.floor(Math.min(...corners.map((c) => c.y))));
    const y1 = Math.min(frame.height - HALF - 2, Math.ceil(Math.max(...corners.map((c) => c.y))));
    const found: { x: number; y: number; score: number }[] = [];
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const n = apply(back, x, y);
        if (n.x < -0.12 || n.x > 1.42 || n.y < 0 || n.y > 1) continue;
        if (boxes.some((b) => x > b[0] && y > b[1] && x < b[2] && y < b[3])) continue;
        found.push({ x, y, score: cornerScore(frame, x, y) });
      }
    }
    found.sort((a, b) => b.score - a.score);
    const picked: Feature[] = [];
    for (const f of found) {
      if (picked.length >= MAX_FEATURES || f.score < 40) break;
      if (picked.some((q) => (q.x - f.x) ** 2 + (q.y - f.y) ** 2 < 64)) continue;
      const levels = p.map((g, l) => template(g, f.x / 2 ** l, f.y / 2 ** l));
      if (levels[0]) picked.push({ x: f.x, y: f.y, levels });
    }
    return picked.length < 12 ? null : { features: picked, neck };
  }

  clear(): void {
    this.marked = this.recent = this.neck = this.previous = null;
  }

  track(frame: Gray, avoid: Point[][] = []): TrackResult | null {
    const { marked } = this;
    if (!marked || !this.neck || frame.width !== this.size.w || frame.height !== this.size.h) return null;
    this.frames++;
    const p = pyramid(frame);
    // Expect the neck to keep moving as it did.
    const guess = [...this.neck];
    if (this.previous && this.badFrames === 0) {
      const before = apply(this.previous, 0.5, 0.5);
      const now = apply(this.neck, 0.5, 0.5);
      const shift: Mat3 = [1, 0, now.x - before.x, 0, 1, now.y - before.y, 0, 0, 1];
      guess.splice(0, 9, ...multiply(shift, this.neck));
    }
    let fit = this.attempt(p, marked, guess);
    if (!good(fit)) fit = better(fit, this.attempt(p, marked, this.neck));
    if (!good(fit) && this.recent) fit = better(fit, this.attempt(p, this.recent, this.neck));
    if (!good(fit) && this.badFrames % 4 === 2) {
      // Perhaps a quick move: look around the last place and around the place where it was marked.
      const base = this.badFrames % 8 === 2 ? this.neck : marked.neck;
      const near = this.search(p, marked, base);
      if (near) fit = better(fit, this.attempt(p, marked, near));
    }
    if (!good(fit) && this.badFrames > 6 && this.badFrames % 2 === 1) {
      // The player sat down again, perhaps somewhere else. Try one angle and distance per frame, over the whole picture.
      const { turn, scale } = POSES[this.poses++ % POSES.length];
      const near = this.search(p, marked, marked.neck, { turns: [turn], scale, step: 10, w: this.size.w * 0.32, h: this.size.h * 0.35 });
      if (near) fit = better(fit, this.attempt(p, marked, near));
    }
    if (fit && good(fit)) {
      this.previous = this.neck;
      this.neck = fit.neck;
      this.badFrames = 0;
      this.confidence += 0.4 * (Math.min(1, fit.share * 1.7) - this.confidence);
      if (fit.key === marked && fit.share > 0.5 && this.frames % 45 === 0) this.recent = this.keyframe(p, fit.neck, avoid) ?? this.recent;
    } else {
      this.badFrames++;
      this.confidence *= 0.8;
    }
    const unit: Mat3 = [1 / frame.width, 0, 0, 0, 1 / frame.height, 0, 0, 0, 1];
    return { transform: multiply(unit, this.neck), confidence: this.confidence, lost: this.badFrames > 8 };
  }

  /** `guess`: where the neck may be now. */
  private attempt(p: Gray[], key: Keyframe, guess: Mat3): Fit | null {
    const start = affinePart(key, guess);
    if (!start) return null;
    const from: Point[] = [];
    const to: Point[] = [];
    let visible = 0;
    for (const f of key.features) {
      const at = apply(start, f.x, f.y);
      if (at.x < 8 || at.y < 8 || at.x > this.size.w - 8 || at.y > this.size.h - 8) continue;
      visible++;
      const hit = this.follow(p, f, at, start);
      if (hit) {
        from.push({ x: f.x, y: f.y });
        to.push(hit);
      }
    }
    if (from.length < 8) return null;
    const fit = this.robustAffine(from, to);
    return fit && { key, neck: multiply(fit.motion, key.neck), share: fit.inliers / Math.max(20, visible), count: fit.inliers };
  }

  /** Compares the patch with the frame, with the patch turned and scaled like the neck. Returns the correlation. */
  private read(g: Gray, x: number, y: number, m: Mat3, t: Template): number {
    let mean = 0;
    for (let j = -HALF, k = 0; j <= HALF; j++) {
      for (let i = -HALF; i <= HALF; i++, k++) {
        const v = sample(g, x + m[0] * i + m[1] * j, y + m[3] * i + m[4] * j);
        if (v < 0) return -2;
        this.patch[k] = v;
        mean += v;
      }
    }
    mean /= this.patch.length;
    let dot = 0;
    let norm = 0;
    for (let k = 0; k < this.patch.length; k++) {
      this.patch[k] -= mean;
      dot += this.patch[k] * t.v[k];
      norm += this.patch[k] ** 2;
    }
    return norm > 0 ? dot / (Math.sqrt(norm) * t.norm) : 0;
  }

  private follow(p: Gray[], f: Feature, guess: Point, m: Mat3): Point | null {
    let { x, y } = guess;
    let corr = 0;
    for (let l = LEVELS - 1; l >= 0; l--) {
      const t = f.levels[l];
      if (!t) continue;
      const s = 2 ** l;
      let px = x / s;
      let py = y / s;
      for (let it = 0; it < 8; it++) {
        corr = this.read(p[l], px, py, m, t);
        if (corr === -2) return null;
        let bx = 0;
        let by = 0;
        for (let k = 0; k < this.patch.length; k++) {
          const e = t.v[k] - this.patch[k];
          bx += e * t.gx[k];
          by += e * t.gy[k];
        }
        // The step is found in the patch's own axes, then turned into the frame's.
        const dx = t.inv[0] * bx + t.inv[1] * by;
        const dy = t.inv[1] * bx + t.inv[2] * by;
        px += m[0] * dx + m[1] * dy;
        py += m[3] * dx + m[4] * dy;
        if (dx * dx + dy * dy < 0.0025) break;
      }
      x = px * s;
      y = py * s;
    }
    const t = f.levels[0]!;
    corr = this.read(p[0], x, y, m, t);
    return corr > 0.72 && Math.hypot(x - guess.x, y - guess.y) < 40 ? { x, y } : null;
  }

  /** Coarse search on the smallest picture. */
  private search(p: Gray[], key: Keyframe, around: Mat3, area: Area = NEARBY): Mat3 | null {
    const base = affinePart(key, around);
    if (!base) return null;
    const l = LEVELS - 1;
    const s = 2 ** l;
    const some = key.features.filter((f, i) => i % 4 === 0 && f.levels[l]);
    let best: Mat3 | null = null;
    let top = 0.45;
    const count = key.features.length;
    const c = key.features.reduce((a, f) => ({ x: a.x + f.x / count, y: a.y + f.y / count }), { x: 0, y: 0 });
    for (const turn of area.turns) {
      const co = Math.cos(turn) * area.scale;
      const si = Math.sin(turn) * area.scale;
      const at = apply(base, c.x, c.y);
      const spin: Mat3 = [co, -si, at.x - co * at.x + si * at.y, si, co, at.y - si * at.x - co * at.y, 0, 0, 1];
      const m0 = multiply(spin, base);
      for (let dy = -area.h; dy <= area.h; dy += area.step) {
        for (let dx = -area.w; dx <= area.w; dx += area.step) {
          const m = [...m0];
          m[2] += dx;
          m[5] += dy;
          let sum = 0;
          for (const f of some) {
            const q = apply(m, f.x, f.y);
            sum += Math.max(0, this.read(p[l], q.x / s, q.y / s, m, f.levels[l]!));
          }
          const score = sum / Math.max(1, some.length);
          if (score > top) {
            top = score;
            best = m;
          }
        }
      }
    }
    return best && multiply(best, key.neck);
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff;
    return this.seed / 0x7fffffff;
  }

  private robustAffine(from: Point[], to: Point[]): { motion: Mat3; inliers: number } | null {
    let best: number[] = [];
    const near = 2.2 ** 2;
    for (let it = 0; it < 120; it++) {
      const pick = [0, 1, 2].map(() => Math.floor(this.random() * from.length));
      if (pick[0] === pick[1] || pick[1] === pick[2] || pick[0] === pick[2]) continue;
      const m = affine(pick.map((i) => from[i]), pick.map((i) => to[i]));
      if (!m || !plausible(m)) continue;
      const inliers: number[] = [];
      for (let i = 0; i < from.length; i++) {
        const q = apply(m, from[i].x, from[i].y);
        if ((q.x - to[i].x) ** 2 + (q.y - to[i].y) ** 2 < near) inliers.push(i);
      }
      if (inliers.length > best.length) best = inliers;
    }
    if (best.length < 8) return null;
    const m = affine(best.map((i) => from[i]), best.map((i) => to[i]));
    return m && plausible(m) ? { motion: m, inliers: best.length } : null;
  }
}

interface Area {
  turns: number[];
  scale: number;
  step: number;
  w: number;
  h: number;
}

const NEARBY: Area = { turns: [0, -0.1, 0.1], scale: 1, step: 7, w: 56, h: 56 };
const POSES = [0, 0.12, -0.12, 0.24, -0.24, 0.36, -0.36].flatMap((turn) => [1, 0.88, 1.14].map((scale) => ({ turn, scale })));

interface Fit {
  key: Keyframe;
  neck: Mat3;
  share: number;
  count: number;
}

const good = (f: Fit | null) => f !== null && f.share >= 0.3 && f.count >= 12;
const better = (a: Fit | null, b: Fit | null) => (!a || (b && b.share > a.share) ? b : a);

/** The motion that takes the keyframe's neck to `neck`, as a plain turn, stretch and shift. */
function affinePart(key: Keyframe, neck: Mat3): Mat3 | null {
  const at = [[0, 0], [1, 0], [0, 1]];
  return affine(at.map(([u, v]) => apply(key.neck, u, v)), at.map(([u, v]) => apply(neck, u, v)));
}

/** A neck can turn, tilt and come closer, but it cannot flip, skew like a parallelogram or shrink to nothing. */
function plausible(m: Mat3): boolean {
  const det = m[0] * m[4] - m[1] * m[3];
  const a = Math.hypot(m[0], m[3]);
  const b = Math.hypot(m[1], m[4]);
  const skew = (m[0] * m[1] + m[3] * m[4]) / (a * b);
  return det > 0.35 && det < 2.8 && a / b > 0.72 && a / b < 1.4 && Math.abs(skew) < 0.22 && Math.abs(Math.atan2(m[3], m[0])) < 1;
}

/** Least squares, from three or more pairs. */
function affine(from: Point[], to: Point[]): Mat3 | null {
  const n = from.length;
  let mx = 0;
  let my = 0;
  for (const p of from) {
    mx += p.x / n;
    my += p.y / n;
  }
  let xx = 0;
  let xy = 0;
  let yy = 0;
  let X = 0;
  let Y = 0;
  const r = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const x = from[i].x - mx;
    const y = from[i].y - my;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    X += to[i].x / n;
    Y += to[i].y / n;
    r[0] += x * to[i].x;
    r[1] += y * to[i].x;
    r[2] += x * to[i].y;
    r[3] += y * to[i].y;
  }
  const det = xx * yy - xy * xy;
  if (Math.abs(det) < 1e-3 * (xx + yy)) return null;
  const a = (yy * r[0] - xy * r[1]) / det;
  const b = (xx * r[1] - xy * r[0]) / det;
  const c = (yy * r[2] - xy * r[3]) / det;
  const d = (xx * r[3] - xy * r[2]) / det;
  return [a, b, X - a * mx - b * my, c, d, Y - c * mx - d * my, 0, 0, 1];
}

/** Smaller eigenvalue of the gradient matrix: high where a patch looks different in every direction. */
function cornerScore(g: Gray, x: number, y: number): number {
  let a = 0;
  let b = 0;
  let c = 0;
  const { data, width } = g;
  for (let j = -3; j <= 3; j++) {
    for (let i = -3; i <= 3; i++) {
      const o = (y + j) * width + x + i;
      const dx = (data[o + 1] - data[o - 1]) / 2;
      const dy = (data[o + width] - data[o - width]) / 2;
      a += dx * dx;
      b += dx * dy;
      c += dy * dy;
    }
  }
  return ((a + c) / 2 - Math.sqrt(((a - c) / 2) ** 2 + b * b)) / 49;
}
