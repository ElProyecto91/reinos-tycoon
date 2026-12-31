/** Ambiente paisajístico del sector. */
export type Zone = 'pueblo' | 'laurisilva' | 'pinar' | 'roca' | 'cumbre' | 'huerta' | 'seco' | 'volcan';
/** Terreno a un lado de la carretera. */
export type SideType = 'pared' | 'barranco' | 'llano';

export interface StageDef {
  id: string;
  name: string;
  /** Carreteras por las que pasa. */
  road: string;
  description: string;
  rally: string;
  isla: string;
  /** Qué respalda el recorrido: carreteras publicadas, pueblos y longitud, o nada (tramo propio). */
  certeza: 'carretera' | 'pueblos' | 'libre';
  /** Longitud cronometrada en metros. */
  lengthM: number;
  seed: number;
  /** Tramo corto recortado de otro: de cuál y desde qué metro. */
  base?: string;
  from?: number;
}

export interface GridRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  cols: number;
  rows: number;
}

/** Contenido de `tramo.json` (lo genera scripts/geo/build.py a partir de datos abiertos). */
export interface StageMeta {
  stage: string;
  /** Longitud y latitud del origen de coordenadas. x = este, z = sur, en metros. */
  origin: [number, number];
  runIn: number;
  length: number;
  /** Metros entre parciales; sin él, uno por kilómetro. */
  sector?: number;
  /** [x, z, altitud] cada 2 m. */
  road: [number, number, number][];
  /** Un carácter por muestra: u pueblo, l monteverde, p pinar, r roca, c cumbre, h huerta, s seco, v volcán. */
  zones: string;
  relieve: { x0: number; z0: number; cell: number; cols: number; rows: number };
  satelite: { x0: number; z0: number; x1: number; z1: number };
  vegetacion: { cols: number; rows: number };
  /** Relieve lejano: la isla entera y, si se ve, la vecina. Los ficheros se comparten entre tramos. */
  isla: GridRect;
  lejos: GridRect | null;
  fondo: { isla: string; lejos: string | null };
  /** [x, z, ancho, fondo, giro, altura] de cada edificio real cercano. */
  edificios: [number, number, number, number, number, number][];
}

export interface StageFiles {
  meta: StageMeta;
  /** Altitudes en decímetros. */
  relieve: Int16Array;
  /** 0 suelo, 1 matorral, 2 cultivo, 3 arbolado. */
  vegetacion: Uint8Array;
}

export interface TrackSample {
  i: number;
  s: number;
  x: number;
  y: number;
  z: number;
  /** Rumbo en radianes: adelante = (sin h, 0, cos h). */
  h: number;
  width: number;
  /** Curvatura con signo (1/m); positiva = derecha. */
  k: number;
  /** Pendiente en %. */
  grade: number;
  left: SideType;
  right: SideType;
  zone: Zone;
  noCut: boolean;
}
