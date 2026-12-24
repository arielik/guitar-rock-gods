import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LessonEnd, LessonIntro } from '../components/LessonParts';
import { Button, Check, Page, Problem } from '../components/ui';
import { useText, type Key } from '../i18n';
import { cameraErrorKey, useCameraStatus, useTick } from '../lib/hooks';
import { listInputs } from '../audio/mic';
import type { Lesson } from '../lib/lessons';
import { go } from '../lib/router';
import { settings } from '../lib/store';
import { camera, fingersOn } from '../vision/camera';
import { apply, fretU, neckTransform, validNeck, type Mat3, type Point } from '../vision/geometry';

const CORNERS: Key[] = ['camera.corner1', 'camera.corner2', 'camera.corner3', 'camera.corner4'];
/** Where the neck of someone facing the camera usually is. The picture is not mirrored here. */
const GUESS: Point[] = [{ x: 0.84, y: 0.36 }, { x: 0.85, y: 0.43 }, { x: 0.55, y: 0.55 }, { x: 0.54, y: 0.47 }];
const COUNT = 5;

export function CameraSetup({ lesson }: { lesson: Lesson | null }) {
  const { t, pick } = useText();
  const s = settings.use();
  const status = useCameraStatus();
  const [on, setOn] = useState(camera.on);
  const [error, setError] = useState<Key | null>(null);
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [count, setCount] = useState(0);
  const [still, setStill] = useState<string | null>(null);
  const [corners, setCorners] = useState<Point[]>(GUESS);
  const [aspect, setAspect] = useState(16 / 9);
  const picture = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const seen = useRef({ neck: 0, hand: 0 });
  const marking = still !== null;
  useTick(120, on && !marking);

  const start = async (id: string | null) => {
    setError(null);
    try {
      await camera.start(id);
      setOn(true);
      setAspect(camera.aspect);
      void camera.setNeck(settings.get().neck);
      setDevices(await listInputs('videoinput'));
    } catch (e) {
      setOn(false);
      setError(cameraErrorKey(e));
    }
  };
  useEffect(() => () => camera.stop(), []);

  // The live picture is the camera's own video element, moved here.
  useEffect(() => {
    const box = place.current;
    const v = camera.video;
    if (!on || !box || !v) return;
    v.className = 'absolute inset-0 size-full -scale-x-100 object-cover';
    box.append(v);
    return () => v.remove();
  }, [on]);

  useEffect(() => {
    if (!count) return;
    const id = setTimeout(() => {
      if (count > 1) return setCount(count - 1);
      setCount(0);
      setAspect(camera.aspect);
      setCorners(s.neck?.corners ?? (s.leftHanded ? GUESS.map((p) => ({ x: 1 - p.x, y: p.y })) : GUESS));
      setStill(camera.photo());
    }, 1000);
    return () => clearTimeout(id);
  }, [count, s.neck, s.leftHanded]);

  // Lines over the neck: the marked ones on the photo, the followed ones on the live picture.
  useEffect(() => {
    if (!on) return;
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const c = overlay.current;
      if (!c) return;
      const k = Math.min(2, devicePixelRatio);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) {
        c.width = Math.round(w * k);
        c.height = Math.round(h * k);
      }
      const g = c.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, h);
      const live = camera.latest?.neck;
      const neck = marking ? (validNeck(corners) ? neckTransform(corners) : null) : live && !live.lost && live.confidence > 0.25 ? live.transform : null;
      const now = performance.now();
      if (neck) {
        seen.current.neck = now;
        drawNeck(g, neck, w, h);
      }
      const hand = marking ? null : fingersOn(camera.latest);
      if (hand) {
        seen.current.hand = now;
        g.fillStyle = '#ffc24d';
        for (const i of [8, 12, 16, 20]) {
          g.beginPath();
          g.arc((1 - hand.points[i].x) * w, hand.points[i].y * h, 5, 0, 7);
          g.fill();
        }
      }
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, [on, marking, corners]);

  const move = (i: number, p: Point) => setCorners((c) => c.map((q, j) => (j === i ? { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) } : q)));
  const drag = (i: number) => (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = picture.current!.getBoundingClientRect();
    move(i, { x: 1 - (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  };
  const nudge = (i: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.003;
    const by = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!by) return;
    e.preventDefault();
    move(i, { x: corners[i].x + by[0], y: corners[i].y + by[1] });
  };
  const save = () => {
    const neck = { corners, still: still! };
    settings.set({ neck, cameraOn: true });
    void camera.setNeck(neck);
    setStill(null);
  };

  const now = performance.now();
  const valid = validNeck(corners);
  const neckOk = now - seen.current.neck < 600 && !marking;
  const handOk = now - seen.current.hand < 900 && !marking;

  return (
    <Page wide title={lesson ? pick(lesson.title) : t('camera.title')}>
      <LessonIntro lesson={lesson} />
      <p className="text-[15px] text-soft">{t('camera.private')} {t('camera.forgive')}</p>
      {error && <div className="mt-4"><Problem>{t(error)}</Problem></div>}
      {status === 'failed' && on && <div className="mt-4"><Problem>{t('error.vision')}</Problem></div>}

      {!on ? (
        <>
          <ul className="mt-5 space-y-2 text-lg leading-relaxed">
            {(['camera.place1', 'camera.place2', 'camera.place3'] as const).map((k) => <li key={k} className="flex gap-3"><span aria-hidden className="mt-3 size-1.5 shrink-0 rounded-full bg-amber" />{t(k)}</li>)}
          </ul>
          <Button look="main" className="mt-6" onClick={() => void start(s.cameraId)}>{t('camera.start')}</Button>
        </>
      ) : (
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_300px]">
          <div ref={picture} className="relative w-full self-start overflow-hidden rounded-2xl border border-edge bg-black select-none" style={{ aspectRatio: aspect }}>
            <div ref={place} />
            {still && <img src={still} alt="" draggable={false} className="absolute inset-0 size-full -scale-x-100" />}
            <canvas ref={overlay} className="pointer-events-none absolute inset-0 size-full" />
            {marking && corners.map((p, i) => (
              <button
                key={CORNERS[i]} type="button" aria-label={t(CORNERS[i])} title={t(CORNERS[i])}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={drag(i)} onKeyDown={nudge(i)}
                className="absolute grid size-9 -translate-1/2 cursor-grab touch-none place-items-center rounded-full border-2 border-amber bg-black/25 text-xs font-bold text-white active:cursor-grabbing"
                style={{ left: `${(1 - p.x) * 100}%`, top: `${p.y * 100}%` }}
              ><span aria-hidden className={`absolute ${i === 1 || i === 2 ? 'top-9' : 'bottom-9'} rounded bg-black/80 px-1.5 py-0.5`}>{i + 1}</span><span aria-hidden className="size-1.5 rounded-full bg-amber" /></button>
            ))}
            {count > 0 && <p role="status" className="absolute inset-0 grid place-items-center text-[min(30vw,220px)] font-extrabold text-white [text-shadow:0_0_40px_#000]">{count}</p>}
          </div>
          <div className="space-y-5">
            {marking ? (
              <>
                <h2 className="text-xl font-bold">{t('camera.mark')}</h2>
                <p className="leading-relaxed">{t('camera.markNote')}</p>
                <ol className="space-y-1 text-[15px] text-soft">{CORNERS.map((k, i) => <li key={k}><span className="font-mono font-bold text-amber">{i + 1}</span> {t(k)}</li>)}</ol>
                <p className="text-sm text-soft">{t('camera.keys')}</p>
                {!valid && <Problem>{t('camera.bad')}</Problem>}
                <div className="flex flex-wrap gap-3">
                  <Button look="main" disabled={!valid} onClick={save}>{t('camera.save')}</Button>
                  <Button onClick={() => { setStill(null); setCount(COUNT); }}>{t('camera.photoAgain')}</Button>
                </div>
              </>
            ) : (
              <>
                {!s.neck && <p className="leading-relaxed">{t('camera.photoNote')}</p>}
                <Button look={s.neck ? 'plain' : 'main'} disabled={count > 0} onClick={() => setCount(COUNT)}>{s.neck ? t('camera.redo') : t('camera.photo')}</Button>
                {status === 'loading' && <p role="status" className="text-soft">{t('camera.loading')}</p>}
                {s.neck && status === 'ready' && (
                  <div className="space-y-3">
                    <p className="leading-relaxed">{t('camera.check')}</p>
                    {camera.latest && !camera.latest.neck && <Problem>{t('camera.noMarks')}</Problem>}
                    <div><Check ok={neckOk}>{neckOk ? t('camera.neckOk') : t('camera.neckNo')}</Check></div>
                    <div><Check ok={handOk}>{handOk ? t('camera.handOk') : t('camera.handNo')}</Check></div>
                    {!lesson && <Button look="main" onClick={() => go('/')}>{t('camera.useIt')}</Button>}
                  </div>
                )}
                {devices.length > 1 && (
                  <label className="block text-sm font-semibold">{t('camera.device')}
                    <select value={s.cameraId ?? ''} onChange={(e) => { camera.stop(); settings.set({ cameraId: e.target.value || null }); void start(e.target.value || null); }} className="mt-2 block w-full rounded-xl border border-edge bg-raised px-3 py-2.5 text-[15px] font-medium">
                      <option value="">{t('sound.default')}</option>
                      {devices.map((d) => <option key={d.id} value={d.id}>{d.label || d.id.slice(0, 6)}</option>)}
                    </select>
                  </label>
                )}
                <Button look="quiet" onClick={() => { camera.stop(); setOn(false); }}>{t('camera.stop')}</Button>
              </>
            )}
          </div>
        </div>
      )}
      <LessonEnd lesson={lesson} ready={!!s.neck} />
    </Page>
  );
}

function drawNeck(g: CanvasRenderingContext2D, neck: Mat3, w: number, h: number): void {
  const at = (u: number, v: number) => {
    const p = apply(neck, u, v);
    return [(1 - p.x) * w, p.y * h] as const;
  };
  const line = (u1: number, v1: number, u2: number, v2: number) => {
    g.beginPath();
    g.moveTo(...at(u1, v1));
    g.lineTo(...at(u2, v2));
    g.stroke();
  };
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(124,245,214,.9)';
  line(0, 0, 1.4, 0);
  line(0, 1, 1.4, 1);
  for (let f = 0; f <= 20; f++) {
    g.strokeStyle = f === 0 || f === 12 ? 'rgba(255,194,77,.95)' : 'rgba(124,245,214,.6)';
    line(fretU(f), 0, fretU(f), 1);
  }
}
