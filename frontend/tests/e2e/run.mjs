/**
 * Plays the real program in a real browser, with a robot as the guitarist. Needs Playwright and `uv sync`.
 *   npm run build && npm run e2e            everything
 *   npm run e2e -- play                     only the scenes whose name contains "play"
 *   SHOTS=folder npm run e2e                also saves pictures
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const { chromium } = createRequire('/')('playwright');
const PORT = 8123;
const url = `http://localhost:${PORT}`;
const only = process.argv[2] ?? '';
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const curriculum = JSON.parse(readFileSync(`${root}shared/curriculum.json`, 'utf8'));
const lessons = curriculum.stages.flatMap((s) => s.lessons);
const loadScore = (id) => JSON.parse(readFileSync(`${root}shared/scores/${id}.json`, 'utf8'));
const hz = (score, n, up = 0) => 440 * 2 ** ((score.tuning.midi[n.string - 1] + n.fret + up - 69) / 12);

const bundle = await build({
  configFile: false, logLevel: 'error', root: `${root}frontend`,
  build: { write: false, rolldownOptions: { input: `${root}frontend/tests/e2e/robot.ts`, output: { format: 'iife' } } },
});
const robot = [bundle].flat()[0].output[0].code;

const same = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
const settings = (lang, more = {}) => ({ 'grg.settings': { lang, soundChecked: true, ...more } });

/** Starts play mode and has the robot play the score, changed by `edit`. Returns the saved result. */
async function take(page, lesson, { edit = (n) => n, late = 0, speed = 100 } = {}) {
  const score = loadScore(lesson.score);
  await page.goto(`${url}/#/lesson/${lesson.id}`);
  await page.locator('input[type=range]').fill(String(speed));
  await page.getByRole('button', { name: /^(Tocar a tiempo|Play in time)/ }).click();
  await page.waitForFunction(() => window.robot.clicks.length > 0);
  const rate = speed / 100;
  const plan = score.notes.flatMap((n, i) => {
    const e = edit(n, i);
    return e ? [{ time: n.startTime / rate + late, hz: hz(score, e), seconds: Math.min(2, (n.duration * 0.95) / rate) }] : [];
  });
  await page.evaluate(([hits, lead]) => {
    const start = window.robot.clicks[0] + lead + window.robot.delay();
    window.robot.play(hits.map((h) => ({ ...h, time: h.time + start })));
  }, [plan, (score.timeSignature[0] * 60) / score.bpm / rate]);
  await page.locator('dialog').waitFor({ timeout: (score.length / rate + 15) * 1000 });
  return page.evaluate((id) => JSON.parse(localStorage.getItem('grg.progress') ?? '{}').best?.[id], lesson.id);
}
const lesson = (id) => lessons.find((l) => l.id === id);

const scenes = {
  async 'play: a clean take passes and unlocks the next lesson'(page) {
    const best = await take(page, lesson('first-rock-riff'));
    same([best.passed, best.stars], [true, 3], 'result');
    await page.getByRole('button', { name: 'Lección siguiente' }).click();
    await page.waitForURL(/e-minor/);
  },
  async 'play: wrong frets and missing notes are named'(page) {
    const best = await take(page, lesson('ode-to-joy'), { edit: (n, i) => (i % 10 === 9 ? null : i % 6 === 4 ? { ...n, fret: n.fret + 1 } : n) });
    if (best.accuracy > 0.8 || best.accuracy < 0.6) throw new Error(`accuracy ${best.accuracy}`);
    const text = await page.locator('dialog').innerText();
    if (!/Tocaste el traste \d/.test(text)) throw new Error(text);
  },
  async 'play: a late player is told so'(page) {
    await take(page, lesson('open-strings'), { late: 0.09 });
    const text = await page.locator('dialog').innerText();
    if (!/Te atras[aá]s|atrasás/i.test(text)) throw new Error(text);
  },
  async 'wait: the music stops until the right note sounds'(page) {
    const l = lesson('first-frets');
    const score = loadScore(l.score);
    await page.goto(`${url}/#/lesson/${l.id}`);
    await page.getByRole('button', { name: /^Practicar con espera/ }).click();
    await page.waitForTimeout(700);
    const hits = [];
    let t = 0.1;
    score.notes.forEach((n, i) => {
      if (i === 2) hits.push({ time: (t += 0.42), hz: hz(score, n, 1), seconds: 0.38 });
      hits.push({ time: (t += 0.42), hz: hz(score, n), seconds: 0.38 });
    });
    await page.evaluate((p) => {
      const now = window.robot.now();
      window.robot.play(p.map((h) => ({ ...h, time: h.time + now })));
    }, hits);
    await page.locator('dialog').waitFor({ timeout: (t + 8) * 1000 });
    const text = await page.locator('dialog').innerText();
    if (!text.includes(`${score.notes.length - 1} de ${score.notes.length}`)) throw new Error(text);
  },
  async 'tools: the tuner hears flat, sharp and in tune'(page) {
    await page.goto(`${url}/#/tuner`);
    await page.getByRole('button', { name: 'Prender el micrófono' }).or(page.getByRole('button', { name: /micrófono/ })).first().click();
    await page.waitForTimeout(500);
    for (const [f, want] of [[107.5, /floja|Apretá/], [112.5, /tirante|Aflojá/], [110, /Afinada|afinada/]]) {
      await page.evaluate((x) => window.robot.play([{ time: window.robot.now() + 0.05, hz: x, seconds: 1.4 }]), f);
      await page.waitForTimeout(1050);
      const text = await page.locator('[aria-live=polite]').innerText();
      if (!want.test(text)) throw new Error(`${f} Hz: ${text}`);
      await page.waitForTimeout(700);
    }
  },
  async 'tools: the tab editor opens, corrects, saves and plays the example'(page) {
    await page.goto(`${url}/#/editor/offline-example`);
    const notes = page.locator('[data-note]');
    await notes.first().waitFor();
    const count = await notes.count();
    await notes.nth(2).click();
    await page.keyboard.press('Delete');
    same(await notes.count(), count - 1, 'after deleting');
    await page.keyboard.press('Control+z');
    same(await notes.count(), count, 'after undoing');
    await page.getByRole('button', { name: 'Reproducir' }).click();
    await page.getByRole('button', { name: 'Pausa' }).click();
    await page.getByRole('button', { name: 'Practicar' }).click();
    await page.getByRole('button', { name: /^Tocar a tiempo/ }).waitFor();
  },
  async 'camera: a run is filmed and can be watched again'(page) {
    await page.evaluate(() => localStorage.setItem('grg.settings', JSON.stringify({ lang: 'es', cameraOn: true })));
    await page.reload();
    await take(page, lesson('open-power-chords'));
    await page.getByRole('button', { name: 'Ver la repetición' }).click();
    for (const view of ['Mástil', 'Noche', 'Entera']) await page.getByRole('button', { name: view, exact: true }).click();
    await page.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0.3);
  },
  ...Object.fromEntries(['es', 'en'].flatMap((lang) => [[1440, 810], [390, 844]].map(([w, h]) => [`look: every screen in ${lang} at ${w}`, async (page) => {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((l) => localStorage.setItem('grg.settings', JSON.stringify({ lang: l })), lang);
    await page.reload();
    same(await page.evaluate(() => document.documentElement.lang), lang === 'es' ? 'es-AR' : 'en', 'page language');
    for (const path of ['', 'tuner', 'sound', 'camera', 'free', 'youtube', 'editor/offline-example', 'nothing', ...lessons.map((l) => `lesson/${l.id}`)]) {
      await page.goto(`${url}/#/${path}`);
      await page.waitForTimeout(path.startsWith('editor') || path === 'youtube' ? 250 : 60);
      const bad = await page.evaluate(() => {
        const wide = document.documentElement.scrollWidth > innerWidth + 1 ? 'wider than the screen' : '';
        const raw = document.body.innerText.match(/\b[a-z]+\.[a-z]+[A-Za-z0-9.]*\b(?<!json|txt|mid)|\{\w+\}|undefined|NaN/)?.[0] ?? '';
        return wide || (raw && !/youtube\.com|www\./.test(raw) ? `raw text ${raw}` : '') || (document.querySelector('h1') ? '' : 'no heading');
      });
      if (bad) throw new Error(`${path}: ${bad}`);
      if (shots) await page.screenshot({ path: `${shots}/${lang}-${w}-${path.replace('/', '-') || 'home'}.png` });
    }
  }]))),
};

const server = spawn(`${root}.venv/bin/python`, ['run.py', '--no-browser', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
for (let i = 0; i < 50 && !(await fetch(`${url}/api/status`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
let failed = 0;
try {
  const queue = Object.entries(scenes).filter(([name]) => name.includes(only));
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [name, run] = next;
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'es-AR' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // MediaPipe writes its notices where errors go.
      page.on('console', (m) => m.type() === 'error' && !/^INFO: |40[34]|422/.test(m.text()) && errors.push(m.text()));
      await page.addInitScript((s) => Object.entries(s).forEach(([k, v]) => localStorage.getItem(k) ?? localStorage.setItem(k, JSON.stringify(v))), settings('es'));
      await page.addInitScript(robot);
      try {
        await page.goto(url);
        await run(page);
        if (errors.length) throw new Error(errors[0]);
        console.log(`✓ ${name}`);
      } catch (e) {
        failed++;
        console.log(`✕ ${name}\n  ${e.message.split('\n').slice(0, 14).join('\n  ')}`);
      }
      await context.close();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
