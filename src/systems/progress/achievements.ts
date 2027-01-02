import { CARS } from '../../data/cars';
import { RALLIES, SPRINTS, STAGES } from '../../data/stages';
import type { Hour } from '../../game/world/hours';
import type { AttemptRecord } from '../persistence/storage';
import { storage } from '../persistence/storage';

/** Lo que hace falta saber de una carrera para los logros. */
export interface Run {
  stageId: string;
  carId: string;
  wet: boolean;
  hour: Hour;
  penalties: number;
  automatic: boolean;
  /** Sin control de tracción, antibloqueo ni estabilidad. */
  unaided: boolean;
  /** Mejora un tiempo propio anterior en el mismo tramo. */
  improved: boolean;
  /** Corrida con daños reales y sin una sola pieza tocada. */
  unscathed: boolean;
}

/** Lo corrido hasta ahora en este dispositivo. */
export interface Progress {
  metres: number;
  stages: string[];
  cars: string[];
  hours: Hour[];
  /** Hazañas sueltas, por su nombre. */
  feats: string[];
  /** Logro → cuándo se consiguió. */
  earned: Record<string, string>;
}

export interface Reward { kind: 'livery' | 'extra'; id: string; name: string }

export interface Achievement {
  id: string;
  name: string;
  text: string;
  /** Hecho y total: con eso se dibuja la barra y se sabe si está conseguido. */
  count(p: Progress): [number, number];
  reward?: Reward;
}

const EMPTY: Progress = { metres: 0, stages: [], cars: [], hours: [], feats: [], earned: {} };
const feat = (id: string) => (p: Progress): [number, number] => [p.feats.includes(id) ? 1 : 0, 1];
const islands = [...new Set(RALLIES.map((r) => r.isla))];
const stagesOf = (rally: string) => STAGES.filter((s) => s.rally === rally).map((s) => s.id);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'primera', name: 'Primera meta', text: 'Acaba un tramo completo.', count: (p) => [Math.min(1, p.stages.length), 1], reward: { kind: 'extra', id: 'faldillas', name: 'Faldillas de rally' } },
  { id: 'limpio', name: 'Sin mancha', text: 'Acaba un tramo sin una sola penalización.', count: feat('limpio'), reward: { kind: 'livery', id: 'calima', name: 'Calima' } },
  { id: 'islas', name: 'De isla en isla', text: 'Acaba un tramo en cada isla.', count: (p) => [islands.filter((i) => STAGES.some((s) => s.isla === i && p.stages.includes(s.id))).length, islands.length], reward: { kind: 'livery', id: 'bandera', name: 'Bandera canaria' } },
  { id: 'rally', name: 'Rally completo', text: 'Acaba todos los tramos de un mismo rally.', count: (p) => RALLIES.map((r): [number, number] => { const all = stagesOf(r.id); return [all.filter((s) => p.stages.includes(s)).length, all.length]; }).sort((a, b) => b[0] / b[1] - a[0] / a[1])[0], reward: { kind: 'livery', id: 'pintadera', name: 'Pintadera' } },
  { id: 'noche', name: 'Noche cerrada', text: 'Acaba un tramo de noche.', count: (p) => [p.hours.includes('noche') ? 1 : 0, 1], reward: { kind: 'extra', id: 'faros', name: 'Faros amarillos' } },
  { id: 'niebla', name: 'Entre la bruma', text: 'Acaba un tramo con niebla.', count: (p) => [p.hours.includes('niebla') ? 1 : 0, 1], reward: { kind: 'extra', id: 'focos', name: 'Parrilla de focos' } },
  { id: 'cielos', name: 'De sol a sol', text: 'Corre con todas las luces y cielos.', count: (p) => [p.hours.length, 6], reward: { kind: 'extra', id: 'capo', name: 'Capó antirreflejos' } },
  { id: 'mojado', name: 'Pies de plomo', text: 'Acaba un tramo mojado sin penalizaciones.', count: feat('mojado'), reward: { kind: 'extra', id: 'pinzas', name: 'Pinzas amarillas' } },
  { id: 'sin-ayudas', name: 'A pelo', text: 'Acaba un tramo sin ayudas a la conducción.', count: feat('sin-ayudas'), reward: { kind: 'livery', id: 'rayo', name: 'Rayo' } },
  { id: 'manual', name: 'Mano a la palanca', text: 'Acaba un tramo con cambio manual.', count: feat('manual') },
  { id: 'mejora', name: 'Rebajando décimas', text: 'Mejora tu propio tiempo en un tramo.', count: feat('mejora'), reward: { kind: 'extra', id: 'banderin', name: 'Banderín canario' } },
  { id: 'intacto', name: 'Ni un rasguño', text: 'Acaba un tramo con daños reales y el coche intacto.', count: feat('intacto') },
  { id: 'garaje', name: 'Parque cerrado', text: 'Acaba un tramo con cada uno de los coches.', count: (p) => [p.cars.length, CARS.length], reward: { kind: 'extra', id: 'dorsal', name: 'Dorsal dorado' } },
  { id: 'cien', name: 'Cien kilómetros', text: 'Suma 100 km corridos.', count: (p) => [Math.min(100, Math.floor(p.metres / 1000)), 100], reward: { kind: 'extra', id: 'parasol', name: 'Parasol tricolor' } },
  { id: 'quinientos', name: 'Quinientos kilómetros', text: 'Suma 500 km corridos.', count: (p) => [Math.min(500, Math.floor(p.metres / 1000)), 500] },
  { id: 'todos', name: 'Canarias entera', text: 'Acaba todos los tramos del juego.', count: (p) => [p.stages.length, STAGES.length] },
];

const with_ = <T>(list: T[], x: T) => (list.includes(x) ? list : [...list, x]);

/** Suma una carrera acabada y devuelve los logros que se consiguen con ella. No cuenta ligas como tramos completos, pero sí todo lo demás. */
export function advance(p: Progress, run: Run, date = new Date().toISOString()): { progress: Progress; won: Achievement[] } {
  const stage = STAGES.find((s) => s.id === run.stageId);
  const length = (stage ?? SPRINTS.find((s) => s.id === run.stageId))?.lengthM ?? 0;
  const feats = [
    run.penalties === 0 && 'limpio', run.penalties === 0 && run.wet && 'mojado', run.unaided && 'sin-ayudas',
    !run.automatic && 'manual', run.improved && 'mejora', run.unscathed && 'intacto',
  ].filter((f): f is string => !!f);
  const next: Progress = {
    metres: p.metres + length,
    stages: stage ? with_(p.stages, stage.id) : p.stages,
    cars: with_(p.cars, run.carId),
    hours: with_(p.hours, run.hour),
    feats: feats.reduce(with_, p.feats),
    earned: p.earned,
  };
  const won = ACHIEVEMENTS.filter((a) => { const [done, all] = a.count(next); return !p.earned[a.id] && done >= all; });
  if (won.length) next.earned = { ...p.earned, ...Object.fromEntries(won.map((a) => [a.id, date])) };
  return { progress: next, won };
}

/** Lo que ya se había corrido antes de que existieran los logros también cuenta, con lo que se guardó de cada carrera. */
export function fromAttempts(list: AttemptRecord[]): Progress {
  return list.filter((a) => a.status !== 'no_valido' && !a.retired).reduce((p, a) => advance(p, {
    stageId: a.stageId, carId: a.carId, wet: a.condition === 'mojado', hour: 'dia', penalties: a.penalties.length, automatic: a.automatic, unaided: false, improved: false, unscathed: false,
  }, a.date).progress, EMPTY);
}

export function loadProgress(): Progress {
  const saved = storage.load<Progress | null>('progreso', null);
  return saved ? { ...EMPTY, ...saved } : fromAttempts(storage.attempts());
}

/** Anota una carrera y dice qué se ha ganado. */
export function noteRun(run: Run, before: Progress = loadProgress()): Achievement[] {
  const { progress, won } = advance(before, run);
  storage.save('progreso', progress);
  return won;
}

/** Decoraciones y detalles que hay que ganarse: los demás están siempre disponibles. */
export const REWARDS = ACHIEVEMENTS.flatMap((a) => (a.reward ? [{ ...a.reward, by: a }] : []));
export const unlocked = (p: Progress, id: string) => { const r = REWARDS.find((x) => x.id === id); return !r || !!p.earned[r.by.id]; };
