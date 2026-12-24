/** Camera picture, flames and the straightened-neck magnifier, on the graphics card. */
import type { Eyes } from '../vision/face';
import type { Mat3 } from '../vision/geometry';
import { edgeOf, MAX_SPARKS, Sparks, SPARK_FLOATS } from './sparks';

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.1 + 7.0) + 0.2 * noise(p * 4.3 + 13.0); }`;

const LINE = `
float toLine(vec2 p, vec2 a, vec2 b) {
  p.x *= aspect; a.x *= aspect; b.x *= aspect;
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
  return length(p - a - ab * t);
}`;

/** Distance to an eye: 0 in its middle, 1 on its rim. An eye is a flat oval along the line between the two. */
const EYE = `
uniform vec4 eyes;       // both centres on the screen, y up
uniform vec4 eyeShape;   // half length, half height (screen heights), then the direction of the line
float toEye(vec2 p, vec2 eye) {
  vec2 d = (p - eye) * vec2(aspect, 1.0);
  return length(vec2(dot(d, eyeShape.zw), dot(d, vec2(-eyeShape.w, eyeShape.z))) / max(eyeShape.xy, 1e-4));
}`;

/**
 * Flames as moving heat. Each step carries the old heat upwards with some turbulence, cools it,
 * and adds new heat along the player's outline (red channel), the guitar neck (green) and the eyes (blue).
 */
const HEAT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D old;
uniform sampler2D mask;
uniform float time, warm, cold, burn, aspect, hasMask;
uniform vec4 fit;    // screen to picture
uniform vec4 neck;   // ends of the neck, y up
uniform vec4 box;    // drawn neck when there is no camera
${NOISE}
${LINE}
${EYE}
float outline(vec2 p) {
  if (hasMask > 0.5) {
    p = p * fit.xy + fit.zw;
    float m = texture(mask, vec2(p.x, 1.0 - p.y)).r;
    vec2 d = vec2(0.007 / aspect, 0.007) * 1.6;
    float n = 0.0;
    n += texture(mask, vec2(p.x + d.x, 1.0 - p.y)).r + texture(mask, vec2(p.x - d.x, 1.0 - p.y)).r;
    n += texture(mask, vec2(p.x, 1.0 - p.y - d.y)).r + texture(mask, vec2(p.x, 1.0 - p.y + d.y)).r;
    return smoothstep(0.08, 0.5, abs(m - n * 0.25) + m * (1.0 - m) * 1.6);
  }
  vec2 q = abs(p - 0.5 * (box.xy + box.zw)) - 0.5 * abs(box.zw - box.xy);
  float d = max(q.x * aspect, q.y);
  return smoothstep(0.012, 0.0, abs(d));
}
void main() {
  float n = fbm(vec2(uv.x * aspect * 5.0, uv.y * 5.0 - time * 1.5));
  float w = noise(vec2(uv.x * aspect * 13.0 + 3.0, uv.y * 11.0 - time * 2.6));
  vec2 from = uv + vec2((n - 0.5) * 0.014 / aspect, -0.0065 - 0.005 * w - 0.006 * hash(gl_FragCoord.xy * 0.017 + fract(time) * 7.0));
  vec2 heat = texture(old, from).rg;
  vec2 d = vec2(0.0028 / aspect, 0.0028);
  heat = heat * 0.6 + 0.1 * (texture(old, from + vec2(d.x, 0)).rg + texture(old, from - vec2(d.x, 0)).rg + texture(old, from + vec2(0, d.y)).rg + texture(old, from - vec2(0, d.y)).rg);
  // Around the drawn neck the flames stay low, or they would hide what there is to read.
  heat -= vec2((0.010 + 0.022 * w) * mix(2.6, 1.0, hasMask), 0.03 + 0.035 * w) + (1.0 - vec2(warm, cold)) * 0.03;
  float flicker = smoothstep(0.32, 0.72, n + 0.25 * w);
  float a = outline(uv) * warm * (0.45 + 0.75 * flicker);
  float line = toLine(uv, neck.xy, neck.zw);
  float b = cold * smoothstep(0.034, 0.016, abs(line - 0.026)) * (0.35 + 0.8 * flicker) * step(0.001, dot(neck, neck));
  // The fire of the eyes runs outwards, over the temples, and then up.
  vec2 side = (uv - 0.5 * (eyes.xy + eyes.zw)) * vec2(aspect, 1.0) / max(eyeShape.x, 1e-4);
  vec2 wind = vec2(clamp(side.x * 0.5, -1.0, 1.0) * 0.0058 / aspect, 0.0008 + 0.0034 * w);
  vec2 back = uv - wind - vec2(0.0, (n - 0.5) * 0.007);
  float e = texture(old, back).b * 0.7 + 0.15 * (texture(old, back + vec2(0.0, d.y)).b + texture(old, back - vec2(0.0, d.y)).b);
  e -= 0.012 + 0.075 * w * w + 0.03 * smoothstep(0.5, 0.3, n) + (1.0 - burn) * 0.05;
  float rim = min(toEye(uv, eyes.xy), toEye(uv, eyes.zw));
  e = max(e, burn * smoothstep(1.35, 0.7, rim) * (0.72 + 0.4 * flicker));
  color = vec4(clamp(vec3(max(heat, vec2(a, b)), e), 0.0, 1.0), 1.0);
}`;

const MAIN = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D video;
uniform sampler2D mask;
uniform sampler2D heat;
uniform float hasVideo, hasMask, time, dim, aspect, burn, power;
uniform vec4 fit;        // picture = screen * fit.xy + fit.zw, already mirrored
uniform vec4 lens;       // centre and radius in shares of the height, w: opacity
uniform mat3 toVideo;    // lens to picture
uniform vec4 neck;       // ends of the neck, y up
${NOISE}
${LINE}
${EYE}
vec3 fire(float h) {
  vec3 c = mix(vec3(0.0), vec3(0.75, 0.09, 0.01), smoothstep(0.02, 0.3, h));
  c = mix(c, vec3(1.0, 0.46, 0.05), smoothstep(0.25, 0.55, h));
  c = mix(c, vec3(1.0, 0.86, 0.36), smoothstep(0.5, 0.8, h));
  return mix(c, vec3(1.0, 0.98, 0.86), smoothstep(0.8, 1.0, h));
}
vec3 ice(float h) { return mix(vec3(0.0), vec3(0.03, 0.42, 0.95), smoothstep(0.02, 0.4, h)) + vec3(0.3, 0.75, 0.7) * smoothstep(0.45, 1.0, h); }
void main() {
  vec2 p = uv * fit.xy + fit.zw;
  vec3 c;
  vec3 h = texture(heat, uv).rgb;
  if (hasVideo > 0.5) {
    c = texture(video, vec2(p.x, 1.0 - p.y)).rgb;
    float g = dot(c, vec3(0.3, 0.6, 0.1));
    c = mix(vec3(g), c, 0.92) * mix(1.0, 0.8, dim);
    float left = smoothstep(0.52, 0.0, uv.x);
    float low = smoothstep(0.36, 0.05, uv.y);
    c *= 1.0 - dim * 0.86 * left;
    c *= 1.0 - dim * 0.84 * low;
    c = mix(c, vec3(0.015, 0.03, 0.05), dim * 0.35 * max(left, low));
  } else {
    float r = length((uv - vec2(0.62, 0.66)) * vec2(aspect, 1.3));
    c = mix(vec3(0.052, 0.068, 0.092), vec3(0.018, 0.022, 0.033), smoothstep(0.0, 1.1, r));
    c += 0.012 * (fbm(uv * vec2(aspect, 1.0) * 3.0 + time * 0.03) - 0.5);
  }
  float person = hasMask > 0.5 ? smoothstep(0.4, 0.75, texture(mask, vec2(p.x, 1.0 - p.y)).r) : 0.0;
  vec3 f = fire(h.r);
  c = mix(c, c * 0.45, smoothstep(0.15, 0.7, h.r) * (1.0 - person));
  c += f * (1.0 - 0.88 * person);
  c += ice(h.g) * 0.62 * (1.0 - 0.8 * h.r);
  if (burn > 0.0) {
    // Embers on the clothes: below the face and away from the guitar.
    float chin = 0.5 * (eyes.y + eyes.w) - eyeShape.y * 15.0;
    float cloth = person * smoothstep(chin, chin - 0.06, uv.y) * smoothstep(0.10, 0.22, toLine(uv, neck.xy, neck.zw));
    vec2 q = vec2(uv.x * aspect * 5.5, uv.y * 3.2 - time * 0.35);
    float ember = smoothstep(0.52, 0.8, fbm(q + 0.8 * noise(q * 1.7 - time * 0.5)));
    c += fire(0.58 * ember * cloth * burn) * 0.6;
    float d = min(toEye(uv, eyes.xy), toEye(uv, eyes.zw));
    c += vec3(1.0, 0.36, 0.05) * burn * (0.30 * exp(-d * 0.55) + 0.10 * exp(-d * 0.2));
    vec3 e = fire(h.b);
    c = mix(c, e, smoothstep(0.08, 0.45, h.b));
    float beat = 0.92 + 0.08 * sin(time * 23.0);
    c = mix(c, vec3(1.0, 0.97, 0.82), burn * beat * smoothstep(1.0, 0.62, d));
  }

  vec2 q = vec2(uv.x * aspect, uv.y) - lens.xy;
  float d = length(q) / max(lens.z, 1e-4);
  if (lens.w > 0.0 && d < 1.0) {
    vec3 n = toVideo * vec3(q / lens.z, 1.0);
    vec2 s = n.xy / n.z;
    vec3 v = texture(video, s).rgb;
    float inside = step(0.0, s.x) * step(s.x, 1.0) * step(0.0, s.y) * step(s.y, 1.0);
    v = mix(vec3(0.03, 0.04, 0.05), v, inside);
    v *= mix(1.12, 0.35, smoothstep(0.35, 1.0, d));
    c = mix(c, v, lens.w * smoothstep(1.0, 0.985, d));
  }
  color = vec4(c, 1.0);
}`;

/** One glowing streak per spark, stretched along its way. */
const SPARK_VERTEX = `#version 300 es
layout(location = 0) in vec4 body;
layout(location = 1) in vec3 way;
uniform float aspect;
out vec2 at;
out float light;
out float across;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  // Room around the core for its glow.
  vec2 p = body.xy + way.xy * at.x * (body.z + 2.0 * body.w) + vec2(-way.y, way.x) * at.y * 3.0 * body.w;
  light = way.z;
  across = p.x / aspect;
  gl_Position = vec4(p.x / aspect * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;
const SPARK = `#version 300 es
precision highp float;
in vec2 at;
in float light;
in float across;
out vec4 color;
uniform float dim;
void main() {
  float d = length(at);
  float core = smoothstep(0.55, 0.15, d);
  float glow = pow(max(0.0, 1.0 - d), 2.0);
  // Dimmer over the panels, where there is something to read.
  float k = light * (1.0 - 0.8 * dim * smoothstep(0.4, 0.15, across));
  color = vec4((vec3(1.0, 0.72, 0.3) * core + vec3(1.0, 0.3, 0.04) * glow * 0.8) * k, 1.0);
}`;

interface EyeUniforms {
  centres: number[];
  shape: number[];
  burn: number;
}

export interface GlFrame {
  time: number;
  video: HTMLVideoElement | null;
  mask: { data: Uint8Array; width: number; height: number; version: number } | null;
  mirrored: boolean;
  /** 0 to 1. */
  heat: number;
  /** The last stretch of a streak, 0 to 1: sparks, embers and the eyes. */
  power: number;
  eyes: (Eyes & { presence: number }) | null;
  /** Darkening behind the panels, 0 to 1. */
  dim: number;
  /** Two ends of the neck in picture shares, y down. */
  neckLine: [number, number, number, number] | null;
  /** Drawn neck on screen, in shares, y down. */
  box: [number, number, number, number];
  lens: { x: number; y: number; r: number; opacity: number; toVideo: Mat3 } | null;
}

/** How a picture covers a screen. Shared with the overlay, so both agree on where things are. */
export function cover(screen: number, picture: number, focusY = 0.5): { w: number; h: number; x: number; y: number } {
  const w = Math.min(1, screen / picture);
  const h = Math.min(1, picture / screen);
  return { w, h, x: (1 - w) / 2, y: (1 - h) * focusY };
}

export class GlStage {
  private readonly gl: WebGL2RenderingContext;
  private readonly heatProgram: WebGLProgram;
  private readonly mainProgram: WebGLProgram;
  private readonly sparkProgram: WebGLProgram;
  private readonly plain: WebGLVertexArrayObject;
  private readonly sparkArray: WebGLVertexArrayObject;
  private readonly sparkBuffer: WebGLBuffer;
  private readonly sparks = new Sparks();
  private lastFrame = 0;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly videoTexture: WebGLTexture;
  private readonly maskTexture: WebGLTexture;
  private readonly buffers: { texture: WebGLTexture; frame: WebGLFramebuffer }[];
  private maskVersion = -1;
  private flip = 0;
  private steps = 0;
  private lastStep = 0;

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.plain = gl.createVertexArray();
    gl.bindVertexArray(this.plain);
    this.heatProgram = this.link(HEAT);
    this.mainProgram = this.link(MAIN);
    this.sparkProgram = this.link(SPARK, SPARK_VERTEX);
    this.sparkArray = gl.createVertexArray();
    this.sparkBuffer = gl.createBuffer();
    gl.bindVertexArray(this.sparkArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_SPARKS * SPARK_FLOATS * 4, gl.DYNAMIC_DRAW);
    for (const [at, size, offset] of [[0, 4, 0], [1, 3, 4]]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, SPARK_FLOATS * 4, offset * 4);
      gl.vertexAttribDivisor(at, 1);
    }
    gl.bindVertexArray(this.plain);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.videoTexture = this.texture();
    this.maskTexture = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    this.buffers = [0, 1].map(() => {
      const texture = this.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, HEAT_W, HEAT_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const frame = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, frame };
    });
  }

  /** Null on a computer without WebGL 2. The overlay then draws the camera by itself, without flames. */
  static create(canvas: HTMLCanvasElement): GlStage | null {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    try {
      return new GlStage(gl);
    } catch (e) {
      console.warn(e);
      return null;
    }
  }

  private link(fragment: string, vertex = VERTEX): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
    return program;
  }

  private texture(): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  private at(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    const key = `${program === this.heatProgram ? 'h' : program === this.mainProgram ? 'm' : 's'}${name}`;
    if (!this.uniforms.has(key)) this.uniforms.set(key, this.gl.getUniformLocation(program, name));
    return this.uniforms.get(key)!;
  }

  private bind(program: WebGLProgram, name: string, unit: number, texture: WebGLTexture): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.at(program, name), unit);
  }

  draw(f: GlFrame): void {
    const { gl } = this;
    const { width, height } = gl.canvas;
    const aspect = width / height;
    const live = !!f.video && f.video.readyState >= 2 && f.video.videoWidth > 0;
    if (live) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.videoTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, f.video!);
    }
    const fit = cover(aspect, live ? f.video!.videoWidth / f.video!.videoHeight : aspect);
    const sx = f.mirrored ? -fit.w : fit.w;
    const ox = f.mirrored ? 1 - fit.x : fit.x;
    const oy = 1 - fit.y - fit.h;
    const hasMask = live && !!f.mask;
    if (f.mask && f.mask.version !== this.maskVersion) {
      this.maskVersion = f.mask.version;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, f.mask.width, f.mask.height, 0, gl.RED, gl.UNSIGNED_BYTE, f.mask.data);
    }

    // The heat moves at a fixed pace, whatever the frame rate.
    this.steps = Math.min(3, this.steps + (f.time - this.lastStep) * 60);
    this.lastStep = f.time;
    const toScreen = (x: number, y: number): [number, number] => [(x - ox) / sx, (1 - y - oy) / fit.h];
    const eyes = live && f.eyes ? this.shapeEyes(f.eyes, f.power, aspect, fit.h, toScreen) : null;
    gl.useProgram(this.heatProgram);
    const h = this.heatProgram;
    gl.viewport(0, 0, HEAT_W, HEAT_H);
    gl.uniform1f(this.at(h, 'time'), f.time % 1000);
    gl.uniform1f(this.at(h, 'warm'), f.heat);
    gl.uniform1f(this.at(h, 'cold'), Math.min(1, f.heat * 1.4));
    gl.uniform1f(this.at(h, 'aspect'), aspect);
    gl.uniform1f(this.at(h, 'hasMask'), hasMask ? 1 : 0);
    gl.uniform4f(this.at(h, 'fit'), sx, fit.h, ox, oy);
    const line = f.neckLine ? [...toScreen(f.neckLine[0], f.neckLine[1]), ...toScreen(f.neckLine[2], f.neckLine[3])] : [0, 0, 0, 0];
    gl.uniform4fv(this.at(h, 'neck'), line);
    this.placeEyes(h, eyes);
    gl.uniform4f(this.at(h, 'box'), f.box[0], 1 - f.box[3], f.box[2], 1 - f.box[1]);
    this.bind(h, 'mask', 1, this.maskTexture);
    while (this.steps >= 1) {
      this.steps--;
      const from = this.buffers[this.flip];
      const to = this.buffers[1 - this.flip];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
      this.bind(h, 'old', 2, from.texture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.flip = 1 - this.flip;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    const m = this.mainProgram;
    gl.useProgram(m);
    this.bind(m, 'video', 0, this.videoTexture);
    this.bind(m, 'mask', 1, this.maskTexture);
    this.bind(m, 'heat', 2, this.buffers[this.flip].texture);
    gl.uniform1f(this.at(m, 'hasVideo'), live ? 1 : 0);
    gl.uniform1f(this.at(m, 'hasMask'), hasMask ? 1 : 0);
    gl.uniform1f(this.at(m, 'time'), f.time % 1000);
    gl.uniform1f(this.at(m, 'dim'), f.dim);
    gl.uniform1f(this.at(m, 'aspect'), aspect);
    gl.uniform4f(this.at(m, 'fit'), sx, fit.h, ox, oy);
    gl.uniform1f(this.at(m, 'power'), f.power);
    gl.uniform4fv(this.at(m, 'neck'), line);
    this.placeEyes(m, eyes);
    const l = live ? f.lens : null;
    gl.uniform4f(this.at(m, 'lens'), l ? l.x / height : 0, l ? 1 - l.y / height : 0, l ? l.r / height : 0, l ? l.opacity : 0);
    if (l) gl.uniformMatrix3fv(this.at(m, 'toVideo'), true, l.toVideo);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const box = f.box;
    this.sparks.step(Math.min(0.1, f.time - this.lastFrame), f.power, () => {
      let at: [number, number] | null = [box[0] + Math.random() * (box[2] - box[0]), 1 - box[1]];
      if (hasMask) {
        const p = edgeOf(f.mask!);
        at = p && toScreen(p.x, p.y);
      }
      return at && { x: at[0] * aspect, y: at[1] };
    });
    this.lastFrame = f.time;
    if (!this.sparks.count) return;
    const s = this.sparkProgram;
    gl.useProgram(s);
    gl.uniform1f(this.at(s, 'aspect'), aspect);
    gl.uniform1f(this.at(s, 'dim'), live ? f.dim : 0);
    gl.bindVertexArray(this.sparkArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sparks.data, 0, this.sparks.count * SPARK_FLOATS);
    gl.enable(gl.BLEND);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.sparks.count);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.plain);
  }

  /** From the picture to the screen: both centres, the size of the ovals and how strongly they burn. */
  private shapeEyes(e: Eyes & { presence: number }, power: number, aspect: number, fitH: number, toScreen: (x: number, y: number) => [number, number]): EyeUniforms {
    const p = [toScreen(e.a.x, e.a.y), toScreen(e.b.x, e.b.y)].sort((a, b) => a[0] - b[0]);
    const dx = (p[1][0] - p[0][0]) * aspect;
    const dy = p[1][1] - p[0][1];
    const apart = Math.hypot(dx, dy);
    const size = e.size / fitH;
    // Seen from the side the eyes come together and look narrower.
    const long = Math.max(0.1 * size, Math.min(0.17 * size, apart * 0.4));
    const flat = apart < 0.12 * size;
    return { centres: [...p[0], ...p[1]], shape: [long, 0.075 * size, flat ? 1 : dx / apart, flat ? 0 : dy / apart], burn: power * e.presence };
  }

  private placeEyes(program: WebGLProgram, e: EyeUniforms | null): void {
    const { gl } = this;
    gl.uniform4fv(this.at(program, 'eyes'), e?.centres ?? [-9, -9, -9, -9]);
    gl.uniform4fv(this.at(program, 'eyeShape'), e?.shape ?? [0.01, 0.01, 1, 0]);
    gl.uniform1f(this.at(program, 'burn'), e?.burn ?? 0);
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

const HEAT_W = 384;
const HEAT_H = 216;
