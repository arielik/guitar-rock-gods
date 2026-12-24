import { describe, expect, it } from 'vitest';
import { add, changeFret, moveString, otherString, remove, setTempo, setTitle, shift } from '../src/lib/edit';
import { midiOf, scoreErrors, type Score } from '../src/lib/score';
import { loadScore } from './support/scores';

const riff = loadScore('first-rock-riff');
const valid = (s: Score) => expect(scoreErrors(s)).toEqual([]);

describe('correcting a tab', () => {
  it('moves a note to another string without changing its sound', () => {
    const n = riff.notes.find((x) => x.string === 5 && x.fret === 7)!;
    expect(otherString(riff, n, -1)).toEqual({ string: 4, fret: 2 });
    const s = moveString(riff, n.id, -1);
    const moved = s.notes.find((x) => x.id === n.id)!;
    expect([moved.string, moved.fret, midiOf(s, moved)]).toEqual([4, 2, midiOf(riff, n)]);
    expect('finger' in moved).toBe(false);
    valid(s);
  });

  it('refuses a string that is taken or cannot play the note', () => {
    const chord = riff.notes.filter((n) => n.startTime === riff.notes.find((x) => x.string === 5)!.startTime);
    expect(otherString(riff, chord[1], 1)).toBeNull();
    const low = riff.notes.find((n) => n.string === 6 && n.fret === 0)!;
    expect(otherString(riff, low, -1)).toBeNull();
    expect(moveString(riff, low.id, -1)).toBe(riff);
    expect(changeFret(riff, low.id, -1)).toBe(riff);
  });

  it('stays valid through a long random session', () => {
    let seed = 5;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let s = riff;
    for (let i = 0; i < 400; i++) {
      const id = s.notes[random(s.notes.length)]?.id ?? '';
      const act = random(8);
      if (act === 0) s = moveString(s, id, random(2) ? 1 : -1);
      else if (act === 1) s = changeFret(s, id, random(2) ? 1 : -1);
      else if (act < 4) s = shift(s, id, (random(9) - 4) * 0.03);
      else if (act === 4 && s.notes.length > 5) s = remove(s, id);
      else if (act < 7) s = add(s, 1 + random(6), (random(1000) / 1000) * s.length).score;
      else s = setTempo(s, 40 + random(160));
      const errors = scoreErrors(s);
      if (errors.length) throw new Error(`step ${i}, action ${act}: ${errors[0]}`);
    }
  });

  it('adds a note to the strum it is beside', () => {
    const at = riff.notes.find((n) => n.string === 5)!.startTime;
    const { score, id } = add(riff, 3, at + 0.03);
    expect(score.notes.find((n) => n.id === id)!.startTime).toBe(at);
    valid(score);
  });

  it('changes the tempo without moving a note, and the title in both languages', () => {
    const s = setTitle(setTempo(riff, riff.bpm * 2), 'Hola');
    expect(s.notes.map((n) => n.startTime)).toEqual(riff.notes.map((n) => n.startTime));
    expect(s.metadata.title).toEqual({ en: 'Hola', es: 'Hola' });
    valid(s);
  });
});
