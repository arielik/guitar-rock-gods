import { useSyncExternalStore } from 'react';
import type { MarkedNeck } from '../vision/camera';
import type { Lang } from './music';

/** A small value kept in localStorage and shared by every component. */
export class Persisted<T extends object> {
  private value: T;
  private readonly key: string;
  private readonly listeners = new Set<() => void>();

  constructor(key: string, initial: T) {
    this.key = key;
    let saved: Partial<T> = {};
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<T>;
    } catch {
      // Unreadable or blocked storage: start fresh.
    }
    this.value = { ...initial, ...saved };
  }

  get = (): T => this.value;

  set = (patch: Partial<T>): void => {
    this.value = { ...this.value, ...patch };
    try {
      localStorage.setItem(this.key, JSON.stringify(this.value));
    } catch {
      // Private window: the setting lasts for this visit.
    }
    for (const l of this.listeners) l();
  };

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  use(): T {
    return useSyncExternalStore(this.subscribe, this.get);
  }
}

export interface Settings {
  lang: Lang | null;
  leftHanded: boolean;
  micId: string | null;
  /** Level of silence, measured in the sound check. */
  gate: number;
  soundChecked: boolean;
  /** Seconds between a click being scheduled and the player's hit on it being heard. Null until measured. */
  latency: number | null;
  cameraOn: boolean;
  cameraId: string | null;
  neck: MarkedNeck | null;
  flames: boolean;
  metronome: boolean;
  guide: boolean;
}

export const settings = new Persisted<Settings>('grg.settings', {
  lang: null, leftHanded: false, micId: null, gate: 0.0025, soundChecked: false, latency: null,
  cameraOn: false, cameraId: null, neck: null, flames: true, metronome: true, guide: false,
});

export interface Best {
  accuracy: number;
  speed: number;
  stars: number;
  streak: number;
  passed: boolean;
}

export interface Progress {
  best: Record<string, Best>;
  done: Record<string, true>;
}

export const progress = new Persisted<Progress>('grg.progress', { best: {}, done: {} });

export function recordRun(id: string, run: Best): { newBest: boolean } {
  const { best, done } = progress.get();
  const old = best[id];
  const better = !old || run.accuracy * run.speed > old.accuracy * old.speed;
  const merged: Best = {
    ...(better ? run : old),
    streak: Math.max(run.streak, old?.streak ?? 0),
    stars: Math.max(run.stars, old?.stars ?? 0),
    passed: run.passed || (old?.passed ?? false),
  };
  progress.set({ best: { ...best, [id]: merged }, done: merged.passed ? { ...done, [id]: true } : done });
  return { newBest: better && !!old };
}

export const markDone = (id: string) => progress.set({ done: { ...progress.get().done, [id]: true } });
