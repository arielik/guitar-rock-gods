/** Compares what was heard with what the score asks for. No clock here: only pitch. */
import type { Peak } from '../audio/analyzer';
import { hzToMidi, midiToHz } from '../lib/music';
import { has, midiOf, type Note, type Score } from '../lib/score';

export interface Target {
  index: number;
  /** Score time, in seconds at 100% speed. */
  time: number;
  bar: number;
  notes: Note[];
  midis: number[];
  chordName: string | null;
  muted: boolean;
  dead: boolean;
  legato: boolean;
  /** Score time to the neighbouring targets. */
  gapBefore: number;
  gapAfter: number;
}

export type Mistake =
  | { kind: 'wrongFret'; string: number; fret: number; played: number }
  | { kind: 'wrongString'; string: number; played: number }
  | { kind: 'wrongNote'; midi: number; played: number }
  | { kind: 'chordShift'; semitones: number }
  | { kind: 'wrongChord'; name: string | null; heard: string | null }
  | { kind: 'oneString'; string: number }
  | { kind: 'dead' };

export interface Heard {
  hz: number | null;
  clarity: number;
  /** Missing until about 200 ms after the hit. */
  peaks?: Peak[];
}

export interface PitchResult {
  ok: boolean;
  mistake?: Mistake;
  /** Strings of a chord that should ring and probably did not. */
  silentStrings?: number[];
  playedMidi?: number;
}

export const CENTS_TOLERANCE = 50;

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

function peakAt(peaks: Peak[], hz: number, tolerance = 40): number {
  let m = 0;
  for (const p of peaks) if (Math.abs(cents(p.hz, hz)) < tolerance) m = Math.max(m, p.mag);
  return m;
}

/** The detector heard an octave (or a twelfth) away. Are the partials that only the right note has really there? */
function octaveSlip(peaks: Peak[], expected: number, heardMidi: number): boolean {
  const top = peaks[0]?.mag ?? 0;
  if (!top) return false;
  const f = midiToHz(expected);
  const diff = Math.round(heardMidi - expected);
  if (diff === 12 || diff === 19 || diff === 24) {
    const own = diff === 19 ? [1, 2, 4, 5] : [1, 3, 5, 7];
    return own.filter((h) => peakAt(peaks, f * h) > top * 0.06).length >= 2;
  }
  if (diff === -12 || diff === -19 || diff === -24) {
    const low = f / (diff === -12 ? 2 : diff === -19 ? 3 : 4);
    const foreign = diff === -19 ? [1, 2, 4, 5] : [1, 3, 5];
    return peakAt(peaks, f) > top * 0.1 && foreign.every((h) => peakAt(peaks, low * h) < top * 0.05);
  }
  return false;
}

/** Share of the sound that these notes explain, 0 to 1. */
export function explained(peaks: Peak[], midis: number[], shift = 0): number {
  let total = 0;
  let hit = 0;
  for (const p of peaks) {
    if (p.hz > 1300) continue;
    const w = Math.sqrt(p.mag);
    total += w;
    let near = 100;
    for (const m of midis) {
      const f = midiToHz(m + shift);
      const h = Math.round(p.hz / f);
      if (h >= 1 && h <= 7) near = Math.min(near, Math.abs(cents(p.hz, h * f)));
    }
    hit += w * Math.max(0, Math.min(1, (55 - near) / 25));
  }
  return total ? hit / total : 0;
}

/** Of the expected notes, the share whose own low partials are present. */
function presence(peaks: Peak[], midis: number[], shift = 0): number {
  const top = peaks[0]?.mag ?? 0;
  if (!top) return 0;
  const found = midis.filter((m) => {
    const f = midiToHz(m + shift);
    return [1, 2, 3].filter((h) => peakAt(peaks, f * h) > top * 0.035).length >= 2;
  });
  return found.length / midis.length;
}

export const chordFit = (peaks: Peak[], midis: number[], shift = 0) =>
  explained(peaks, midis, shift) * (0.5 + 0.5 * presence(peaks, midis, shift));

/**
 * Strings that should ring and left no trace. Only partials that no other note of the chord shares can tell,
 * so for many strings the honest answer is "unknown" and they are left out.
 */
function silentStrings(target: Target, peaks: Peak[]): number[] {
  return target.notes.filter((_, i) => traceless(target, i, peaks, 3)).map((n) => n.string);
}

function traceless(target: Target, i: number, peaks: Peak[], needed: number): boolean {
  const top = peaks[0]?.mag ?? 0;
  const f = midiToHz(target.midis[i]);
  const own = [1, 2, 3, 4, 5].filter((h) => f * h > 100 && f * h < 1300 && target.midis.every((o, j) => {
    if (j === i) return true;
    const ratio = (f * h) / midiToHz(o);
    const near = Math.max(1, Math.round(ratio));
    return near > 9 || Math.abs(cents(ratio, near)) > 70;
  }));
  return own.length >= needed && own.every((h) => peakAt(peaks, f * h, 60) < top * 0.013);
}

export interface KnownChord {
  name: string;
  midis: number[];
}

function judgeChord(target: Target, heard: Heard, known: KnownChord[]): PitchResult {
  const peaks = heard.peaks ?? [];
  if (peaks.length < 3) return { ok: false, mistake: { kind: 'dead' } };
  const fit = chordFit(peaks, target.midis);
  let best = { shift: 0, fit };
  // Only shapes with no open string can slide along the neck.
  const range = target.notes.every((n) => n.fret > 0) ? 7 : 3;
  for (let s = -range; s <= range; s++) {
    if (!s) continue;
    const f = chordFit(peaks, target.midis, s);
    if (f > best.fit) best = { shift: s, fit: f };
  }
  let other: KnownChord | null = null;
  let otherFit = 0;
  for (const k of known) {
    // A six-string chord contains most two-string ones, so only like is compared with like.
    if (k.name === target.chordName || target.notes.length < 3 || k.midis.length < 3) continue;
    const f = chordFit(peaks, k.midis);
    if (f > otherFit) {
      otherFit = f;
      other = k;
    }
  }
  // Two-string chords: hitting only one of the strings is the usual slip.
  if (target.notes.length === 2 && heard.hz && heard.clarity > 0.78) {
    const played = hzToMidi(heard.hz);
    const lone = target.midis.findIndex((m) => Math.abs(played - m) < 0.5);
    if (lone >= 0 && (fit < 0.45 || traceless(target, 1 - lone, peaks, 2))) {
      return { ok: false, mistake: { kind: 'oneString', string: target.notes[lone].string } };
    }
  }
  if (fit >= 0.5 && fit >= best.fit - 0.04 && fit >= otherFit - 0.05) {
    const silent = target.notes.length > 2 ? silentStrings(target, peaks) : [];
    return { ok: true, silentStrings: silent.length ? silent : undefined };
  }
  if (other && otherFit > 0.55 && otherFit > best.fit) return { ok: false, mistake: { kind: 'wrongChord', name: target.chordName, heard: other.name } };
  if (best.shift && best.fit > 0.6) return { ok: false, mistake: { kind: 'chordShift', semitones: best.shift } };
  return { ok: false, mistake: { kind: 'wrongChord', name: target.chordName, heard: null } };
}

function explainSingle(note: Note, tuning: number[], played: number): Mistake {
  const expected = tuning[note.string - 1] + note.fret;
  const fret = played - tuning[note.string - 1];
  const sameFret = tuning.findIndex((open, i) => i !== note.string - 1 && open + note.fret === played);
  const near = Math.abs(fret - note.fret) <= 4 && fret >= 0;
  const isOpenString = note.fret === 0;
  if (sameFret >= 0 && (isOpenString || !near)) return { kind: 'wrongString', string: note.string, played: sameFret + 1 };
  if (near) return { kind: 'wrongFret', string: note.string, fret: note.fret, played: fret };
  // An open neighbour: the pick hit the wrong string.
  const open = tuning.findIndex((o, i) => Math.abs(i - (note.string - 1)) <= 2 && i !== note.string - 1 && o === played);
  if (open >= 0) return { kind: 'wrongString', string: note.string, played: open + 1 };
  return { kind: 'wrongNote', midi: expected, played };
}

export function judge(target: Target, heard: Heard, tuning: number[], known: KnownChord[] = []): PitchResult {
  if (target.dead) return { ok: true };
  if (target.notes.length > 1) {
    if (target.muted && (heard.peaks?.length ?? 0) < 3) return { ok: true };
    return judgeChord(target, heard, known);
  }
  const expected = target.midis[0];
  if (heard.hz === null) {
    // A palm-muted note may be too short to read. Then only the hit counts.
    return target.muted ? { ok: true } : { ok: false, mistake: { kind: 'dead' } };
  }
  const m = hzToMidi(heard.hz);
  const bend = target.notes[0].bendSemitones ?? 0;
  const off = m - expected;
  const tolerance = CENTS_TOLERANCE / 100;
  if (off > -tolerance && off < bend + tolerance) return { ok: true, playedMidi: m };
  if (heard.peaks && octaveSlip(heard.peaks, expected, m)) return { ok: true, playedMidi: expected };
  if (target.muted && heard.clarity < 0.85) return { ok: true };
  return { ok: false, playedMidi: m, mistake: explainSingle(target.notes[0], tuning, Math.round(m)) };
}

export function buildTargets(score: Score): Target[] {
  const groups: Note[][] = [];
  for (const n of score.notes) {
    const g = groups.at(-1);
    if (g && g[0].startTime === n.startTime) g.push(n);
    else groups.push([n]);
  }
  const barSeconds = (60 / score.bpm) * ((score.timeSignature[0] * 4) / score.timeSignature[1]);
  return groups.map((notes, index) => {
    const time = notes[0].startTime;
    const midis = notes.map((n) => midiOf(score, n));
    const name = score.chords?.find((c) => c.startTime <= time + 0.002 && time < c.startTime + c.duration - 0.002)?.name;
    return {
      index, time, notes, midis,
      bar: Math.floor((time + 0.002) / barSeconds),
      chordName: notes.length > 1 ? (name ?? null) : null,
      muted: notes.every((n) => has(n, 'palmMute')),
      dead: notes.every((n) => has(n, 'deadNote')),
      legato: notes.every((n) => has(n, 'hammerOn') || has(n, 'pullOff') || has(n, 'slide')),
      gapBefore: index ? time - groups[index - 1][0].startTime : Infinity,
      gapAfter: index + 1 < groups.length ? groups[index + 1][0].startTime - time : Infinity,
    };
  });
}

export function knownChords(targets: Target[]): KnownChord[] {
  const map = new Map<string, number[]>();
  for (const t of targets) if (t.chordName && t.notes.length > 1 && !map.has(t.chordName)) map.set(t.chordName, t.midis);
  return [...map].map(([name, midis]) => ({ name, midis }));
}
