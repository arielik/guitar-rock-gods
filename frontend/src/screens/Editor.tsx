import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioContext, outputDelay, synth, unlockAudio } from '../audio/engine';
import { Transport } from '../audio/transport';
import { Button, Page, Problem } from '../components/ui';
import { toneFor } from '../game/session';
import { useText } from '../i18n';
import { api, ApiError } from '../lib/api';
import { add, changeFret, moveString, otherString, remove, setTempo, setTitle, shift } from '../lib/edit';
import { letterOf, noteName } from '../lib/music';
import { keepScore } from '../lib/opened';
import { go } from '../lib/router';
import { barCount, barStart, beatsPerBar, beatToTime, midiOf, scoreErrors, type Score } from '../lib/score';

type Listen = 'original' | 'synth' | 'both';
const UNSURE = 0.6;
const ROW = 34;
const TOP = 34;
const LEFT = 26;

export function Editor({ id }: { id: string }) {
  const { t } = useText();
  const [opened, setOpened] = useState<{ score: Score; audio: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    api.open(id).then(setOpened, (e: unknown) => setProblem(e instanceof ApiError && e.code === 'offline' ? 'offline' : 'missing'));
  }, [id]);
  if (!opened) return <Page title={t('editor.title')}>{problem ? <Problem>{t(problem === 'offline' ? 'youtube.offline' : 'error.notFound')}</Problem> : <p className="text-soft">{t('editor.loading')}</p>}</Page>;
  return <Desk first={opened.score} hasAudio={opened.audio} />;
}

function Desk({ first, hasAudio }: { first: Score; hasAudio: boolean }) {
  const { t, lang, pick } = useText();
  const [score, setScore] = useState(first);
  const [past, setPast] = useState<Score[]>([]);
  const [saved, setSaved] = useState(first);
  const [problem, setProblem] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ string: number; time: number } | null>(null);
  const [listen, setListen] = useState<Listen>(hasAudio ? 'both' : 'synth');
  const [speed, setSpeed] = useState(100);
  const [near, setNear] = useState('');
  const [zoom, setZoom] = useState(130);
  const player = usePlayer(score, hasAudio ? api.audioUrl(score.id) : null);
  const note = score.notes.find((n) => n.id === chosen) ?? null;
  const unsure = score.notes.filter((n) => (n.confidence ?? 1) < UNSURE).length;

  const edit = useCallback((next: Score) => {
    if (next === score) return;
    player.stop();
    setPast((p) => [...p.slice(-99), score]);
    setScore(next);
  }, [score, player]);
  const undo = () => {
    const back = past.at(-1);
    if (!back) return;
    player.stop();
    setScore(back);
    setPast(past.slice(0, -1));
  };
  const save = async () => {
    setProblem('');
    try {
      const wrong = scoreErrors(score);
      if (wrong.length) throw new ApiError(wrong[0]);
      await api.save(score);
      setSaved(score);
    } catch (e) {
      setProblem(e instanceof ApiError && e.code === 'offline' ? t('youtube.offline') : t('editor.saveFailed', { detail: (e as Error).message }));
    }
  };
  const download = async (kind: 'json' | 'midi' | 'ascii') => {
    setProblem('');
    try {
      const blob = kind === 'json' ? new Blob([JSON.stringify(score, null, 1)], { type: 'application/json' }) : await api.export(kind, score);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${score.id}.${kind === 'json' ? 'json' : kind === 'midi' ? 'mid' : 'txt'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      setProblem(t('youtube.offline'));
    }
  };
  const refinger = async (value: string) => {
    setNear(value);
    try {
      edit(await api.refinger(score, value === '' ? null : Number(value)));
    } catch {
      setProblem(t('youtube.offline'));
    }
  };
  const toggle = () => (player.playing ? player.stop() : void player.play(listen, speed / 100, cursor?.time ?? note?.startTime ?? 0));
  const addHere = () => {
    if (!cursor) return;
    const made = add(score, cursor.string, cursor.time);
    edit(made.score);
    setChosen(made.id);
    setCursor(null);
  };

  // Leaving with unsaved work asks first.
  const dirty = score !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(at.tagName)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return undo();
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && (at.tagName !== 'BUTTON' || at.dataset.note)) {
        e.preventDefault();
        return toggle();
      }
      if (!note) return;
      const i = score.notes.indexOf(note);
      const act: Record<string, () => void> = {
        ArrowUp: () => edit(moveString(score, note.id, -1)), ArrowDown: () => edit(moveString(score, note.id, 1)),
        ArrowLeft: () => choose(score.notes[i - 1]?.id), ArrowRight: () => choose(score.notes[i + 1]?.id),
        '+': () => edit(changeFret(score, note.id, 1)), '=': () => edit(changeFret(score, note.id, 1)), '-': () => edit(changeFret(score, note.id, -1)),
        Delete: () => edit(remove(score, note.id)), Backspace: () => edit(remove(score, note.id)),
      };
      const choose = (next?: string) => {
        if (!next) return;
        setChosen(next);
        document.querySelector<HTMLElement>(`[data-note="${next}"]`)?.focus();
      };
      if (act[e.key]) {
        e.preventDefault();
        act[e.key]();
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const field = 'rounded-xl border border-edge bg-raised px-3 py-2 text-[15px] font-medium';
  return (
    <Page wide title={pick(score.metadata.title)}>
      <div className="flex flex-wrap items-end gap-4">
        <label className="min-w-56 flex-1 text-sm font-semibold">{t('editor.titleField')}
          <input value={pick(score.metadata.title)} maxLength={120} onChange={(e) => e.target.value && setScore(setTitle(score, e.target.value))} className={`${field} mt-1.5 block w-full`} />
        </label>
        <div className="text-sm font-semibold"><label htmlFor="bpm">{t('editor.bpm')}</label>
          <div className="mt-1.5 flex gap-2">
            <input id="bpm" type="number" min={20} max={400} step="any" value={score.bpm} onChange={(e) => Number(e.target.value) >= 20 && edit(setTempo(score, Number(e.target.value)))} className={`${field} w-24 font-mono`} />
            <Button className="py-2" onClick={() => edit(setTempo(score, score.bpm / 2))}>{t('editor.half')}</Button>
            <Button className="py-2" onClick={() => edit(setTempo(score, score.bpm * 2))}>{t('editor.double')}</Button>
          </div>
        </div>
        <label className="text-sm font-semibold">{t('editor.refinger')}
          <select value={near} onChange={(e) => void refinger(e.target.value)} className={`${field} mt-1.5 block`}>
            <option value="">{t('editor.anywhere')}</option>
            {[1, 3, 5, 7, 9, 12].map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button look="main" className="min-w-32" onClick={toggle}>{player.playing ? t('editor.pause') : t('editor.play')}</Button>
        <div role="group" className="flex rounded-xl border border-edge bg-panel p-1">
          {(['original', 'both', 'synth'] as const).map((l) => (
            <button key={l} type="button" aria-pressed={listen === l} disabled={!hasAudio && l !== 'synth'} onClick={() => { player.stop(); setListen(l); }} className={`rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-40 ${listen === l ? 'bg-raised text-ink' : 'text-soft hover:text-ink'}`}>{t(`editor.${l}`)}</button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">{t('editor.speed')}
          <select value={speed} onChange={(e) => { player.stop(); setSpeed(Number(e.target.value)); }} className={field}>{[50, 60, 75, 90, 100].map((v) => <option key={v} value={v}>{v}%</option>)}</select>
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">{t('editor.zoom')}<input type="range" min={60} max={320} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
        <span className="ml-auto text-sm text-soft">{t('editor.count', { n: score.notes.length, unsure })}</span>
      </div>
      {!hasAudio && <p className="mt-2 text-sm text-soft">{t('editor.noAudio')}</p>}

      <Staff score={score} zoom={zoom} chosen={chosen} cursor={cursor} player={player} onChoose={(n) => { setChosen(n); setCursor(null); }} onCursor={(c) => { setCursor(c); setChosen(null); }} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_auto]">
        <section aria-label={t('editor.note')} className="rounded-2xl border border-edge bg-panel p-4">
          {note ? (
            <>
              <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1"><span className="text-2xl font-extrabold text-amber">{noteName(midiOf(score, note), lang)}</span><span>{t('editor.string')} <strong className="font-mono">{note.string}</strong></span><span>{t('editor.fret')} <strong className="font-mono">{note.fret}</strong></span></p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button disabled={!otherString(score, note, -1)} onClick={() => edit(moveString(score, note.id, -1))}>↑ {t('editor.moveUp')}</Button>
                <Button disabled={!otherString(score, note, 1)} onClick={() => edit(moveString(score, note.id, 1))}>↓ {t('editor.moveDown')}</Button>
                <Button disabled={note.fret >= 24} onClick={() => edit(changeFret(score, note.id, 1))}>+ {t('editor.up')}</Button>
                <Button disabled={note.fret <= 0} onClick={() => edit(changeFret(score, note.id, -1))}>− {t('editor.down')}</Button>
                <Button onClick={() => edit(shift(score, note.id, -0.03))}>← {t('editor.earlier')}</Button>
                <Button onClick={() => edit(shift(score, note.id, 0.03))}>→ {t('editor.later')}</Button>
                <Button className="text-bad" onClick={() => { edit(remove(score, note.id)); setChosen(null); }}>{t('editor.remove')}</Button>
              </div>
              <p className="mt-2 text-sm text-soft">↑↓ {t('editor.same')}</p>
            </>
          ) : cursor ? <Button look="main" onClick={addHere}>{t('editor.addNote')}</Button> : <p className="text-soft">{t('editor.none')} {t('editor.cursor')}</p>}
        </section>
        <div className="flex flex-wrap content-start gap-2 lg:max-w-72">
          <Button look="main" disabled={!dirty} onClick={() => void save()}>{dirty ? t('editor.save') : t('editor.saved')}</Button>
          <Button disabled={!past.length} onClick={undo}>{t('editor.undo')}</Button>
          <Button onClick={() => { player.stop(); keepScore(score); go(`/play/${score.id}`); }}>{t('editor.practise')}</Button>
          <Button onClick={() => void download('json')}>{t('editor.json')}</Button>
          <Button onClick={() => void download('ascii')}>{t('editor.ascii')}</Button>
          <Button onClick={() => void download('midi')}>{t('editor.midi')}</Button>
        </div>
      </div>
      {problem && <div className="mt-4"><Problem>{problem}</Problem></div>}
      <p className="mt-4 text-sm leading-relaxed text-soft">{t('editor.unsure')} {t('editor.keys')}</p>
    </Page>
  );
}

interface Player {
  playing: boolean;
  play: (listen: Listen, speed: number, from: number) => Promise<void>;
  stop: () => void;
  /** Score time now, or null when nothing plays. */
  time: () => number | null;
}

/** Plays the recording, the tab, or both at once. The recording leads, because it cannot be scheduled exactly. */
function usePlayer(score: Score, url: string | null): Player {
  const [playing, setPlaying] = useState(false);
  const audio = useMemo(() => {
    if (!url) return null;
    const a = new Audio(url);
    a.preload = 'auto';
    return a;
  }, [url]);
  const transport = useRef<Transport | null>(null);
  const run = useRef(0);
  const mode = useRef<Listen>('synth');

  const stop = useCallback(() => {
    run.current++;
    transport.current?.stop();
    transport.current = null;
    audio?.pause();
    setPlaying(false);
  }, [audio]);
  useEffect(() => stop, [stop]);

  const play = useCallback(async (listen: Listen, speed: number, from: number) => {
    stop();
    const mine = ++run.current;
    mode.current = audio ? listen : 'synth';
    const ctx = await unlockAudio();
    let begin = from >= score.length - 0.2 ? 0 : from;
    if (audio && mode.current !== 'synth') {
      audio.playbackRate = speed;
      audio.currentTime = begin;
      audio.onended = stop;
      await audio.play();
      if (mine !== run.current) return audio.pause();
      // The transport starts 0.12 s after it is asked to, and is heard a little later still.
      begin = audio.currentTime + (0.12 + outputDelay(ctx)) * speed;
    }
    if (mine !== run.current) return;
    if (mode.current !== 'original') {
      synth().tone = toneFor(score);
      const tr = new Transport(synth(), score, { speed, from: begin, countIn: 0, metronome: false, guitar: mode.current === 'both' ? 0.7 : 1 });
      tr.onEnd = stop;
      tr.start();
      transport.current = tr;
    }
    setPlaying(true);
  }, [audio, score, stop]);

  const time = useCallback(() => {
    if (audio && mode.current !== 'synth') return audio.paused ? null : audio.currentTime;
    const ctx = audioContext();
    return transport.current ? transport.current.position(ctx.currentTime - outputDelay(ctx)).time : null;
  }, [audio]);
  return useMemo(() => ({ playing, play, stop, time }), [playing, play, stop, time]);
}

function Staff({ score, zoom, chosen, cursor, player, onChoose, onCursor }: {
  score: Score;
  zoom: number;
  chosen: string | null;
  cursor: { string: number; time: number } | null;
  player: Player;
  onChoose: (id: string) => void;
  onCursor: (c: { string: number; time: number }) => void;
}) {
  const { t, lang } = useText();
  const scroller = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const x = (time: number) => LEFT + 14 + time * zoom;
  const y = (string: number) => TOP + (string - 1) * ROW;
  const width = x(score.length) + 30;
  const height = TOP + 5 * ROW + 24;

  useEffect(() => {
    if (!player.playing) return;
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const now = player.time();
      const box = scroller.current;
      if (now === null || !head.current || !box) return;
      const at = LEFT + 14 + now * zoom;
      head.current.style.transform = `translateX(${at}px)`;
      if (at > box.scrollLeft + box.clientWidth * 0.8 || at < box.scrollLeft) box.scrollLeft = at - box.clientWidth * 0.2;
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, [player, zoom]);

  const bars = Array.from({ length: barCount(score) + 1 }, (_, i) => barStart(score, i));
  const beats = Array.from({ length: Math.round(barCount(score) * beatsPerBar(score)) }, (_, i) => beatToTime(score, i));
  return (
    <div ref={scroller} className="relative mt-4 overflow-x-auto rounded-2xl border border-edge bg-panel" role="group" aria-label={t('stage.tab')}>
      <div
        className="relative cursor-crosshair" style={{ width, height }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const string = Math.max(1, Math.min(6, Math.round((e.clientY - r.top - TOP) / ROW) + 1));
          onCursor({ string, time: Math.max(0, Math.min(score.length - 0.1, (e.clientX - r.left - LEFT - 14) / zoom)) });
        }}
      >
        <svg aria-hidden width={width} height={height} className="absolute inset-0">
          {beats.map((b, i) => <line key={i} x1={x(b)} x2={x(b)} y1={y(1)} y2={y(6)} stroke="#263140" />)}
          {[1, 2, 3, 4, 5, 6].map((s) => <line key={s} x1={LEFT} x2={width} y1={y(s)} y2={y(s)} stroke="#5b6b7d" />)}
          {bars.map((b, i) => <line key={i} x1={x(b)} x2={x(b)} y1={y(1)} y2={y(6)} stroke="#a9b6c6" strokeWidth={1.5} />)}
          {bars.slice(0, -1).map((b, i) => <text key={i} x={x(b) + 5} y={15} fill="#a9b6c6" fontSize={12} className="font-mono">{i + 1}</text>)}
          {[1, 2, 3, 4, 5, 6].map((s) => <text key={s} x={8} y={y(s) + 5} fill="#7cf5d6" fontSize={13} fontWeight={600} className="font-mono">{letterOf(score.tuning.midi[s - 1])}</text>)}
          {score.notes.map((n) => <line key={n.id} x1={x(n.startTime)} x2={x(n.startTime + n.duration) - 3} y1={y(n.string)} y2={y(n.string)} stroke="#7cf5d6" strokeOpacity={0.55} strokeWidth={3} />)}
          {cursor && <circle cx={x(cursor.time)} cy={y(cursor.string)} r={12} fill="none" stroke="#ffc24d" strokeWidth={2} strokeDasharray="4 3" />}
        </svg>
        {score.notes.map((n) => {
          const doubt = (n.confidence ?? 1) < UNSURE;
          return (
            <button
              key={n.id} type="button" data-note={n.id} aria-pressed={n.id === chosen}
              aria-label={`${noteName(midiOf(score, n), lang)}, ${t('editor.string')} ${n.string}, ${t('editor.fret')} ${n.fret}`}
              onClick={(e) => { e.stopPropagation(); onChoose(n.id); }}
              className={`absolute grid h-6 min-w-6 -translate-1/2 place-items-center rounded-lg border-2 px-1 font-mono text-sm font-bold ${n.id === chosen ? 'z-10 border-amber bg-amber text-night' : `bg-night text-ink hover:border-amber ${doubt ? 'border-dashed border-amber/80' : 'border-mint/70'}`}`}
              style={{ left: x(n.startTime), top: y(n.string) }}
            >{n.fret}</button>
          );
        })}
        <div ref={head} aria-hidden className={`absolute top-5 bottom-3 left-0 w-0.5 bg-amber ${player.playing ? '' : 'invisible'}`} />
      </div>
    </div>
  );
}
