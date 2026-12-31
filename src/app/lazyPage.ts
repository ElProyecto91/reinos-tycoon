import { lazy, type ComponentType } from 'react';

const KEY = 'rc:recarga';

/**
 * Pantalla que se descarga al abrirla. Si falta su archivo (corte puntual, o versión nueva publicada
 * con la página abierta) recarga una vez para coger la actual; si vuelve a fallar, deja ver el error.
 */
export function lazyPage<P>(load: () => Promise<{ default: ComponentType<P> }>) {
  return lazy(() => load().catch((e: unknown) => {
    let last = Infinity;
    try {
      last = Number(sessionStorage.getItem(KEY));
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch { /* sin almacenamiento no hay forma de evitar un bucle: no se recarga */ }
    if (!navigator.onLine || Date.now() - last < 30000) throw e;
    location.reload();
    return new Promise<never>(() => {});
  }));
}
