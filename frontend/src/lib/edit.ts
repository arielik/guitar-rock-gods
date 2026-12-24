/** Corrections to a tab. Every function returns a new score that still follows the shared rules. */
import { beatsPerBar, midiOf, type Note, type Score } from './score';

const ms = (t: number) => Math.round(t * 1000) / 1000;
export const LAST_FRET = 24;
export const SHORTEST = 0.05;

/** Sorted, no string playing two notes at once, and nothing past the end. `keep` wins when two notes collide. */
function tidy(score: Score, notes: Note[], keep?: string): Score {
  const sorted = notes.map((n) => ({ ...n, startTime: ms(Math.max(0, n.startTime)) })).sort((a, b) => a.startTime - b.startTime);
  // Notes a hair apart are one strum.
  for (let i = 1; i < sorted.length; i++) if (sorted[i].startTime - sorted[i - 1].startTime < 0.005) sorted[i].startTime = sorted[i - 1].startTime;
  sorted.sort((a, b) => a.startTime - b.startTime || b.string - a.string);
  const out: Note[] = [];
  const last = new Map<number, Note>();
  for (const n of sorted) {
    const before = last.get(n.string);
    if (before && n.startTime - before.startTime < SHORTEST) {
      if (n.id !== keep) continue;
      out.splice(out.indexOf(before), 1);
    } else if (before) before.duration = ms(Math.min(before.duration, n.startTime - before.startTime));
    n.duration = ms(Math.max(SHORTEST, n.duration));
    if (n.fret === 0) delete n.finger;
    out.push(n);
    last.set(n.string, n);
  }
  const bar = (beatsPerBar(score) * 60) / score.bpm;
  const end = Math.max(0, ...out.map((n) => n.startTime + n.duration));
  const length = score.beatTimes ? Math.max(score.length, end) : Math.max(1, Math.ceil(end / bar - 0.02)) * bar;
  for (const n of out) n.duration = ms(Math.min(n.duration, length - n.startTime));
  // Rounded up, so that a note that ends with the last bar does not stick out.
  return { ...score, notes: out, length: Math.ceil(length * 1000) / 1000 };
}

/** A note the player has corrected is no longer uncertain. */
const sure = (n: Note): Note => {
  const { confidence: _, ...rest } = n;
  return rest;
};

/** The schema refuses fields that are there but empty. */
const defined = (n: Note): Note => Object.fromEntries(Object.entries(n).filter(([, v]) => v !== undefined)) as unknown as Note;

const change = (score: Score, id: string, patch: (n: Note) => Partial<Note> | null): Score => {
  const n = score.notes.find((x) => x.id === id);
  const p = n && patch(n);
  return p ? tidy(score, score.notes.map((x) => (x.id === id ? defined({ ...sure(x), ...p }) : x)), id) : score;
};

/** The same sound on another string. Null when that string cannot play it. */
export function otherString(score: Score, n: Note, step: 1 | -1): { string: number; fret: number } | null {
  const string = n.string + step;
  if (string < 1 || string > 6) return null;
  const fret = midiOf(score, n) - score.tuning.midi[string - 1];
  const taken = score.notes.some((x) => x.id !== n.id && x.string === string && x.startTime === n.startTime);
  return fret < 0 || fret > LAST_FRET || taken ? null : { string, fret };
}

export const moveString = (score: Score, id: string, step: 1 | -1): Score =>
  change(score, id, (n) => {
    const place = otherString(score, n, step);
    // The finger belonged to the old place.
    return place && { ...place, finger: undefined };
  });

export const changeFret = (score: Score, id: string, by: number): Score =>
  change(score, id, (n) => (n.fret + by < 0 || n.fret + by > LAST_FRET ? null : { fret: n.fret + by, finger: undefined }));

export const shift = (score: Score, id: string, seconds: number): Score => change(score, id, (n) => ({ startTime: n.startTime + seconds }));

export const remove = (score: Score, id: string): Score => tidy(score, score.notes.filter((n) => n.id !== id));

export function add(score: Score, string: number, time: number): { score: Score; id: string } {
  const used = new Set(score.notes.map((n) => n.id));
  let i = score.notes.length + 1;
  while (used.has(`n${i}`)) i++;
  const id = `n${i}`;
  // Beside another note it joins that strum; otherwise it falls on the nearest sixteenth.
  const near = score.notes.find((n) => Math.abs(n.startTime - time) < 0.06);
  const grid = 15 / score.bpm;
  const startTime = near ? near.startTime : score.beatTimes ? time : Math.round(time / grid) * grid;
  const next = score.notes.find((n) => n.string === string && n.startTime > startTime + SHORTEST);
  const duration = Math.min(60 / score.bpm, next ? next.startTime - startTime : Infinity);
  return { score: tidy(score, [...score.notes, { id, string, fret: 0, startTime, duration }], id), id };
}

/** Only the grid changes. The notes stay where they were played. */
export const setTempo = (score: Score, bpm: number): Score => {
  const { beatTimes: _, ...rest } = score;
  return tidy({ ...rest, bpm: Math.min(400, Math.max(20, Math.round(bpm * 100) / 100)) }, score.notes);
};

export const setTitle = (score: Score, title: string): Score => ({ ...score, metadata: { ...score.metadata, title: { en: title, es: title } } });
