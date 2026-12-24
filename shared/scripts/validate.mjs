// node scripts/validate.mjs [file.json ...]   No arguments: checks every shared file.
// Needs ajv (npm i -D ajv).
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';

const root = new URL('../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const checkSchema = new Ajv({ allErrors: true, strict: false }).compile(read(new URL('score.schema.json', root)));
const EPS = 0.001;

export function validateScore(score) {
  if (!checkSchema(score)) return checkSchema.errors.map((e) => `${e.instancePath || '/'} ${e.message}`);
  const errors = [], ids = new Set(), last = {};
  let prev = null;
  for (const n of score.notes) {
    if (ids.has(n.id)) errors.push(`${n.id}: duplicate id`);
    ids.add(n.id);
    if (prev && n.startTime < prev.startTime) errors.push(`${n.id}: notes must be sorted by startTime`);
    if (prev && n.startTime === prev.startTime && n.string > prev.string) errors.push(`${n.id}: inside a chord, order from string 6 to string 1`);
    if (prev && n.startTime !== prev.startTime && n.startTime - prev.startTime < 0.005) errors.push(`${n.id}: chord notes must share exactly the same startTime`);
    const p = last[n.string];
    if (p && p.startTime + p.duration > n.startTime + EPS) errors.push(`${n.id}: overlaps ${p.id} on string ${n.string}`);
    if (n.fret === 0 && n.finger) errors.push(`${n.id}: an open string has no finger`);
    if (n.techniques?.some((x) => ['hammerOn', 'pullOff', 'slide'].includes(x)) && !p) errors.push(`${n.id}: needs an earlier note on the same string`);
    if (!!n.bendSemitones !== !!n.techniques?.includes('bend')) errors.push(`${n.id}: bend and bendSemitones go together`);
    if (n.startTime + n.duration > score.length + EPS) errors.push(`${n.id}: rings past the end`);
    last[n.string] = n; prev = n;
  }
  for (const s of score.sections ?? []) if (s.endTime <= s.startTime || s.endTime > score.length + EPS) errors.push(`section ${s.id}: bad range`);
  const b = score.beatTimes;
  if (b?.some((x, i) => i && x <= b[i - 1])) errors.push('beatTimes must increase');
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const files = args.length ? args : readdirSync(new URL('scores/', root)).filter((f) => f.endsWith('.json')).map((f) => fileURLToPath(new URL(`scores/${f}`, root)));
  let bad = 0; const seen = new Set();
  for (const f of files) {
    const s = read(f), e = validateScore(s); seen.add(s.id);
    if (!args.length && !f.endsWith(`/${s.id}.json`)) e.push('file name must match id');
    if (e.length) { bad++; console.error(`✗ ${f}\n  ${e.join('\n  ')}`); } else console.log(`✓ ${s.id}  ${s.notes.length} notes, ${s.length}s`);
  }
  if (!args.length) {
    const lessons = read(new URL('curriculum.json', root)).stages.flatMap((s) => s.lessons), ids = lessons.map((l) => l.id);
    if (new Set(ids).size !== ids.length) { bad++; console.error('✗ curriculum: duplicate lesson id'); }
    for (const l of lessons) if ((l.game === 'score') !== !!l.score || (l.score && !seen.has(l.score))) { bad++; console.error(`✗ curriculum: ${l.id} has no valid score`); }
    for (const id of seen) if (!lessons.some((l) => l.score === id)) { bad++; console.error(`✗ curriculum: score ${id} is unused`); }
    console.log(`${lessons.length} lessons, ${seen.size} scores`);
  }
  process.exit(bad ? 1 : 0);
}
