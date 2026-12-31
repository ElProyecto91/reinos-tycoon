import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { DamageLevel, Wear } from '../../game/vehicles/damage';
import type { Hour } from '../../game/world/hours';
import { storage } from '../persistence/storage';

/** Intento oficial concedido por el servidor. Solo se puede correr una vez. */
export interface OfficialAttempt {
  attemptId: string;
  userId: string;
  groupId: string;
  championshipId: string;
  championship: string;
  csId: string;
  stageId: string;
  carId: string;
  condition: Condition;
  tyre: Tyre;
  hour?: Hour;
  damage?: DamageLevel;
  /** Estado en que sale el coche, en porcentajes. */
  wear?: Wear | null;
  /** Pasa a true al darse la salida: desde ahí no se puede volver a empezar. */
  started: boolean;
}

const KEY = 'official';
export const getOfficial = () => storage.load<OfficialAttempt | null>(KEY, null);
export const setOfficial = (o: OfficialAttempt | null) => storage.save(KEY, o);
export function markOfficialStarted() {
  const o = getOfficial();
  if (o) setOfficial({ ...o, started: true });
}
