import type { Key, Translate } from '../i18n';
import { noteName, type Lang } from '../lib/music';
import type { Finger } from '../vision/camera';
import type { Judgement } from './grader';
import type { Mistake, Target } from './judge';
import type { Feedback } from './session';

const ms = (seconds: number) => Math.round(Math.abs(seconds) * 100) * 10;

/** Says what went wrong, kindly and exactly. The camera's view only makes the sentence more precise. */
export function describeMistake(m: Mistake, target: Target, fingers: Finger[] | null, t: Translate, lang: Lang): string {
  const n = target.notes[0];
  const finger = n.finger ? t(`finger.${n.finger}` as Key) : '';
  const seen = n.finger ? fingers?.find((f) => f.finger === n.finger) : undefined;
  switch (m.kind) {
    case 'wrongFret':
      if (m.fret === 0) return t('feedback.shouldBeOpen', { played: m.played });
      if (m.played === 0) return t('feedback.openInstead', { fret: m.fret });
      if (seen && seen.fret === m.played) return t('feedback.wrongFretFinger', { finger, seen: seen.fret, fret: m.fret });
      return t('feedback.wrongFret', { played: m.played, fret: m.fret });
    case 'wrongString':
      return t('feedback.wrongString', { played: m.played, string: m.string });
    case 'wrongNote':
      return t('feedback.wrongNote', { played: noteName(m.played, lang), expected: noteName(m.midi, lang) });
    case 'chordShift': {
      const size = Math.abs(m.semitones);
      if (size === 5 || size === 7) return t('feedback.otherStrings');
      if (m.semitones > 0) return t(size === 1 ? 'feedback.shiftUp' : 'feedback.shiftUpMany', { n: size });
      return t(size === 1 ? 'feedback.shiftDown' : 'feedback.shiftDownMany', { n: size });
    }
    case 'wrongChord':
      if (m.heard && m.name) return t('feedback.heardChord', { heard: m.heard, name: m.name });
      return m.name ? t('feedback.wrongChordNamed', { name: m.name }) : t('feedback.wrongChord');
    case 'oneString':
      return t('feedback.oneString', { string: m.string });
    case 'dead':
      if (n.fret === 0) return t('feedback.deadOpen');
      // The finger is about there, so it only needs to sit closer to the wire.
      if (seen && Math.abs(seen.fret - n.fret) <= 1 && target.notes.length === 1) return t('feedback.deadFinger', { finger, fret: n.fret });
      return t('feedback.dead');
  }
}

export function describeFeedback(f: Feedback, t: Translate, lang: Lang): string {
  if (f.mistake && f.target) return describeMistake(f.mistake, f.target, f.fingers, t, lang);
  if (f.silentStrings?.length) return t('feedback.silent', { strings: f.silentStrings.join(', ') });
  if (f.verdict === 'early' || f.verdict === 'late') return t(`feedback.${f.verdict}`, { ms: ms(f.offset ?? 0) });
  if (f.verdict === 'missed') return t('feedback.missed');
  if (f.verdict === 'perfect') return t('feedback.perfect');
  if (f.verdict === 'good') return t('feedback.good');
  return t((['feedback.right1', 'feedback.right2', 'feedback.right3'] as const)[f.id % 3]);
}

export function describeJudgement(j: Judgement, t: Translate, lang: Lang): string {
  if (j.mistake) return describeMistake(j.mistake, j.target, null, t, lang);
  if (j.verdict === 'early' || j.verdict === 'late') return t(`feedback.${j.verdict}`, { ms: ms(j.offset ?? 0) });
  return t('feedback.missed');
}
