import { describe, expect, it } from 'vitest';
import { heatFor, superFor } from '../src/game/heat';
import { edgeOf, MAX_SPARKS, Sparks } from '../src/stage/sparks';
import { EyeFollower, eyesFrom, type Eyes } from '../src/vision/face';

describe('how hot it burns', () => {
  it('starts cold, never cools while the streak grows and is full before the end of any exercise', () => {
    for (const notes of [5, 8, 12, 16, 24, 30, 84, Infinity]) {
      expect(heatFor(0, notes)).toBe(0);
      for (let i = 1; i <= 25; i++) expect(heatFor(i, notes)).toBeGreaterThanOrEqual(heatFor(i - 1, notes));
      expect(superFor(heatFor(Math.min(20, notes), notes))).toBe(1);
    }
  });
  it('keeps the eyes and sparks for the last stretch', () => {
    expect(superFor(heatFor(10, 84))).toBe(0);
    expect(superFor(heatFor(17, 84))).toBeGreaterThan(0.5);
  });
});

describe('sparks', () => {
  it('are born with power, rise, die without it and never pass the limit', () => {
    const s = new Sparks();
    for (let i = 0; i < 60; i++) s.step(1 / 60, 0, () => ({ x: 1, y: 0.2 }));
    expect(s.count).toBe(0);
    for (let i = 0; i < 600; i++) s.step(1 / 60, 1, () => ({ x: 1, y: 0.2 }));
    expect(s.count).toBeGreaterThan(30);
    expect(s.count).toBeLessThanOrEqual(MAX_SPARKS);
    expect([...s.data.subarray(0, s.count * 7)].every(Number.isFinite)).toBe(true);
    let mean = 0;
    for (let i = 0; i < s.count; i++) mean += s.data[i * 7 + 1] / s.count;
    expect(mean).toBeGreaterThan(0.25);
    for (let i = 0; i < 180; i++) s.step(1 / 60, 0, () => ({ x: 1, y: 0.2 }));
    expect(s.count).toBe(0);
  });
  it('leave from the edge of the player, not of the picture', () => {
    const [w, h] = [40, 30];
    const data = new Uint8Array(w * h);
    for (let y = 10; y < h; y++) for (let x = 12; x < w; x++) data[y * w + x] = 255;
    for (let i = 0; i < 50; i++) {
      const p = edgeOf({ data, width: w, height: h });
      if (p) expect(Math.floor(p.x * w)).toBe(12);
    }
    expect(edgeOf({ data: new Uint8Array(w * h), width: w, height: h })).toBeNull();
  });
});

describe('eyes', () => {
  const at = (x: number): Eyes => ({ a: { x, y: 0.3 }, b: { x: x + 0.04, y: 0.3 }, size: 0.2 });
  it('stay between the detector\'s points when the player looks at the camera', () => {
    const e = eyesFrom([{ x: 0.48, y: 0.3 }, { x: 0.52, y: 0.3 }, { x: 0.5, y: 0.34 }], 144, { width: 1280, height: 720 })!;
    expect((e.a.x + e.b.x) / 2).toBeCloseTo(0.5);
    expect(e.size).toBeCloseTo(0.2);
    expect(eyesFrom([], 10, { width: 1, height: 1 })).toBeNull();
  });
  it('follow the head and go out when the face is gone', () => {
    const f = new EyeFollower();
    for (let i = 0; i < 30; i++) f.update({ eyes: at(0.4), time: i }, 1 / 60);
    expect(f.presence).toBe(1);
    for (let i = 30; i < 60; i++) f.update({ eyes: at(0.6), time: i }, 1 / 60);
    expect(f.eyes!.a.x).toBeCloseTo(0.6, 2);
    for (let i = 60; i < 100; i++) f.update({ eyes: null, time: i }, 1 / 60);
    expect(f.presence).toBe(0);
    expect(f.eyes).toBeNull();
  });
  it('do not chase an old look twice, nor share its points', () => {
    const f = new EyeFollower();
    const found = { eyes: at(0.4), time: 1 };
    f.update(found, 1 / 60);
    f.update({ eyes: at(0.5), time: 2 }, 1 / 60);
    expect(found.eyes.a.x).toBe(0.4);
  });
});
