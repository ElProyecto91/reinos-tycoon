import { BUNDLED_STAGE, STAGE_CACHE, STAGE_FILES } from '../data/stages/cache';
import { stageUrl } from '../game/stages/files';
import type { StageDef } from '../game/stages/types';

const LEJOS: Record<string, string | undefined> = { 'gran-canaria': 'tenerife-lejos', 'la-palma': 'tenerife-lejos', 'la-gomera': 'tenerife-lejos' };

const filesOf = (s: StageDef) => [
  ...STAGE_FILES.map((f) => stageUrl(s.id, f)),
  stageUrl('islas', `${s.isla}.jpg`),
  stageUrl('islas', `${s.isla}.bin`),
  ...(LEJOS[s.isla] ? [stageUrl('islas', `${LEJOS[s.isla]}.bin`)] : []),
];

export const offlineReady = () => 'caches' in window && !!navigator.serviceWorker?.controller;

/** Tramos que ya se pueden correr sin conexión. */
export async function downloadedStages(stages: StageDef[]): Promise<Set<string>> {
  const done = new Set<string>([BUNDLED_STAGE]);
  if (!('caches' in window)) return done;
  // Al cambiar los datos de los tramos, la caché antigua sobra.
  for (const name of await caches.keys()) if (name.startsWith('tramos-') && name !== STAGE_CACHE) await caches.delete(name);
  const cache = await caches.open(STAGE_CACHE);
  await Promise.all(stages.map(async (s) => {
    const hits = await Promise.all(STAGE_FILES.map((f) => cache.match(stageUrl(s.id, f))));
    if (hits.every(Boolean)) done.add(s.id);
  }));
  return done;
}

export async function downloadStages(stages: StageDef[], progress: (done: number, total: number) => void): Promise<void> {
  const cache = await caches.open(STAGE_CACHE);
  const urls = [...new Set(stages.filter((s) => s.id !== BUNDLED_STAGE).flatMap(filesOf))];
  let done = 0;
  progress(0, urls.length);
  for (const url of urls) {
    if (!(await cache.match(url))) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      await cache.put(url, res);
    }
    progress(++done, urls.length);
  }
}
