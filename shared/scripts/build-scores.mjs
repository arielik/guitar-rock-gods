// Writes scores/*.json. Exercises are written here in beats, because beats are readable; files store seconds.
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../scores/', import.meta.url);
const STANDARD = { name: 'Standard E', midi: [64, 59, 55, 50, 45, 40] };
const t = (en, es) => ({ en, es });
const round = (n) => Math.round(n * 10000) / 10000;

// n(string, fret, beat, beats, { f: finger, p: 'down'|'up', tech: [...] })
const n = (string, fret, beat, beats, o = {}) => ({ string, fret, beat, beats, ...o });
const chord = (shape, beat, beats, o = {}) => shape.map(([s, fr, f]) => n(s, fr, beat, beats, { ...o, f }));
const alt = (i) => (i % 2 ? 'up' : 'down');
const PM = ['palmMute'];

function write({ id, title, description, bpm, bars, difficulty, notes, chords = [], sections = [], license = 'original' }) {
  const sec = (beat) => round((beat * 60) / bpm);
  const sorted = notes.flat().sort((a, b) => a.beat - b.beat || b.string - a.string);
  const score = {
    schemaVersion: '1.0', id,
    metadata: { title, description, difficulty, source: 'exercise', license },
    bpm, timeSignature: [4, 4], tuning: STANDARD, length: sec(bars * 4),
    ...(sections.length && { sections: sections.map(([sid, name, from, to]) => ({ id: sid, name, startTime: sec((from - 1) * 4), endTime: sec(to * 4) })) }),
    ...(chords.length && { chords: chords.map(([name, beat, beats]) => ({ name, startTime: sec(beat), duration: sec(beats) })) }),
    notes: sorted.map((x, i) => ({
      id: `n${i + 1}`, string: x.string, fret: x.fret, startTime: sec(x.beat), duration: sec(x.beats),
      ...(x.fret > 0 && x.f && { finger: x.f }), ...(x.p && { pickDirection: x.p }), ...(x.tech && { techniques: x.tech }),
    })),
  };
  writeFileSync(new URL(`${id}.json`, OUT), JSON.stringify(score, null, 2) + '\n');
}
mkdirSync(OUT, { recursive: true });

// Shapes: [string, fret, finger]
const E5 = [[6, 0], [5, 2, 1]], A5o = [[5, 0], [4, 2, 1]], D5o = [[4, 0], [3, 2, 1]];
const p5 = (root, fret) => [[root, fret, 1], [root - 1, fret + 2, 3]];
const Em = [[6, 0], [5, 2, 2], [4, 2, 3], [3, 0], [2, 0], [1, 0]];
const G = [[6, 3, 2], [5, 2, 1], [4, 0], [3, 0], [2, 0], [1, 3, 3]];
const D = [[4, 0], [3, 2, 1], [2, 3, 3], [1, 2, 2]];
const C = [[5, 3, 3], [4, 2, 2], [3, 0], [2, 1, 1], [1, 0]];

write({ id: 'open-strings', bpm: 60, bars: 6, difficulty: 1,
  title: t('Six open strings', 'Las seis cuerdas al aire'),
  description: t('Four slow downstrokes on each string, thickest to thinnest.', 'Cuatro púas hacia abajo, lentas, en cada cuerda, de la más gruesa a la más fina.'),
  notes: [6, 5, 4, 3, 2, 1].flatMap((s, b) => [0, 1, 2, 3].map((i) => n(s, 0, b * 4 + i, 1, { p: 'down' }))) });

write({ id: 'string-finder', bpm: 60, bars: 4, difficulty: 1,
  title: t('Find the string', 'Encontrá la cuerda'),
  description: t('Open strings out of order, so you read the tab instead of guessing.', 'Cuerdas al aire salteadas, para que leas la tablatura en vez de adivinar.'),
  notes: [6, 6, 5, 5, 4, 4, 6, 6, 3, 3, 2, 2, 1, 1, 6, 6].map((s, i) => n(s, 0, i, 1, { p: 'down' })) });

write({ id: 'count-and-rest', bpm: 70, bars: 4, difficulty: 1,
  title: t('Count, play, rest', 'Contá, tocá, callá'),
  description: t('Quarter notes, silences and your first eighth notes on the low E string.', 'Negras, silencios y tus primeras corcheas en la sexta cuerda.'),
  notes: [
    ...[0, 1, 2, 3].map((b) => n(6, 0, b, 1, { p: 'down' })),
    ...[4, 6].map((b) => n(6, 0, b, 1, { p: 'down' })),
    ...[8, 9, 10, 10.5, 11].map((b) => n(6, 0, b, b === 10 || b === 10.5 ? 0.5 : 1, { p: b === 10.5 ? 'up' : 'down' })),
    ...[12, 13].map((b) => n(6, 0, b, 1, { p: 'down' })), n(6, 0, 14, 2, { p: 'down' }) ] });

write({ id: 'first-frets', bpm: 60, bars: 4, difficulty: 1,
  title: t('Your first fretted notes', 'Tus primeras notas pisadas'),
  description: t('Open, 1st and 3rd fret on the thinnest string. Press just behind the fret.', 'Al aire, traste 1 y traste 3 en la primera cuerda. Pisá justo detrás del traste.'),
  notes: [[0], [0], [1, 1], [1, 1], [3, 3], [3, 3], [1, 1], [1, 1], [0], [1, 1], [3, 3], [1, 1]].map(([fr, f], i) => n(1, fr, i, 1, { f, p: 'down' })).concat(n(1, 0, 12, 4, { p: 'down' })) });

const ode = (seq, start) => { let b = start; return seq.map(([k, d]) => { const [s, fr, f] = { E: [1, 0], F: [1, 1, 1], G: [1, 3, 3], D: [2, 3, 3], C: [2, 1, 1] }[k]; const x = n(s, fr, b, d, { f, p: 'down' }); b += d; return x; }); };
const odeA = [['E', 1], ['E', 1], ['F', 1], ['G', 1], ['G', 1], ['F', 1], ['E', 1], ['D', 1], ['C', 1], ['C', 1], ['D', 1], ['E', 1]];
write({ id: 'ode-to-joy', bpm: 80, bars: 8, difficulty: 1, license: 'public-domain',
  title: t('First song: Ode to Joy', 'Primera canción: Himno a la alegría'),
  description: t("Beethoven's melody on two strings, with only two fingers.", 'La melodía de Beethoven en dos cuerdas y con solo dos dedos.'),
  sections: [['question', t('First half', 'Primera mitad'), 1, 4], ['answer', t('Second half', 'Segunda mitad'), 5, 8]],
  notes: [...ode([...odeA, ['E', 1.5], ['D', 0.5], ['D', 2]], 0), ...ode([...odeA, ['D', 1.5], ['C', 0.5], ['C', 2]], 16)] });

write({ id: 'open-string-alternate-picking', bpm: 60, bars: 4, difficulty: 1,
  title: t('Down, up, down, up', 'Abajo, arriba, abajo, arriba'),
  description: t('Steady eighth notes with alternate picking, two bars on each thick string.', 'Corcheas parejas con púa alternada, dos compases en cada cuerda gruesa.'),
  notes: Array.from({ length: 32 }, (_, i) => n(i < 16 ? 6 : 5, 0, i / 2, 0.5, { p: alt(i) })) });

write({ id: 'spider-1234', bpm: 60, bars: 4, difficulty: 2,
  title: t('The spider: 1-2-3-4', 'La arañita: 1-2-3-4'),
  description: t('One finger per fret, frets 5 to 8, across four strings.', 'Un dedo por traste, del 5 al 8, en cuatro cuerdas.'),
  notes: [6, 5, 4, 3].flatMap((s, b) => [0, 1, 2, 3].map((i) => n(s, 5 + i, b * 4 + i, 1, { f: i + 1, p: alt(i) }))) });

const hits = (shapes, step, o = {}) => shapes.flatMap((sh, i) => chord(sh, i * step, step, { p: 'down', ...o }));
write({ id: 'open-power-chords', bpm: 70, bars: 4, difficulty: 2,
  title: t('One-finger rock: E5, A5, D5', 'Rock con un dedo: E5, A5, D5'),
  description: t('Power chords with an open string: one finger is enough.', 'Quintas con cuerda al aire: alcanza con un dedo.'),
  chords: [['E5', 0, 4], ['A5', 4, 4], ['D5', 8, 4], ['E5', 12, 4]],
  notes: hits([E5, E5, A5o, A5o, D5o, D5o, E5, E5], 2) });

write({ id: 'movable-power-chords', bpm: 70, bars: 4, difficulty: 3,
  title: t('Power chords on the move: E5, G5, A5, C5', 'Quintas que se mueven: E5, G5, A5, C5'),
  description: t('One hand shape, four chords. Slide the whole hand, keep the shape.', 'Una sola forma, cuatro acordes. Mové toda la mano sin desarmar la forma.'),
  chords: [['E5', 0, 4], ['G5', 4, 4], ['A5', 8, 4], ['C5', 12, 4]],
  notes: hits([E5, E5, p5(6, 3), p5(6, 3), p5(6, 5), p5(6, 5), p5(5, 3), p5(5, 3)], 2) });

write({ id: 'palm-mute-basics', bpm: 70, bars: 4, difficulty: 2,
  title: t('Palm mute: open and closed', 'Palm mute: abierto y cerrado'),
  description: t('One ringing bar, one muted bar. Hear the difference.', 'Un compás que suena libre y uno apagado con la palma. Escuchá la diferencia.'),
  notes: [0, 1, 2, 3].flatMap((bar) => Array.from({ length: bar % 2 ? 8 : 4 }, (_, i) => n(6, 0, bar * 4 + (bar % 2 ? i / 2 : i), bar % 2 ? 0.5 : 1, { p: 'down', ...(bar % 2 && { tech: PM }) }))) });

const riffBar = (start, stabs) => [...[0, 0.5, 1].map((b) => n(6, 0, start + b, 0.5, { p: 'down', tech: PM })), ...chord(stabs[0], start + 1.5, 1, { p: 'down' }), n(6, 0, start + 2.5, 0.5, { p: 'down', tech: PM }), ...chord(stabs[1], start + 3, 1, { p: 'down' })];
write({ id: 'first-rock-riff', bpm: 80, bars: 4, difficulty: 3,
  title: t('Your first rock riff', 'Tu primer riff de rock'),
  description: t('Muted low E and power chord hits. An original riff made for this course.', 'Sexta cuerda apagada y golpes de quintas. Un riff original de este curso.'),
  sections: [['riff', t('Riff', 'Riff'), 1, 2], ['repeat', t('Repeat', 'Repetición'), 3, 4]],
  notes: [...riffBar(0, [p5(6, 3), p5(6, 5)]), ...riffBar(4, [p5(6, 3), E5]), ...riffBar(8, [p5(6, 3), p5(6, 5)]), ...riffBar(12, [p5(6, 5), E5])] });

write({ id: 'e-minor-chord', bpm: 60, bars: 4, difficulty: 2,
  title: t('Your first full chord: Em', 'Tu primer acorde completo: Em (Mi menor)'),
  description: t('Two fingers, six strings. One slow strum per bar, then two.', 'Dos dedos, seis cuerdas. Un rasguido lento por compás, después dos.'),
  chords: [['Em', 0, 16]],
  notes: [[0, 4], [4, 4], [8, 2], [10, 2], [12, 4]].flatMap(([b, d]) => chord(Em, b, d, { p: 'down', tech: ['letRing'] })) });

write({ id: 'em-g-d-c', bpm: 60, bars: 8, difficulty: 3,
  title: t('Four chords: Em, G, D, C', 'Cuatro acordes: Em, G, D, C'),
  description: t('The changes behind hundreds of songs. Two strums per bar.', 'Los cambios que están en cientos de canciones. Dos rasguidos por compás.'),
  chords: [0, 1].flatMap((r) => ['Em', 'G', 'D', 'C'].map((c, i) => [c, r * 16 + i * 4, 4])),
  notes: [0, 1].flatMap((r) => [Em, G, D, C].flatMap((sh, i) => [0, 2].flatMap((b) => chord(sh, r * 16 + i * 4 + b, 2, { p: 'down', tech: ['letRing'] })))) });

const PENTA = [[6, 5, 1], [6, 8, 4], [5, 5, 1], [5, 7, 3], [4, 5, 1], [4, 7, 3], [3, 5, 1], [3, 7, 3], [2, 5, 1], [2, 8, 4], [1, 5, 1], [1, 8, 4]];
write({ id: 'a-minor-pentatonic', bpm: 60, bars: 6, difficulty: 3,
  title: t('The rock scale: A minor pentatonic', 'La escala del rock: pentatónica menor de La'),
  description: t('Up and down the box at the 5th fret.', 'Subida y bajada por la caja del traste 5.'),
  notes: [...PENTA, ...[...PENTA].reverse().slice(1)].map(([s, fr, f], i) => n(s, fr, i, i === 22 ? 2 : 1, { f, p: alt(i) })) });

write({ id: 'a-minor-starter-lick', bpm: 70, bars: 4, difficulty: 4,
  title: t('Your first lick', 'Tu primer lick'),
  description: t('A question and an answer from the pentatonic, with a hammer-on and a pull-off.', 'Una pregunta y una respuesta de la pentatónica, con un hammer-on y un pull-off.'),
  sections: [['question', t('Question', 'Pregunta'), 1, 2], ['answer', t('Answer', 'Respuesta'), 3, 4]],
  notes: [
    n(3, 5, 0, 0.5, { f: 1, p: 'down' }), n(3, 7, 0.5, 0.5, { f: 3, tech: ['hammerOn'] }), n(2, 5, 1, 1, { f: 1, p: 'down' }), n(2, 8, 2, 1, { f: 4, p: 'down' }), n(2, 5, 3, 1, { f: 1, p: 'up' }), n(3, 7, 4, 3, { f: 3, p: 'down', tech: ['vibrato'] }),
    n(2, 8, 8, 0.5, { f: 4, p: 'down' }), n(2, 5, 8.5, 0.5, { f: 1, tech: ['pullOff'] }), n(3, 7, 9, 1, { f: 3, p: 'down' }), n(3, 5, 10, 1, { f: 1, p: 'up' }), n(4, 7, 11, 1, { f: 3, p: 'down' }), n(4, 7, 12, 4, { f: 3, p: 'down', tech: ['vibrato'] }) ] });

write({ id: 'palm-muted-gallop', bpm: 70, bars: 4, difficulty: 4,
  title: t('The metal gallop', 'La cabalgata metalera'),
  description: t('One long, two short, all palm-muted on the low E: down, down-up.', 'Una larga y dos cortas, con palm mute en la sexta: abajo, abajo-arriba.'),
  notes: Array.from({ length: 16 }, (_, b) => [n(6, 0, b, 0.5, { p: 'down', tech: PM }), n(6, 0, b + 0.5, 0.25, { p: 'down', tech: PM }), n(6, 0, b + 0.75, 0.25, { p: 'up', tech: PM })]).flat() });

const gallop = (start, beats) => Array.from({ length: beats }, (_, b) => [n(6, 0, start + b, 0.5, { p: 'down', tech: PM }), n(6, 0, start + b + 0.5, 0.25, { p: 'down', tech: PM }), n(6, 0, start + b + 0.75, 0.25, { p: 'up', tech: PM })]).flat();
const lick = [n(3, 5, 0, 1, { f: 1, p: 'down' }), n(3, 7, 1, 1, { f: 3, p: 'up' }), n(2, 5, 2, 1, { f: 1, p: 'down' }), n(2, 8, 3, 1, { f: 4, p: 'up' }), n(2, 5, 4, 1, { f: 1, p: 'down' }), n(3, 7, 5, 1, { f: 3, p: 'up' }), n(4, 7, 6, 2, { f: 3, p: 'down', tech: ['vibrato'] })];
const at = (start, notes) => notes.map((x) => ({ ...x, beat: x.beat + start }));
write({ id: 'first-stage-song', bpm: 80, bars: 16, difficulty: 4,
  title: t('The final boss: your first full song', 'El jefe final: tu primera canción entera'),
  description: t('Riff, chords, gallop and solo in one original piece. Everything you learned.', 'Riff, acordes, cabalgata y solo en un tema original. Todo lo que aprendiste.'),
  sections: [['riff', t('Riff', 'Riff'), 1, 4], ['chords', t('Chords', 'Acordes'), 5, 8], ['gallop', t('Gallop', 'Cabalgata'), 9, 12], ['solo', t('Solo', 'Solo'), 13, 14], ['ending', t('Ending', 'Final'), 15, 16]],
  chords: [['Em', 16, 4], ['G', 20, 4], ['D', 24, 4], ['C', 28, 4], ['E5', 60, 4]],
  notes: [
    ...riffBar(0, [p5(6, 3), p5(6, 5)]), ...riffBar(4, [p5(6, 3), E5]), ...riffBar(8, [p5(6, 3), p5(6, 5)]), ...riffBar(12, [p5(6, 5), E5]),
    ...[Em, G, D, C].flatMap((sh, i) => [0, 2].flatMap((b) => chord(sh, 16 + i * 4 + b, 2, { p: 'down', tech: ['letRing'] }))),
    ...gallop(32, 6), ...chord(p5(6, 3), 38, 2, { p: 'down' }), ...gallop(40, 6), ...chord(p5(6, 5), 46, 2, { p: 'down' }),
    ...at(48, lick), ...riffBar(56, [p5(6, 3), p5(6, 5)]), ...chord(E5, 60, 4, { p: 'down', tech: ['accent'] }) ] });
