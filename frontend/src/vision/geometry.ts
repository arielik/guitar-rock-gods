/**
 * Neck geometry. The neck has its own coordinates:
 *   u: 0 at the nut, 1 at the 12th fret, 1.5 at the 24th
 *   v: 0 at the thick-string edge, 1 at the thin-string edge
 */
export interface Point {
  x: number;
  y: number;
}

/** Row-major 3x3. */
export type Mat3 = number[];

export const apply = (h: Mat3, x: number, y: number): Point => {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
};

export const multiply = (a: Mat3, b: Mat3): Mat3 =>
  [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]));

export function invert(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}

/** Solves A x = b by elimination. A is n rows of n+1 numbers. Null when it has no single solution. */
export function solve(rows: number[][]): number[] | null {
  const n = rows.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[p][c])) p = r;
    if (Math.abs(rows[p][c]) < 1e-10) return null;
    [rows[c], rows[p]] = [rows[p], rows[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = rows[r][c] / rows[c][c];
      for (let j = c; j <= n; j++) rows[r][j] -= k * rows[c][j];
    }
  }
  return rows.map((r, i) => r[n] / r[i]);
}

/** The transform that takes four points to four others. */
export function homography(from: Point[], to: Point[]): Mat3 | null {
  const rows: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: X, y: Y } = to[i];
    rows.push([x, y, 1, 0, 0, 0, -X * x, -X * y, X], [0, 0, 0, x, y, 1, -Y * x, -Y * y, Y]);
  }
  const h = solve(rows);
  return h && [...h, 1];
}

/** Corner order used everywhere: nut thick, nut thin, 12th fret thin, 12th fret thick. */
export const NECK_CORNERS: Point[] = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 0 }];

export const neckTransform = (corners: Point[]): Mat3 | null => (corners.length === 4 ? homography(NECK_CORNERS, corners) : null);

/** A neck drawn by hand must be a real four-sided shape, not folded and not tiny. */
export function validNeck(c: Point[]): boolean {
  if (c.length !== 4) return false;
  const cross = c.map((p, i) => {
    const q = c[(i + 1) % 4];
    const r = c[(i + 2) % 4];
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
  });
  if (!cross.every((v) => v > 1e-5) && !cross.every((v) => v < -1e-5)) return false;
  return Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y) > 0.12;
}

/** Position of a fret wire. Fret n lies at 1 - 2^(-n/12) of the string, so the 12th is at one half. */
export const fretU = (n: number) => 2 * (1 - 2 ** (-n / 12));
/** Where a finger presses for fret n: just behind the wire. Open strings sit on the nut. */
export const pressU = (n: number) => (n <= 0 ? 0 : fretU(n - 1) + 0.62 * (fretU(n) - fretU(n - 1)));
/** The fret a finger at `u` presses, with a fraction: 3.0 is on the third wire, 2.5 halfway behind it. */
export const fretAtU = (u: number) => (u >= 1.95 ? 60 : -12 * Math.log2(1 - Math.max(-0.5, u) / 2));
export const stringV = (s: number) => 0.09 + ((6 - s) * 0.82) / 5;
export const stringAtV = (v: number) => 6 - ((v - 0.09) * 5) / 0.82;
