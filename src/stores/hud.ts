import type { Achievement } from '../systems/progress/achievements';
import { create } from 'zustand';
import type { ReplayCamera } from '../game/cameras/director';
import type { FieldRow } from '../game/replay/field';
import type { PaceNote } from '../game/copiloto/pacenotes';
import type { MeterReport } from '../game/engine/meter';
import type { Phase } from '../game/engine/session';
import type { RetireCause, Wear } from '../game/vehicles/damage';
import type { AttemptRecord } from '../systems/persistence/storage';

export interface Hud {
  phase: Phase | 'loading';
  countdown: number;
  /** Posición del coche para el mapa. */
  x: number;
  z: number;
  time: number;
  penalty: number;
  speed: number;
  gear: number;
  rpm: number;
  boost: number;
  progress: number;
  remaining: number;
  /** Parciales como fracción del tramo. */
  splitMarks: number[];
  notes: { note: PaceNote; distance: number }[];
  /** Diferencia con el mejor tiempo en el último parcial (s). */
  delta: number | null;
  /** Nombre del rival cuyo fantasma está en pista. */
  rival: string | null;
  message: string | null;
  /** Ha pasado la meta por fuera del arco: hay que volver y cruzarlo. */
  missed: boolean;
  /** Cámara interior: marcha y velocidad ya se leen en el salpicadero. */
  inside: boolean;
  /** Estado del coche, o null si se corre sin daños. */
  wear: Wear | null;
  /** Por qué el coche no ha podido seguir. */
  retired: RetireCause | null;
  paused: boolean;
  contextLost: boolean;
  /** Repetición en marcha. */
  replay: { time: number; duration: number; playing: boolean; speed: number; camera: ReplayCamera } | null;
  /** La tripulación está subiendo al coche: aún no hay cuenta atrás. */
  boarding: boolean;
  /** Repetición conjunta: cómo van todos en este instante y a quién se sigue. */
  field: { rows: FieldRow[]; followed: string } | null;
  /** Prueba de rendimiento terminada. */
  meter: (MeterReport & { quality: string; ratio: number; reach: number; width: number; height: number; gpu: string }) | null;
  result: { record: AttemptRecord; saved: boolean; best: number | null; demo: boolean; won: Achievement[] } | null;
}

export const initialHud: Hud = {
  phase: 'loading', countdown: 3, x: 0, z: 0, time: 0, penalty: 0, speed: 0, gear: 1, rpm: 0, boost: 0, splitMarks: [], progress: 0, remaining: 0,
  notes: [], delta: null, rival: null, message: null, missed: false, inside: false, boarding: false, replay: null, field: null, wear: null, retired: null, paused: false, contextLost: false, meter: null, result: null,
};

export const useHud = create<Hud>(() => initialHud);
