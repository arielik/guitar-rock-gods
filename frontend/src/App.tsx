import { useEffect, useRef, useState } from 'react';
import { useText, setLang } from './i18n';
import { findLesson, sharedScore } from './lib/lessons';
import { useRoute } from './lib/router';
import { progress, settings } from './lib/store';
import { openedScore } from './lib/opened';
import { Page, Toggle } from './components/ui';
import { CameraSetup } from './screens/CameraSetup';
import { Editor } from './screens/Editor';
import { Home } from './screens/Home';
import { Practice } from './screens/Practice';
import { SiteLesson } from './screens/SiteLesson';
import { SoundCheck } from './screens/SoundCheck';
import { Tuner } from './screens/Tuner';
import { YouTube } from './screens/YouTube';

export function App() {
  const route = useRoute();
  const { lang } = useText();
  const [screen, id = ''] = route;
  useEffect(() => {
    document.documentElement.lang = lang === 'es' ? 'es-AR' : 'en';
  }, [lang]);
  useEffect(() => {
    scrollTo(0, 0);
  }, [screen, id]);

  const lesson = screen === 'lesson' ? findLesson(id) : null;
  const stage = screen === 'free' ? { score: null, lesson: null } : lesson?.game === 'score' ? { score: sharedScore(lesson.score!), lesson }
    : screen === 'play' && openedScore(id) ? { score: openedScore(id), lesson: null } : null;
  if (stage) return <Practice key={`${screen}/${id}`} {...stage} />;

  return (
    <>
      <TopBar />
      {!screen ? <Home />
        : screen === 'tuner' || lesson?.game === 'tuner' ? <Tuner lesson={lesson} />
        : screen === 'sound' || lesson?.game === 'audio-check' ? <SoundCheck lesson={lesson} />
        : screen === 'camera' || lesson?.game === 'camera-check' ? <CameraSetup lesson={lesson} />
        : lesson ? <SiteLesson lesson={lesson} />
        : screen === 'youtube' ? <YouTube />
        : screen === 'editor' && id ? <Editor key={id} id={id} />
        : <NotFound />}
    </>
  );
}

function NotFound() {
  const { t } = useText();
  return <Page title={t('error.notFound')}>{null}</Page>;
}

function TopBar() {
  const { t, lang } = useText();
  const s = settings.use();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener('pointerdown', away);
    addEventListener('keydown', away);
    return () => {
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', away);
    };
  }, [open]);

  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-5 pt-5">
      <a href="#/" className="mr-auto text-lg font-extrabold tracking-tight whitespace-nowrap">Guitar <span className="text-amber">Rock</span> Gods</a>
      <div role="group" aria-label={t('app.language')} className="flex rounded-xl border border-edge bg-panel p-1">
        {(['es', 'en'] as const).map((l) => (
          <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${lang === l ? 'bg-raised text-ink' : 'text-soft hover:text-ink'}`}>{l === 'es' ? 'Español' : 'English'}</button>
        ))}
      </div>
      <div ref={box} className="relative">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded-xl border border-edge bg-panel px-3 py-2.5 text-sm font-semibold hover:border-soft">{t('settings.title')}</button>
        {open && (
          <div className="absolute right-0 z-40 mt-2 w-72 space-y-4 rounded-2xl border border-edge bg-panel p-4 shadow-2xl">
            <Toggle on={s.leftHanded} onChange={(leftHanded) => settings.set({ leftHanded })} label={t('settings.left')} note={t('settings.leftNote')} />
            <Toggle on={s.flames} onChange={(flames) => settings.set({ flames })} label={t('settings.flames')} />
            <a href="#/sound" onClick={() => setOpen(false)} className="block text-[15px] font-medium text-mint underline underline-offset-4">{t('settings.timing')}</a>
            <EraseProgress />
          </div>
        )}
      </div>
    </header>
  );
}

function EraseProgress() {
  const { t } = useText();
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" onClick={() => setAsking(true)} className="text-[15px] font-medium text-bad underline underline-offset-4">{t('settings.reset')}</button>;
  return (
    <div className="rounded-xl bg-raised p-3 text-[15px]">
      <p>{t('settings.resetAsk')}</p>
      <div className="mt-3 flex gap-4 font-semibold">
        <button type="button" className="text-bad" onClick={() => { progress.set({ best: {}, done: {} }); setAsking(false); }}>{t('settings.reset')}</button>
        <button type="button" className="text-soft" onClick={() => setAsking(false)}>{t('app.cancel')}</button>
      </div>
    </div>
  );
}
