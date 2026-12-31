import { rpc } from './api';
import { supabase } from './client';

export type PushState = 'activo' | 'inactivo' | 'bloqueado' | 'instalar' | 'no';

const apple = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const register = (s: PushSubscription) => {
  const { endpoint, keys } = s.toJSON();
  return rpc('push_on', { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth });
};
/** Sin service worker (en desarrollo, o antes de instalarse) `ready` no llega nunca. */
const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(r, 4000, null))]);

let renewed = '';
/** Cómo están los avisos en este dispositivo. De paso, si están puestos, los deja a nombre de quien ha entrado. */
export async function pushState(user: string): Promise<PushState> {
  // En iPhone y iPad solo hay avisos con el juego instalado en la pantalla de inicio.
  if (!supported()) return apple() ? 'instalar' : 'no';
  if (Notification.permission === 'denied') return 'bloqueado';
  const sub = await (await worker())?.pushManager.getSubscription();
  if (!sub || Notification.permission !== 'granted') return 'inactivo';
  if (renewed !== user) {
    await register(sub);
    renewed = user;
  }
  return 'activo';
}

/** Pide permiso (solo desde un botón) y apunta el dispositivo. */
export async function pushOn(user: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'bloqueado' : 'inactivo';
  const reg = await worker();
  if (!reg) throw { message: 'avisos_sin_instalar' };
  const { data, error } = await (await supabase()).functions.invoke<{ key: string }>('avisos', { body: { action: 'clave' } });
  if (error) throw error;
  await register(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: data!.key }));
  renewed = user;
  return 'activo';
}

export async function pushOff(): Promise<PushState> {
  renewed = '';
  const sub = supported() ? await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
  if (sub) {
    await rpc('push_off', { p_endpoint: sub.endpoint }).finally(() => sub.unsubscribe());
  }
  return 'inactivo';
}

/** Al tocar un aviso con el juego ya abierto, el service worker pide ir a esa pantalla. */
export function listenNotices() {
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent<{ abrir?: unknown }>) => {
    const to = e.data?.abrir;
    if (typeof to === 'string' && to.startsWith('#')) location.hash = to;
  });
}
