/** Ambiente paisajístico del sector. */
export type Zone = 'pueblo' | 'laurisilva' | 'pinar' | 'roca' | 'cumbre';
/** Terreno a un lado de la carretera. */
export type SideType = 'pared' | 'barranco' | 'llano';

export interface StageDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  /** Longitud cronometrada en metros. */
  lengthM: number;
  seed: number;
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
  /** [x, z, altitud] cada 2 m. */
  road: [number, number, number][];
  /** Un carácter por muestra: u pueblo, l monteverde, p pinar, r roca, c cumbre. */
  zones: string;
  relieve: { x0: number; z0: number; cell: number; cols: number; rows: number };
  satelite: { x0: number; z0: number; x1: number; z1: number };
  vegetacion: { cols: number; rows: number };
  isla: GridRect;
  tenerife: GridRect;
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
