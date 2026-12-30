import { useSyncExternalStore } from 'react';

/** Enrutado mínimo por hash: funciona en cualquier alojamiento estático y sin conexión. */
const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export interface Route {
  page: string;
  arg: string;
  query: URLSearchParams;
}

export function parseRoute(hash: string): Route {
  const [path, qs = ''] = hash.replace(/^#\/?/, '').split('?');
  const [page = '', arg = ''] = path.split('/');
  return { page: page || 'inicio', arg, query: new URLSearchParams(qs) };
}

export const useRoute = () => parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));
export const go = (to: string) => {
  window.location.hash = to;
};
