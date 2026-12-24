/** Runs a rendered take through the same listening and grading code as the game. */
import { GuitarAnalyzer, type ListenEvent } from '../../src/audio/analyzer';
import { Grader, WaitGrader, type Judgement } from '../../src/game/grader';
import { buildTargets, knownChords, type PitchResult, type Target } from '../../src/game/judge';
import { summarize } from '../../src/game/summary';
import type { Score } from '../../src/lib/score';
import { renderTake, type RenderOptions } from './render';

export const ROOM: RenderOptions = { room: true, drive: 1.5, thinBelowHz: 120, noise: 0.0015, gain: 0.4, jitter: 0.015, click: true, cents: 8 };

export function listen(samples: Float32Array, sampleRate: number, onEvent: (e: ListenEvent) => void): void {
  const a = new GuitarAnalyzer(sampleRate, onEvent);
  for (let i = 0; i < samples.length; i += 512) a.push(samples.subarray(i, i + 512), i / sampleRate);
}

export function gradeSamples(score: Score, samples: Float32Array, sampleRate: number, lead: number, speed = 1) {
  const targets = buildTargets(score);
  const updates: Judgement[] = [];
  const grader = new Grader({ tuning: score.tuning.midi, known: knownChords(targets), speed, onJudge: (j) => updates.push(j) });
  grader.addPass(0, targets.map((target) => ({ target, realTime: lead + target.time / speed })));
  listen(samples, sampleRate, (e) => grader.feed(e));
  grader.finish();
  return { summary: summarize(grader.judgements.values(), grader.extras), grader, updates, at: (i: number) => grader.judgements.get(`0:${i}`)! };
}

export function play(score: Score, o: RenderOptions = {}) {
  const { samples, sampleRate, lead } = renderTake(score, o);
  return gradeSamples(score, samples, sampleRate, lead, o.speed);
}

export function playWaiting(score: Score, o: RenderOptions = {}) {
  const { samples, sampleRate } = renderTake(score, o);
  const targets = buildTargets(score);
  const log: { target: Target; result: PitchResult }[] = [];
  const g = new WaitGrader({ targets, tuning: score.tuning.midi, known: knownChords(targets), gate: 0.0025, onResult: (target, result) => log.push({ target, result }) });
  listen(samples, sampleRate, (e) => g.feed(e));
  return { grader: g, log, targets };
}
