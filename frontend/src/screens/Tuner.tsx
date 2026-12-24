import { useRef, useState } from 'react';
import { audioContext, outputDelay, synth } from '../audio/engine';
import { LessonEnd, LessonIntro } from '../components/LessonParts';
import { Button, Page, Problem } from '../components/ui';
import { useText } from '../i18n';
import { useListen, useMic, useTick } from '../lib/hooks';
import type { Lesson } from '../lib/lessons';
import { hzToMidi, noteName, STANDARD_TUNING } from '../lib/music';

/** Close enough that nobody hears the difference. */
const IN_TUNE_CENTS = 5;
const HOLD_SECONDS = 0.7;

export function Tuner({ lesson }: { lesson: Lesson | null }) {
  const { t, lang, pick } = useText();
  const input = useMic();
  const [chosen, setChosen] = useState<number | null>(null);
  const [tuned, setTuned] = useState<Set<number>>(new Set());
  const state = useRef({ recent: [] as number[], midi: null as number | null, heardAt: -9, goodSince: null as number | null, string: 6, deafUntil: 0 });
  useTick(50, input.on);

  useListen((e) => {
    const s = state.current;
    if (e.type !== 'frame' || e.time < s.deafUntil) return;
    if (!e.hz) {
      if (e.time - s.heardAt > 0.25) s.recent = [];
      s.goodSince = null;
      return;
    }
    const m = hzToMidi(e.hz);
    // A new note starts a new measurement.
    if (s.recent.length && Math.abs(m - s.recent.at(-1)!) > 0.8) s.recent = [];
    s.recent.push(m);
    if (s.recent.length > 15) s.recent.shift();
    s.heardAt = e.time;
    s.midi = [...s.recent].sort((a, b) => a - b)[s.recent.length >> 1];
    if (chosen) s.string = chosen;
    else s.string = STANDARD_TUNING.midi.reduce((best, open, i) => (Math.abs(open - s.midi!) < Math.abs(STANDARD_TUNING.midi[best - 1] - s.midi!) ? i + 1 : best), 1);
    const cents = (s.midi - STANDARD_TUNING.midi[s.string - 1]) * 100;
    if (Math.abs(cents) > IN_TUNE_CENTS || s.recent.length < 8) s.goodSince = null;
    else if ((s.goodSince ??= e.time) < e.time - HOLD_SECONDS && !tuned.has(s.string)) setTuned(new Set(tuned).add(s.string));
  });

  const s = state.current;
  const age = input.on ? audioContext().currentTime - s.heardAt : 99;
  const live = s.midi !== null && age < 2.5;
  const target = STANDARD_TUNING.midi[s.string - 1];
  const cents = live ? (s.midi! - target) * 100 : 0;
  // Between two strings nobody can say which one it is. The low ones are five semitones apart.
  const far = live && Math.abs(cents) > (chosen ? 700 : 190);
  const good = live && Math.abs(cents) <= IN_TUNE_CENTS;
  const all = tuned.size === 6;

  const hear = (string: number) => {
    const at = audioContext().currentTime + 0.03;
    synth().tone = 'clean';
    synth().play({ id: 'ref', startTime: 0, duration: 2, string, fret: 0 }, STANDARD_TUNING.midi[string - 1], at, 2);
    s.deafUntil = at + 2.2 + outputDelay(audioContext());
    s.midi = null;
  };

  return (
    <Page title={lesson ? pick(lesson.title) : t('tuner.title')}>
      <LessonIntro lesson={lesson} />
      {input.error && <Problem>{t(input.error)}</Problem>}
      {!input.on ? <Button look="main" className="mt-2" onClick={() => void input.start()}>{t('tuner.start')}</Button> : (
        <>
          <div className="rounded-3xl border border-edge bg-panel p-6 text-center sm:p-8">
            <p className="text-soft">{live ? t('tuner.string', { n: s.string }) : t('tuner.play')}</p>
            <p className={`mt-1 text-7xl font-extrabold tracking-tight tabular-nums ${!live ? 'text-edge' : good ? 'text-mint' : 'text-ink'}`} style={{ opacity: live ? Math.max(0.45, 1 - age / 4) : 1 }}>{live ? noteName(far ? s.midi! : target, lang) : '–'}</p>
            <Meter cents={live && !far ? cents : null} good={good} label={live && !far ? t('tuner.cents', { n: Math.round(cents) }) : ''} />
            <p aria-live="polite" className="mt-5 min-h-14 text-lg font-semibold">
              {!live ? '' : far ? t('tuner.far', { note: noteName(target, lang) }) : good ? <span className="text-mint">✓ {t('tuner.good')}</span> : cents < 0 ? `↑ ${t('tuner.tooLow')}` : `↓ ${t('tuner.tooHigh')}`}
            </p>
          </div>
          {all && <p role="status" className="mt-5 text-xl font-bold text-mint">{t('tuner.allGood')}</p>}
          <fieldset className="mt-6">
            <legend className="sr-only">{t('sound.device')}</legend>
            <label className="flex items-center gap-3 font-medium"><input type="radio" name="string" checked={chosen === null} onChange={() => setChosen(null)} className="size-4 accent-amber" />{t('tuner.auto')}</label>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {[6, 5, 4, 3, 2, 1].map((n) => (
                <div key={n} className={`rounded-xl border p-2 text-center ${live && s.string === n ? 'border-amber' : 'border-edge'} bg-panel`}>
                  <button type="button" onClick={() => hear(n)} aria-label={`${t('tuner.string', { n })}: ${noteName(STANDARD_TUNING.midi[n - 1], lang)}`} className="w-full rounded-lg py-1 text-xl font-bold hover:bg-raised">{noteName(STANDARD_TUNING.midi[n - 1], lang)}</button>
                  <label className="mt-1 flex items-center justify-center gap-1.5 text-sm text-soft"><input type="radio" name="string" checked={chosen === n} onChange={() => setChosen(n)} className="accent-amber" />{n}{tuned.has(n) && <span className="font-bold text-mint">✓</span>}</label>
                </div>
              ))}
            </div>
          </fieldset>
          <p className="mt-4 text-sm leading-relaxed text-soft">{t('tuner.listenRef')} {t('tuner.tip')}</p>
        </>
      )}
      <LessonEnd lesson={lesson} ready={all} />
    </Page>
  );
}

function Meter({ cents, good, label }: { cents: number | null; good: boolean; label: string }) {
  // Fine near the middle and coarse at the ends.
  const x = cents === null ? 0 : Math.sign(cents) * Math.min(1, Math.sqrt(Math.abs(cents) / 100));
  return (
    <div className="mx-auto mt-6 max-w-md">
      <div aria-hidden className="relative h-12 rounded-xl bg-raised">
        <div className="absolute inset-y-0 left-1/2 w-[22%] -translate-x-1/2 rounded-lg bg-mint/15" />
        <div className="absolute inset-y-1 left-1/2 w-0.5 -translate-x-1/2 bg-soft/60" />
        {cents !== null && <div className={`absolute inset-y-1 w-2 -translate-x-1/2 rounded-full transition-[left] duration-75 ${good ? 'bg-mint' : 'bg-amber'}`} style={{ left: `${50 + x * 47}%` }} />}
      </div>
      <p className="mt-2 h-5 font-mono text-sm text-soft">{label}</p>
    </div>
  );
}
