import { useEffect, useRef, useState } from 'react';
import type { ListenEvent } from '../audio/analyzer';
import { audioContext, synth } from '../audio/engine';
import { mic } from '../audio/mic';
import { LessonEnd, LessonIntro } from '../components/LessonParts';
import { Button, Card, Check, Page, Problem } from '../components/ui';
import { useText, type Key } from '../i18n';
import { useListen, useMic, useTick } from '../lib/hooks';
import type { Lesson } from '../lib/lessons';
import { hzToMidi, noteName } from '../lib/music';
import { settings } from '../lib/store';
import { gateFrom, latencyFrom } from '../game/calibration';

type Way = 'mic' | 'cable' | 'interface';
const guides: Record<Way, Key[]> = {
  mic: ['sound.mic1', 'sound.mic2', 'sound.mic3'],
  cable: ['sound.cable1', 'sound.cable2', 'sound.cable3', 'sound.cable4'],
  interface: ['sound.interface1', 'sound.interface2'],
};
const SILENCE_SECONDS = 2;
const CLICKS = 8;
const WARM_UP = 2;
const CLICK_GAP = 0.85;

export function SoundCheck({ lesson }: { lesson: Lesson | null }) {
  const { t, lang, pick } = useText();
  const s = settings.use();
  const input = useMic();
  const [way, setWay] = useState<Way>('mic');
  const [measuring, setMeasuring] = useState(false);
  const [quiet, setQuiet] = useState<'no' | 'ok' | 'noisy'>('no');
  const [notes, setNotes] = useState<Extract<ListenEvent, { type: 'note' }>[]>([]);
  const [timing, setTiming] = useState<{ state: 'idle' | 'running' | 'done' | 'bad'; hits: number }>({ state: 'idle', hits: 0 });
  const live = useRef({ level: 0, silence: [] as number[], clicks: [] as number[], onsets: [] as number[] });
  const timer = useRef(0);
  useTick(60, input.on);
  useEffect(() => () => clearTimeout(timer.current), []);

  useListen((e) => {
    const l = live.current;
    if (e.type === 'frame') {
      l.level = Math.max(e.level, l.level * 0.9);
      if (measuring) l.silence.push(e.level);
    } else if (e.type === 'onset' && timing.state === 'running') {
      l.onsets.push(e.time);
      setTiming({ state: 'running', hits: Math.min(CLICKS, l.onsets.length) });
    } else if (e.type === 'note' && quiet !== 'no' && timing.state !== 'running') setNotes((n) => [...n.slice(-7), e]);
  });

  const measure = () => {
    live.current.silence = [];
    setMeasuring(true);
    timer.current = window.setTimeout(() => {
      const { gate, noisy } = gateFrom(live.current.silence);
      settings.set({ gate });
      mic.tune({ gate });
      setMeasuring(false);
      setNotes([]);
      setQuiet(noisy ? 'noisy' : 'ok');
    }, SILENCE_SECONDS * 1000 + 300);
  };

  const time = () => {
    const l = live.current;
    const first = audioContext().currentTime + 0.6;
    l.onsets = [];
    l.clicks = Array.from({ length: CLICKS + WARM_UP }, (_, i) => first + i * CLICK_GAP);
    l.clicks.forEach((at, i) => synth().click(at, i % 4 === 0));
    setTiming({ state: 'running', hits: 0 });
    timer.current = window.setTimeout(() => {
      const latency = latencyFrom(l.clicks, l.onsets);
      if (latency !== null) settings.set({ latency });
      setTiming({ state: latency === null ? 'bad' : 'done', hits: CLICKS });
    }, (0.6 + (CLICKS + WARM_UP) * CLICK_GAP + 0.4) * 1000);
  };

  const pitched = notes.filter((n) => n.hz !== null);
  const lastNote = pitched.at(-1);
  const strong = Math.max(0, ...notes.map((n) => n.level));
  const cut = pitched.length >= 3 && pitched.filter((n) => n.sustain < 0.12).length > pitched.length / 2;
  const hint: Key | null = notes.length < 2 ? null : cut ? 'sound.gated' : strong > 0.5 ? 'sound.loud' : strong < Math.max(0.006, s.gate * 2.5) ? 'sound.low' : 'sound.good';
  const heard = pitched.length >= 4;
  useEffect(() => {
    if (heard && !settings.get().soundChecked) settings.set({ soundChecked: true });
  }, [heard]);
  const db = 20 * Math.log10(Math.max(1e-5, live.current.level));
  const share = Math.max(0, Math.min(1, (db + 65) / 60));

  return (
    <Page title={lesson ? pick(lesson.title) : t('sound.title')}>
      <LessonIntro lesson={lesson} />
      <Card>
        <h2 className="text-lg font-bold">{t('sound.how')}</h2>
        <div role="group" aria-label={t('sound.how')} className="mt-3 flex flex-wrap gap-2">
          {(['mic', 'cable', 'interface'] as const).map((w) => (
            <button key={w} type="button" aria-pressed={way === w} onClick={() => setWay(w)} className={`rounded-xl border px-4 py-2 text-[15px] font-semibold ${way === w ? 'border-amber text-amber' : 'border-edge text-soft hover:text-ink'}`}>{t(`sound.${w}`)}</button>
          ))}
        </div>
        <ul className="mt-4 space-y-2 leading-relaxed">
          {guides[way].map((k) => <li key={k} className="flex gap-3"><span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-amber" />{t(k)}</li>)}
        </ul>
        <div className="mt-5">
          {!input.on ? <Button look="main" onClick={() => void input.start()}>{t('sound.allow')}</Button> : (
            <div className="grid items-end gap-5 sm:grid-cols-2">
              <label className="block text-sm font-semibold">{t('sound.device')}
                <select value={s.micId ?? ''} onChange={(e) => { setQuiet('no'); setNotes([]); setTiming({ state: 'idle', hits: 0 }); settings.set({ latency: null }); void input.start(e.target.value || null); }} className="mt-2 block w-full rounded-xl border border-edge bg-raised px-3 py-2.5 text-[15px] font-medium">
                  <option value="">{t('sound.default')}</option>
                  {input.devices.map((d) => <option key={d.id} value={d.id}>{d.label || d.id.slice(0, 6)}</option>)}
                </select>
              </label>
              <div>
                <span className="text-sm font-semibold">{t('sound.level')}</span>
                <div aria-hidden className="mt-2 h-10 overflow-hidden rounded-xl border border-edge bg-raised"><div className={`h-full ${share > 0.93 ? 'bg-bad' : 'bg-mint'}`} style={{ width: `${share * 100}%` }} /></div>
              </div>
            </div>
          )}
          {input.error && <div className="mt-4"><Problem>{t(input.error)}</Problem></div>}
        </div>
      </Card>

      {input.on && (
        <>
          <Step title={t('sound.step1')} note={t('sound.step1Note')} done={quiet !== 'no'}>
            <Button look={quiet === 'no' ? 'main' : 'plain'} disabled={measuring} onClick={measure}>{measuring ? t('sound.measuring') : quiet === 'no' ? t('sound.measure') : t('sound.again')}</Button>
            {quiet === 'noisy' && <p role="status" className="mt-3 text-amber">{t('sound.noisy')}</p>}
          </Step>
          {quiet !== 'no' && (
            <Step title={t('sound.step2')} note={t('sound.step2Note')} done={heard}>
              <div aria-live="polite" className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <span className="font-mono text-lg">{t('sound.hits', { n: Math.min(4, pitched.length) })}</span>
                {lastNote && <span className="text-lg font-bold text-amber">{t('sound.heard', { note: noteName(hzToMidi(lastNote.hz!), lang) })}</span>}
              </div>
              {hint && <p role="status" className={`mt-3 ${hint === 'sound.good' ? 'text-mint' : 'text-amber'}`}>{t(hint)}</p>}
            </Step>
          )}
          {heard && (
            <Step title={t('sound.step3')} note={t('sound.step3Note')} done={timing.state === 'done'}>
              {timing.state === 'running' ? <p className="font-mono text-lg" role="status">{t('sound.step3Try', { n: timing.hits })}</p> : <Button look={timing.state === 'done' ? 'plain' : 'main'} onClick={time}>{timing.state === 'done' ? t('sound.again') : t('sound.step3Start')}</Button>}
              {timing.state === 'done' && s.latency !== null && <p role="status" className="mt-3 text-mint">{t('sound.timingDone', { ms: Math.round(s.latency * 1000) })} {t('sound.ready')}</p>}
              {timing.state === 'bad' && <p role="status" className="mt-3 text-amber">{t('sound.timingBad')}</p>}
            </Step>
          )}
        </>
      )}
      <LessonEnd lesson={lesson} ready={heard} />
    </Page>
  );
}

function Step({ title, note, done, children }: { title: string; note: string; done: boolean; children: React.ReactNode }) {
  return (
    <Card className="mt-4">
      <h2 className="text-lg font-bold"><Check ok={done}><span className="text-ink text-lg">{title}</span></Check></h2>
      <p className="mt-1 mb-4 leading-relaxed text-soft">{note}</p>
      {children}
    </Card>
  );
}
