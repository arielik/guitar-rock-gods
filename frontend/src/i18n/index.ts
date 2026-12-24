import { useCallback } from 'react';
import type { Lang } from '../lib/music';
import type { Localized } from '../lib/score';
import { settings } from '../lib/store';
import en from './en.json';
import es from './es.json';

type Leaves<T, P extends string = ''> = { [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`> }[keyof T & string];
export type Key = Leaves<typeof en>;
export type Params = Record<string, string | number>;
export type Translate = (key: Key, params?: Params) => string;

const tables: Record<Lang, unknown> = { en, es };

/** Address bar first, then the saved choice, then the browser: any Spanish gives Argentine Spanish. */
export function currentLang(): Lang {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked === 'es' || asked === 'en') return asked;
  return settings.get().lang ?? (navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en');
}

export function setLang(lang: Lang): void {
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  settings.set({ lang });
}

export function translate(lang: Lang, key: Key, params: Params = {}): string {
  let v: unknown = tables[lang];
  for (const part of key.split('.')) v = (v as Record<string, unknown> | undefined)?.[part];
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}

export function useText(): { t: Translate; lang: Lang; pick: (l: Localized) => string } {
  settings.use();
  const lang = currentLang();
  const t = useCallback<Translate>((key, params) => translate(lang, key, params), [lang]);
  return { t, lang, pick: (l) => l[lang] };
}
