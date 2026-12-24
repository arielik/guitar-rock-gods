/** How hot the picture burns for a streak, from 0 to 1. A short exercise burns sooner, so every one can reach the top. */
export function heatFor(streak: number, notes: number): number {
  const full = Math.max(4, Math.min(20, Math.round(notes * 0.6)));
  const from = Math.min(3, full / 3);
  return Math.max(0, Math.min(1, (streak - from) / (full - from)));
}

/** The last stretch: burning eyes, sparks and embers. 0 until the streak is well on its way. */
export function superFor(heat: number): number {
  return Math.max(0, Math.min(1, (heat - 0.6) / 0.32));
}
