/**
 * One sitting with an exercise. Owns the transport and the grader, and keeps the picture's state in plain fields:
 * the stage reads them on every frame, and React is told only when something it shows has changed.
 */
import type { ListenEvent } from '../audio/analyzer';
import { audioContext, outputDelay, synth } from '../audio/engine';
import { mic } from '../audio/mic';
import { Transport } from '../audio/transport';
import { hzToMidi } from '../lib/music';
import { beatsPerBar, has, midiOf, type Score } from '../lib/score';
import { settings } from '../lib/store';
import { camera, fingersOn, type Finger } from '../vision/camera';
import type { Mat3, Point } from '../vision/geometry';
import { heatFor } from './heat';
import { Grader, isRight, WaitGrader, type Judgement, type Verdict } from './grader';
import { buildTargets, knownChords, type Mistake, type Target } from './judge';
import { summarize, type Summary } from './summary';

export type Mode = 'demo' | 'wait' | 'play' | 'free';
export type NoteState = 'right' | 'nearly' | 'wrong' | 'missed';

export interface Feedback {
  id: number;
  good: boolean;
  target: Target | null;
  verdict: Verdict | 'right';
  mistake?: Mistake;
  silentStrings?: number[];
  offset: number | null;
  /** What the camera saw when the note sounded. */
  fingers: Finger[] | null;
}

export interface Played {
  /** Audio clock. */
  time: number;
  midi: number;
  hz: number | null;
  string: number;
  fret: number;
  ok: boolean;
}

export interface RunOptions {
  mode: Mode;
  speed: number;
  range: { from: number; to: number } | null;
}

export interface ReplayFrame {
  /** Seconds since the recording began. */
  t: number;
  neck: Mat3 | null;
  points: Point[] | null;
  played: { string: number; fret: number; midi: number; ok: boolean } | null;
  heat: number;
}

export interface Replay {
  url: string;
  frames: ReplayFrame[];
}

/** Without a timing calibration: a typical laptop hears itself this much later. */
const TYPICAL_INPUT_DELAY = 0.03;
const PITCH_SECONDS = 4;

export class Session {
  readonly score: Score | null;
  readonly targets: Target[];
  private readonly listeners = new Set<() => void>();
  private transport: Transport | null = null;
  private grader: Grader | null = null;
  private waiting: WaitGrader | null = null;
  private unlisten: (() => void) | null = null;
  private feedbackId = 0;
  private lastFeedbackAt = 0;
  private deafUntil = 0;
  private recorder: MediaRecorder | null = null;
  private recordStart = 0;
  private frames: ReplayFrame[] = [];
  private restarts = 0;
  /** Notes and chords in one pass, which set how fast the flames grow. */
  private notes = Infinity;

  // Read by React.
  version = 0;
  running = false;
  options: RunOptions = { mode: 'demo', speed: 1, range: null };
  feedback: Feedback | null = null;
  streak = 0;
  bestStreak = 0;
  summary: Summary | null = null;
  passSummary: { pass: number; accuracy: number } | null = null;
  finished = false;
  replay: Replay | null = null;
  tries = 0;

  // Read by the stage on every frame.
  readonly states = new Map<number, NoteState>();
  readonly pitch: { time: number; hz: number | null; level: number }[] = [];
  readonly tape: Played[] = [];
  played: Played | null = null;
  heat = 0;
  private shown = 0;
  private lastDraw = 0;
  countdown = 0;
  currentPass = 0;

  constructor(score: Score | null) {
    this.score = score;
    this.targets = score ? buildTargets(score) : [];
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  snapshot = (): number => this.version;

  private changed(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  get tuning(): number[] {
    return this.score?.tuning.midi ?? [64, 59, 55, 50, 45, 40];
  }

  /** The note or chord to play now, or the last one that began. */
  get focus(): Target | null {
    if (this.options.mode === 'wait' && this.waiting) return this.waiting.current ?? this.targets.at(-1) ?? null;
    let t: Target | null = null;
    for (const x of this.targets) {
      if (x.time > this.shown + 0.02) break;
      t = x;
    }
    return t ?? this.targets.find((x) => x.time >= this.rangeStart) ?? null;
  }

  private get rangeStart(): number {
    return this.options.range?.from ?? 0;
  }

  /** Listens without a score running: for the pitch line and free play. */
  listen(): void {
    this.unlisten ??= mic.subscribe((e) => this.hear(e));
  }

  start(options: RunOptions): void {
    this.stop();
    this.options = options;
    const { score } = this;
    this.states.clear();
    this.feedback = this.summary = this.passSummary = null;
    this.streak = this.bestStreak = this.tries = 0;
    this.finished = false;
    this.restarts++;
    this.notes = Infinity;
    if (this.replay) URL.revokeObjectURL(this.replay.url);
    this.replay = null;
    this.running = true;
    if (options.mode !== 'demo') this.listen();
    if (options.mode === 'free' || !score) {
      this.changed();
      return;
    }
    const range = options.range ?? { from: 0, to: score.length };
    this.notes = this.targets.filter((t) => t.time >= range.from - 0.001 && t.time < range.to - 0.001).length;
    this.shown = range.from;
    synth().tone = toneFor(score);

    if (options.mode === 'wait') {
      const some = this.targets.filter((t) => t.time >= range.from - 0.001 && t.time < range.to - 0.001);
      this.waiting = new WaitGrader({
        targets: some, tuning: score.tuning.midi, known: knownChords(this.targets), gate: settings.get().gate,
        onResult: (t, r) => {
          const first = !(this.waiting?.triesPerTarget[some.indexOf(t)] ?? 0);
          if (r.ok) {
            this.states.set(t.index, first ? 'right' : 'nearly');
            if (first) this.bump();
            this.note(t, r.playedMidi ?? t.midis[0], true);
            this.say({ good: true, target: t, verdict: 'right', silentStrings: r.silentStrings, offset: null }, !!r.silentStrings);
            if (!this.waiting?.current) this.end();
          } else {
            this.tries++;
            this.break();
            if (r.playedMidi) this.note(t, r.playedMidi, false);
            this.say({ good: false, target: t, verdict: 'wrong', mistake: r.mistake, offset: null }, true);
          }
          this.changed();
        },
      });
      this.changed();
      return;
    }

    const s = settings.get();
    const play = options.mode === 'play';
    const bar = beatsPerBar(score);
    this.transport = new Transport(synth(), score, {
      speed: options.speed, from: range.from, to: range.to, loop: !!options.range, countIn: bar, loopCountIn: play ? bar : 0,
      metronome: s.metronome, guitar: play ? (s.guide ? 0.5 : 0) : 1,
    });
    if (play) {
      this.grader = new Grader({ tuning: score.tuning.midi, known: knownChords(this.targets), speed: options.speed, onJudge: (j) => this.judged(j) });
      this.record();
    }
    this.transport.onPass = (p) => {
      if (!this.grader) return;
      const delay = this.delay();
      this.grader.addPass(p.index, this.targets.filter((t) => t.time >= p.from - 0.001 && t.time < p.to - 0.001)
        .map((target) => ({ target, realTime: p.start + (target.time - p.from) / options.speed + delay })));
    };
    this.transport.onEnd = () => this.end();
    this.transport.start();
    this.changed();
  }

  /** Seconds between a click leaving the program and the answer to it being heard. */
  private delay(): number {
    return settings.get().latency ?? outputDelay(audioContext()) + TYPICAL_INPUT_DELAY;
  }

  private end(): void {
    const { mode } = this.options;
    const finish = () => {
      if (mode === 'play' && this.grader) {
        this.grader.finish();
        this.summary = summarize(this.grader.judgements.values(), this.grader.extras);
      } else if (mode === 'wait' && this.waiting) {
        const n = this.states.size;
        const first = [...this.states.values()].filter((x) => x === 'right').length;
        this.summary = { ...summarize([]), total: n, right: first, accuracy: n ? first / n : 0, bestStreak: this.bestStreak };
      }
      this.finished = true;
      this.halt();
      this.changed();
    };
    // The last note is still being analysed.
    const run = this.restarts;
    if (mode === 'play') setTimeout(() => run === this.restarts && this.running && finish(), 350);
    else finish();
  }

  /** Stops early. A loop that has completed at least one pass still gets its summary. */
  stop(): void {
    if (this.running && this.options.mode === 'play' && this.grader && this.options.range && this.currentPass > 0) {
      const done = [...this.grader.judgements.values()].filter((j) => j.pass < this.currentPass);
      this.summary = summarize(done, this.grader.extras.filter((x) => x.pass < this.currentPass));
      this.finished = true;
    }
    if (this.running) this.halt();
    this.changed();
  }

  dispose(): void {
    this.restarts++;
    this.halt();
    this.unlisten?.();
    this.unlisten = null;
    if (this.replay) URL.revokeObjectURL(this.replay.url);
  }

  private halt(): void {
    this.running = false;
    this.transport?.stop();
    this.transport = null;
    this.grader = null;
    this.waiting = null;
    this.countdown = 0;
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.recorder = null;
  }

  skip(): void {
    const t = this.waiting?.current;
    if (!t) return;
    this.waiting!.skip();
    this.states.set(t.index, 'missed');
    this.break();
    if (!this.waiting!.current) this.end();
    this.changed();
  }

  /** Plays the note to look for. Listening pauses meanwhile, or the speakers would answer for the player. */
  playFocus(): void {
    const t = this.focus;
    if (!t || !this.score) return;
    const now = audioContext().currentTime + 0.02;
    const seconds = Math.min(1.4, Math.max(0.5, t.notes[0].duration));
    for (const n of t.notes) synth().play(n, midiOf(this.score, n), now + (6 - n.string) * 0.008, seconds);
    this.deafUntil = now + seconds + this.delay() + 0.35;
  }

  get deaf(): boolean {
    return audioContext().currentTime < this.deafUntil;
  }

  private hear(e: ListenEvent): void {
    if (e.type === 'frame') {
      this.pitch.push({ time: e.time, hz: e.hz, level: e.level });
      while (this.pitch.length && this.pitch[0].time < e.time - PITCH_SECONDS) this.pitch.shift();
    }
    if (e.time < this.deafUntil) return;
    this.grader?.feed(e);
    this.waiting?.feed(e);
    if (this.options.mode === 'free' && this.running && e.type === 'note' && e.hz) {
      const midi = hzToMidi(e.hz);
      this.locate(e.time, midi, e.hz);
      this.bump();
      this.changed();
    }
  }

  private judged(j: Judgement): void {
    const { index } = j.target;
    this.states.set(index, isRight(j.verdict) ? 'right' : j.verdict === 'early' || j.verdict === 'late' ? 'nearly' : j.verdict === 'missed' ? 'missed' : 'wrong');
    if (isRight(j.verdict)) this.bump();
    else if (j.verdict === 'wrong' || j.verdict === 'missed') this.break();
    if (j.verdict !== 'missed') this.note(j.target, j.playedMidi ?? j.target.midis[0], j.verdict !== 'wrong');
    this.say({ good: isRight(j.verdict), target: j.target, verdict: j.verdict, mistake: j.mistake, silentStrings: j.silentStrings, offset: j.offset }, !isRight(j.verdict));
    this.changed();
  }

  /** One correction at a time: a new one waits until the last has been on screen for a moment. */
  private say(f: Omit<Feedback, 'id' | 'fingers'>, important: boolean): void {
    const now = performance.now();
    if (this.options.mode === 'play' && this.feedback && !this.feedback.good && now - this.lastFeedbackAt < 1100) return;
    if (!important && this.feedback && !this.feedback.good && now - this.lastFeedbackAt < 700) return;
    this.lastFeedbackAt = now;
    this.feedback = { ...f, id: ++this.feedbackId, fingers: f.good ? null : (fingersOn(camera.latest)?.fingers ?? null) };
  }

  private bump(): void {
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
  }

  private break(): void {
    this.streak = 0;
  }

  /** The note on the string where the score has it; a wrong one is shown where it most likely was. */
  private note(t: Target, midi: number, ok: boolean): void {
    const n = t.notes[0];
    const fret = Math.round(midi) - this.tuning[n.string - 1];
    if (ok || (fret >= 0 && fret <= 24)) this.played = { time: audioContext().currentTime, midi, hz: null, string: n.string, fret: ok ? n.fret : fret, ok };
    else this.locate(audioContext().currentTime, midi, null, ok);
  }

  private locate(time: number, midi: number, hz: number | null, ok = true): void {
    const seen = fingersOn(camera.latest)?.fingers;
    const near = seen ? seen.reduce((a, f) => a + f.fret, 0) / seen.length : (this.played?.fret || 2);
    let best = { string: 6, fret: 0, cost: Infinity };
    this.tuning.forEach((open, i) => {
      const fret = Math.round(midi) - open;
      if (fret < 0 || fret > 24) return;
      const cost = fret === 0 ? 1.5 : Math.abs(fret - near) + fret * 0.05;
      if (cost < best.cost) best = { string: i + 1, fret, cost };
    });
    if (best.cost === Infinity) return;
    this.played = { time, midi, hz, string: best.string, fret: best.fret, ok };
    this.tape.push(this.played);
    if (this.tape.length > 60) this.tape.shift();
  }

  private record(): void {
    const stream = camera.video?.srcObject as MediaStream | null;
    if (!camera.on || !stream || typeof MediaRecorder === 'undefined') return;
    try {
      const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 4_000_000 });
      const chunks: Blob[] = [];
      const run = this.restarts;
      this.frames = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        if (run !== this.restarts || !chunks.length || !this.finished) return;
        this.replay = { url: URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType })), frames: this.frames };
        this.changed();
      };
      recorder.start(1000);
      this.recordStart = performance.now();
      this.recorder = recorder;
    } catch {
      // No replay on this browser. The run goes on.
    }
  }

  /** Called once per drawn frame. Returns the score time to draw. */
  advance(now: number): number {
    const dt = Math.min(0.1, (now - this.lastDraw) / 1000);
    this.lastDraw = now;
    const flames = heatFor(this.streak, this.notes);
    this.heat += (flames - this.heat) * Math.min(1, dt * (flames > this.heat ? 1.6 : 4));
    if (this.transport) {
      const ctx = audioContext();
      const p = this.transport.position(ctx.currentTime - outputDelay(ctx));
      this.shown = p.time;
      this.countdown = p.countdown;
      if (p.pass !== this.currentPass) {
        if (p.pass > this.currentPass && this.grader) {
          const of = p.pass - 1;
          const s = summarize([...this.grader.judgements.values()].filter((j) => j.pass === of));
          this.passSummary = { pass: p.pass, accuracy: s.accuracy };
        }
        this.currentPass = p.pass;
        this.states.clear();
        this.changed();
      }
    } else if (this.options.mode === 'wait' && this.waiting?.current) {
      this.shown += (this.waiting.current.time - this.shown) * Math.min(1, dt * 9);
    }
    if (this.recorder) {
      const r = camera.latest;
      const f = fingersOn(r);
      this.frames.push({
        t: (now - this.recordStart) / 1000, neck: r?.neck && !r.neck.lost ? r.neck.transform : null, points: f?.points ?? null,
        played: this.played && audioContext().currentTime - this.played.time < 0.9 ? { string: this.played.string, fret: this.played.fret, midi: this.played.midi, ok: this.played.ok } : null,
        heat: this.heat,
      });
    }
    return this.shown;
  }

  setMetronome(on: boolean): void {
    this.transport?.setMetronome(on);
  }
}

/** Rock exercises sound like rock. */
export const toneFor = (s: Score) =>
  s.notes.some((n) => has(n, 'palmMute') || has(n, 'bend') || has(n, 'vibrato')) || s.chords?.some((c) => c.name.endsWith('5')) ? 'crunch' : 'clean';
