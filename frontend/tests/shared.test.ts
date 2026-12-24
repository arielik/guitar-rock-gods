import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateScore } from '../../shared/scripts/validate.mjs';
import { parseScore, ScoreError, scoreErrors, type Score } from '../src/lib/score';
import { loadScore, scoreIds } from './support/scores';

const example = JSON.parse(readFileSync(new URL('../../samples/offline-example/score.json', import.meta.url), 'utf8')) as Score;

describe('the score format', () => {
  it.each([...scoreIds.map(loadScore), example].map((s) => [s.id, s]))('%s follows it', (_, s) => {
    expect(validateScore(s)).toEqual([]);
    expect(scoreErrors(s)).toEqual([]);
  });

  it('is judged the same here and by the shared validator', () => {
    const good = loadScore('first-rock-riff');
    const breaks: ((s: Score) => void)[] = [
      (s) => { s.notes[1].id = s.notes[0].id; },
      (s) => { s.notes.reverse(); },
      (s) => { s.notes[1].startTime = s.notes[0].startTime + 0.001; },
      (s) => { s.notes[0].duration = 5; },
      (s) => { s.notes[0].finger = 1; },
      (s) => { s.notes[0].techniques = ['slide']; },
      (s) => { s.notes[3].bendSemitones = 2; },
      (s) => { s.notes.at(-1)!.duration = 60; },
      (s) => { s.sections = [{ id: 'a', name: { en: 'A', es: 'A' }, startTime: 3, endTime: 2 }]; },
      (s) => { s.beatTimes = [0, 1, 1]; },
      (s) => { s.notes[0].fret = 99; },
      (s) => { (s as unknown as Record<string, unknown>).more = 1; },
    ];
    for (const b of breaks) {
      const s = structuredClone(good);
      b(s);
      const ours = scoreErrors(s);
      expect(ours.length, String(b)).toBeGreaterThan(0);
      expect(ours).toEqual(validateScore(s));
    }
  });

  it('explains files it cannot read', () => {
    const kind = (text: string) => {
      try {
        parseScore(text);
      } catch (e) {
        return (e as ScoreError).kind;
      }
    };
    expect(kind('{')).toBe('json');
    expect(kind('null')).toBe('invalid');
    expect(kind('{"schemaVersion":"2.0"}')).toBe('version');
  });
});
