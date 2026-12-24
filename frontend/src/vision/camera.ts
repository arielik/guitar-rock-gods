/** Camera stream plus the worker that looks at it. The page reads `latest` whenever it draws. */
import type { Eyes } from './face';
import type { Point } from './geometry';
import { apply, fretAtU, invert, stringAtV, type Mat3 } from './geometry';
import type { VisionMessage, VisionReply, VisionResult } from './vision.worker';

export type CameraError = 'denied' | 'none' | 'busy';

export interface MarkedNeck {
  /** Nut thick, nut thin, 12th fret thin, 12th fret thick: shares of the picture, not mirrored. */
  corners: Point[];
  /** The picture they were marked on, as a data address. */
  still: string;
}

export interface Finger {
  /** 1 index to 4 little. */
  finger: number;
  /** Neck coordinates of the tip. */
  u: number;
  v: number;
  /** Fret being pressed, as a whole number: 0 means at or behind the nut. */
  fret: number;
  string: number;
}

const TIPS = [8, 12, 16, 20];

class Camera {
  readonly video: HTMLVideoElement | null = typeof document === 'undefined' ? null : document.createElement('video');
  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private busy = false;
  private wantMask = false;
  private wantEyes = false;
  private loop = 0;
  private lastSent = 0;
  private maskTurn = false;
  private neck: MarkedNeck | null = null;
  latest: VisionResult | null = null;
  /** Kept from the last frame that had one, because the outline is only computed on every other frame. */
  mask: VisionResult['mask'] = null;
  maskVersion = 0;
  /** The last look for the player's eyes, and when it was. */
  eyes: { eyes: Eyes | null; time: number } | null = null;
  status: 'off' | 'loading' | 'ready' | 'failed' = 'off';
  readonly listeners = new Set<() => void>();

  get on(): boolean {
    return this.stream !== null;
  }

  get aspect(): number {
    return this.video && this.video.videoWidth ? this.video.videoWidth / this.video.videoHeight : 16 / 9;
  }

  async start(deviceId: string | null): Promise<void> {
    if (this.stream?.active) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...video, deviceId: { exact: deviceId } } : video });
    } catch (e) {
      const name = (e as DOMException).name;
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) return this.start(null);
      throw new Error(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'busy');
    }
    const v = this.video!;
    v.srcObject = this.stream;
    v.muted = true;
    v.playsInline = true;
    await v.play();
    if (!this.worker) {
      this.status = 'loading';
      this.worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<VisionReply>) => this.reply(e.data);
      this.worker.onerror = () => this.reply({ type: 'failed', reason: 'worker' });
      this.send({ type: 'init', base: `${location.origin}/vendor` });
    }
    this.tick();
    this.changed();
  }

  stop(): void {
    cancelAnimationFrame(this.loop);
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.latest = null;
    this.mask = null;
    this.eyes = null;
    this.changed();
  }

  /** The neck as marked on a still picture. The tracker looks for that same neck in the live one. */
  async setNeck(neck: MarkedNeck | null): Promise<void> {
    if (neck === this.neck) return;
    this.neck = neck;
    const still = neck && await fetch(neck.still).then((r) => r.blob()).then((b) => createImageBitmap(b)).catch(() => null);
    if (this.neck === neck) this.send({ type: 'neck', corners: neck?.corners ?? null, still }, still ? [still] : []);
  }

  /** The current picture as a small file, for marking the neck on. */
  photo(): string {
    const v = this.video!;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.9);
  }

  setMask(on: boolean): void {
    this.wantMask = on;
    if (!on) this.mask = null;
  }

  /** The eyes are only looked for while something is drawn on them. */
  setEyes(on: boolean): void {
    this.wantEyes = on;
    if (!on) this.eyes = null;
  }

  private send(m: VisionMessage, transfer: Transferable[] = []): void {
    this.worker?.postMessage(m, transfer);
  }

  private changed(): void {
    for (const l of this.listeners) l();
  }

  private reply(m: VisionReply): void {
    if (m.type === 'result') {
      this.busy = false;
      this.latest = m;
      if (m.mask) {
        this.mask = m.mask;
        this.maskVersion++;
      }
      if (m.eyes !== undefined && this.wantEyes) this.eyes = { eyes: m.eyes, time: m.time };
      return;
    }
    this.status = m.type === 'ready' ? 'ready' : 'failed';
    this.changed();
  }

  private readonly tick = (): void => {
    this.loop = requestAnimationFrame(this.tick);
    const v = this.video!;
    const now = performance.now();
    if (this.busy || this.status !== 'ready' || v.readyState < 2 || now - this.lastSent < 28) return;
    this.busy = true;
    this.lastSent = now;
    createImageBitmap(v).then(
      (bitmap) => {
        this.maskTurn = !this.maskTurn;
        this.send({ type: 'frame', bitmap, time: now, mask: this.wantMask && this.maskTurn, eyes: this.wantEyes && !this.maskTurn }, [bitmap]);
      },
      () => {
        this.busy = false;
      },
    );
  };
}

export const camera = new Camera();

/** The fretting hand's fingertips on the neck, or null when they are not clearly there. */
export function fingersOn(r: Pick<VisionResult, 'hands' | 'neck'> | null): { fingers: Finger[]; points: Point[] } | null {
  if (!r?.neck || r.neck.lost || r.neck.confidence < 0.25) return null;
  const back: Mat3 | null = invert(r.neck.transform);
  if (!back) return null;
  let best: { fingers: Finger[]; points: Point[]; score: number } | null = null;
  for (const h of r.hands) {
    const fingers = TIPS.map((t, i) => {
      const n = apply(back, h.points[t].x, h.points[t].y);
      return { finger: i + 1, u: n.x, v: n.y, fret: Math.max(0, Math.ceil(fretAtU(n.x) - 0.12)), string: Math.max(1, Math.min(6, Math.round(stringAtV(n.y)))) };
    });
    const on = fingers.filter((f) => f.u > -0.1 && f.u < 1.35 && f.v > -0.45 && f.v < 1.7).length;
    if (on >= 3 && (!best || on > best.score)) best = { fingers, points: h.points, score: on };
  }
  return best;
}
