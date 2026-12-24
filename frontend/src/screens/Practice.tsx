import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { unlockAudio } from '../audio/engine';
import { mic, MicFailure } from '../audio/mic';
import { Results } from '../components/Results';
import { ReplayView } from '../components/ReplayView';
import { Stage } from '../components/Stage';
import { Button, Problem, Toggle } from '../components/ui';
import { Session, type Mode, type RunOptions } from '../game/session';
import { describeFeedback } from '../game/words';
import { useText } from '../i18n';
import { tips } from '../i18n/tips';
import { nextLesson, siteLesson, type Lesson } from '../lib/lessons';
import { barCount, barStart, type Score } from '../lib/score';
import { go } from '../lib/router';
import { progress, recordRun, settings } from '../lib/store';
import { camera } from '../vision/camera';

const SPEEDS = [40, 50, 60, 70, 80, 90, 100];

/** Plays one exercise: demonstration, wait mode, play mode and results. Without a score it is free play. */
export function Practice({ score, lesson }: { score: Score | null; lesson: Lesson | null }) {
  const { t, lang, pick } = useText();
  const s = settings.use();
  const { best } = progress.use();
  const session = useMemo(() => new Session(score), [score]);
  useSyncExternalStore(session.subscribe, session.snapshot);
  const id = lesson?.id ?? score?.id ?? 'free';
  const mark = best[id];
  const [speed, setSpeed] = useState(() => (lesson?.pass ? Math.round(lesson.pass.speed * 100) : 70));
  const [part, setPart] = useState('');
  const [error, setError] = useState('');
  const [newBest, setNewBest] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const counted = useRef<object | null>(null);

  useEffect(() => {
    document.title = `${score ? pick(score.metadata.title) : t('lesson.free')} · Guitar Rock Gods`;
  });

  useEffect(() => () => session.dispose(), [session]);

  // Camera on or off, as chosen, for as long as this screen is open.
  useEffect(() => {
    if (!s.cameraOn) {
      camera.stop();
      return;
    }
    camera.start(s.cameraId).then(
      () => {
        void camera.setNeck(s.neck);
        camera.setMask(s.flames);
      },
      (e: Error) => setError(t(e.message === 'denied' ? 'error.cameraDenied' : e.message === 'none' ? 'error.cameraNone' : 'error.cameraBusy')),
    );
  }, [s.cameraOn, s.cameraId, s.neck, s.flames, t]);
  useEffect(() => () => camera.stop(), []);

  const range = useMemo(() => {
    if (!score || !part) return null;
    const section = score.sections?.find((x) => x.id === part);
    if (section) return { from: section.startTime, to: section.endTime };
    const bar = Number(part.slice(4));
    return { from: barStart(score, bar), to: Math.min(score.length, barStart(score, bar + 1)) };
  }, [score, part]);

  const start = useCallback(async (mode: Mode, change: Partial<RunOptions> = {}) => {
    setError('');
    setDismissed(false);
    setNewBest(false);
    try {
      await unlockAudio();
      if (mode !== 'demo') await mic.start(settings.get().micId, { gate: settings.get().gate });
    } catch (e) {
      const kind = e instanceof MicFailure ? e.kind : 'busy';
      setError(t(kind === 'denied' ? 'error.micDenied' : kind === 'none' ? 'error.micNone' : 'error.micBusy'));
      return;
    }
    session.start({ mode, speed: speed / 100, range, ...change });
  }, [session, speed, range, t]);

  useEffect(() => {
    if (!score) void start('free');
    // Only when the screen opens.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // A finished run counts once.
  const { summary, options } = session;
  useEffect(() => {
    if (!summary || !session.finished || counted.current === summary) return;
    counted.current = summary;
    if (options.mode !== 'play' || options.range || !score) return;
    const need = lesson?.pass ?? { accuracy: 0.8, speed: 0.7 };
    const passed = summary.accuracy >= need.accuracy && options.speed >= need.speed - 0.001;
    setNewBest(recordRun(id, { accuracy: summary.accuracy, speed: options.speed, stars: summary.stars, streak: summary.bestStreak, passed }).newBest);
  }, [summary, session, options, score, lesson, id]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(e.target.tagName) && e.key !== 'Escape') return;
      if (e.key === 'Escape' && session.running && score) session.stop();
      else if (e.key === ' ' && score) {
        e.preventDefault();
        if (session.running) session.stop();
        else void start(session.options.mode);
      } else if (e.key === 'ArrowRight' && session.options.mode === 'wait') session.skip();
      else if (e.key.toLowerCase() === 'h' && session.options.mode === 'wait') session.playFocus();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [session, score, start]);

  const { running, feedback } = session;
  const mode = options.mode;
  const advice = lesson ? tips[lesson.id] : undefined;
  const next = lesson ? nextLesson(lesson.id) : null;
  const title = score ? pick(lesson?.title ?? score.metadata.title) : t('lesson.free');
  const idle = !running && !!score;

  return (
    <main className="relative h-dvh min-h-[560px] overflow-hidden">
      <h1 className="sr-only">{title}</h1>
      <Stage session={session} />

      <header className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-linear-to-b from-black/75 to-transparent px-4 pt-3 pb-6 sm:px-7">
        <Button look="quiet" className="shrink-0 whitespace-nowrap max-sm:px-2" onClick={() => (running && score ? session.stop() : go('/'))}>← {running && score ? t('lesson.stop') : t('app.home')}</Button>
        <span className="truncate text-[15px] font-bold">{title}</span>
        {running && score && <span className="shrink-0 rounded-full border border-edge bg-black/40 px-3 py-1 text-xs font-semibold text-soft">{mode === 'demo' ? t('lesson.demoRunning') : mode === 'wait' ? t('lesson.wait') : `${Math.round(options.speed * 100)}%`}</span>}
        <span className="ml-auto" />
        {running && session.streak >= 3 && <span className="shrink-0 rounded-full bg-amber px-3 py-1 text-sm font-extrabold text-night">{t('lesson.streak')} {session.streak}</span>}
        {running && mode === 'wait' && (
          <>
            <Button onClick={() => session.playFocus()}>{t('lesson.hear')} <kbd className="font-mono text-xs text-soft max-sm:hidden">H</kbd></Button>
            <Button onClick={() => session.skip()}>{t('lesson.skip')} <kbd className="font-mono text-xs text-soft max-sm:hidden">→</kbd></Button>
          </>
        )}
        <Button className="shrink-0 whitespace-nowrap max-sm:px-2" aria-pressed={s.cameraOn} look={s.cameraOn ? 'plain' : 'quiet'} onClick={() => (s.cameraOn || s.neck ? settings.set({ cameraOn: !s.cameraOn }) : go('/camera'))}>{t('lesson.camera')}: {t(s.cameraOn ? 'lesson.on' : 'lesson.off')}</Button>
      </header>

      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-20 z-10 flex justify-center px-4 sm:pl-72">
        {running && feedback && (feedback.good ? !!feedback.silentStrings || mode === 'wait' || session.streak % 8 === 0 : true) && (
          <p key={feedback.id} className={`pop max-w-xl rounded-2xl border px-5 py-3 text-center text-lg font-bold shadow-xl ${feedback.good ? 'border-mint/50 bg-[#0c211d]/95 text-mint' : 'border-bad/60 bg-[#2a1216]/95 text-white'}`}>
            <span aria-hidden>{feedback.good ? '✓ ' : '✕ '}</span>{describeFeedback(feedback, t, lang)}
          </p>
        )}
        {running && mode !== 'demo' && score && !feedback && session.passSummary && (
          <p className="pop rounded-2xl bg-raised px-5 py-3 font-bold">{t('lesson.loop', { n: session.passSummary.pass, accuracy: Math.round(session.passSummary.accuracy * 100) })}</p>
        )}
      </div>

      {error && <div className="absolute inset-x-4 top-20 z-30 mx-auto max-w-xl rounded-xl bg-night"><Problem>{error}</Problem></div>}

      {!score && <p className="absolute inset-x-0 top-16 z-10 mx-auto max-w-lg px-4 text-center text-[15px] text-soft">{t('lesson.freeNote')}</p>}

      {idle && (!summary || dismissed) && !replaying && (
        <section className="absolute inset-x-3 top-16 z-20 mx-auto max-h-[calc(100dvh-5rem)] max-w-2xl overflow-y-auto rounded-3xl border border-edge bg-panel/96 p-6 shadow-2xl backdrop-blur-sm sm:top-[10vh] sm:p-7">
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h2>
          <p className="mt-1 text-lg leading-snug text-soft">{lesson ? pick(lesson.goal) : score.metadata.description ? pick(score.metadata.description) : ''}</p>
          {advice && (
            <ul className="mt-4 space-y-2">
              {advice.map((a) => (
                <li key={a.en} className="flex gap-3 text-[15px] leading-relaxed"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-amber" />{pick(a)}</li>
              ))}
            </ul>
          )}
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <Choice onClick={() => void start('demo', { speed: speed / 100 })} title={t('lesson.demo')} />
            <Choice main={!mark} onClick={() => void start('wait')} title={t('lesson.wait')} note={t('lesson.waitNote')} />
            <Choice main={!!mark} onClick={() => void start('play')} title={t('lesson.play')} note={t('lesson.playNote')} />
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold">
              <span className="flex justify-between"><span>{t('lesson.speed')}</span><span className="font-mono text-amber">{speed}%</span></span>
              <input type="range" min={40} max={100} step={5} value={speed} list="speeds" onChange={(e) => setSpeed(Number(e.target.value))} className="mt-2 w-full" />
              <datalist id="speeds">{SPEEDS.map((v) => <option key={v} value={v} />)}</datalist>
            </label>
            <label className="block text-sm font-semibold">
              {t('lesson.part')}
              <select value={part} onChange={(e) => setPart(e.target.value)} className="mt-2 block w-full rounded-xl border border-edge bg-raised px-3 py-2.5 text-[15px] font-medium">
                <option value="">{t('lesson.whole')}</option>
                {score.sections?.map((x) => <option key={x.id} value={x.id}>{pick(x.name)}</option>)}
                {Array.from({ length: barCount(score) }, (_, i) => <option key={i} value={`bar-${i}`}>{t('lesson.bar', { n: i + 1 })}</option>)}
              </select>
            </label>
            <Toggle on={s.metronome} onChange={(metronome) => settings.set({ metronome })} label={t('lesson.metronome')} />
            <Toggle on={s.guide} onChange={(guide) => settings.set({ guide })} label={t('lesson.guide')} note={t('lesson.guideNote')} />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-edge pt-4 text-sm text-soft">
            {lesson?.pass && <span>{t('lesson.toPass', { accuracy: Math.round(lesson.pass.accuracy * 100), speed: Math.round(lesson.pass.speed * 100) })}</span>}
            {mark && <span>{t('lesson.best', { accuracy: Math.round(mark.accuracy * 100), speed: Math.round(mark.speed * 100) })}</span>}
            {lesson && <a className="font-semibold text-mint underline underline-offset-4" href={siteLesson(lesson.id, lang)} target="_blank" rel="noreferrer">{t('lesson.explain')}</a>}
            {!s.soundChecked && <a className="font-semibold text-amber underline underline-offset-4" href="#/sound">{t('lesson.noSound')} {t('lesson.checkSound')}</a>}
          </div>
        </section>
      )}

      {idle && summary && session.finished && !dismissed && !replaying && (
        <Results
          summary={summary} options={options} lesson={lesson} newBest={newBest} hasReplay={!!session.replay}
          onAgain={(change) => {
            if (change.speed) setSpeed(Math.round(change.speed * 100));
            void start(change.mode ?? options.mode, { speed: options.speed, range: options.range, ...change });
          }}
          onLoop={(bar) => {
            setPart(`bar-${bar}`);
            void start('play', { speed: options.speed, range: { from: barStart(score, bar), to: Math.min(score.length, barStart(score, bar + 1)) } });
          }}
          onReplay={() => setReplaying(true)}
          onNext={next ? () => go(`/lesson/${next.id}`) : null}
          onClose={() => setDismissed(true)}
        />
      )}
      {replaying && session.replay && <ReplayView replay={session.replay} onClose={() => setReplaying(false)} />}
    </main>
  );
}

function Choice({ title, note, main = false, onClick }: { title: string; note?: string; main?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-2xl border p-4 text-left transition-colors ${main ? 'border-amber bg-amber text-night hover:bg-[#ffd27a]' : 'border-edge bg-raised hover:border-soft'}`}>
      <span className="block text-[17px] leading-tight font-bold">{title}</span>
      {note && <span className={`mt-1 block text-sm leading-snug ${main ? 'text-night/80' : 'text-soft'}`}>{note}</span>}
    </button>
  );
}
