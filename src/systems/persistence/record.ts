import type { RaceResult } from '../../game/engine/session';
import { uid } from '../../utils/math';
import type { Validation } from '../anti-cheat/validate';
import type { AttemptRecord, GameStorage } from './storage';

export type AttemptContext = Pick<AttemptRecord, 'player' | 'stageId' | 'carId' | 'condition' | 'tyre' | 'automatic' | 'online' | 'wear' | 'retired'>;

/** Convierte una llegada a meta en un intento guardado (salvo en demostración). */
export function recordAttempt(store: GameStorage, r: RaceResult, check: Validation, ctx: AttemptContext, replay: string, demo: boolean) {
  const record: AttemptRecord = {
    ...ctx,
    id: uid(),
    date: new Date().toISOString(),
    driveTime: r.driveTime,
    total: r.total,
    penalties: r.penalties,
    splits: r.splits,
    attempt: store.nextAttemptNumber(ctx.player, ctx.stageId),
    status: check.status,
    flags: check.flags,
    pendingSync: true,
  };
  const best = store.ranking(ctx.stageId, ctx.condition).find((a) => a.player === ctx.player)?.total ?? null;
  let saved = false;
  if (!demo) {
    saved = store.addAttempt(record);
    if (check.status !== 'no_valido') {
      store.offerGhost(ctx.stageId, ctx.condition, { attemptId: record.id, carId: record.carId, total: record.total, splits: record.splits, replay });
    }
  }
  return { record, saved, best };
}
