import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Score } from '../../src/lib/score';

const dir = fileURLToPath(new URL('../../../shared/scores/', import.meta.url));
export const scoreIds = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
export const loadScore = (id: string): Score => JSON.parse(readFileSync(`${dir}${id}.json`, 'utf8'));
