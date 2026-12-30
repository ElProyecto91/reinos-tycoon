import { create } from 'zustand';
import type { PaceNote } from '../game/copiloto/pacenotes';
import type { Phase } from '../game/engine/session';
import type { AttemptRecord } from '../systems/persistence/storage';

export interface Hud {
  phase: Phase | 'loading';
  countdown: number;
  time: number;
  penalty: number;
  speed: number;
  gear: number;
  rpm: number;
  progress: number;
  remaining: number;
  notes: { note: PaceNote; distance: number }[];
  /** Diferencia con el mejor tiempo en el último parcial (s). */
  delta: number | null;
  message: string | null;
  paused: boolean;
  contextLost: boolean;
  result: { record: AttemptRecord; saved: boolean; best: number | null; demo: boolean } | null;
}

export const initialHud: Hud = {
  phase: 'loading', countdown: 3, time: 0, penalty: 0, speed: 0, gear: 1, rpm: 0, progress: 0, remaining: 0,
  notes: [], delta: null, message: null, paused: false, contextLost: false, result: null,
};

export const useHud = create<Hud>(() => initialHud);
