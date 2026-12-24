import Ajv from 'ajv/dist/2020.js';
import schema from '@shared/score.schema.json';

export type Localized = { en: string; es: string };
export type Technique =
  | 'palmMute' | 'deadNote' | 'hammerOn' | 'pullOff' | 'slide'
  | 'bend' | 'vibrato' | 'letRing' | 'accent' | 'harmonic';

export interface Note {
  id: string;
  string: number;
  fret: number;
  startTime: number;
  duration: number;
  finger?: number;
  pickDirection?: 'down' | 'up';
  techniques?: Technique[];
  bendSemitones?: number;
  confidence?: number;
}

export interface Score {
  schemaVersion: string;
  id: string;
  metadata: {
    title: Localized;
    description?: Localized;
    artist?: string;
    difficulty?: number;
    source: 'exercise' | 'transcription' | 'user';
    license?: string;
  };
  youtube?: { videoId: string; offset: number };
  bpm: number;
  timeSignature: [number, number];
  beatTimes?: number[];
  tuning: { name: string; midi: number[] };
  length: number;
  sections?: { id: string; name: Localized; startTime: number; endTime: number }[];
  chords?: { name: string; startTime: number; duration: number }[];
  notes: Note[];
  extensions?: Record<string, unknown>;
}

export const midiOf = (score: Pick<Score, 'tuning'>, n: Pick<Note, 'string' | 'fret'>) =>
  score.tuning.midi[n.string - 1] + n.fret;
export const has = (n: Pick<Note, 'techniques'>, t: Technique) => n.techniques?.includes(t) ?? false;

/** Quarter notes in one bar. */
export const beatsPerBar = (s: Pick<Score, 'timeSignature'>) => (s.timeSignature[0] * 4) / s.timeSignature[1];

/** Score time, in seconds at 100% speed, of a quarter-note beat. Follows beatTimes when the tempo drifts. */
export function beatToTime(s: Score, beat: number): number {
  const b = s.beatTimes;
  if (!b || b.length < 2) return (beat * 60) / s.bpm;
  const i = Math.max(0, Math.min(b.length - 2, Math.floor(beat)));
  return b[i] + (beat - i) * (b[i + 1] - b[i]);
}

export function timeToBeat(s: Score, time: number): number {
  const b = s.beatTimes;
  if (!b || b.length < 2) return (time * s.bpm) / 60;
  let i = 0;
  while (i < b.length - 2 && time >= b[i + 1]) i++;
  return i + (time - b[i]) / (b[i + 1] - b[i]);
}

export const barOf = (s: Score, time: number) => Math.floor(timeToBeat(s, time + 0.002) / beatsPerBar(s));
export const barStart = (s: Score, bar: number) => Math.max(0, beatToTime(s, bar * beatsPerBar(s)));
export const barCount = (s: Score) => Math.max(1, Math.ceil(timeToBeat(s, s.length) / beatsPerBar(s) - 0.01));

export class ScoreError extends Error {
  readonly kind: 'json' | 'version' | 'invalid';
  readonly details: string[];
  constructor(kind: 'json' | 'version' | 'invalid', details: string[] = []) {
    super(`${kind}: ${details.join('; ')}`);
    this.kind = kind;
    this.details = details;
  }
}

const check = new Ajv({ allErrors: true, strict: false }).compile(schema);
const EPS = 0.001;

/** Same rules as shared/scripts/validate.mjs. A test keeps the two in agreement. */
export function scoreErrors(value: unknown): string[] {
  if (!check(value)) return (check.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`);
  const score = value as unknown as Score;
  const errors: string[] = [];
  const ids = new Set<string>();
  const last: Record<number, Note> = {};
  let prev: Note | null = null;
  for (const n of score.notes) {
    if (ids.has(n.id)) errors.push(`${n.id}: duplicate id`);
    ids.add(n.id);
    if (prev && n.startTime < prev.startTime) errors.push(`${n.id}: notes must be sorted by startTime`);
    if (prev && n.startTime === prev.startTime && n.string > prev.string) errors.push(`${n.id}: inside a chord, order from string 6 to string 1`);
    if (prev && n.startTime !== prev.startTime && n.startTime - prev.startTime < 0.005) errors.push(`${n.id}: chord notes must share exactly the same startTime`);
    const p = last[n.string];
    if (p && p.startTime + p.duration > n.startTime + EPS) errors.push(`${n.id}: overlaps ${p.id} on string ${n.string}`);
    if (n.fret === 0 && n.finger) errors.push(`${n.id}: an open string has no finger`);
    if ((has(n, 'hammerOn') || has(n, 'pullOff') || has(n, 'slide')) && !p) errors.push(`${n.id}: needs an earlier note on the same string`);
    if (!!n.bendSemitones !== has(n, 'bend')) errors.push(`${n.id}: bend and bendSemitones go together`);
    if (n.startTime + n.duration > score.length + EPS) errors.push(`${n.id}: rings past the end`);
    last[n.string] = n;
    prev = n;
  }
  for (const s of score.sections ?? []) if (s.endTime <= s.startTime || s.endTime > score.length + EPS) errors.push(`section ${s.id}: bad range`);
  if (score.beatTimes?.some((x, i, b) => i > 0 && x <= b[i - 1])) errors.push('beatTimes must increase');
  return errors;
}

/** Reads a file that may come from anywhere. Throws ScoreError. */
export function parseScore(text: string): Score {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ScoreError('json');
  }
  const version = (value as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version === 'string' && !version.startsWith('1.')) throw new ScoreError('version', [version]);
  const errors = scoreErrors(value);
  if (errors.length) throw new ScoreError('invalid', errors);
  return value as Score;
}
