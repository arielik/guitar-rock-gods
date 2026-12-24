export type Lang = 'en' | 'es';

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const SPANISH: Record<string, string> = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };

export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const pitchClass = (midi: number) => ((Math.round(midi) % 12) + 12) % 12;
export const octaveOf = (midi: number) => Math.floor(Math.round(midi) / 12) - 1;

/** International letter, for example "C#". */
export const letterOf = (midi: number): string => SHARPS[pitchClass(midi)];

/** "E" in English and "Mi (E)" in Spanish, because tabs and tuners always say E. */
export function noteName(midi: number, lang: Lang): string {
  const letter = letterOf(midi);
  if (lang === 'en') return letter;
  return `${SPANISH[letter[0]]}${letter.slice(1)} (${letter})`;
}

/** Distance in cents from the nearest note. */
export const centsOff = (hz: number) => {
  const m = hzToMidi(hz);
  return (m - Math.round(m)) * 100;
};

export const STANDARD_TUNING = { name: 'Standard E', midi: [64, 59, 55, 50, 45, 40] };
