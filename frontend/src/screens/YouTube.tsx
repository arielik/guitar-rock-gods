import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Card, Page, Problem, Toggle } from '../components/ui';
import { useText, type Key } from '../i18n';
import { api, ApiError, watchJob, type Draft, type Job, type Step } from '../lib/api';
import { go } from '../lib/router';

const FIELD = 'mt-1.5 block w-full rounded-xl border border-edge bg-raised px-3 py-2.5 text-[15px]';
const problems: Record<string, Key> = {
  offline: 'youtube.offline', url: 'youtube.badUrl', range: 'youtube.badRange',
  unavailable: 'youtube.unavailable', network: 'youtube.network', noNotes: 'youtube.noNotes', audio: 'youtube.audio', install: 'youtube.installError',
};

export function YouTube() {
  const { t, pick } = useText();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [ready, setReady] = useState<{ installed: boolean; stems: boolean } | null>(null);
  const [url, setUrl] = useState('');
  const [from, setFrom] = useState('0');
  const [to, setTo] = useState('30');
  const [stems, setStems] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [problem, setProblem] = useState<{ code: string; detail?: string | null } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const stop = useRef<(() => void) | null>(null);

  const load = useCallback(() => {
    const failed = (e: unknown) => setProblem({ code: e instanceof ApiError ? e.code : 'offline' });
    api.drafts().then(setDrafts, failed);
    api.status().then((s) => setReady(s.transcriber), failed);
  }, []);
  useEffect(() => {
    load();
    return () => stop.current?.();
  }, [load]);

  const run = async (start: () => Promise<Job>) => {
    setProblem(null);
    const length = Number(to) - Number(from);
    if (!(length >= 2 && length <= 120)) return setProblem({ code: 'range' });
    try {
      const first = await start();
      setJob(first);
      stop.current = watchJob(first.id, (j) => {
        setJob(j);
        if (j.state === 'done' && j.score) go(`/editor/${j.score}`);
        if (j.state === 'error') {
          setJob(null);
          // The person asked for a part that the video does not have.
          setProblem({ code: j.error === 'range' ? 'past' : (j.error ?? 'other'), detail: j.detail });
          load();
        }
      }, () => {
        setJob(null);
        setProblem({ code: 'offline' });
      });
    } catch (e) {
      setProblem({ code: e instanceof ApiError ? e.code : 'offline' });
    }
  };
  const clip = () => ({ from: Number(from), to: Number(to), stems });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => api.fromYouTube({ url, ...clip() }));
  };
  const remove = async (id: string) => {
    setAsking(null);
    await api.remove(id).catch(() => undefined);
    load();
  };
  const busy = job !== null;

  return (
    <Page title={t('youtube.title')}>
      <p className="text-lg text-soft">{t('youtube.intro')}</p>
      <p className="mt-1 text-soft">{t('youtube.honest')}</p>

      <Card className="mt-6">
        <form onSubmit={submit}>
          <label className="block text-sm font-semibold">{t('youtube.url')}
            <input type="text" inputMode="url" autoComplete="off" spellCheck={false} required value={url} disabled={busy} placeholder="https://www.youtube.com/watch?v=…" onChange={(e) => setUrl(e.target.value)} className={FIELD} />
          </label>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <label className="block text-sm font-semibold">{t('youtube.from')}<input type="number" min={0} step="any" required value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} className={FIELD} /></label>
            <label className="block text-sm font-semibold">{t('youtube.to')}<input type="number" min={0} step="any" required value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} className={FIELD} /></label>
          </div>
          <div className="mt-4"><Toggle on={stems} onChange={setStems} label={t('youtube.stem')} note={ready?.stems ? undefined : t('youtube.stemNote')} /></div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button type="submit" look="main" disabled={busy}>{t('youtube.go')}</Button>
            <Button look="quiet" disabled={busy} onClick={() => file.current?.click()}>{t('youtube.file')}</Button>
            <input ref={file} type="file" accept="audio/*,video/*" hidden aria-label={t('youtube.fileButton')} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(() => api.fromFile(f, clip())); }} />
          </div>
          {ready && !ready.installed && <p className="mt-3 text-sm text-soft">{t('youtube.setupNote')}</p>}
        </form>
        {job && <Progress job={job} />}
        {problem && <div className="mt-4"><Problem>{t(problem.code === 'past' ? 'youtube.range' : (problems[problem.code] ?? 'youtube.other'), { detail: problem.detail ?? problem.code })}</Problem></div>}
        <p className="mt-4 text-sm text-soft">{t('youtube.rights')}</p>
      </Card>

      <h2 className="mt-10 text-xl font-bold">{t('youtube.drafts')}</h2>
      {drafts.length === 0 ? <p className="mt-3 text-soft">{t('youtube.none')}</p> : (
        <ul className="mt-3 divide-y divide-edge overflow-hidden rounded-2xl border border-edge bg-panel">
          {drafts.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{d.sample ? t('youtube.sample') : pick(d.title)}</span>
                <span className="block text-sm text-soft">{d.sample ? t('youtube.sampleNote') : t('youtube.seconds', { n: Math.round(d.length) })}</span>
              </span>
              {asking === d.id ? (
                <>
                  <span className="text-[15px]">{t('youtube.confirm', { name: pick(d.title) })}</span>
                  <Button className="text-bad" onClick={() => void remove(d.id)}>{t('youtube.delete')}</Button>
                  <Button look="quiet" onClick={() => setAsking(null)}>{t('app.cancel')}</Button>
                </>
              ) : (
                <>
                  <Button onClick={() => go(`/editor/${d.id}`)}>{t('youtube.open')}</Button>
                  {!d.sample && <Button look="quiet" onClick={() => setAsking(d.id)}>{t('youtube.delete')}</Button>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

function Progress({ job }: { job: Job }) {
  const { t } = useText();
  const label = t(`youtube.step.${job.step satisfies Step}`);
  return (
    <div className="mt-5 rounded-xl bg-raised p-4">
      <p role="status" className="font-semibold">{label}</p>
      <div role="progressbar" aria-label={label} aria-valuenow={job.progress === null ? undefined : Math.round(job.progress * 100)} aria-valuemin={0} aria-valuemax={100} className="mt-3 h-2 overflow-hidden rounded-full bg-night">
        <div className={`h-full rounded-full bg-amber transition-[width] ${job.progress === null ? 'w-1/3 animate-pulse' : ''}`} style={job.progress === null ? undefined : { width: `${Math.max(3, job.progress * 100)}%` }} />
      </div>
    </div>
  );
}
