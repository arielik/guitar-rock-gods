import { describe, expect, test } from 'vitest';
import { pluck } from '../src/audio/string-model';
import { centsOff, midiToHz } from '../src/lib/music';
import { listen, play, playWaiting, ROOM } from './support/take';
import { loadScore } from './support/scores';
import { noise } from './support/render';

describe('one string at a time', () => {
  for (const sr of [44100, 48000]) {
    test(`reads every open string and the 12th fret within 6 cents at ${sr} Hz`, () => {
      for (const midi of [40, 45, 50, 55, 59, 64, 52, 57, 62, 67, 71, 76, 36]) {
        const samples = new Float32Array(sr * 1.6);
        samples.set(pluck({ hz: midiToHz(midi), seconds: 1, sampleRate: sr, gain: 0.3 }), Math.round(sr * 0.5));
        const notes: number[] = [];
        let onset = 0;
        listen(samples, sr, (e) => {
          if (e.type === 'note' && e.hz) notes.push(e.hz);
          if (e.type === 'onset') onset = e.time;
        });
        expect(notes, `midi ${midi}`).toHaveLength(1);
        expect(Math.round(69 + 12 * Math.log2(notes[0] / 440))).toBe(midi);
        expect(Math.abs(centsOff(notes[0])), `midi ${midi}`).toBeLessThan(6);
        expect(Math.abs(onset - 0.5)).toBeLessThan(0.012);
      }
    });
  }

  test('a noisy room, a voice-like hum and the metronome alone produce no notes', () => {
    const sr = 48000;
    const rnd = noise(3);
    const x = new Float32Array(sr * 6);
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = rnd() * 0.003 + 0.002 * Math.sin(2 * Math.PI * 100 * t);
      const c = t % 0.75;
      if (c < 0.03) x[i] += 0.2 * Math.sin(2 * Math.PI * 4000 * c) * Math.sin((Math.PI * c) / 0.03) ** 2;
    }
    const got: string[] = [];
    listen(x, sr, (e) => e.type === 'note' && e.time > 0.3 && got.push(`${e.time.toFixed(2)} ${e.hz}`));
    expect(got).toEqual([]);
  });
});

describe('mistakes on purpose', () => {
  const frets = loadScore('first-frets');

  test('wrong fret', () => {
    const r = play(frets, { ...ROOM, edit: (n, i) => (i === 4 ? { ...n, fret: 4 } : n) });
    expect(r.at(4)).toMatchObject({ verdict: 'wrong', mistake: { kind: 'wrongFret', string: 1, fret: 3, played: 4 } });
    expect(r.summary.right).toBe(12);
  });

  test('open string instead of a fretted note', () => {
    const r = play(frets, { ...ROOM, edit: (n, i) => (i === 2 ? { ...n, fret: 0 } : n) });
    expect(r.at(2).mistake).toEqual({ kind: 'wrongFret', string: 1, fret: 1, played: 0 });
  });

  test('wrong string', () => {
    const r = play(loadScore('open-strings'), { ...ROOM, edit: (n, i) => (i === 5 ? { ...n, string: 4 } : n) });
    expect(r.at(5).mistake).toEqual({ kind: 'wrongString', string: 5, played: 4 });
  });

  test('late by 150 ms, and early by 150 ms', () => {
    const r = play(frets, { ...ROOM, jitter: 0, edit: (n, i) => ({ ...n, shift: i === 3 ? 0.15 : i === 7 ? -0.15 : 0 }) });
    expect(r.at(3).verdict).toBe('late');
    expect(r.at(3).offset!).toBeGreaterThan(0.13);
    expect(r.at(3).offset!).toBeLessThan(0.17);
    expect(r.at(7).verdict).toBe('early');
    expect(r.summary.counts).toMatchObject({ late: 1, early: 1, wrong: 0, missed: 0 });
  });

  test('missing note', () => {
    const r = play(frets, { ...ROOM, edit: (n, i) => (i === 6 ? null : n) });
    expect(r.at(6).verdict).toBe('missed');
    expect(r.summary.counts.missed).toBe(1);
  });

  test('dead string', () => {
    const r = play(frets, { ...ROOM, edit: (n, i) => (i === 5 ? { ...n, techniques: ['deadNote'] } : n) });
    expect(r.at(5)).toMatchObject({ verdict: 'wrong', mistake: { kind: 'dead' } });
  });

  test('extra note', () => {
    const r = play(loadScore('count-and-rest'), { ...ROOM, extra: [{ string: 5, fret: 0, time: 4.72, duration: 0.3 }] });
    expect(r.summary.counts.extra).toBe(1);
    expect(r.summary.right).toBe(14);
  });

  test('rushing the whole run is one remark, not fourteen', () => {
    const r = play(loadScore('count-and-rest'), { ...ROOM, edit: (n) => ({ ...n, shift: -0.06 }) });
    expect(r.summary.tendency).toBe('rushing');
    expect(r.summary.offset!).toBeCloseTo(-0.06, 1);
    expect(r.summary.right).toBe(14);
  });

  test('power chord one fret too high, and only one of its strings', () => {
    const r = play(loadScore('movable-power-chords'), {
      ...ROOM,
      edit: (n) => (n.startTime < 1 ? n : n.startTime < 2 ? { ...n, fret: n.fret + (n.fret ? 1 : 0) } : n),
    });
    expect(r.summary.counts.wrong).toBeLessThanOrEqual(1);
    const s = loadScore('movable-power-chords');
    const third = [...new Set(s.notes.map((n) => n.startTime))][2];
    const up = play(s, { ...ROOM, edit: (n) => (n.startTime === third ? { ...n, fret: n.fret + 1 } : n) });
    expect(up.at(2).mistake).toEqual({ kind: 'chordShift', semitones: 1 });
    const one = play(s, { ...ROOM, edit: (n) => (n.startTime === third && n.string === 5 ? null : n) });
    expect(one.at(2).mistake).toEqual({ kind: 'oneString', string: 6 });
  });

  test('the wrong open chord is named', () => {
    const s = loadScore('em-g-d-c');
    const em = s.notes.filter((n) => n.startTime === 0);
    const g = s.chords!.find((c) => c.name === 'G')!.startTime;
    const take = play(s, { ...ROOM, edit: (n) => (n.startTime === g ? null : n), extra: em.map((n) => ({ string: n.string, fret: n.fret, time: g, duration: n.duration })) });
    const bad = [...take.grader.judgements.values()].find((j) => j.target.time === g)!;
    expect(bad).toMatchObject({ verdict: 'wrong', mistake: { kind: 'wrongChord', name: 'G', heard: 'Em' } });
  });
});

describe('wait mode', () => {
  test('stands still on a wrong note and goes on when it is right', () => {
    const s = loadScore('string-finder');
    const r = playWaiting(s, { ...ROOM, edit: (n, i) => (i === 3 ? { ...n, string: 4 } : n) });
    const wrong = r.log.filter((x) => !x.result.ok);
    expect(wrong[0]).toMatchObject({ target: { index: 3 }, result: { mistake: { kind: 'wrongString', string: 5, played: 4 } } });
  });

  test('a clean take walks through a whole song', () => {
    const r = playWaiting(loadScore('ode-to-joy'), ROOM);
    expect(r.grader.current).toBeNull();
    expect(r.grader.misses).toBe(0);
  });
});
