import { parseScore, type Score } from './score';

/** Exercises that did not come with the program: opened from a file or from the tab editor. Kept until the page closes. */
const opened = new Map<string, Score>();

export function openScore(text: string): Score {
  const score = parseScore(text);
  opened.set(score.id, score);
  return score;
}

export const keepScore = (score: Score) => opened.set(score.id, score);
export const openedScore = (id: string) => opened.get(id) ?? null;
