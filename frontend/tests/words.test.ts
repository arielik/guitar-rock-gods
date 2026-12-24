import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import es from '../src/i18n/es.json';
import { tips } from '../src/i18n/tips';
import { lessons } from '../src/lib/lessons';

type Tree = { [k: string]: string | Tree };
const flat = (t: Tree, at = ''): [string, string][] => Object.entries(t).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v] as [string, string]] : flat(v, `${at}${k}.`)));
const english = new Map(flat(en));
const spanish = new Map(flat(es));
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('both languages', () => {
  it('have the same texts, with the same blanks to fill', () => {
    expect([...spanish.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [k, v] of english) expect(holes(spanish.get(k)!), k).toEqual(holes(v));
  });

  it('have tips for every lesson', () => {
    for (const l of lessons) expect(tips[l.id]?.length, l.id).toBeGreaterThan(0);
    for (const list of Object.values(tips)) for (const x of list) expect(x.en && x.es).toBeTruthy();
  });

  it('speak Argentine Spanish', () => {
    const peninsular = /(?<!\p{L})(tú|ti|contigo|puedes|quieres|tienes|eres|haz|pon|pulsa|toca tu|intenta|elige|vuelve|escucha tu|vosotros|ordenador|móvil|pastillas?|vale|aquí)(?!\p{L})/iu;
    const all = [...spanish, ...Object.entries(tips).flatMap(([id, list]) => list.map((x) => [id, x.es] as const))];
    for (const [k, v] of all) expect(v, k).not.toMatch(peninsular);
  });

  it('have no text that the program never shows', () => {
    const files = readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const code = files.map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');
    // Keys put together from parts, such as `youtube.step.${step}`.
    const built = [...code.matchAll(/`([\w.]+)\$\{/g)].map((m) => m[1]);
    const unused = [...english.keys()].filter((k) => !code.includes(`'${k}'`) && !built.some((b) => k.startsWith(b)));
    expect(unused).toEqual([]);
  });
});
