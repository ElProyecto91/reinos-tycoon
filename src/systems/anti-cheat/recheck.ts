import { getCar } from '../../data/cars';
import { upgraded } from '../../data/cars/upgrades';
import { getStage } from '../../data/stages';
import { buildStageData, cachedStage, initPhysics } from '../../game/engine/world';
import { rerun } from '../../game/replay/rerun';
import { unpack } from '../../game/replay/pack';
import { loadStage } from '../../game/stages/files';
import { DAMAGE, fromPercent } from '../../game/vehicles/damage';
import type { DayTapes } from '../online/league';

export type Verdict = 'cuadra' | 'no_cuadra' | 'sin_grabacion' | 'otra_version';
export interface Recheck { verdict: Verdict; /** Tiempo que sale al repetirla (ms). Nulo si no llega a la meta. */ ms: number | null }

/** Lo que puede variar una misma carrera entre dos dispositivos (ms). En las pruebas sale clavada; el margen es prudencia. */
export const MARGIN = 50;

/**
 * Repite una carrera con los mandos grabados y las condiciones que dice el servidor, y compara el tiempo.
 * Caza un tiempo inventado o un coche retocado. No caza a quien deje que un programa conduzca: eso también es una carrera posible.
 */
export async function recheck(day: DayTapes, run: DayTapes['runs'][number]): Promise<Recheck> {
  if (!run.tape) return { verdict: 'sin_grabacion', ms: null };
  await initPhysics();
  const def = getStage(day.sprint_id);
  const data = cachedStage(def.id) ?? buildStageData(def, await loadStage(def));
  const tape = await unpack(run.tape).catch(() => '');
  const { result, other } = await rerun({
    data, car: upgraded(getCar(run.car_id), run.levels), condition: day.condition, tyre: run.tyre, assist: 0, damage: DAMAGE[day.damage], wear: fromPercent(run.wear), retire: day.retire,
  }, tape);
  if (other) return { verdict: tape ? 'otra_version' : 'no_cuadra', ms: null };
  const ms = result && Math.round(result.total * 1000);
  const penalty = result && Math.round((result.total - result.driveTime) * 1000);
  return { verdict: ms !== null && Math.abs(ms - run.total_ms) <= MARGIN && penalty === run.penalty_ms ? 'cuadra' : 'no_cuadra', ms };
}
