import { describe, expect, it } from 'vitest';
import { gateFrom, latencyFrom } from '../src/game/calibration';
import { fingersOn } from '../src/vision/camera';
import { apply, fretAtU, fretU, invert, neckTransform, pressU, stringV, validNeck, type Mat3, type Point } from '../src/vision/geometry';
import { NeckTracker, type Gray } from '../src/vision/tracker';

/** A neck seen a little from the side. */
const corners: Point[] = [{ x: 0.82, y: 0.3 }, { x: 0.84, y: 0.38 }, { x: 0.5, y: 0.52 }, { x: 0.48, y: 0.43 }];
const W = 640;
const H = 360;

/** Draws a fretboard with wires, dots and wood grain where `neck` says, over a room with some texture. */
function picture(neck: Mat3): Gray {
  const back = invert(neck)!;
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n = apply(back, x / W, y / H);
      let v = 90 + 30 * Math.sin(x * 0.05) * Math.cos(y * 0.07) + 14 * Math.sin(x * 0.31 + y * 0.23);
      if (n.y > 0 && n.y < 1 && n.x > -0.25 && n.x < 1.5) {
        v = 45 + 9 * Math.sin(n.x * 71 + 5 * Math.sin(n.y * 9)) + 7 * Math.sin(n.y * 31 + n.x * 13);
        for (let f = 0; f <= 20; f++) if (Math.abs(n.x - fretU(f)) < 0.006) v = 200;
        for (const f of [3, 5, 7, 9, 12, 15, 17]) if (Math.hypot((n.x - (fretU(f - 1) + fretU(f)) / 2) * 7, n.y - 0.5) < 0.16) v = 230;
        for (let s = 1; s <= 6; s++) if (Math.abs(n.y - stringV(s)) < 0.02) v += 50;
      }
      data[y * W + x] = Math.max(0, Math.min(255, v));
    }
  }
  return { width: W, height: H, data };
}

const moved = (dx: number, dy: number, turn: number): Point[] => corners.map((p) => {
  const x = (p.x - 0.65) * (W / H);
  const y = p.y - 0.42;
  return { x: 0.65 + dx + ((x * Math.cos(turn) - y * Math.sin(turn)) * H) / W, y: 0.42 + dy + x * Math.sin(turn) + y * Math.cos(turn) };
});
const error = (a: Mat3, b: Mat3) => Math.max(...[[0, 0], [0, 1], [1, 0], [1, 1]].map(([u, v]) => {
  const p = apply(a, u, v);
  const q = apply(b, u, v);
  return Math.hypot((p.x - q.x) * W, (p.y - q.y) * H);
}));

describe('the neck', () => {
  it('places frets and strings from four corners', () => {
    const t = neckTransform(corners)!;
    corners.forEach((c, i) => {
      const p = apply(t, i > 1 ? 1 : 0, i === 1 || i === 2 ? 1 : 0);
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeLessThan(1e-9);
    });
    expect(fretU(12)).toBeCloseTo(1);
    for (let f = 1; f <= 20; f++) expect(Math.ceil(fretAtU(pressU(f)))).toBe(f);
  });

  it('refuses corners that cross or are too close', () => {
    expect(validNeck(corners)).toBe(true);
    expect(validNeck([corners[1], corners[0], corners[2], corners[3]])).toBe(false);
    expect(validNeck(corners.map((p) => ({ x: p.x * 0.2, y: p.y * 0.2 })))).toBe(false);
  });

  it('is followed while the player moves', () => {
    const tracker = new NeckTracker();
    expect(tracker.mark(picture(neckTransform(corners)!), neckTransform(corners)!)).toBe(true);
    for (let i = 1; i <= 12; i++) {
      const now = neckTransform(moved(-0.006 * i, 0.004 * i, 0.008 * i))!;
      const r = tracker.track(picture(now))!;
      expect(r.lost).toBe(false);
      expect(error(r.transform, now), `frame ${i}`).toBeLessThan(3);
    }
  });

  it('is found again when the player sits down somewhere else', () => {
    const tracker = new NeckTracker();
    tracker.mark(picture(neckTransform(corners)!), neckTransform(corners)!);
    const now = neckTransform(moved(-0.12, 0.09, 0.15))!;
    const frame = picture(now);
    let r = tracker.track(frame)!;
    for (let i = 0; i < 60 && (r.lost || r.confidence < 0.3); i++) r = tracker.track(frame)!;
    expect(error(r.transform, now)).toBeLessThan(3);
  });

  it('says so when it is gone', () => {
    const tracker = new NeckTracker();
    tracker.mark(picture(neckTransform(corners)!), neckTransform(corners)!);
    const empty = { width: W, height: H, data: new Uint8Array(W * H).map((_, i) => 90 + 20 * Math.sin(i * 0.013)) };
    let r = tracker.track(empty)!;
    for (let i = 0; i < 15; i++) r = tracker.track(empty)!;
    expect(r.lost).toBe(true);
  });

  it('tells which fret and string each finger is on', () => {
    const neck = neckTransform(corners)!;
    const points: Point[] = Array.from({ length: 21 }, () => apply(neck, 0.2, 1.2));
    [[8, 5, 6], [12, 6, 5], [16, 7, 4], [20, 8, 3]].forEach(([tip, fret, string]) => {
      points[tip] = apply(neck, pressU(fret), stringV(string));
    });
    const seen = fingersOn({ hands: [{ points }], neck: { transform: neck, confidence: 1, lost: false } });
    expect(seen!.fingers.map((f) => [f.finger, f.fret, f.string])).toEqual([[1, 5, 6], [2, 6, 5], [3, 7, 4], [4, 8, 3]]);
    expect(fingersOn({ hands: [{ points }], neck: { transform: neck, confidence: 1, lost: true } })).toBeNull();
  });
});

describe('the sound check', () => {
  const clicks = Array.from({ length: 10 }, (_, i) => 5 + i * 0.85);

  it('measures the delay from uneven hits', () => {
    const hits = clicks.slice(2).map((t, i) => t + 0.11 + [0.02, -0.015, 0.01, 0, -0.02, 0.015, 0.005, -0.01][i]);
    expect(latencyFrom(clicks, hits)!).toBeCloseTo(0.11, 2);
  });

  it('ignores one bad hit, and refuses when most are bad', () => {
    const hits = clicks.map((t) => t + 0.09);
    hits[4] += 0.2;
    expect(latencyFrom(clicks, hits)!).toBeCloseTo(0.09, 2);
    expect(latencyFrom(clicks, clicks.map((t, i) => t + (i % 5) * 0.09))).toBeNull();
    expect(latencyFrom(clicks, clicks.slice(0, 3))).toBeNull();
  });

  it('sets silence above the noise of the room', () => {
    expect(gateFrom(Array.from({ length: 300 }, (_, i) => 0.001 + (i % 7) * 0.0002)).gate).toBeGreaterThan(0.0022);
    expect(gateFrom(Array.from({ length: 300 }, () => 0.02)).noisy).toBe(true);
    expect(gateFrom([]).gate).toBeGreaterThan(0);
  });
});
