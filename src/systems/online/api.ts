import type { Condition, Tyre } from '../../game/physics/surfaces';
import { supabase } from './client';

export interface Member { user_id: string; role: 'admin' | 'jugador'; joined_at: string; profiles: { display_name: string } }
export interface Invitation { id: string; max_uses: number; uses: number; expires_at: string; revoked_at: string | null }
export interface Championship { id: string; group_id: string; name: string; status: 'borrador' | 'publicado' | 'finalizado'; points: number[]; created_at: string }
export interface ChampionshipStage { id: string; stage_id: string; position: number; condition: Condition; max_attempts: number; opens_at: string; closes_at: string }
export interface Attempt { id: string; championship_stage_id: string; user_id: string; status: string; attempt_number: number; total_ms: number | null; flags: string[]; started_at: string; profiles: { display_name: string } }
export interface StageRow { pos: number; user_id: string; display_name: string; car_id: string; total_ms: number; penalty_ms: number; points: number; en_revision: boolean }
export interface Standing { pos: number; user_id: string; display_name: string; points: number; wins: number; podiums: number; stages_completed: number; total_ms: number }
export interface RecordRow { user_id: string; display_name: string; car_id: string; total_ms: number; set_at: string }
export interface Entry { user_id: string; car_id: string; profiles: { display_name: string } }

interface Reply { data: unknown; error: unknown }
async function get<T>(q: PromiseLike<Reply>): Promise<T> {
  const { data, error } = await q;
  if (error) throw error;
  return data as T;
}
const rpc = async <T = void>(fn: string, args: Record<string, unknown> = {}) => get<T>((await supabase()).rpc(fn, args));

/** Alta y contraseña nueva: las atiende la función "cuentas", que exige un código válido. */
async function account(body: Record<string, unknown>): Promise<{ email?: string }> {
  const { data, error } = await (await supabase()).functions.invoke('cuentas', { body });
  if (!error) return data as { email?: string };
  const context = (error as { context?: unknown }).context;
  const detail = context instanceof Response ? ((await context.json().catch(() => null)) as { error?: string } | null) : null;
  throw detail?.error ? { message: detail.error } : error;
}
export const signUp = (code: string, name: string, email: string, password: string) => account({ action: 'alta', code, name, email, password });
export const resetPassword = (code: string, password: string) => account({ action: 'recuperar', code, password });

export const createGroup = (name: string) => rpc<string>('create_group', { p_name: name });
export const redeem = (code: string) => rpc<string>('redeem_invitation', { p_code: code });
export const createInvitation = (group: string, uses: number, hours: number) => rpc<string>('create_invitation', { p_group: group, p_max_uses: uses, p_hours: hours });
export const revokeInvitation = (id: string) => rpc('revoke_invitation', { p_id: id });
export const setRole = (group: string, user: string, role: Member['role']) => rpc('set_member_role', { p_group: group, p_user: user, p_role: role });
export const expel = (group: string, user: string) => rpc('expel_member', { p_group: group, p_user: user });
export const createRecovery = (user: string) => rpc<string>('create_recovery', { p_user: user });

export const members = async (group: string) =>
  get<Member[]>((await supabase()).from('group_members').select('user_id, role, joined_at, profiles(display_name)').eq('group_id', group).order('joined_at'));
export const invitations = async (group: string) =>
  get<Invitation[]>((await supabase()).from('invitations').select('id, max_uses, uses, expires_at, revoked_at').eq('group_id', group)
    .is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }));

const CHAMP = 'id, group_id, name, status, points, created_at';
export const championships = async (group: string) =>
  get<Championship[]>((await supabase()).from('championships').select(CHAMP).eq('group_id', group).order('created_at', { ascending: false }));

export interface NewStage { stage_id: string; condition: Condition; max_attempts: number; opens_at: string; closes_at: string }
export async function createChampionship(group: string, name: string, points: number[], stages: NewStage[]): Promise<string> {
  const db = await supabase();
  const { id } = await get<{ id: string }>(db.from('championships').insert({ group_id: group, name, points }).select('id').single());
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
    get<ChampionshipStage[]>(db.from('championship_stages').select('id, stage_id, position, condition, max_attempts, opens_at, closes_at').eq('championship_id', id).order('position')),
    get<Entry[]>(db.from('championship_entries').select('user_id, car_id, profiles(display_name)').eq('championship_id', id).order('joined_at')),
    rpc<Standing[]>('championship_standings', { p_champ: id }),
  ]);
  const attempts = await get<Attempt[]>(db.from('stage_attempts')
    .select('id, championship_stage_id, user_id, status, attempt_number, total_ms, flags, started_at, profiles(display_name)')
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
  rpc<RecordRow[]>('stage_records', { p_group: group, p_stage: stage, p_condition: condition });
