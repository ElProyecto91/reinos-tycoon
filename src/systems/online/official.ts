import type { Levels } from '../../data/cars/upgrades';
import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { DamageLevel, RetireRule, Wear } from '../../game/vehicles/damage';
import type { Hour } from '../../game/world/hours';
import { storage } from '../persistence/storage';
import { supabase } from './client';

/** Intento oficial concedido por el servidor. Solo se puede correr una vez. */
export interface OfficialAttempt {
  attemptId: string;
  userId: string;
  groupId: string;
  championshipId?: string;
  championship: string;
  /** Prueba del campeonato o jornada de la liga. */
  csId: string;
  stageId: string;
  carId: string;
  condition: Condition;
  tyre: Tyre;
  hour?: Hour;
  damage?: DamageLevel;
  /** Regla de abandono de la liga. */
  retire?: RetireRule;
  /** Estado en que sale el coche, en porcentajes. */
  wear?: Wear | null;
  /** Mejoras del coche en su liga. */
  upgrades?: Levels | null;
  /** Liga a la que pertenece: su tiempo va por otro camino que el de los campeonatos. */
  league?: string;
  /** Detalles estéticos comprados en la liga. */
  extras?: string[];
  /** Pasa a true al darse la salida: desde ahí no se puede volver a empezar. */
  started: boolean;
}

const KEY = 'official';
export const getOfficial = () => storage.load<OfficialAttempt | null>(KEY, null);
export const setOfficial = (o: OfficialAttempt | null) => storage.save(KEY, o);
export function markOfficialStarted(o: OfficialAttempt) {
  setOfficial({ ...o, started: true });
  if (o.league) void confirmStart(o.attemptId);
}

/**
 * Apunta en el servidor el momento de la salida. Con mala cobertura insiste tres segundos; después sería una hora falsa.
 * Si no llega, la carrera sigue igual y el tiempo queda para revisar.
 */
async function confirmStart(id: string) {
  const until = Date.now() + 3000;
  while (Date.now() < until) {
    try {
      const { error } = await (await supabase()).rpc('league_go', { p_id: id });
      if (!error) return;
    } catch { /* sin red: se insiste */ }
    await new Promise((done) => setTimeout(done, 700));
  }
}
