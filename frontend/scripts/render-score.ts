/**
 * Plays a shared score with the program's own string model and saves it as a WAV file.
 * Used by scripts/make-example.sh.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Score } from '../src/lib/score';
import { renderTake } from '../tests/support/render';

const [id, target] = process.argv.slice(2);
const score = JSON.parse(readFileSync(new URL(`../../shared/scores/${id}.json`, import.meta.url), 'utf8')) as Score;
const { samples, sampleRate } = renderTake(score, { sampleRate: 44100, lead: 0.4, tail: 0.8, drive: 0.4, jitter: 0.006, seed: 11 });
let peak = 0;
for (const v of samples) peak = Math.max(peak, Math.abs(v));
const wav = Buffer.alloc(44 + samples.length * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + samples.length * 2, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples.length * 2, 40);
samples.forEach((v, i) => wav.writeInt16LE(Math.round((v / peak) * 0.85 * 32767), 44 + i * 2));
writeFileSync(target, wav);
