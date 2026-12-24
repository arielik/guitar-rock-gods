import { useSyncExternalStore } from 'react';

const read = () => location.hash.replace(/^#/, '') || '/';
const subscribe = (l: () => void) => {
  addEventListener('hashchange', l);
  return () => removeEventListener('hashchange', l);
};

/** The current path, such as ["lesson", "tune-up"]. */
export function useRoute(): string[] {
  const path = useSyncExternalStore(subscribe, read);
  return path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
}

export const go = (path: string) => {
  location.hash = path;
};
