import { useEffect, useRef } from 'react';
import { audioContext, outputDelay } from '../audio/engine';
import { superFor } from '../game/heat';
import type { Session } from '../game/session';
import { useText } from '../i18n';
import { settings } from '../lib/store';
import { GlStage, cover } from '../stage/gl';
import { fretWindow, HandMemory, layoutFor, lensToVideo, paint, type Scene } from '../stage/paint';
import { camera, fingersOn } from '../vision/camera';
import { EyeFollower } from '../vision/face';
import { apply } from '../vision/geometry';

/** The full-screen picture: camera or drawn neck, flames, panels and tab. */
export function Stage({ session }: { session: Session }) {
  const { t, lang } = useText();
  const { leftHanded, flames } = settings.use();
  const glRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const glCanvas = glRef.current!;
    const ink = inkRef.current!;
    const g = ink.getContext('2d')!;
    const gl = GlStage.create(glCanvas);
    const memory = new HandMemory();
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const labels: Scene['labels'] = {
      tuning: session.score && session.score.tuning.name !== 'Standard E' ? session.score.tuning.name.toUpperCase() : t('stage.tuning'),
      pitch: t('stage.pitch'), tab: t('stage.tab'), open: t('stage.open'), fret: t('stage.fret'), neckLost: t('stage.neckLost'),
      ready: t('stage.ready'), down: t('stage.down'), up: t('stage.up'), chord: t('stage.chord'),
    };
    let width = 0;
    let height = 0;
    const eyes = new EyeFollower();
    let last = 0;
    let lensU = 0.5;
    let frame = 0;
    const ratio = () => Math.min(2, devicePixelRatio || 1);
    const resize = () => {
      width = ink.clientWidth;
      height = ink.clientHeight;
      const k = ratio();
      ink.width = Math.round(width * k);
      ink.height = Math.round(height * k);
      // The picture behind does not need every pixel of a retina screen.
      const q = Math.min(k, 1.5);
      glCanvas.width = Math.round(width * q);
      glCanvas.height = Math.round(height * q);
    };
    const watch = new ResizeObserver(resize);
    watch.observe(ink);
    resize();
    const frets = session.score ? fretWindow(session.targets) : null;

    const draw = (stamp: number) => {
      frame = requestAnimationFrame(draw);
      if (!width || !height) return;
      const ctx = audioContext();
      const time = session.advance(stamp);
      const now = ctx.currentTime;
      const live = camera.on && session.options.mode !== 'demo';
      const layout = layoutFor(width, height);
      const seen = live ? fingersOn(camera.latest) : null;
      const neck = live ? (camera.latest?.neck ?? null) : null;
      const shown = neck && !neck.lost && neck.confidence > 0.2 ? neck.transform : null;
      if (seen) {
        const mean = seen.fingers.reduce((a, f) => a + f.u, 0) / 4;
        lensU += (Math.max(0.16, Math.min(1.2, mean)) - lensU) * 0.12;
      }
      const heat = flames && !still.matches ? session.heat : 0;
      const dt = Math.min(0.1, (stamp - last) / 1000);
      last = stamp;
      camera.setEyes(live && heat > 0.4);
      eyes.update(live ? camera.eyes : null, dt);
      const ends = shown ? [apply(shown, -0.22, 0.5), apply(shown, 1.7, 0.5)] : null;
      const k = glCanvas.height / height;
      const { neck: b, lens } = layout;
      gl?.draw({
        time: stamp / 1000,
        video: live ? camera.video : null,
        mask: live && camera.mask ? { ...camera.mask, version: camera.maskVersion } : null,
        mirrored: true,
        heat,
        power: superFor(heat),
        eyes: eyes.eyes && { ...eyes.eyes, presence: eyes.presence },
        dim: layout.narrow ? 0.5 : 1,
        neckLine: ends ? [ends[0].x, ends[0].y, ends[1].x, ends[1].y] : null,
        box: [b.x / width, b.y / height, (b.x + b.w) / width, (b.y + b.h) / height],
        lens: shown && !layout.narrow ? { x: lens.x * k, y: lens.y * k, r: lens.r * k, opacity: 1, toVideo: lensToVideo(shown, lensU, leftHanded) } : null,
      });
      g.setTransform(ink.width / width, 0, 0, ink.height / height, 0, 0);
      const scene: Scene = {
        session, layout, labels, lang, leftHanded, now: now - (session.options.mode === 'demo' ? outputDelay(ctx) : 0), time,
        frets: frets ?? fretWindow([], session.tape.map((p) => p.fret)), reduceMotion: still.matches,
        camera: live ? { aspect: camera.aspect, neck: shown, lost: !shown && camera.latest !== null, points: seen?.points ?? null, fingers: seen?.fingers ?? null, mirrored: true, lensU } : null,
      };
      paint(g, scene, memory);
      if (!gl && live && camera.video) {
        const fit = cover(width / height, camera.aspect);
        const v = camera.video;
        g.save();
        g.globalCompositeOperation = 'destination-over';
        g.translate(width, 0);
        g.scale(-1, 1);
        g.filter = 'brightness(.6)';
        g.drawImage(v, fit.x * v.videoWidth, fit.y * v.videoHeight, fit.w * v.videoWidth, fit.h * v.videoHeight, 0, 0, width, height);
        g.restore();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      camera.setEyes(false);
      watch.disconnect();
      gl?.dispose();
    };
  }, [session, t, lang, leftHanded, flames]);

  // A new graphics context needs a new canvas, hence the key.
  return (
    <div className="absolute inset-0" role="img" aria-label={t('stage.picture')}>
      <canvas ref={glRef} key={`${lang}${leftHanded}${flames}${session.score?.id ?? ''}`} className="absolute inset-0 size-full" />
      <canvas ref={inkRef} className="absolute inset-0 size-full" />
    </div>
  );
}
