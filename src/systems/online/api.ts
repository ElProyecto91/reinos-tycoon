import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { Look } from '../../game/vehicles/body/types';
import type { DamageLevel, Part, Wear } from '../../game/vehicles/damage';
import type { Hour } from '../../game/world/hours';
import { supabase } from './client';

export interface Member { user_id: string; role: 'admin' | 'jugador'; joined_at: string; profiles: { display_name: string } }
export interface Invitation { id: string; max_uses: number; uses: number; expires_at: string; revoked_at: string | null }
export interface Championship { id: string; group_id: string; name: string; status: 'borrador' | 'publicado' | 'finalizado'; points: number[]; damage: DamageLevel; created_at: string }
export interface ChampionshipStage { id: string; stage_id: string; position: number; condition: Condition; hour: Hour; max_attempts: number; opens_at: string; closes_at: string }
export interface Attempt { id: string; championship_stage_id: string; user_id: string; status: string; attempt_number: number; car_id: string; total_ms: number | null; penalty_ms: number | null; splits_ms: number[] | null; submitted_at: string | null; flags: string[]; started_at: string; profiles: { display_name: string } }
export interface StageRow { pos: number; user_id: string; display_name: string; car_id: string; total_ms: number; penalty_ms: number; points: number; en_revision: boolean }
export interface Standing { pos: number; user_id: string; display_name: string; points: number; wins: number; podiums: number; stages_completed: number; total_ms: number }
export interface RecordRow { attempt_id: string; user_id: string; display_name: string; car_id: string; total_ms: number; splits_ms: number[]; set_at: string; has_ghost: boolean }
export interface Entry { user_id: string; car_id: string; wear: Wear; service_min: number; profiles: { display_name: string } }

interface Reply { data: unknown; error: unknown }
export async function get<T>(q: PromiseLike<Reply>): Promise<T> {
  const { data, error } = await q;
  if (error) throw error;
  return data as T;
}
export const rpc = async <T = void>(fn: string, args: Record<string, unknown> = {}) => get<T>((await supabase()).rpc(fn, args));

/** Altas y entradas, sin correo ni contraseña: las atiende la función "cuentas". */
async function account<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await (await supabase()).functions.invoke('cuentas', { body });
  if (!error) return data as T;
  const context = (error as { context?: unknown }).context;
  const detail = context instanceof Response ? ((await context.json().catch(() => null)) as { error?: string } | null) : null;
  throw detail?.error ? { message: detail.error } : error;
}
export interface Preview { name?: string; host?: string; league?: boolean; days?: number; starts_on?: string; players?: number }
/** Cuenta nueva: con código entra en su sala; sin él, sirve para crear una liga. Devuelve un pase para `enter`. */
export const signUp = async (name: string, code?: string) => (await account<{ token: string }>({ action: 'alta', name, code })).token;
export const claimEntry = async (code: string) => (await account<{ token: string }>({ action: 'entrar', code })).token;
export const preview = (code: string) => account<Preview>({ action: 'mirar', code });

export const createGroup = (name: string) => rpc<string>('create_group', { p_name: name });
/** Devuelve la sala, o null si era un código de dueño. */
export const redeem = (code: string) => rpc<string | null>('redeem_invitation', { p_code: code });
export const createInvitation = (group: string, uses: number, hours: number) => rpc<string>('create_invitation', { p_group: group, p_max_uses: uses, p_hours: hours });
export const revokeInvitation = (id: string) => rpc('revoke_invitation', { p_id: id });
export const setRole = (group: string, user: string, role: Member['role']) => rpc('set_member_role', { p_group: group, p_user: user, p_role: role });
export const expel = (group: string, user: string) => rpc('expel_member', { p_group: group, p_user: user });
/** Enlace de un solo uso para entrar con una cuenta desde otro dispositivo. Sin `user`, la propia. */
export const entryLink = (user?: string) => rpc<string>('entry_link', { p_user: user ?? null });

export type Doing = 'menu' | 'garaje' | 'carrera' | 'repeticion';
export interface AdminPlayer {
  id: string; name: string; created_at: string; seen_at: string | null; doing: Doing | null; stage_id: string | null; car_id: string | null;
  online: boolean; owner: boolean; seconds_today: number; runs_today: number; seconds_week: number; runs_week: number; rooms: string[];
}
export interface AdminResult { id: string; name: string; stage_id: string; car_id: string; status: string; total_ms: number | null; at: string; place: string; kind: 'liga' | 'campeonato' | 'entrenamiento' }
export interface AdminRoom { id: string; name: string; created_at: string; host: string; members: number; max_members: number; leagues: { name: string; status: 'activa' | 'finalizada' | 'cancelada' }[]; championships: number }
export interface AdminOverview { now: string; accounts: number; players: AdminPlayer[]; results: AdminResult[]; rooms: AdminRoom[] }
export const adminOverview = () => rpc<AdminOverview>('admin_overview');

export const members = async (group: string) =>
  get<Member[]>((await supabase()).from('group_members').select('user_id, role, joined_at, profiles(display_name)').eq('group_id', group).order('joined_at'));
export const invitations = async (group: string) =>
  get<Invitation[]>((await supabase()).from('invitations').select('id, max_uses, uses, expires_at, revoked_at').eq('group_id', group)
    .is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }));

const CHAMP = 'id, group_id, name, status, points, damage, created_at';
export const championships = async (group: string) =>
  get<Championship[]>((await supabase()).from('championships').select(CHAMP).eq('group_id', group).order('created_at', { ascending: false }));

export interface NewStage { stage_id: string; condition: Condition; hour: Hour; max_attempts: number; opens_at: string; closes_at: string }
export async function createChampionship(group: string, name: string, points: number[], damage: DamageLevel, stages: NewStage[]): Promise<string> {
  const db = await supabase();
  const { id } = await get<{ id: string }>(db.from('championships').insert({ group_id: group, name, points, damage }).select('id').single());
  const { error } = await db.from('championship_stages').insert(stages.map((s, i) => ({ ...s, championship_id: id, position: i + 1 })));
  if (error) {
    await db.from('championships').delete().eq('id', id); // no dejar un borrador vacío
    throw error;
  }
  return id;
}

export interface ChampionshipData { champ: Championship; stages: ChampionshipStage[]; entries: Entry[]; attempts: Attempt[]; standings: Standing[] }
export async function championship(id: string): Promise<ChampionshipData> {
  const db = await supabase();
  const [champ, stages, entries, standings] = await Promise.all([
    get<Championship>(db.from('championships').select(CHAMP).eq('id', id).single()),
    get<ChampionshipStage[]>(db.from('championship_stages').select('id, stage_id, position, condition, hour, max_attempts, opens_at, closes_at').eq('championship_id', id).order('position')),
    get<Entry[]>(db.from('championship_entries').select('user_id, car_id, wear, service_min, profiles(display_name)').eq('championship_id', id).order('joined_at')),
    rpc<Standing[]>('championship_standings', { p_champ: id }),
  ]);
  const attempts = await get<Attempt[]>(db.from('stage_attempts')
    .select('id, championship_stage_id, user_id, status, attempt_number, car_id, total_ms, penalty_ms, splits_ms, submitted_at, flags, started_at, profiles(display_name)')
    .in('championship_stage_id', stages.map((s) => s.id)).order('created_at', { ascending: false }).limit(1000));
  return { champ, stages, entries, attempts, standings };
}

export const enrol = async (id: string, car: string) => get<null>((await supabase()).from('championship_entries').insert({ championship_id: id, car_id: car }));
export const publish = (id: string) => rpc('publish_championship', { p_champ: id });
export const finalize = (id: string) => rpc('finalize_championship', { p_champ: id });
export const removeDraft = async (id: string) => get<null>((await supabase()).from('championships').delete().eq('id', id));
export const startAttempt = (cs: string, tyre: Tyre) => rpc<string>('start_attempt', { p_cs: cs, p_tyre: tyre });
export const stageRanking = (cs: string) => rpc<StageRow[]>('stage_ranking', { p_cs: cs });
export const review = (id: string, status: 'valido' | 'no_valido' | 'anulado') => rpc('review_attempt', { p_id: id, p_status: status });
export const stageRecords = (group: string, stage: string, condition: Condition) =>
  rpc<RecordRow[]>('stage_best', { p_group: group, p_stage: stage, p_condition: condition });

export const attemptStart = async (id: string) =>
  get<{ hour: Hour; damage: DamageLevel; wear_start: Wear | null }>((await supabase()).from('stage_attempts').select('hour, damage, wear_start').eq('id', id).single());
export const repair = (champ: string, part: Part) => rpc<Wear>('repair_car', { p_champ: champ, p_part: part });

/** Intentos de una prueba que tienen repetición guardada. */
export const ghostIds = async (attempts: string[]) =>
  attempts.length ? (await get<{ attempt_id: string }[]>((await supabase()).from('race_ghosts').select('attempt_id').in('attempt_id', attempts))).map((g) => g.attempt_id) : [];
export interface RemoteGhost {
  data: string;
  look: Partial<Look>;
  stage_attempts: { id: string; stage_id: string; car_id: string; condition: Condition; hour: Hour; total_ms: number; splits_ms: number[]; profiles: { display_name: string } };
}
export const ghost = async (attempt: string) =>
  get<RemoteGhost>((await supabase()).from('race_ghosts')
    .select('data, look, stage_attempts(id, stage_id, car_id, condition, hour, total_ms, splits_ms, profiles(display_name))').eq('attempt_id', attempt).single());

export interface DuelRow { stage_id: string; condition: Condition; a_ms: number; b_ms: number }
export const duel = (group: string, a: string, b: string) => rpc<DuelRow[]>('duel', { p_group: group, p_a: a, p_b: b });
export interface PilotStats {
  user_id: string; display_name: string; attempts: number; km: number; clean: number; records: number;
  championships: number; titles: number; podiums: number; stage_wins: number;
}
export const stats = (group: string) => rpc<PilotStats[]>('group_stats', { p_group: group });
export interface PastChampionship { id: string; name: string; finished_at: string; championship_results: { position: number; points: number; profiles: { display_name: string } }[] }
export const history = async (group: string) =>
  get<PastChampionship[]>((await supabase()).from('championships').select('id, name, finished_at, championship_results(position, points, profiles(display_name))')
    .eq('group_id', group).eq('status', 'finalizado').lte('championship_results.position', 3).order('finished_at', { ascending: false }).limit(50));

export interface Comment { id: string; user_id: string; body: string; created_at: string; profiles: { display_name: string } }
export async function comments(group: string, champ: string | null): Promise<Comment[]> {
  const q = (await supabase()).from('comments').select('id, user_id, body, created_at, profiles(display_name)').eq('group_id', group);
  return get<Comment[]>((champ ? q.eq('championship_id', champ) : q.is('championship_id', null)).order('created_at', { ascending: false }).limit(100));
}
/** Cuántos mensajes hay y cuál es el último: si no cambia, no hace falta descargar la conversación. */
export async function commentsMark(group: string, champ: string | null): Promise<string | null> {
  const q = (await supabase()).from('comments').select('id', { count: 'exact' }).eq('group_id', group);
  const { data, count, error } = await (champ ? q.eq('championship_id', champ) : q.is('championship_id', null)).order('created_at', { ascending: false }).limit(1);
  return error ? null : `${count}:${data[0]?.id ?? ''}`;
}
export const postComment = (group: string, champ: string | null, body: string) => rpc<string>('post_comment', { p_group: group, p_champ: champ, p_body: body });
export const deleteComment = (id: string) => rpc('delete_comment', { p_id: id });

/** Campeonatos que ha ganado un piloto. */
export const titles = async (userId: string) =>
  (await get<{ created_at: string; championships: { name: string } }[]>((await supabase()).from('championship_results').select('created_at, championships(name)').eq('user_id', userId).eq('position', 1).order('created_at', { ascending: false })))
    .map((r) => ({ name: r.championships.name, date: r.created_at }));
