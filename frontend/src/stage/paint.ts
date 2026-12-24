/** Everything drawn over the picture: panels, neck, tab. All of it comes from the session and the camera. */
import type { NoteState, Session } from '../game/session';
import type { Target } from '../game/judge';
import { CENTS_TOLERANCE } from '../game/judge';
import { hzToMidi, letterOf, noteName, octaveOf, type Lang } from '../lib/music';
import { barCount, barStart, beatsPerBar, beatToTime, has, timeToBeat } from '../lib/score';
import type { Finger } from '../vision/camera';
import { apply, fretU, invert, multiply, pressU, stringV, type Mat3, type Point } from '../vision/geometry';
import { cover } from './gl';

export const MINT = '#7cf5d6';
export const AMBER = '#ffc24d';
export const RED = '#ff6b6b';
export const FINGER_COLOURS = ['', '#5bc8ff', '#c39bff', '#ff9f5b', '#8df58d'];
const SANS = '"Inter Variable", system-ui, sans-serif';
const MONO = '"JetBrains Mono Variable", ui-monospace, monospace';

export interface Labels {
  tuning: string;
  pitch: string;
  tab: string;
  open: string;
  fret: string;
  neckLost: string;
  ready: string;
  down: string;
  up: string;
  chord: string;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  w: number;
  h: number;
  narrow: boolean;
  tab: Box;
  neck: Box;
  lens: { x: number; y: number; r: number };
  left: number;
}

export function layoutFor(w: number, h: number): Layout {
  const narrow = w < 900;
  const tabHeight = Math.min(210, Math.max(150, h * 0.26));
  const tab = { x: 0, y: h - tabHeight, w, h: tabHeight };
  const left = narrow ? 16 : 32;
  const top = narrow ? 200 : 112;
  const neckX = narrow ? 16 : 330;
  const space = tab.y - top - 64;
  const neckH = Math.max(90, Math.min(250, space * 0.62));
  const neck = { x: neckX, y: top + Math.max(0, (space - neckH) * 0.42), w: w - neckX - (narrow ? 16 : 48), h: neckH };
  const r = Math.min(108, h * 0.13);
  return { w, h, narrow, tab, neck, left, lens: { x: left + r, y: 112 + r, r } };
}

/** Which frets the drawn neck shows. */
export function fretWindow(targets: Target[], extra: number[] = []): [number, number] {
  const frets = [...targets.flatMap((t) => t.notes.map((n) => n.fret)), ...extra].filter((f) => f > 0);
  if (!frets.length) return [0, 5];
  const lo = Math.min(...frets);
  const hi = Math.max(...frets);
  const from = lo <= 4 || targets.some((t) => t.notes.some((n) => n.fret === 0)) ? 0 : lo - 2;
  return [from, Math.max(from + 5, hi + 1)];
}

export interface Scene {
  session: Session;
  layout: Layout;
  labels: Labels;
  lang: Lang;
  leftHanded: boolean;
  /** Audio clock and score time. */
  now: number;
  time: number;
  frets: [number, number];
  reduceMotion: boolean;
  camera: {
    aspect: number;
    neck: Mat3 | null;
    lost: boolean;
    points: Point[] | null;
    fingers: Finger[] | null;
    mirrored: boolean;
    lensU: number;
  } | null;
}

/** Remembers where each drawn finger was, so that it glides. */
export class HandMemory {
  readonly tips = [1, 2, 3, 4].map(() => ({ x: NaN, y: NaN, down: 0 }));
}

type Ctx = CanvasRenderingContext2D;

const text = (g: Ctx, s: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'left', base: CanvasTextBaseline = 'alphabetic') => {
  g.font = font;
  g.fillStyle = fill;
  g.textAlign = align;
  g.textBaseline = base;
  g.fillText(s, x, y);
};

const circle = (g: Ctx, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
};

const line = (g: Ctx, x1: number, y1: number, x2: number, y2: number) => {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
};

const stateColour: Record<NoteState, string> = { right: MINT, nearly: '#ffe08a', wrong: RED, missed: '#8b95a5' };

export function paint(g: Ctx, s: Scene, memory: HandMemory): void {
  g.clearRect(0, 0, s.layout.w, s.layout.h);
  const showCamera = s.camera && s.session.options.mode !== 'demo';
  if (showCamera) paintCameraNeck(g, s);
  else paintDrawnNeck(g, s, memory);
  if (!s.layout.narrow) paintPanel(g, s, !!showCamera);
  if (s.session.options.mode === 'free' || !s.session.score) paintTape(g, s);
  else paintTab(g, s);
  if (s.session.countdown > 0) {
    const { w, h } = s.layout;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.8)';
    g.shadowBlur = 30;
    text(g, String(s.session.countdown), w * (s.layout.narrow ? 0.5 : 0.6), h * 0.44, `800 ${Math.min(220, h * 0.26)}px ${SANS}`, '#fff', 'center', 'middle');
    g.restore();
  }
}

const recent = (s: Scene, seconds = 1.1) => {
  const p = s.session.played;
  return p && s.now - p.time < seconds ? p : null;
};

/** Target on show, and the one after it. */
function upcoming(s: Scene): { now: Target | null; next: Target | null } {
  const { session } = s;
  const now = session.focus;
  if (!now) return { now: null, next: null };
  return { now, next: session.targets[now.index + 1] ?? null };
}

// ---- The player's own neck, in the camera picture ----

export function toScreen(s: { layout: Layout }, camera: NonNullable<Scene['camera']>, p: Point): Point {
  const { w, h } = s.layout;
  const fit = cover(w / h, camera.aspect);
  const x = (p.x - fit.x) / fit.w;
  return { x: (camera.mirrored ? 1 - x : x) * w, y: ((p.y - fit.y) / fit.h) * h };
}

function paintCameraNeck(g: Ctx, s: Scene): void {
  const cam = s.camera!;
  const { session, layout } = s;
  if (!cam.neck || cam.lost) {
    if (cam.lost) {
      const y = layout.tab.y - 40;
      g.font = `600 15px ${SANS}`;
      const w = g.measureText(s.labels.neckLost).width + 28;
      // On its own dark plate, or the flames swallow it.
      g.fillStyle = 'rgba(6,9,14,.82)';
      g.beginPath();
      g.roundRect(layout.w / 2 - w / 2, y - 21, w, 32, 10);
      g.fill();
      text(g, s.labels.neckLost, layout.w / 2, y, `600 15px ${SANS}`, AMBER, 'center');
    }
    return;
  }
  const at = (u: number, v: number) => toScreen(s, cam, apply(cam.neck!, u, v));
  g.save();
  g.lineCap = 'round';

  g.lineWidth = 1;
  g.strokeStyle = 'rgba(124,245,214,.55)';
  for (const v of [-0.02, 1.02]) {
    const a = at(0, v);
    const b = at(1.5, v);
    line(g, a.x, a.y, b.x, b.y);
  }
  for (let f = 0; f <= 24; f++) {
    const a = at(fretU(f), 0);
    const b = at(fretU(f), 1);
    g.strokeStyle = f === 0 || f === 12 ? 'rgba(124,245,214,.8)' : 'rgba(124,245,214,.22)';
    line(g, a.x, a.y, b.x, b.y);
  }
  for (const f of [3, 5, 7, 9, 12]) {
    const p = at((fretU(f - 1) + fretU(f)) / 2, -0.45);
    text(g, String(f), p.x, p.y, `600 11px ${MONO}`, 'rgba(210,255,244,.75)', 'center', 'middle');
  }

  if (cam.points) {
    g.strokeStyle = 'rgba(124,245,214,.8)';
    g.fillStyle = '#eafff9';
    for (const chain of [[6, 7, 8], [10, 11, 12], [14, 15, 16], [18, 19, 20]]) {
      const q = chain.map((i) => toScreen(s, cam, cam.points![i]));
      g.lineWidth = 1.6;
      g.beginPath();
      q.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
      circle(g, q[2].x, q[2].y, 3);
      g.fill();
    }
  }

  // Where to press.
  const { now, next } = upcoming(s);
  const size = Math.max(9, Math.min(17, Math.hypot(at(0, 0).x - at(0, 1).x, at(0, 0).y - at(0, 1).y) * 0.22));
  if (session.running && session.score) {
    const marks = (t: Target, strong: boolean) => {
      for (const n of t.notes) {
        const p = at(n.fret ? pressU(n.fret) : -0.035, stringV(n.string));
        const colour = n.finger ? FINGER_COLOURS[n.finger] : '#fff';
        g.globalAlpha = strong ? 1 : 0.4;
        circle(g, p.x, p.y, strong ? size : size * 0.7);
        g.fillStyle = 'rgba(6,10,14,.72)';
        g.fill();
        g.lineWidth = strong ? 2.6 : 1.5;
        g.strokeStyle = colour;
        g.stroke();
        text(g, n.fret ? String(n.finger ?? n.fret) : '0', p.x, p.y + 0.5, `700 ${Math.round(size * (strong ? 1.05 : 0.8))}px ${SANS}`, colour, 'center', 'middle');
      }
      g.globalAlpha = 1;
    };
    const waiting = session.options.mode === 'wait';
    if (next && !waiting) marks(next, false);
    if (now) marks(now, true);
  }

  const p = recent(s);
  if (p) {
    const fade = Math.max(0, 1 - (s.now - p.time) / 1.1);
    const colour = p.ok ? AMBER : RED;
    const others = p.ok && now && now.notes.length > 1 ? now.notes : [{ string: p.string, fret: p.fret }];
    for (const n of others) {
      const a = at(n.fret ? pressU(n.fret) : 0, stringV(n.string));
      const b = at(1.86, stringV(n.string));
      g.shadowColor = colour;
      g.shadowBlur = 16;
      g.strokeStyle = colour;
      g.globalAlpha = 0.35 + 0.65 * fade;
      g.lineWidth = 3;
      line(g, a.x, a.y, b.x, b.y);
      g.shadowBlur = 0;
      circle(g, a.x, a.y, 6);
      g.fillStyle = '#fff';
      g.fill();
    }
    // Callout, away from the neck.
    const a = at(p.fret ? pressU(p.fret) : 0, stringV(p.string));
    const cx = Math.min(layout.w - 90, a.x + 74);
    const cy = Math.max(120, a.y - 96);
    g.globalAlpha = Math.min(1, fade * 2.5);
    g.lineWidth = 1.2;
    g.strokeStyle = colour;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(cx - 16, cy + 8);
    g.lineTo(cx - 4, cy + 8);
    g.stroke();
    g.shadowColor = 'rgba(0,0,0,.9)';
    g.shadowBlur = 14;
    drawNote(g, p.midi, cx, cy, 34, '#fff', colour);
    text(g, p.fret ? `${s.labels.fret} ${p.fret}` : s.labels.open, cx, cy + 20, `700 12px ${SANS}`, '#fff');
  }
  g.restore();
}

/** "C#" with its octave, as in the reference look. */
function drawNote(g: Ctx, midi: number, x: number, y: number, size: number, colour: string, accent: string): void {
  const l = letterOf(midi);
  text(g, l[0], x, y, `700 ${size}px ${SANS}`, colour);
  const w = g.measureText(l[0]).width;
  if (l[1]) text(g, '♯', x + w + 1, y - size * 0.42, `700 ${size * 0.55}px ${SANS}`, accent);
  text(g, String(octaveOf(midi)), x + w + 2, y + size * 0.08, `600 ${size * 0.42}px ${SANS}`, accent);
}

// ---- The drawn neck: demonstrations, and playing without a camera ----

function paintDrawnNeck(g: Ctx, s: Scene, memory: HandMemory): void {
  const { neck: b } = s.layout;
  const { session } = s;
  const [from, to] = s.frets;
  const u0 = from ? fretU(from) : 0;
  const u1 = fretU(to);
  const pad = from ? 0 : 34;
  const flip = (x: number) => (s.leftHanded ? 2 * b.x + b.w - x : x);
  const plain = (u: number) => b.x + pad + ((u - u0) / (u1 - u0)) * (b.w - pad - 74);
  const X = (u: number) => flip(plain(u));
  const Y = (string: number) => b.y + ((string - 0.5) / 6) * b.h;
  const press = (fret: number) => (fret ? X(fretU(fret - 1) + 0.6 * (fretU(fret) - fretU(fret - 1))) : flip(b.x + 14));
  const { now, next } = upcoming(s);

  g.save();
  const wood = g.createLinearGradient(0, b.y, 0, b.y + b.h);
  wood.addColorStop(0, '#2d1f24');
  wood.addColorStop(0.5, '#382830');
  wood.addColorStop(1, '#23181d');
  g.fillStyle = wood;
  g.strokeStyle = 'rgba(255,255,255,.12)';
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(b.x, b.y, b.w, b.h, 10);
  g.fill();
  g.stroke();

  const dot = (fret: number, y: number) => {
    circle(g, X((fretU(fret - 1) + fretU(fret)) / 2), y, 6);
    g.fillStyle = 'rgba(235,235,225,.32)';
    g.fill();
  };
  for (let f = from + 1; f <= to; f++) {
    if ([3, 5, 7, 9, 15, 17].includes(f)) dot(f, b.y + b.h / 2);
    if (f === 12) {
      dot(f, b.y + b.h * 0.3);
      dot(f, b.y + b.h * 0.7);
    }
    const x = X(fretU(f));
    g.strokeStyle = 'rgba(205,212,222,.62)';
    g.lineWidth = 3;
    line(g, x, b.y + 3, x, b.y + b.h - 3);
    text(g, String(f), X((fretU(f - 1) + fretU(f)) / 2), b.y - 14, `600 13px ${MONO}`, 'rgba(210,220,235,.65)', 'center');
  }
  if (!from) {
    g.strokeStyle = '#efe7d2';
    g.lineWidth = 7;
    line(g, X(0), b.y + 1, X(0), b.y + b.h - 1);
  }

  const p = recent(s, 1.2);
  const sounding = session.options.mode === 'demo' || !session.running ? now : null;
  for (let string = 1; string <= 6; string++) {
    const y = Y(string);
    const lit = sounding ? sounding.notes.find((n) => n.string === string) : p ? (p.ok && now && now.notes.length > 1 ? now.notes.find((n) => n.string === string) : p.string === string ? p : undefined) : undefined;
    const age = sounding ? s.time - sounding.time : p ? s.now - p.time : 9;
    const glow = lit && age >= 0 ? Math.max(0, 1 - age / 1.2) : 0;
    const shake = glow && !s.reduceMotion ? Math.sin(s.now * 90) * 1.6 * glow : 0;
    g.strokeStyle = 'rgba(214,220,228,.72)';
    g.lineWidth = 0.9 + string * 0.42;
    line(g, b.x, y, b.x + b.w, y);
    if (lit && glow > 0) {
      const a = lit.fret ? press(lit.fret) : X(u0);
      g.save();
      g.shadowColor = p && !p.ok && !sounding ? RED : AMBER;
      g.shadowBlur = 18;
      g.strokeStyle = g.shadowColor;
      g.globalAlpha = 0.3 + 0.7 * glow;
      g.lineWidth = 2 + string * 0.4;
      line(g, a, y + shake, flip(b.x + b.w), y + shake);
      g.restore();
    }
    text(g, letterOf(session.tuning[string - 1]), s.leftHanded ? b.x + b.w + 16 : b.x - 14, y, `600 13px ${MONO}`, 'rgba(210,220,235,.7)', 'center', 'middle');
  }

  if (session.score && now) {
    if (session.options.mode === 'demo' || !session.running) paintHand(g, s, memory, now, next, press, Y);
    const marks = (t: Target, strong: boolean) => {
      for (const n of t.notes) {
        const x = press(n.fret);
        const y = Y(n.string);
        const r = Math.min(17, b.h / 13) * (strong ? 1 : 0.72);
        const colour = n.finger ? FINGER_COLOURS[n.finger] : '#fff';
        g.globalAlpha = strong ? 1 : 0.42;
        circle(g, x, y, r);
        g.fillStyle = strong && n.fret ? colour : 'rgba(10,13,18,.85)';
        g.fill();
        g.lineWidth = 2.2;
        g.strokeStyle = colour;
        g.stroke();
        text(g, n.fret ? String(n.finger ?? n.fret) : '0', x, y + 1, `800 ${Math.round(r * 1.12)}px ${SANS}`, strong && n.fret ? '#0a0d12' : colour, 'center', 'middle');
      }
      g.globalAlpha = 1;
    };
    if (next && session.options.mode !== 'wait' && next.notes.some((n) => !now.notes.some((m) => m.string === n.string && m.fret === n.fret))) marks(next, false);
    marks(now, true);
    paintPick(g, s, now, flip(b.x + b.w - 38), Y);
  } else if (p) {
    circle(g, press(p.fret), Y(p.string), 15);
    g.fillStyle = AMBER;
    g.fill();
    text(g, String(p.fret), press(p.fret), Y(p.string) + 1, `800 16px ${SANS}`, '#0a0d12', 'center', 'middle');
  }
  if (now?.chordName && session.score) text(g, now.chordName, flip(b.x + b.w - 38), b.y - 14, `800 24px ${SANS}`, AMBER, 'center');
  g.restore();
}

function paintHand(g: Ctx, s: Scene, memory: HandMemory, now: Target, next: Target | null, press: (f: number) => number, Y: (s: number) => number): void {
  const { neck: b } = s.layout;
  // Late in a note the hand already travels to the next one.
  const left = next ? next.time - s.time : 9;
  const goal = next && left < Math.min(0.22, now.gapAfter * 0.45) ? next : now;
  const placed = goal.notes.filter((n) => n.fret && n.finger);
  const anchor = placed.length ? placed.reduce((a, n) => a + n.fret - n.finger! + 1, 0) / placed.length : null;
  const tips = memory.tips;
  const base = anchor ?? null;
  tips.forEach((tip, i) => {
    const n = placed.filter((x) => x.finger === i + 1).at(-1);
    const fret = n ? n.fret : base !== null ? Math.max(1, base + i) : null;
    const x = fret !== null ? pressBetween(press, fret) : Number.isNaN(tip.x) ? press(i + 1) : tip.x;
    const y = n ? Y(n.string) : b.y + b.h + 6;
    const k = Number.isNaN(tip.x) || s.reduceMotion ? 1 : 0.24;
    tip.x = Number.isNaN(tip.x) ? x : tip.x + (x - tip.x) * k;
    tip.y = Number.isNaN(tip.y) ? y : tip.y + (y - tip.y) * k;
    tip.down += ((n ? 1 : 0) - tip.down) * 0.3;
  });
  const centre = tips.reduce((a, t) => a + t.x / 4, 0);
  const wide = Math.min(44, b.h * 0.2);
  g.save();
  g.lineCap = 'round';
  const floor = b.y + b.h + 58;
  tips.forEach((tip, i) => {
    const kx = centre + (tip.x - centre) * 0.72;
    const shade = g.createLinearGradient(0, tip.y, 0, floor);
    shade.addColorStop(0, `rgba(226,186,160,${0.42 + 0.25 * tip.down})`);
    shade.addColorStop(1, 'rgba(226,186,160,0)');
    g.strokeStyle = shade;
    g.lineWidth = wide * (i === 3 ? 0.62 : 0.76);
    g.beginPath();
    g.moveTo(tip.x, tip.y + 4);
    g.quadraticCurveTo(tip.x + (kx - tip.x) * 0.2, (tip.y + floor) / 2, kx, floor);
    g.stroke();
  });
  g.restore();
}

const pressBetween = (press: (f: number) => number, f: number) => {
  const a = Math.floor(f);
  return press(a) + (press(a + 1) - press(a)) * (f - a);
};

/** The pick and which way it goes. An arrow, because tab puts the thin string on top and a moving hand would look upside down. */
function paintPick(g: Ctx, s: Scene, t: Target, x: number, Y: (s: number) => number): void {
  const strings = t.notes.map((n) => n.string);
  const y = (Y(Math.min(...strings)) + Y(Math.max(...strings))) / 2;
  const dir = t.notes[0].pickDirection;
  const since = s.time - t.time;
  const pulse = since >= 0 && since < 0.2 && !s.reduceMotion ? 1 + 0.35 * (1 - since / 0.2) : 1;
  g.save();
  g.translate(x, y);
  g.scale(pulse, pulse);
  g.fillStyle = AMBER;
  g.shadowColor = 'rgba(0,0,0,.6)';
  g.shadowBlur = 8;
  g.beginPath();
  g.moveTo(-15, -12);
  g.quadraticCurveTo(0, -19, 15, -12);
  g.quadraticCurveTo(14, 4, 0, 18);
  g.quadraticCurveTo(-14, 4, -15, -12);
  g.fill();
  g.shadowBlur = 0;
  if (dir) text(g, dir === 'down' ? '↓' : '↑', 0, -1, `800 18px ${SANS}`, '#1b1204', 'center', 'middle');
  g.restore();
  if (t.muted) text(g, 'P.M.', x, y + 34, `700 12px ${MONO}`, AMBER, 'center', 'middle');
}

// ---- Panel on the left ----

function paintPanel(g: Ctx, s: Scene, camera: boolean): void {
  const { session, layout, labels } = s;
  const x = layout.left;
  text(g, labels.tuning, x, 92, `700 12px ${SANS}`, '#fff');
  let lx = x + g.measureText(labels.tuning).width + 16;
  g.fillStyle = 'rgba(255,255,255,.3)';
  g.fillRect(lx - 8, 82, 1, 12);
  for (const m of [...session.tuning].reverse()) {
    text(g, letterOf(m), lx, 92, `600 12px ${MONO}`, MINT);
    lx += 18;
  }

  let y = 132;
  if (camera && s.camera?.neck && !s.camera.lost) {
    paintLens(g, s);
    y = layout.lens.y + layout.lens.r + 34;
  }

  const width = 236;
  const live = session.pitch.at(-1);
  const p = recent(s, 1.6);
  const hz = live && s.now - live.time < 0.5 ? live.hz : null;
  // A demonstration shows the note it plays; otherwise the panel shows what is heard.
  const demo = session.options.mode === 'demo' && session.running ? session.focus : null;
  const midi = demo ? Math.min(...demo.midis) : p ? p.midi : hz ? hzToMidi(hz) : null;
  if (midi !== null) {
    drawNote(g, midi, x, y + 38, 52, p && !p.ok ? RED : '#fff', AMBER);
    if (s.lang === 'es') text(g, noteName(midi, 'es').split(' ')[0], x + 92, y + 38, `600 20px ${SANS}`, 'rgba(255,255,255,.75)');
  } else text(g, '–', x, y + 38, `700 52px ${SANS}`, 'rgba(255,255,255,.25)');
  const chord = session.focus?.chordName;
  if (chord && session.score) {
    text(g, chord, x + width, y + 38, `800 30px ${SANS}`, AMBER, 'right');
    text(g, labels.chord, x + width, y + 6, `700 10px ${SANS}`, AMBER, 'right');
  }
  y += 66;
  if (session.options.mode === 'demo' || !session.pitch.length) return;
  if (y + 110 > layout.tab.y - 10) return;

  text(g, labels.pitch, x, y, `700 11px ${SANS}`, MINT);
  if (hz) {
    text(g, 'Hz', x + width, y, `500 11px ${SANS}`, 'rgba(255,255,255,.6)', 'right');
    text(g, hz.toFixed(0), x + width - 20, y, `700 14px ${MONO}`, '#fff', 'right');
  }
  const box = { x, y: y + 12, w: width, h: 52 };
  const seconds = 4;
  const lo = Math.min(...session.tuning) - 1;
  const want = session.running ? session.focus : null;
  if (want?.notes.length === 1) {
    const yy = box.y + box.h * (1 - (want.midis[0] - lo) / 40);
    const half = (CENTS_TOLERANCE / 100 / 40) * box.h + 2;
    g.fillStyle = 'rgba(255,194,77,.22)';
    g.fillRect(box.x, yy - half, box.w, half * 2);
  }
  g.strokeStyle = MINT;
  g.lineWidth = 1.6;
  let pen = false;
  g.beginPath();
  for (const q of session.pitch) {
    const px = box.x + box.w * (1 - (s.now - q.time) / seconds);
    if (px < box.x) continue;
    if (!q.hz) {
      pen = false;
      continue;
    }
    const py = box.y + box.h * (1 - Math.max(0, Math.min(1, (hzToMidi(q.hz) - lo) / 40)));
    if (pen) g.lineTo(px, py);
    else g.moveTo(px, py);
    pen = true;
  }
  g.stroke();
  const wy = box.y + box.h + 22;
  g.fillStyle = 'rgba(124,245,214,.5)';
  session.pitch.forEach((q, i) => {
    if (i % 3) return;
    const px = box.x + box.w * (1 - (s.now - q.time) / seconds);
    if (px < box.x) return;
    const a = Math.min(14, Math.sqrt(q.level) * 34);
    g.fillRect(px, wy - a, 1.5, a * 2);
  });
}

/** Half the width of the magnifier, in neck coordinates. */
export const LENS_U = 0.21;
/** A neck is about seven times longer (to the 12th fret) than it is wide. */
const LENS_V = LENS_U / 0.145;

/** Magnifier to picture: lens coordinates run from -1 to 1, with y up. */
export const lensToVideo = (neck: Mat3, u: number, leftHanded: boolean): Mat3 =>
  multiply(neck, [leftHanded ? -LENS_U : LENS_U, 0, u, 0, -LENS_V, 0.5, 0, 0, 1]);

function paintLens(g: Ctx, s: Scene): void {
  const { x, y, r } = s.layout.lens;
  const cam = s.camera!;
  const sign = s.leftHanded ? -1 : 1;
  const at = (u: number, v: number) => ({ x: x + (sign * (u - cam.lensU) * r) / LENS_U, y: y + ((v - 0.5) * r) / LENS_V });
  g.save();
  g.strokeStyle = 'rgba(190,245,232,.85)';
  g.lineWidth = 1.5;
  circle(g, x, y, r);
  g.stroke();
  circle(g, x, y, r - 1);
  g.clip();
  g.strokeStyle = 'rgba(124,245,214,.35)';
  g.lineWidth = 1;
  for (const v of [0, 1]) line(g, x - r, at(0, v).y, x + r, at(0, v).y);
  const { now } = upcoming(s);
  for (let f = 0; f <= 24; f++) {
    const a = at(fretU(f), 0);
    if (Math.abs(a.x - x) < r) line(g, a.x, a.y, a.x, at(0, 1).y);
    if (!f) continue;
    const c = at((fretU(f - 1) + fretU(f)) / 2, 0);
    if (Math.abs(c.x - x) > r * 0.82) continue;
    const hot = s.session.running && now?.notes.some((n) => n.fret === f);
    text(g, String(f), c.x, at(0, 1).y + r * 0.3, `${hot ? 800 : 500} ${hot ? 15 : 12}px ${MONO}`, hot ? AMBER : 'rgba(255,255,255,.75)', 'center', 'middle');
  }
  const back = cam.neck && invert(cam.neck);
  if (back && cam.points) {
    g.strokeStyle = MINT;
    g.lineWidth = 1.8;
    for (const chain of [[6, 7, 8], [10, 11, 12], [14, 15, 16], [18, 19, 20]]) {
      const q = chain.map((i) => {
        const n = apply(back, cam.points![i].x, cam.points![i].y);
        return at(n.x, n.y);
      });
      g.beginPath();
      q.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
      circle(g, q[2].x, q[2].y, 3.5);
      g.fillStyle = '#eafff9';
      g.fill();
    }
  }
  if (now && s.session.running && s.session.score) {
    for (const n of now.notes) {
      if (!n.fret) continue;
      const q = at(pressU(n.fret), stringV(n.string));
      circle(g, q.x, q.y, 9);
      g.strokeStyle = n.finger ? FINGER_COLOURS[n.finger] : '#fff';
      g.lineWidth = 2.4;
      g.stroke();
    }
  }
  const p = recent(s);
  if (p) {
    const q = at(p.fret ? pressU(p.fret) : 0, stringV(p.string));
    g.strokeStyle = g.shadowColor = p.ok ? AMBER : RED;
    g.shadowBlur = 12;
    g.lineWidth = 3;
    line(g, q.x, q.y, x + sign * r, q.y);
  }
  g.restore();
}

// ---- Tab ----

function tabFrame(g: Ctx, s: Scene): { y: (string: number) => number; line: number; start: number } {
  const { tab, narrow } = s.layout;
  const shade = g.createLinearGradient(0, tab.y - 30, 0, tab.y + 30);
  shade.addColorStop(0, 'rgba(5,8,12,0)');
  shade.addColorStop(1, 'rgba(5,8,12,.74)');
  g.fillStyle = shade;
  g.fillRect(0, tab.y - 30, tab.w, tab.h + 30);
  const top = tab.y + 24;
  const gap = (tab.h - 76) / 5;
  const y = (string: number) => top + (string - 1) * gap;
  const start = narrow ? 34 : 60;
  g.lineWidth = 1;
  for (let i = 1; i <= 6; i++) {
    g.strokeStyle = 'rgba(190,225,220,.3)';
    line(g, start, y(i), tab.w, y(i));
    text(g, letterOf(s.session.tuning[i - 1]), start - 18, y(i), `600 13px ${MONO}`, MINT, 'center', 'middle');
  }
  return { y, line: narrow ? 110 : 330, start };
}

function paintTab(g: Ctx, s: Scene): void {
  const { session, layout } = s;
  const score = session.score!;
  g.save();
  const { y, line: X0, start } = tabFrame(g, s);
  const minGap = Math.min(1, ...session.targets.map((t) => t.gapAfter));
  const perSecond = Math.min(250, Math.max(layout.narrow ? 80 : 118, 38 / minGap));
  const X = (t: number) => X0 + (t - s.time) * perSecond;
  const seen = (x: number) => x > start - 20 && x < layout.w + 40;
  g.beginPath();
  g.rect(start - 2, layout.tab.y - 10, layout.w, layout.tab.h + 10);
  g.clip();

  const range = session.options.range;
  if (range && session.running) {
    g.fillStyle = 'rgba(0,0,0,.45)';
    g.fillRect(start, y(1) - 18, Math.max(0, X(range.from) - 16 - start), y(6) - y(1) + 36);
    g.fillRect(X(range.to) - 16, y(1) - 18, layout.w, y(6) - y(1) + 36);
  }
  for (let bar = 0; bar <= barCount(score); bar++) {
    const x = X(barStart(score, bar)) - 16;
    if (!seen(x)) continue;
    g.strokeStyle = 'rgba(210,235,230,.5)';
    g.lineWidth = 1.2;
    line(g, x, y(1), x, y(6));
    if (bar < barCount(score)) text(g, String(bar + 1), x + 5, y(1) - 13, `600 11px ${MONO}`, 'rgba(210,235,230,.6)');
  }
  const first = Math.ceil(timeToBeat(score, Math.max(0, s.time - 3)));
  for (let b = first; b < first + 40; b++) {
    const t = beatToTime(score, b);
    if (t > score.length) break;
    if (b % beatsPerBar(score) === 0) continue;
    g.strokeStyle = 'rgba(210,235,230,.1)';
    line(g, X(t), y(1), X(t), y(6));
  }

  g.strokeStyle = AMBER;
  g.lineWidth = 2;
  g.shadowColor = AMBER;
  g.shadowBlur = 10;
  line(g, X0, y(1) - 14, X0, y(6) + 14);
  g.shadowBlur = 0;

  const focus = session.focus;
  let named = '';
  for (const t of session.targets) {
    const x = X(t.time);
    const tail = Math.max(...t.notes.map((n) => n.duration)) * perSecond;
    if (x + tail < start || x > layout.w + 40) {
      named = t.chordName ?? named;
      continue;
    }
    const state = session.states.get(t.index);
    const active = t === focus && (session.running || s.time > 0);
    const colour = state ? stateColour[state] : active ? AMBER : '#e8fff9';
    for (const n of t.notes) {
      const yy = y(n.string);
      g.globalAlpha = state === 'missed' ? 0.5 : 1;
      if (!t.muted) {
        g.strokeStyle = active || state ? colour : 'rgba(124,245,214,.5)';
        g.lineWidth = active ? 3 : 2;
        line(g, x + 10, yy, Math.max(x + 10, x + n.duration * perSecond - 8), yy);
      }
      const label = has(n, 'deadNote') ? 'x' : String(n.fret);
      const w = label.length > 1 ? 28 : 22;
      g.beginPath();
      g.roundRect(x - w / 2, yy - 11, w, 22, 8);
      g.fillStyle = active && !state ? AMBER : state === 'right' ? MINT : 'rgba(8,14,18,.96)';
      g.fill();
      g.strokeStyle = colour;
      g.lineWidth = state === 'wrong' ? 2.4 : 1.4;
      g.stroke();
      text(g, label, x, yy + 0.5, `700 14px ${MONO}`, (active && !state) || state === 'right' ? '#0a0d12' : colour, 'center', 'middle');
    }
    g.globalAlpha = 1;
    // Never colour alone: a sign says the same.
    const sign = state === 'right' ? '✓' : state === 'nearly' ? '~' : state === 'wrong' ? '✕' : state === 'missed' ? '–' : '';
    if (sign) text(g, sign, x, y(1) - 13, `800 13px ${SANS}`, colour, 'center');
    const n0 = t.notes[0];
    const low = y(6) + 24;
    if (n0.pickDirection) text(g, n0.pickDirection === 'down' ? '↓' : '↑', x, low, `700 14px ${SANS}`, 'rgba(255,255,255,.8)', 'center', 'middle');
    if (t.muted) text(g, 'P.M.', x, low + 15, `600 9px ${MONO}`, AMBER, 'center', 'middle');
    const art = has(n0, 'hammerOn') ? 'h' : has(n0, 'pullOff') ? 'p' : has(n0, 'slide') ? '/' : has(n0, 'bend') ? 'b' : has(n0, 'vibrato') ? '~~' : '';
    if (art) text(g, art, x - 20, y(n0.string) - 9, `700 12px ${MONO}`, AMBER, 'center');
    if (t.chordName && t.chordName !== named) text(g, t.chordName, x + 14, y(1) - 13, `800 15px ${SANS}`, AMBER);
    named = t.chordName ?? named;
  }
  g.restore();
}

function paintTape(g: Ctx, s: Scene): void {
  const { session, layout } = s;
  g.save();
  const { y, start } = tabFrame(g, s);
  const right = layout.w - 60;
  if (!session.tape.length) text(g, s.labels.ready, layout.w / 2, layout.tab.y + 6, `600 15px ${SANS}`, 'rgba(255,255,255,.75)', 'center');
  session.tape.forEach((p, i) => {
    const x = right - (s.now - p.time) * 90;
    if (x < start) return;
    const last = i === session.tape.length - 1;
    const colour = last ? AMBER : '#e8fff9';
    const w = p.fret > 9 ? 28 : 22;
    g.beginPath();
    g.roundRect(x - w / 2, y(p.string) - 11, w, 22, 8);
    g.fillStyle = last ? AMBER : 'rgba(8,14,18,.96)';
    g.fill();
    g.strokeStyle = colour;
    g.stroke();
    text(g, String(p.fret), x, y(p.string) + 0.5, `700 14px ${MONO}`, last ? '#0a0d12' : colour, 'center', 'middle');
  });
  g.restore();
}
