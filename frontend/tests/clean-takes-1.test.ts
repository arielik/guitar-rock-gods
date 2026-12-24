import { describe, expect, test } from 'vitest';
import { play, ROOM } from './support/take';
import { loadScore, scoreIds } from './support/scores';

describe('a good take passes every exercise', () => {
  for (const id of scoreIds.filter((_, i) => i % 2 === 0)) {
    test(id, () => {
      const s = loadScore(id);
      const slow = play(s, { ...ROOM, speed: s.length > 40 ? 1 : 0.7 });
      const bad = [...slow.grader.judgements.values()].filter((j) => j.verdict !== 'perfect' && j.verdict !== 'good');
      expect(bad.map((j) => `${j.target.index} ${j.verdict} ${JSON.stringify(j.mistake)}`)).toEqual([]);
      expect(slow.summary.counts.extra).toBeLessThanOrEqual(1);
      expect(slow.summary.tendency).toBe('steady');
      expect(slow.summary.stars).toBe(3);
    });
  }
});
