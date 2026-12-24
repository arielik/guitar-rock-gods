/** Where the player's eyes are, from the few points a face detector gives. */
import type { Point } from './geometry';

export interface Eyes {
  /** Centres of both eyes, as shares of the frame. The two almost meet when the player looks along the neck. */
  a: Point;
  b: Point;
  /** Width of the face, as a share of the frame's height. */
  size: number;
}

/** Points of the detector, in this order: eye, eye, nose, mouth, ear, ear. `width` is the face's, in pixels. */
export function eyesFrom(points: Point[], width: number, frame: { width: number; height: number }): Eyes | null {
  const [a, b, nose] = points;
  if (!nose || width <= 0) return null;
  // Seen from the side, the detector puts the eyes too far towards the ear. It also puts them a little high.
  const turn = 0.1 * (nose.x - (a.x + b.x) / 2);
  const size = width / frame.height;
  const drop = 0.035 * size;
  return { a: { x: a.x + turn, y: a.y + drop }, b: { x: b.x + turn, y: b.y + drop }, size };
}

/** Holds the eyes steady between two looks, and lets go of them when the face is gone. */
export class EyeFollower {
  eyes: Eyes | null = null;
  /** 0 to 1: how sure we are that they are still there. */
  presence = 0;
  private seen = -1;

  /** `time` tells a new look from one already used. */
  update(found: { eyes: Eyes | null; time: number } | null, dt: number): void {
    if (found && found.time !== this.seen) {
      this.seen = found.time;
      this.found = found.eyes;
    } else if (!found) this.found = null;
    const f = this.found;
    this.presence = Math.max(0, Math.min(1, this.presence + dt * (f ? 5 : -2.5)));
    if (!f) {
      if (!this.presence) this.eyes = null;
      return;
    }
    if (!this.eyes) {
      this.eyes = { a: { ...f.a }, b: { ...f.b }, size: f.size };
      return;
    }
    const e = this.eyes;
    const away = Math.hypot(f.a.x + f.b.x - e.a.x - e.b.x, f.a.y + f.b.y - e.a.y - e.b.y) / 2;
    // Still for small tremors, quick for a real movement of the head.
    const k = Math.min(1, dt * (7 + 40 * Math.min(1, away / (0.35 * f.size))));
    for (const p of ['a', 'b'] as const) {
      e[p].x += (f[p].x - e[p].x) * k;
      e[p].y += (f[p].y - e[p].y) * k;
    }
    e.size += (f.size - e.size) * Math.min(1, dt * 4);
  }

  private found: Eyes | null = null;
}
