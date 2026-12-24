import curriculum from '@shared/curriculum.json';
import type { Localized, Score } from './score';

export interface Lesson {
  id: string;
  title: Localized;
  goal: Localized;
  game: 'none' | 'camera-check' | 'audio-check' | 'tuner' | 'score';
  score?: string;
  pass?: { accuracy: number; speed: number };
}

export interface Stage {
  id: string;
  title: Localized;
  lessons: Lesson[];
}

export const stages = curriculum.stages as Stage[];
export const lessons = stages.flatMap((s) => s.lessons);
export const findLesson = (id: string) => lessons.find((l) => l.id === id) ?? null;
export const nextLesson = (id: string) => lessons[lessons.findIndex((l) => l.id === id) + 1] ?? null;

const files = import.meta.glob<Score>('../../../shared/scores/*.json', { eager: true, import: 'default' });
const byId = new Map(Object.values(files).map((s) => [s.id, s]));
export const sharedScore = (id: string) => byId.get(id) ?? null;

export const siteLesson = (id: string, lang: string) =>
  `https://arielik.github.io/my-guitar-learning-curve/?lang=${lang}#/lesson/${id}`;
