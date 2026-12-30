/** Terreno a un lado de la carretera. */
export type SideType = 'pared' | 'barranco' | 'llano';
/** Ambiente paisajístico del sector. */
export type Zone = 'pueblo' | 'laurisilva' | 'pinar' | 'roca' | 'cumbre';
export type NoteFlag = 'noCortar' | 'estrecha' | 'peligro';

export interface Segment {
  /** Longitud en metros (solo rectas). */
  len?: number;
  /** Radio en metros (solo curvas). */
  radius?: number;
  /** Ángulo en grados; positivo = derecha, negativo = izquierda. */
  angle?: number;
  /** Pendiente en % (positivo = subida). Se hereda del tramo anterior. */
  grade?: number;
  /** Anchura del asfalto en metros. Se hereda. */
  width?: number;
  left?: SideType;
  right?: SideType;
  zone?: Zone;
  flags?: NoteFlag[];
}

export interface StageDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  /** Distancia del tramo real en el que se inspira (aproximada, solo informativa). */
  inspiredKm: number;
  seed: number;
  startElevation: number;
  segments: Segment[];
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
  grade: number;
  left: SideType;
  right: SideType;
  zone: Zone;
  noCut: boolean;
}
