import { credit, isRight, type Extra, type Judgement } from './grader';

export interface Summary {
  total: number;
  right: number;
  /** 0 to 1. Early and late notes count half. */
  accuracy: number;
  bestStreak: number;
  /** Median timing error in seconds; positive is late. Null with fewer than four notes. */
  offset: number | null;
  tendency: 'rushing' | 'dragging' | 'steady' | null;
  worstBar: number | null;
  counts: Record<'perfect' | 'good' | 'early' | 'late' | 'wrong' | 'missed' | 'extra', number>;
  /** The most frequent mistake of the run: the one thing to fix next. */
  main: Judgement | null;
  stars: 0 | 1 | 2 | 3;
}

/** Under this, a median error is not worth mentioning. */
export const TENDENCY_SECONDS = 0.03;

export function summarize(judgements: Iterable<Judgement>, extras: Extra[] = []): Summary {
  const list = [...judgements].sort((a, b) => a.pass - b.pass || a.target.index - b.target.index);
  const counts: Summary['counts'] = { perfect: 0, good: 0, early: 0, late: 0, wrong: 0, missed: 0, extra: extras.length };
  let streak = 0;
  let bestStreak = 0;
  let points = 0;
  const lost = new Map<number, { lost: number; n: number }>();
  const kinds = new Map<string, Judgement[]>();
  for (const j of list) {
    counts[j.verdict]++;
    points += credit(j.verdict);
    streak = isRight(j.verdict) ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
    const b = lost.get(j.target.bar) ?? { lost: 0, n: 0 };
    b.lost += 1 - credit(j.verdict);
    b.n++;
    lost.set(j.target.bar, b);
    if (!isRight(j.verdict)) {
      const k = j.mistake?.kind ?? j.verdict;
      kinds.set(k, [...(kinds.get(k) ?? []), j]);
    }
  }
  let worstBar: number | null = null;
  let worst = 0;
  for (const [bar, b] of lost) {
    if (b.lost > worst) {
      worst = b.lost;
      worstBar = bar;
    }
  }
  const offsets = list.filter((j) => j.offset !== null && !j.mistake).map((j) => j.offset!).sort((a, b) => a - b);
  const offset = offsets.length >= 4 ? offsets[offsets.length >> 1] : null;
  const accuracy = list.length ? points / list.length : 0;
  const main = [...kinds.values()].sort((a, b) => b.length - a.length)[0]?.[0] ?? null;
  return {
    total: list.length, right: counts.perfect + counts.good, accuracy, bestStreak, offset,
    tendency: offset === null ? null : offset < -TENDENCY_SECONDS ? 'rushing' : offset > TENDENCY_SECONDS ? 'dragging' : 'steady',
    worstBar, counts, main,
    stars: accuracy >= 0.95 ? 3 : accuracy >= 0.85 ? 2 : accuracy >= 0.7 ? 1 : 0,
  };
}
