import { parseRoute } from '../../app/router';
import { useHud } from '../../stores/hud';
import { useSettings } from '../../stores/settings';
import { supabase } from './client';
import { getOfficial } from './official';
import type { Doing } from './api';

const EVERY = 60_000;

/** Qué se está haciendo, según la pantalla abierta. */
export function whereabouts(hash: string): { doing: Doing; stage: string | null; demo: boolean } {
  const { page, arg, query } = parseRoute(hash);
  const demo = query.has('demo');
  if (page === 'carrera' && !demo) return { doing: 'carrera', stage: arg, demo };
  if (page === 'garaje' || page === 'repeticion') return { doing: page, stage: null, demo };
  return { doing: 'menu', stage: null, demo };
}

/** Avisa al servidor cada minuto de que esta cuenta está jugando. Sin cuenta, o con la pantalla oculta, no avisa. */
export function startPresence(inside: () => boolean) {
  let last = '';
  let at = 0;
  const ping = async (run = false) => {
    if (document.hidden || !navigator.onLine || !inside()) return;
    const { doing, stage } = whereabouts(location.hash);
    const official = doing === 'carrera' && location.hash.includes('oficial') ? getOfficial() : null;
    const car = doing === 'menu' || doing === 'repeticion' ? null : (official?.carId ?? useSettings.getState().carId);
    const now = JSON.stringify([doing, stage, car]);
    if (!run && now === last && Date.now() - at < EVERY - 5000) return;
    last = now;
    at = Date.now();
    // Es un aviso: si falla, el siguiente lo arregla.
    await (await supabase()).rpc('ping', { p_doing: doing, p_stage: stage, p_car: car, p_run: run });
  };
  const tell = (run = false) => void ping(run).catch(() => {});
  setInterval(() => tell(), EVERY);
  window.addEventListener('hashchange', () => tell());
  document.addEventListener('visibilitychange', () => tell());
  // Una carrera cuenta al darse la salida, no al cargar el tramo.
  useHud.subscribe((s, old) => {
    if (s.phase === 'running' && old.phase === 'countdown' && !s.replay && !whereabouts(location.hash).demo) tell(true);
  });
  tell();
}
