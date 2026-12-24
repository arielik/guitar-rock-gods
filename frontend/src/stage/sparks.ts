/** Sparks that fly off the flames. Places are in screen heights, y up, so x goes from 0 to the aspect. */
export const MAX_SPARKS = 160;
/** x, y, half length, half width, direction x, direction y, brightness. */
export const SPARK_FLOATS = 7;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  life: number;
  phase: number;
}

export type Source = () => { x: number; y: number } | null;

export class Sparks {
  readonly data = new Float32Array(MAX_SPARKS * SPARK_FLOATS);
  private live: Spark[] = [];
  private owed = 0;

  get count(): number {
    return this.live.length;
  }

  /** `power` from 0 to 1 sets how many are born. `source` gives a place on the flames, or null when there is none. */
  step(dt: number, power: number, source: Source, random = Math.random): void {
    this.owed = power > 0 ? Math.min(6, this.owed + dt * 85 * power) : 0;
    while (this.owed >= 1) {
      this.owed--;
      const at = this.live.length < MAX_SPARKS ? source() : null;
      if (!at) continue;
      this.live.push({
        ...at, vx: (random() - 0.5) * 0.34, vy: 0.12 + random() * 0.4,
        size: 0.0016 + 0.003 * random() ** 2, age: 0, life: 0.9 + random() * 1.7, phase: random() * 7,
      });
    }
    this.live = this.live.filter((s) => {
      s.age += dt;
      const sway = Math.sin(s.phase + s.age * 5.3) + 0.6 * Math.sin(s.phase * 3 + s.age * 11);
      s.vx += (sway * 0.55 - s.vx * 0.9) * dt;
      s.vy += (0.3 - s.vy) * 0.8 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      return s.age < s.life && s.y < 1.05;
    });
    this.live.forEach((s, i) => {
      const speed = Math.hypot(s.vx, s.vy) || 1;
      const rest = 1 - s.age / s.life;
      const flicker = 0.75 + 0.25 * Math.sin(s.phase + s.age * 31);
      const o = i * SPARK_FLOATS;
      this.data[o] = s.x;
      this.data[o + 1] = s.y;
      this.data[o + 2] = s.size * (1.2 + speed * 7);
      this.data[o + 3] = s.size * (0.5 + 0.5 * rest);
      this.data[o + 4] = s.vx / speed;
      this.data[o + 5] = s.vy / speed;
      this.data[o + 6] = Math.min(1, s.age * 12) * Math.min(1, rest * 2.2) * flicker;
    });
  }
}

/** A random place on the edge of the player's outline, as shares of the picture, y down. */
export function edgeOf(mask: { data: Uint8Array; width: number; height: number }, random = Math.random): { x: number; y: number } | null {
  const { data, width, height } = mask;
  for (let i = 0; i < 24; i++) {
    // Along a random row, the first and last places where the person begins.
    const row = Math.floor(random() * height) * width;
    const back = random() < 0.5;
    for (let j = 0; j < width; j++) {
      const x = back ? width - 1 - j : j;
      if (data[row + x] < 128) continue;
      // The border of the picture is not an edge of the person.
      if (j > 1) return { x: (x + 0.5) / width, y: (row / width + 0.5) / height };
      break;
    }
  }
  return null;
}
