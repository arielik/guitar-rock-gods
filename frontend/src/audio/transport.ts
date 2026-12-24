/**
 * Plays a score on the audio clock: notes, metronome, count-in, speed and loops.
 * Sound is scheduled a little ahead; pictures ask `position()` where the music is.
 */
import type { Synth } from './engine';
import { beatToTime, beatsPerBar, has, midiOf, timeToBeat, type Note, type Score } from '../lib/score';

export interface TransportOptions {
  speed: number;
  from: number;
  to: number;
  loop: boolean;
  /** Quarter notes counted before the first pass. */
  countIn: number;
  /** Quarter notes counted before every other pass of a loop. */
  loopCountIn: number;
  metronome: boolean;
  /** 0 mutes the guitar. */
  guitar: number;
}

export interface Pass {
  index: number;
  /** Audio time at which `from` sounds. */
  start: number;
  from: number;
  to: number;
  /** Score seconds of count-in before `from`. */
  lead: number;
}

export interface Position {
  /** Score time. Before `from` during the count-in. */
  time: number;
  pass: number;
  /** Beats left before the music starts, or 0. */
  countdown: number;
}

const AHEAD = 0.25;

export class Transport {
  private readonly synth: Synth;
  private readonly score: Score;
  private readonly o: TransportOptions;
  private readonly passes: Pass[] = [];
  private cursor: { pass: Pass; note: number; click: number } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly previous = new Map<string, Note>();
  onPass: ((p: Pass) => void) | null = null;
  onEnd: (() => void) | null = null;

  constructor(synth: Synth, score: Score, options: Partial<TransportOptions> = {}) {
    this.synth = synth;
    this.score = score;
    this.o = { speed: 1, from: 0, to: score.length, loop: false, countIn: beatsPerBar(score), loopCountIn: 0, metronome: true, guitar: 1, ...options };
    const last: Record<number, Note> = {};
    for (const n of score.notes) {
      if (last[n.string]) this.previous.set(n.id, last[n.string]);
      last[n.string] = n;
    }
  }

  get playing(): boolean {
    return this.timer !== null;
  }

  get speed(): number {
    return this.o.speed;
  }

  setMetronome(on: boolean): void {
    this.o.metronome = on;
  }

  start(): void {
    this.addPass(this.synth.ctx.currentTime + 0.12, this.o.countIn);
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.synth.silence();
  }

  private beatSeconds(at: number): number {
    const b = timeToBeat(this.score, at);
    return beatToTime(this.score, b + 1) - beatToTime(this.score, b);
  }

  private addPass(begin: number, countIn: number): void {
    const { from, to, speed } = this.o;
    const lead = countIn * this.beatSeconds(from);
    const pass: Pass = { index: this.passes.length, start: begin + lead / speed, from, to, lead };
    this.passes.push(pass);
    this.cursor = { pass, note: this.score.notes.findIndex((n) => n.startTime >= from - 0.001), click: -countIn };
    if (this.cursor.note < 0) this.cursor.note = this.score.notes.length;
    this.onPass?.(pass);
  }

  private schedule(): void {
    const c = this.cursor;
    if (!c) return;
    const { score, synth, o } = this;
    const now = synth.ctx.currentTime;
    const horizon = now + AHEAD;
    const { pass } = c;
    const at = (t: number) => pass.start + (t - pass.from) / o.speed;

    const firstBeat = timeToBeat(score, pass.from);
    const beatLength = this.beatSeconds(pass.from);
    for (;;) {
      const t = c.click < 0 ? pass.from + c.click * beatLength : beatToTime(score, Math.ceil(firstBeat - 0.001) + c.click);
      if (c.click >= 0 && t >= pass.to - 0.001) break;
      const when = at(t);
      if (when > horizon) break;
      const inBar = c.click < 0 ? c.click + beatsPerBar(score) : Math.ceil(firstBeat - 0.001) + c.click;
      if ((c.click < 0 || o.metronome) && when >= now - 0.02) synth.click(Math.max(now, when), Math.abs(inBar % beatsPerBar(score)) < 0.01);
      c.click++;
    }
    while (c.note < score.notes.length) {
      const n = score.notes[c.note];
      if (n.startTime >= pass.to - 0.001) break;
      const when = at(n.startTime);
      if (when > horizon) break;
      if (o.guitar > 0 && when >= now - 0.05) {
        const strum = has(n, 'letRing') ? (n.pickDirection === 'up' ? n.string - 1 : 6 - n.string) * 0.007 : 0;
        const prev = this.previous.get(n.id);
        const length = Math.min(n.duration, pass.to - n.startTime) / o.speed;
        synth.play(n, midiOf(score, n), Math.max(now, when) + strum, Math.max(0.05, length), prev ? prev.fret - n.fret : undefined, o.guitar);
      }
      c.note++;
    }
    const end = at(pass.to);
    if (o.loop && end < horizon) this.addPass(end, o.loopCountIn);
    else if (!o.loop && now > end + 0.5) {
      this.stop();
      this.onEnd?.();
    }
  }

  /** Where the music is at an audio time. */
  position(time: number): Position {
    let p = this.passes[0];
    for (const q of this.passes) if (time >= q.start - q.lead / this.o.speed) p = q;
    if (!p) return { time: this.o.from, pass: 0, countdown: 0 };
    const t = p.from + (time - p.start) * this.o.speed;
    const countdown = t < p.from ? Math.max(1, Math.ceil((p.from - t) / this.beatSeconds(p.from) - 0.001)) : 0;
    return { time: Math.min(p.to, t), pass: p.index, countdown };
  }
}
