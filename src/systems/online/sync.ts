import { create } from 'zustand';
import type { AttemptRecord } from '../persistence/storage';
import { storage } from '../persistence/storage';
import { hasSavedSession, supabase } from './client';
import { errorText, isFinalError, isNetworkError } from './errors';

export interface SyncOutcome {
  status?: string;
  error?: string;
}

/** Resultado de cada envío de esta sesión, para enseñarlo en pantalla. */
export const useSync = create<{ outcomes: Record<string, SyncOutcome> }>(() => ({ outcomes: {} }));

const ms = (seconds: number) => Math.round(seconds * 1000);

/** Llamada que corresponde a un intento guardado, o null si no hay que enviarlo. */
export function submission(a: AttemptRecord): { fn: string; args: Record<string, unknown> } | null {
  if (!a.pendingSync || !a.online) return null;
  const times = {
    p_drive_ms: ms(a.driveTime),
    p_penalty_ms: ms(a.penalties.reduce((sum, p) => sum + p.seconds, 0)),
    p_splits_ms: a.splits.map(ms),
    p_flags: a.flags,
  };
  if (a.retired) {
    if (!a.online.league) return null;
    return { fn: 'league_retire', args: { p_id: a.online.attemptId, p_splits_ms: times.p_splits_ms, p_cause: a.retired, p_wear: a.wear ?? null } };
  }
  if (a.online.attemptId) return { fn: a.online.league ? 'league_submit' : 'submit_attempt', args: { p_id: a.online.attemptId, ...times, ...(a.wear && { p_wear: a.wear }) } };
  if (a.status === 'no_valido') return null;
  return {
    fn: 'submit_free_attempt',
    args: { p_id: a.id, p_group: a.online.groupId, p_stage: a.stageId, p_car: a.carId, p_condition: a.condition, p_tyre: a.tyre, ...times },
  };
}

let running: Promise<void> | null = null;

async function run(extra?: AttemptRecord) {
  if (!hasSavedSession()) return;
  const list = storage.attempts();
  // Si el dispositivo no pudo guardar el intento, al menos se intenta enviar ahora.
  if (extra && !list.some((a) => a.id === extra.id)) list.push(extra);
  const waiting = list.filter((a) => submission(a));
  if (!waiting.length && !storage.replays().length) return;
  const db = await supabase();
  const user = (await db.auth.getSession()).data.session?.user.id;
  if (!user) return;
  for (const a of waiting) {
    if (a.online!.userId !== user) continue; // de otra cuenta que usa este dispositivo
    const { fn, args } = submission(a)!;
    const { data, error } = await db.rpc(fn, args);
    if (error && !isFinalError(error)) return; // sin red o servidor caído: se reintenta después
    const outcome: SyncOutcome = error ? { error: errorText(error) } : { status: data as string };
    storage.updateAttempt(a.id, { pendingSync: false, serverStatus: outcome.status, syncError: outcome.error });
    useSync.setState((s) => ({ outcomes: { ...s.outcomes, [a.id]: outcome } }));
  }
  await uploadReplays(db, user);
}

/** Sube las repeticiones de los tiempos ya aceptados: con ellas los demás corren contra su fantasma, o ven la jornada de liga con todos a la vez. */
async function uploadReplays(db: Awaited<ReturnType<typeof supabase>>, user: string) {
  for (const r of storage.replays()) {
    if (r.userId !== user) continue;
    const attempt = storage.attempts().find((a) => a.id === r.id);
    if (attempt?.pendingSync) continue; // su tiempo aún no ha llegado
    const accepted = attempt?.serverStatus === 'valido' || attempt?.serverStatus === 'revision' || attempt?.serverStatus === 'abandono';
    if (accepted) {
      const { data: kept, error } = await db.rpc(r.league ? 'save_league_replay' : 'save_ghost', { p_attempt: r.remoteId, p_data: r.data, p_look: r.look });
      if (error && !isFinalError(error)) return;
      if (kept && r.tape) {
        // Solo hacen falta los mandos del tiempo que cuenta. Sin red se repite todo más tarde, que es inofensivo; un servidor sin esta función se queda sin ellos.
        const sent = await db.rpc('save_league_tape', { p_attempt: r.remoteId, p_tape: r.tape });
        if (sent.error && isNetworkError(sent.error)) return;
      }
    }
    storage.dropReplay(r.id);
  }
}

/** Envía lo pendiente. Repetirlo es inofensivo: el servidor reconoce los duplicados. */
export async function syncPending(extra?: AttemptRecord): Promise<void> {
  while (running) await running;
  running = run(extra).catch(() => {}).finally(() => { running = null; });
  return running;
}
