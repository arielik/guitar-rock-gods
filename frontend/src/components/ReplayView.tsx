import { useEffect, useRef, useState } from 'react';
import type { Replay, ReplayFrame } from '../game/session';
import { useText } from '../i18n';
import { noteName, type Lang } from '../lib/music';
import { AMBER, MINT, RED } from '../stage/paint';
import { apply, fretU, invert, pressU, stringV, type Point } from '../vision/geometry';
import { Button, Dialog } from './ui';

const VIEWS = ['full', 'close', 'neck', 'night'] as const;
type View = (typeof VIEWS)[number];
const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20], [0, 1, 2, 3, 4], [0, 5, 9, 13, 17, 0]];

export function ReplayView({ replay, onClose }: { replay: Replay; onClose: () => void }) {
  const { t, lang } = useText();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>('full');
  const [playing, setPlaying] = useState(true);
  const length = Math.max(0.1, replay.frames.at(-1)?.t ?? 0);

  useEffect(() => {
    const g = canvas.current!.getContext('2d')!;
    const camera = { x: 0.5, y: 0.5, angle: 0, zoom: 1 };
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const v = video.current;
      if (!v || v.readyState < 2) return;
      if (slider.current && document.activeElement !== slider.current) slider.current.value = String(v.currentTime);
      paint(g, v, frameAt(replay.frames, v.currentTime), view, lang, camera);
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, [replay, view, lang]);

  return (
    <Dialog title={t('replay.title')} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-2xl font-extrabold tracking-tight">{t('replay.title')}</h2>
        {VIEWS.map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-xl border px-3.5 py-2 text-[15px] font-semibold ${view === v ? 'border-amber text-amber' : 'border-edge text-soft hover:text-ink'}`}>{t(`replay.${v}`)}</button>)}
      </div>
      <video ref={video} src={replay.url} autoPlay muted playsInline loop hidden />
      <canvas ref={canvas} width={1280} height={720} role="img" aria-label={t('replay.title')} className="mt-4 w-full rounded-2xl bg-black" />
      <div className="mt-4 flex items-center gap-4">
        <Button onClick={() => { const v = video.current!; if (v.paused) void v.play(); else v.pause(); setPlaying(!v.paused); }}>{playing ? t('editor.pause') : t('editor.play')}</Button>
        <input ref={slider} type="range" min={0} max={length} step={0.05} defaultValue={0} aria-label={t('replay.title')} className="flex-1" onChange={(e) => { video.current!.currentTime = Number(e.target.value); }} onPointerUp={(e) => e.currentTarget.blur()} />
        <Button look="quiet" onClick={onClose}>{t('app.close')}</Button>
      </div>
      <p className="mt-3 text-sm text-soft">{t('replay.note')}</p>
    </Dialog>
  );
}

function frameAt(frames: ReplayFrame[], t: number): ReplayFrame | null {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (frames[m].t <= t) lo = m;
    else hi = m - 1;
  }
  return frames[lo] ?? null;
}

/** One picture of the replay. The frame is mirrored once, as a whole, and the text is written afterwards. */
function paint(g: CanvasRenderingContext2D, v: HTMLVideoElement, f: ReplayFrame | null, view: View, lang: Lang, cam: { x: number; y: number; angle: number; zoom: number }): void {
  const W = g.canvas.width;
  const H = g.canvas.height;
  const vw = v.videoWidth;
  const vh = v.videoHeight;
  const neck = f?.neck ?? null;
  const px = (p: Point) => ({ x: p.x * vw, y: p.y * vh });
  const on = (u: number, w: number) => px(apply(neck!, u, w));

  // Where to look: the whole picture, the fretting hand, or the neck laid flat.
  const goal = { x: vw / 2, y: vh / 2, angle: 0, zoom: Math.max(W / vw, H / vh) };
  if (neck && (view === 'close' || view === 'neck')) {
    const a = on(0, 0.5);
    const b = on(1, 0.5);
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    const back = invert(neck);
    const tips = f?.points && back ? [8, 12, 16, 20].map((i) => apply(back, f.points![i].x, f.points![i].y).x) : null;
    const hand = tips ? Math.max(0, Math.min(1.2, tips.reduce((x, y) => x + y, 0) / 4)) : 0.3;
    const c = on(view === 'close' ? hand : 0.62, 0.5);
    let angle = Math.atan2(b.y - a.y, b.x - a.x);
    // After mirroring, the nut must be where the player sees it, so never turn the picture upside down.
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    Object.assign(goal, { x: c.x, y: c.y, angle: view === 'neck' ? angle : angle * 0.5, zoom: Math.max(goal.zoom, (W * (view === 'close' ? 1.5 : 0.62)) / long) });
  }
  const k = cam.zoom === 1 ? 1 : 0.12;
  cam.x += (goal.x - cam.x) * k;
  cam.y += (goal.y - cam.y) * k;
  cam.angle += (goal.angle - cam.angle) * k;
  cam.zoom += (goal.zoom - cam.zoom) * k;

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#04060a';
  g.fillRect(0, 0, W, H);
  g.setTransform(-1, 0, 0, 1, W, 0);
  g.translate(W / 2, H / 2);
  g.rotate(-cam.angle);
  g.scale(cam.zoom, cam.zoom);
  g.translate(-cam.x, -cam.y);
  if (view === 'night') g.filter = 'grayscale(1) brightness(.5) contrast(1.4)';
  g.drawImage(v, 0, 0, vw, vh);
  g.filter = 'none';
  const thin = 1 / cam.zoom;
  g.lineCap = 'round';

  if (neck) {
    const line = (u1: number, v1: number, u2: number, v2: number) => {
      const a = on(u1, v1);
      const b = on(u2, v2);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    };
    const night = view === 'night';
    g.lineWidth = 1.5 * thin;
    g.strokeStyle = night ? MINT : 'rgba(124,245,214,.55)';
    for (const w of night ? [1, 2, 3, 4, 5, 6].map(stringV) : [0, 1]) line(0, w, 1.45, w);
    g.strokeStyle = night ? 'rgba(124,245,214,.6)' : 'rgba(124,245,214,.3)';
    for (let i = 0; i <= 21; i++) line(fretU(i), 0, fretU(i), 1);
  }
  if (f?.points) {
    g.strokeStyle = view === 'night' ? '#eafff9' : 'rgba(124,245,214,.8)';
    g.lineWidth = (view === 'night' ? 3 : 2) * thin;
    for (const chain of FINGERS) {
      g.beginPath();
      chain.forEach((i, j) => {
        const p = px(f.points![i]);
        if (j) g.lineTo(p.x, p.y);
        else g.moveTo(p.x, p.y);
      });
      g.stroke();
    }
  }
  let label: { x: number; y: number } | null = null;
  if (f?.played && neck) {
    const a = on(f.played.fret ? pressU(f.played.fret) : 0, stringV(f.played.string));
    const b = on(1.8, stringV(f.played.string));
    g.strokeStyle = g.shadowColor = f.played.ok ? AMBER : RED;
    g.shadowBlur = 18;
    g.lineWidth = 4 * thin;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
    g.shadowBlur = 0;
    label = new DOMPoint(a.x, a.y).matrixTransform(g.getTransform());
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (f?.played) {
    const x = label ? Math.max(20, Math.min(W - 180, label.x + 20)) : 40;
    const y = label ? Math.max(60, label.y - 50) : 80;
    g.font = '800 48px "Inter Variable", system-ui, sans-serif';
    g.shadowColor = '#000';
    g.shadowBlur = 16;
    g.fillStyle = f.played.ok ? '#fff' : RED;
    g.fillText(noteName(f.played.midi, lang), x, y);
    g.shadowBlur = 0;
  }
}
