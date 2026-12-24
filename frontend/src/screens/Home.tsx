import { useRef, useState } from 'react';
import { Button, Problem, Stars } from '../components/ui';
import { useText, type Key } from '../i18n';
import { lessons, stages } from '../lib/lessons';
import { openScore } from '../lib/opened';
import { go } from '../lib/router';
import { ScoreError } from '../lib/score';
import { progress } from '../lib/store';

const tools: { to: string; name: Key; note: Key }[] = [
  { to: '#/tuner', name: 'home.tuner', note: 'home.tunerNote' },
  { to: '#/sound', name: 'home.sound', note: 'home.soundNote' },
  { to: '#/camera', name: 'home.camera', note: 'home.cameraNote' },
  { to: '#/free', name: 'home.free', note: 'home.freeNote' },
  { to: '#/youtube', name: 'home.youtube', note: 'home.youtubeNote' },
];

export function Home() {
  const { t, pick } = useText();
  const { best, done } = progress.use();
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const finished = lessons.filter((l) => done[l.id]).length;
  const next = lessons.find((l) => !done[l.id]);

  const open = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    try {
      go(`/play/${encodeURIComponent(openScore(await f.text()).id)}`);
    } catch (e) {
      setError(`${t('home.badFile')} ${e instanceof ScoreError ? t(`error.${e.kind}`, { version: e.details[0], detail: e.details[0] }) : ''}`);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pt-10 pb-20">
      <h1 className="max-w-2xl text-3xl leading-tight font-extrabold tracking-tight sm:text-[42px]">{t('app.tagline')}</h1>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_300px]">
        <div>
          {next ? (
            <a href={`#/lesson/${next.id}`} className="block rounded-3xl bg-amber p-6 text-night transition-colors hover:bg-[#ffd27a] sm:p-7">
              <span className="text-sm font-bold">{finished ? t('home.nextUp') : t('home.start')}</span>
              <span className="mt-1 block text-2xl font-extrabold tracking-tight sm:text-3xl">{pick(next.title)}</span>
              <span className="mt-1 block text-[17px] leading-snug">{pick(next.goal)}</span>
            </a>
          ) : <p className="rounded-3xl border border-amber p-6 text-lg font-bold">{t('home.allDone')}</p>}
          <div className="mt-5 flex items-center gap-4">
            <div aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-mint" style={{ width: `${(finished / lessons.length) * 100}%` }} /></div>
            <span className="text-sm text-soft">{t('home.progress', { done: finished, total: lessons.length })}</span>
          </div>

          {stages.map((stage, i) => (
            <section key={stage.id} className="mt-10" aria-labelledby={stage.id}>
              <h2 id={stage.id} className="flex items-baseline gap-3 text-xl font-bold"><span className="font-mono text-base text-amber">{i + 1}</span>{pick(stage.title)}</h2>
              <ul className="mt-3 divide-y divide-edge overflow-hidden rounded-2xl border border-edge bg-panel">
                {stage.lessons.map((l) => (
                  <li key={l.id}>
                    <a href={`#/lesson/${l.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-raised focus-visible:-outline-offset-4">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[17px] font-semibold">{pick(l.title)}</span>
                        <span className="block text-sm leading-snug text-soft">{pick(l.goal)}</span>
                      </span>
                      {best[l.id] ? <Stars n={best[l.id].stars} /> : null}
                      {done[l.id] && <span className="shrink-0 text-sm font-semibold text-mint"><span aria-hidden>✓ </span>{l.game === 'score' ? t('home.passed') : t('home.done')}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <aside aria-labelledby="tools">
          <h2 id="tools" className="text-xl font-bold">{t('home.tools')}</h2>
          <ul className="mt-3 space-y-2">
            {tools.map((x) => (
              <li key={x.to}>
                <a href={x.to} className="block rounded-2xl border border-edge bg-panel px-4 py-3 hover:border-soft">
                  <span className="block font-semibold">{t(x.name)}</span>
                  <span className="block text-sm text-soft">{t(x.note)}</span>
                </a>
              </li>
            ))}
          </ul>
          <Button className="mt-4 w-full" onClick={() => file.current?.click()}>{t('home.open')}</Button>
          <p className="mt-2 text-sm text-soft">{t('home.openNote')}</p>
          <input ref={file} type="file" accept=".json,application/json" hidden aria-label={t('home.open')} onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
          {error && <div className="mt-3"><Problem>{error}</Problem></div>}
        </aside>
      </div>
    </main>
  );
}
