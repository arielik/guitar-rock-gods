/**
 * Everything that looks at pixels: hands, the player's outline and the neck.
 * It takes one frame at a time. While it is busy the page skips frames, so sound is never held up.
 */
import { FaceDetector, FilesetResolver, HandLandmarker, ImageSegmenter, type Detection } from '@mediapipe/tasks-vision';
import { eyesFrom, type Eyes } from './face';
import { apply, invert, neckTransform, type Mat3, type Point } from './geometry';
import { NeckTracker, type Gray } from './tracker';

export interface VisionRequest {
  type: 'frame';
  bitmap: ImageBitmap;
  time: number;
  mask: boolean;
  eyes: boolean;
}

export type VisionMessage =
  | { type: 'init'; base: string }
  /** `still` is the picture the corners were marked on. */
  | { type: 'neck'; corners: Point[] | null; still: ImageBitmap | null }
  | VisionRequest;

export interface Hand {
  /** 21 points, as shares of the frame. */
  points: Point[];
}

export interface VisionResult {
  type: 'result';
  time: number;
  hands: Hand[];
  neck: { transform: Mat3; confidence: number; lost: boolean } | null;
  mask: { data: Uint8Array; width: number; height: number } | null;
  /** Left out when nobody asked for the eyes. Null when no face was found. */
  eyes?: Eyes | null;
  /** Milliseconds spent on this frame. */
  cost: number;
}

export type VisionReply = VisionResult | { type: 'ready'; hands: boolean; mask: boolean } | { type: 'failed'; reason: string };

const W = 640;
let landmarker: HandLandmarker | null = null;
let segmenter: ImageSegmenter | null = null;
let detector: FaceDetector | null = null;
/** The last face, in pixels of the frame. */
let face: { x: number; y: number; size: number } | null = null;
let faceCrop: OffscreenCanvasRenderingContext2D | null = null;
const FACE_CROP = 256;
/** Looks since the whole picture was last searched, and where the player stands in it. */
let looks = 0;
let middle = 0.5;
const tracker = new NeckTracker();
let wanted: { neck: Mat3; still: ImageBitmap } | null = null;
let small: OffscreenCanvasRenderingContext2D | null = null;
let crop: OffscreenCanvasRenderingContext2D | null = null;
let lastTime = 0;
let lastNeck: Mat3 | null = null;
let misses = 0;
const CROP = 512;
/** Side of the crop, in neck lengths up to the 12th fret. 0 is the whole frame. The next one is tried when no hand is found. */
const ZOOMS = [2, 2.6, 0];

async function init(base: string): Promise<void> {
  const wasm = (await import(/* @vite-ignore */ `${base}/mediapipe/vision_wasm_module_internal.js`)) as { default: unknown };
  // The library uses up this global each time it starts a model, and a cached import does not set it again.
  const reload = () => {
    (self as unknown as { ModuleFactory: unknown }).ModuleFactory = wasm.default;
  };
  const files = await FilesetResolver.forVisionTasks(`${base}/mediapipe`, true);
  const options = (delegate: 'GPU' | 'CPU', model: string) => ({ baseOptions: { modelAssetPath: `${base}/models/${model}`, delegate }, runningMode: 'VIDEO' as const });
  for (const delegate of ['GPU', 'CPU'] as const) {
    try {
      reload();
      landmarker ??= await HandLandmarker.createFromOptions(files, {
        ...options(delegate, 'hand_landmarker.task'), numHands: 2, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45,
      });
      reload();
      segmenter ??= await ImageSegmenter.createFromOptions(files, { ...options(delegate, 'selfie_segmenter.tflite'), outputConfidenceMasks: true, outputCategoryMask: false });
      break;
    } catch (e) {
      if (delegate === 'CPU' && !landmarker) throw e;
    }
  }
  try {
    reload();
    detector = await FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${base}/models/face_detector.tflite`, delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.4,
    });
  } catch {
    // The eyes then stay as they are. Everything else works.
  }
}

function grayOf(bitmap: ImageBitmap): Gray {
  const h = Math.round((W * bitmap.height) / bitmap.width);
  if (!small || small.canvas.height !== h) small = new OffscreenCanvas(W, h).getContext('2d', { willReadFrequently: true });
  small!.drawImage(bitmap, 0, 0, W, h);
  const rgba = small!.getImageData(0, 0, W, h).data;
  const data = new Uint8Array(W * h);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { width: W, height: h, data };
}

/** With the neck known, looks only around it: the fretting hand is then larger in the picture. */
function findHands(bitmap: ImageBitmap, neck: Mat3 | null): Hand[] {
  if (!landmarker) return [];
  const { width, height } = bitmap;
  let box = { x: 0, y: 0, w: width, h: height };
  let source: ImageBitmap | OffscreenCanvas = bitmap;
  const zoom = ZOOMS[misses % ZOOMS.length];
  if (neck && zoom) {
    const a = apply(neck, 0, 0.5);
    const b = apply(neck, 1, 0.5);
    const side = zoom * Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
    box = { x: ((a.x + b.x) / 2) * width - side / 2, y: ((a.y + b.y) / 2) * height - side / 2, w: side, h: side };
    crop ??= new OffscreenCanvas(CROP, CROP).getContext('2d')!;
    const k = CROP / side;
    crop.fillRect(0, 0, CROP, CROP);
    crop.drawImage(bitmap, -box.x * k, -box.y * k, width * k, height * k);
    source = crop.canvas;
  }
  const found = landmarker.detectForVideo(source, lastTime);
  misses = found.landmarks.length ? 0 : misses + 1;
  return found.landmarks.map((l) => ({ points: l.map((p) => ({ x: (box.x + p.x * box.w) / width, y: (box.y + p.y * box.h) / height })) }));
}

/**
 * The face is small in the whole picture, too small to say where the eyes are. So it is first found there,
 * and then looked at again in a crop around it. While it is followed, the crop alone is enough.
 */
function findEyes(bitmap: ImageBitmap, hands: Hand[]): Eyes | null {
  if (!detector) return null;
  const { width, height } = bitmap;
  // Fingers on a neck can pass for a face, so one over the player's middle is preferred, and the search is repeated.
  if (++looks > 30) face = null;
  if (!face) {
    looks = 0;
    const worth = (d: Detection) => d.categories[0].score - 1.2 * Math.abs((d.boundingBox!.originX + d.boundingBox!.width / 2) / width - middle);
    const box = detector.detect(bitmap).detections.sort((a, b) => worth(b) - worth(a))[0]?.boundingBox;
    if (!box) return null;
    face = { x: box.originX + box.width / 2, y: box.originY + box.height / 2, size: box.width };
  }
  const side = face.size * 2.4;
  const x0 = face.x - side / 2;
  const y0 = face.y - side / 2;
  const k = FACE_CROP / side;
  faceCrop ??= new OffscreenCanvas(FACE_CROP, FACE_CROP).getContext('2d')!;
  faceCrop.fillRect(0, 0, FACE_CROP, FACE_CROP);
  faceCrop.drawImage(bitmap, -x0 * k, -y0 * k, width * k, height * k);
  const found = detector.detect(faceCrop.canvas).detections.sort((a, b) => b.categories[0].score - a.categories[0].score)[0];
  const box = found?.boundingBox;
  face = null;
  if (!box || found.categories[0].score < 0.5) return null;
  const near = { x: x0 + (box.originX + box.width / 2) / k, y: y0 + (box.originY + box.height / 2) / k, size: box.width / k };
  if (hands.some((h) => Math.hypot(h.points[9].x * width - near.x, h.points[9].y * height - near.y) < near.size * 0.5)) return null;
  face = near;
  return eyesFrom(found.keypoints.map((p) => ({ x: (x0 + p.x * side) / width, y: (y0 + p.y * side) / height })), near.size, bitmap);
}

function look(m: VisionRequest): void {
  const begin = performance.now();
  const { bitmap } = m;
  // MediaPipe insists on times that grow.
  lastTime = Math.max(lastTime + 1, Math.round(m.time));
  if (wanted) {
    const { neck: marked, still } = wanted;
    wanted = null;
    tracker.mark(grayOf(still), marked, findHands(still, marked).map((h) => h.points));
    still.close();
    lastTime++;
  }
  const hands = findHands(bitmap, lastNeck);

  const neck = tracker.ready ? tracker.track(grayOf(bitmap), hands.map((h) => h.points)) : null;

  lastNeck = neck && !neck.lost ? neck.transform : null;

  let mask: VisionResult['mask'] = null;
  if (m.mask && segmenter) {
    const r = segmenter.segmentForVideo(bitmap, lastTime);
    const c = r.confidenceMasks?.[0];
    if (c) {
      const f = c.getAsFloat32Array();
      const data = new Uint8Array(f.length);
      let sum = 0;
      let across = 0;
      for (let i = 0; i < f.length; i++) {
        data[i] = f[i] * 255;
        sum += f[i];
        across += f[i] * (i % c.width);
      }
      if (sum > f.length * 0.02) middle = across / sum / c.width;
      mask = { data, width: c.width, height: c.height };
    }
    r.close();
  }
  const eyes = m.eyes ? findEyes(bitmap, hands) : undefined;
  bitmap.close();
  const reply: VisionResult = { type: 'result', time: m.time, hands, neck, mask, eyes, cost: performance.now() - begin };
  self.postMessage(reply, mask ? { transfer: [mask.data.buffer] } : undefined);
}

self.onmessage = (e: MessageEvent<VisionMessage>) => {
  const m = e.data;
  if (m.type === 'init') {
    init(m.base).then(
      () => self.postMessage({ type: 'ready', hands: !!landmarker, mask: !!segmenter }),
      (error: unknown) => self.postMessage({ type: 'failed', reason: String(error) }),
    );
  } else if (m.type === 'neck') {
    const t = m.corners && neckTransform(m.corners);
    tracker.clear();
    lastNeck = null;
    wanted = t && invert(t) && m.still ? { neck: t, still: m.still } : null;
  } else look(m);
};
