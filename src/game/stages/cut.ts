import type { StageFiles } from './types';

/** Carretera que se conserva antes de la salida y después de la meta (m). */
const BEFORE = 80;
const AFTER = 170;
export const SPRINT_SECTORS = 3;

/**
 * Recorta un tramo corto de otro ya construido: mismo relieve y mismas imágenes, solo cambia la carretera.
 * `from` son metros desde la salida del tramo original.
 */
export function cutFiles(files: StageFiles, from: number, length: number): StageFiles {
  const { meta } = files;
  const { road } = meta;
  const start = meta.runIn + from;
  let s = 0;
  let first = -1;
  let runIn = 0;
  let last = road.length - 1;
  for (let i = 0; i < road.length; i++) {
    if (i) s += Math.hypot(road[i][0] - road[i - 1][0], road[i][1] - road[i - 1][1]);
    if (first < 0 && s >= start - BEFORE) {
      first = i;
      runIn = start - s;
    }
    if (s > start + length + AFTER) {
      last = i;
      break;
    }
  }
  return { ...files, meta: { ...meta, road: road.slice(first, last + 1), zones: meta.zones.slice(first, last + 1), runIn, length, sector: length / SPRINT_SECTORS } };
}
