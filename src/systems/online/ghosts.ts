import type { CarLook } from '../../game/vehicles/carModel';
import { DEFAULT_LOOKS } from '../../stores/settings';
import { storage } from '../persistence/storage';
import { ghost, type RemoteGhost } from './api';

/** Lo que llega de otro piloto se comprueba: un color o un rótulo raro no debe romper el coche. */
export function safeLook(look: unknown, carId: string): CarLook {
  const base = DEFAULT_LOOKS[carId] ?? Object.values(DEFAULT_LOOKS)[0];
  const l = (look ?? {}) as Record<string, unknown>;
  const color = (k: 'body' | 'accent' | 'rims') => (typeof l[k] === 'string' && /^#[0-9a-f]{6}$/i.test(l[k]) ? l[k] : base[k]);
  const extra = (k: 'suit' | 'helmet') => (typeof l[k] === 'string' && /^#[0-9a-f]{6}$/i.test(l[k]) ? { [k]: l[k] } : {});
  const text = (k: 'plate' | 'driver' | 'codriver', max: number) => (typeof l[k] === 'string' && l[k] ? { [k]: l[k].slice(0, max) } : {});
  const number = Number(l.number);
  return {
    body: color('body'), accent: color('accent'), rims: color('rims'),
    livery: LIVERIES.includes(l.livery as CarLook['livery']) ? (l.livery as CarLook['livery']) : base.livery,
    number: Number.isInteger(number) && number >= 1 && number <= 99 ? number : base.number,
    ...(Array.isArray(l.extras) && { extras: EXTRAS.filter((x) => (l.extras as unknown[]).includes(x)) }),
    ...extra('suit'), ...extra('helmet'), ...text('plate', 10), ...text('driver', 20), ...text('codriver', 20),
  };
}
const LIVERIES: CarLook['livery'][] = ['lisa', 'franjas', 'diagonal', 'bicolor', 'ajedrez', 'olas', 'volcan', 'calima', 'bandera', 'pintadera', 'rayo'];
const EXTRAS = ['faros', 'dorsal', 'faldillas', 'focos', 'pinzas', 'banderin', 'capo', 'parasol'];

/** Descarga el fantasma de otro piloto y lo deja listo para correr contra él, también sin conexión. */
export async function challenge(attempt: string): Promise<RemoteGhost['stage_attempts']> {
  const g = await ghost(attempt);
  const a = g.stage_attempts;
  const kept = storage.setRival({
    stageId: a.stage_id, condition: a.condition, name: a.profiles.display_name, look: safeLook(g.look, a.car_id),
    ghost: { attemptId: a.id, carId: a.car_id, total: a.total_ms / 1000, splits: a.splits_ms.map((t) => t / 1000), replay: g.data },
  });
  if (!kept) throw { message: 'sin_espacio' };
  return a;
}
