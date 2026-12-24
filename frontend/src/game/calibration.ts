/** Numbers taken from the sound check. Pure functions, so they can be tested without a microphone. */

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** The level under which a frame is silence, a little above what the room makes by itself. */
export function gateFrom(levels: number[]): { gate: number; noisy: boolean } {
  if (!levels.length) return { gate: 0.0025, noisy: false };
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.95)];
  return { gate: Math.max(0.0008, Math.min(0.03, loud * 2)), noisy: loud > 0.012 };
}

/**
 * Seconds from a click being scheduled to the answer to it being heard. The person plays with what they hear, so this
 * is the way out plus the way in, plus their own habit of playing early or late.
 * Null when fewer than five hits agree.
 */
export function latencyFrom(clicks: number[], onsets: number[]): number | null {
  const gaps = clicks.flatMap((c) => {
    const near = onsets.map((o) => o - c).filter((d) => d > -0.12 && d < 0.45);
    return near.length ? [near.reduce((a, b) => (Math.abs(b - 0.08) < Math.abs(a - 0.08) ? b : a))] : [];
  });
  if (gaps.length < 5) return null;
  const middle = median(gaps);
  const close = gaps.filter((g) => Math.abs(g - middle) < 0.06);
  if (close.length < 5 || close.length < gaps.length * 0.6) return null;
  return close.reduce((a, b) => a + b, 0) / close.length;
}
