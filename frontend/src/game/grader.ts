/**
 * Play mode: matches hits to the score in time and grades them.
 * All times are on the audio clock. It never looks at the wall clock, so a slow page cannot make a player late.
 */
import type { ListenEvent, Peak } from '../audio/analyzer';
import { judge, type KnownChord, type Mistake, type PitchResult, type Target } from './judge';

export interface Windows {
  perfect: number;
  good: number;
  /** Outside `good` but inside this, a note counts as early or late and not as missed. */
  accept: number;
}

/** At 100% speed. Slower playing gets wider windows, up to 1.6 times. */
export const DEFAULT_WINDOWS: Windows = { perfect: 0.05, good: 0.12, accept: 0.3 };
export const windowScale = (speed: number) => Math.min(1.6, Math.max(1, 1 / speed));

export type Verdict = 'perfect' | 'good' | 'early' | 'late' | 'wrong' | 'missed';

export interface Judgement {
  key: string;
  pass: number;
  target: Target;
  verdict: Verdict;
  /** Seconds. Positive is late. Null when nothing was played. */
  offset: number | null;
  mistake?: Mistake;
  silentStrings?: number[];
  playedMidi?: number;
}

export interface Extra {
  time: number;
  pass: number;
  bar: number;
}

interface Slot {
  key: string;
  pass: number;
  target: Target;
  real: number;
  window: number;
  onset: { id: number; time: number } | null;
  hz: number | null;
  clarity: number;
  done: Judgement | null;
}

export const isRight = (v: Verdict) => v === 'perfect' || v === 'good';
export const credit = (v: Verdict) => (isRight(v) ? 1 : v === 'early' || v === 'late' ? 0.5 : 0);

export class Grader {
  readonly judgements = new Map<string, Judgement>();
  readonly extras: Extra[] = [];
  private readonly slots: Slot[] = [];
  private readonly tuning: number[];
  private readonly known: KnownChord[];
  private readonly windows: Windows;
  private readonly onJudge: (j: Judgement) => void;
  /** Onsets that matched nothing, kept until we know they were a real note and not a knock on the table. */
  private readonly loose = new Map<number, { time: number; near: Slot | null }>();

  constructor(o: { tuning: number[]; known: KnownChord[]; speed: number; windows?: Windows; onJudge: (j: Judgement) => void }) {
    this.tuning = o.tuning;
    this.known = o.known;
    const w = o.windows ?? DEFAULT_WINDOWS;
    const k = windowScale(o.speed);
    this.windows = { perfect: w.perfect * k, good: w.good * k, accept: w.accept * k };
    this.onJudge = o.onJudge;
  }

  /** Adds one pass over some targets. `realTime` is when each should be heard, on the audio clock. */
  addPass(pass: number, items: { target: Target; realTime: number }[]): void {
    items.forEach(({ target, realTime }, i) => {
      const before = i ? realTime - items[i - 1].realTime : Infinity;
      const after = i + 1 < items.length ? items[i + 1].realTime - realTime : Infinity;
      this.slots.push({
        key: `${pass}:${target.index}`, pass, target, real: realTime,
        window: Math.min(this.windows.accept, 0.55 * Math.min(before, after)),
        onset: null, hz: null, clarity: 0, done: null,
      });
    });
  }

  feed(e: ListenEvent): void {
    if (e.type === 'frame') this.sweep(e.time);
    else if (e.type === 'onset') this.onset(e.id, e.time, e.soft);
    else if (e.type === 'note') this.note(e.id, e.hz, e.clarity);
    else this.peaks(e.id, e.peaks);
  }

  /** Marks what was never played. Call with a late time to close the run. */
  sweep(now: number): void {
    for (const s of this.slots) {
      if (s.real > now) break;
      if (!s.done && !s.onset && now > s.real + s.window + 0.08) this.settle(s, { verdict: 'missed', offset: null });
    }
  }

  finish(): void {
    for (const s of this.slots) {
      if (s.done) continue;
      if (s.onset) this.grade(s, judge(s.target, { hz: s.hz, clarity: s.clarity, peaks: [] }, this.tuning, this.known));
      else this.settle(s, { verdict: 'missed', offset: null });
    }
  }

  private onset(id: number, time: number, soft: boolean): void {
    let best: Slot | null = null;
    let nearest: Slot | null = null;
    for (const s of this.slots) {
      const d = Math.abs(time - s.real);
      if (!nearest || d < Math.abs(time - nearest.real)) nearest = s;
      if (d > s.window || (soft && !s.target.legato)) continue;
      // A closer hit takes over a slot that a stray or wrong one had taken.
      const free = !s.onset && !s.done;
      const steal = s.onset && (!s.done || s.done.verdict === 'wrong') && d < Math.abs(s.onset.time - s.real) * 0.6;
      if ((free || steal) && (!best || d < Math.abs(time - best.real))) best = s;
    }
    if (!best) {
      if (!soft) this.loose.set(id, { time, near: nearest });
      return;
    }
    if (best.onset) this.addExtra(best.onset.time, best);
    best.onset = { id, time };
    best.hz = null;
    best.clarity = 0;
  }

  private note(id: number, hz: number | null, clarity: number): void {
    const loose = this.loose.get(id);
    if (loose) {
      this.loose.delete(id);
      if (hz !== null && loose.near) this.addExtra(loose.time, loose.near);
      return;
    }
    const s = this.slots.find((x) => x.onset?.id === id);
    if (!s) return;
    s.hz = hz;
    s.clarity = clarity;
    if (s.target.notes.length > 1 && !s.target.dead) return;
    // A right note is confirmed at once. A wrong one waits for the partials, which can clear it.
    const r = judge(s.target, { hz, clarity }, this.tuning, this.known);
    if (r.ok) this.grade(s, r);
  }

  private peaks(id: number, peaks: Peak[]): void {
    const s = this.slots.find((x) => x.onset?.id === id);
    if (!s || (s.done && s.done.verdict !== 'wrong')) return;
    this.grade(s, judge(s.target, { hz: s.hz, clarity: s.clarity, peaks }, this.tuning, this.known));
  }

  private grade(s: Slot, r: PitchResult): void {
    const offset = s.onset!.time - s.real;
    const { perfect, good } = this.windows;
    const size = Math.abs(offset);
    const verdict: Verdict = !r.ok ? 'wrong' : size <= perfect ? 'perfect' : size <= good ? 'good' : offset < 0 ? 'early' : 'late';
    this.settle(s, { verdict, offset, mistake: r.mistake, silentStrings: r.silentStrings, playedMidi: r.playedMidi });
  }

  private settle(s: Slot, j: Omit<Judgement, 'key' | 'pass' | 'target'>): void {
    s.done = { key: s.key, pass: s.pass, target: s.target, ...j };
    this.judgements.set(s.key, s.done);
    this.onJudge(s.done);
  }

  private addExtra(time: number, near: Slot): void {
    this.extras.push({ time, pass: near.pass, bar: near.target.bar });
  }
}

/** Wait mode: the music stands still until the right note sounds. Timing is not graded. */
export class WaitGrader {
  index = 0;
  misses = 0;
  readonly triesPerTarget: number[] = [];
  private readonly targets: Target[];
  private readonly tuning: number[];
  private readonly known: KnownChord[];
  private readonly onResult: (target: Target, r: PitchResult) => void;
  private readonly heard = new Map<number, { index: number; hz: number | null; clarity: number; level: number; soft: boolean }>();
  private readonly gate: number;

  constructor(o: { targets: Target[]; tuning: number[]; known: KnownChord[]; gate: number; onResult: (t: Target, r: PitchResult) => void }) {
    this.targets = o.targets;
    this.tuning = o.tuning;
    this.known = o.known;
    this.onResult = o.onResult;
    this.gate = o.gate;
  }

  get current(): Target | null {
    return this.targets[this.index] ?? null;
  }

  feed(e: ListenEvent): void {
    const t = this.current;
    if (!t || e.type === 'frame') return;
    if (e.type === 'onset') {
      if (!e.soft || t.legato) this.heard.set(e.id, { index: this.index, hz: null, clarity: 0, level: 0, soft: e.soft });
      return;
    }
    const h = this.heard.get(e.id);
    // A sound that began while the previous note was still pending belongs to that one.
    if (!h || h.index !== this.index) return;
    if (e.type === 'note') {
      Object.assign(h, { hz: e.hz, clarity: e.clarity, level: e.level });
      if (t.notes.length > 1) return;
      const r = judge(t, h, this.tuning, this.known);
      if (r.ok) this.accept(e.id, t, r);
      return;
    }
    const r = judge(t, { ...h, peaks: e.peaks }, this.tuning, this.known);
    if (r.ok) this.accept(e.id, t, r);
    else {
      this.heard.delete(e.id);
      // A faint knock without pitch is the room, not a dead note.
      if (r.mistake?.kind === 'dead' && h.level < this.gate * 4) return;
      this.misses++;
      this.triesPerTarget[this.index] = (this.triesPerTarget[this.index] ?? 0) + 1;
      this.onResult(t, r);
    }
  }

  /** Lets a stuck player move on. */
  skip(): void {
    const t = this.current;
    if (!t) return;
    this.triesPerTarget[this.index] = Math.max(3, this.triesPerTarget[this.index] ?? 0);
    this.index++;
  }

  private accept(id: number, t: Target, r: PitchResult): void {
    this.heard.delete(id);
    this.index++;
    this.onResult(t, r);
  }
}
