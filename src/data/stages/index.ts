import { decimal } from '../../i18n';
import type { StageDef } from '../../game/stages/types';
import sprints from './sprints.json';
import tramos from './tramos.json';

/**
 * Los tramos se describen en tramos.json, que también lee scripts/geo/build.py.
 * La geometría (carretera, relieve, edificios) sale de datos abiertos; nombres y
 * longitudes, de las pruebas de 2026. Salidas y metas exactas son aproximaciones.
 */
export const STAGES: StageDef[] = tramos.map((t, i) => ({
  id: t.id,
  name: t.name,
  road: t.road,
  description: t.text,
  rally: t.rally,
  isla: t.isla,
  certeza: t.certeza as StageDef['certeza'],
  lengthM: t.lengthM,
  seed: 1101 + i * 37,
}));

interface Sprint { id: string; base: string; from: number; lengthM: number; refS: number }
/** Tramos cortos de las ligas (45-60 s), recortados de los anteriores por scripts/sprints.mjs. */
export const SPRINTS: (StageDef & { refS: number })[] = (sprints as Sprint[]).map((p) => {
  const base = STAGES.find((s) => s.id === p.base)!;
  return { ...base, id: p.id, get name() { return `${base.name} · km ${decimal(p.from / 1000, 1)}`; }, base: p.base, from: p.from, lengthM: p.lengthM, refS: p.refS };
});

export const CERTEZA: Record<StageDef['certeza'], string> = {
  carretera: 'Carretera contrastada con lo publicado por la prueba o los cortes de tráfico. Salida y meta, aproximadas.',
  pueblos: 'Recorrido deducido de los pueblos y la longitud anunciados. Puede diferir del oficial.',
  libre: 'Recorrido propio sobre carreteras reales; no es un tramo oficial.',
};

export interface Rally {
  id: string;
  name: string;
  date: string;
  isla: string;
}

/** Pruebas de asfalto de 2026, por fecha. */
export const RALLIES: Rally[] = [
  { id: 'lanzarote', name: 'Isla de Lanzarote', date: 'marzo', isla: 'lanzarote' },
  { id: 'norte', name: 'Norte de Tenerife', date: 'abril', isla: 'tenerife' },
  { id: 'islas-canarias', name: 'Islas Canarias', date: 'abril · mundial', isla: 'gran-canaria' },
  { id: 'adeje', name: 'Villa de Adeje', date: 'mayo', isla: 'tenerife' },
  { id: 'telde', name: 'Ciudad de Telde', date: 'junio', isla: 'gran-canaria' },
  { id: 'la-laguna', name: 'Ciudad de La Laguna', date: 'julio', isla: 'tenerife' },
  { id: 'fuerteventura', name: 'Pájara – Cardón', date: 'agosto', isla: 'fuerteventura' },
  { id: 'isla-tenerife', name: 'Isla Tenerife', date: 'septiembre', isla: 'tenerife' },
  { id: 'la-palma', name: 'La Palma Isla Bonita', date: 'septiembre', isla: 'la-palma' },
  { id: 'maspalomas', name: 'Maspalomas', date: 'octubre', isla: 'gran-canaria' },
  { id: 'comarca-norte', name: 'Comarca Norte', date: 'noviembre', isla: 'gran-canaria' },
  { id: 'la-gomera', name: 'La Gomera', date: 'noviembre', isla: 'la-gomera' },
  { id: 'el-hierro', name: 'Isla de El Hierro', date: 'noviembre', isla: 'el-hierro' },
];

/** Encuadre de las imágenes de public/stages/islas (oeste, sur, este, norte). */
export const ISLAS: Record<string, { name: string; box: [number, number, number, number] }> = {
  'gran-canaria': { name: 'Gran Canaria', box: [-15.85, 27.72, -15.33, 28.2] },
  tenerife: { name: 'Tenerife', box: [-16.95, 27.98, -16.1, 28.6] },
  'la-palma': { name: 'La Palma', box: [-18.02, 28.44, -17.71, 28.87] },
  lanzarote: { name: 'Lanzarote', box: [-13.9, 28.82, -13.4, 29.26] },
  fuerteventura: { name: 'Fuerteventura', box: [-14.53, 28.03, -13.8, 28.77] },
  'la-gomera': { name: 'La Gomera', box: [-17.37, 27.99, -17.07, 28.24] },
  'el-hierro': { name: 'El Hierro', box: [-18.18, 27.62, -17.86, 27.87] },
};

export function getStage(id: string): StageDef {
  const def = STAGES.find((s) => s.id === id) ?? SPRINTS.find((s) => s.id === id);
  if (!def) throw new Error(`Tramo no disponible: ${id}`);
  return def;
}
