import type { Levels, Upgrade } from '../../data/cars/upgrades';
import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { DamageLevel, Part, RetireCause, RetireRule, Wear } from '../../game/vehicles/damage';
import type { Hour } from '../../game/world/hours';
import { storage } from '../persistence/storage';
import { createInvitation, get, invitations, rpc } from './api';
import { supabase } from './client';

export type Severity = 'leve' | 'moderado' | 'importante' | 'grave' | 'critico';
export interface LeagueConfig {
  prizes: number[]; bonus: number; points: number[]; repair: Record<Severity, number>; costs: number[];
  max_levels: number; start_levels: number; level_days: number; garage: number; damage: DamageLevel; retire: RetireRule; wet: number;
  /** Solo en las ligas creadas desde que existen estas reglas. */
  rest?: number; goals?: number; vote?: 'todos' | 'mayoria';
}
export interface League { id: string; group_id: string; name: string; status: 'activa' | 'finalizada' | 'cancelada'; starts_on: string; config: LeagueConfig; /** Solo viene en el estado de la liga. */ created_by?: string }
export interface LeagueDay {
  id: string; n: number; on_date: string; sprint_id: string; condition: Condition; hour: Hour;
  status: 'pendiente' | 'abierta' | 'cerrada'; starts_at: string; closes_at: string; opened_at: string | null; closed_at: string | null; closed_by: 'votacion' | 'horario' | null;
}
export interface DayPlayer { user_id: string; name: string; car_id: string | null; settled: boolean; used: number; done: boolean; vote: boolean | null }
export interface LeagueCar {
  car_id: string; wear: Wear; levels: Levels; repair_parts: Part[] | null; repair_from: string | null; repair_until: string | null;
  /** Minutos de taller de cada pieza, ya calculados por el servidor. */
  minutes: Record<Part, number>;
}
export interface LeagueStanding { pos: number; user_id: string; name: string; active: boolean; points: number; wins: number; podiums: number; days: number; total_ms: number }
export interface Movement { id: number; kind: 'puesto' | 'participacion' | 'mejora' | 'estetica' | 'objetivo'; amount: number; detail: { day?: number; pos?: number; tied?: number; car?: string; item?: string; level?: number; goal?: GoalId; /** Ajuste por una corrección posterior. */ fix?: boolean }; created_at: string }
export interface LogEntry { id: number; car_id: string; kind: 'dano' | 'taller' | 'reparado' | 'mejora'; detail: { day?: number; wear?: Wear; parts?: Part[]; minutes?: number; item?: Upgrade; level?: number }; created_at: string }
export interface LeagueState {
  now: string; league: League; admin: boolean; joined: boolean; credits: number; level_cap: number; extras: string[]; days: LeagueDay[];
  today: { day_id: string; players: DayPlayer[] } | null; standings: LeagueStanding[]; cars: LeagueCar[]; ledger: Movement[]; log: LogEntry[];
}
export interface DayRow {
  pos: number; tied: number; user_id: string; name: string; car_id: string; best_ms: number; penalty_ms: number; second_ms: number | null; third_ms: number | null;
  finished: number; en_revision: boolean; points: number | null; credits: number | null;
}
export interface LeagueAttempt {
  id: string; user_id: string; name: string; n: number; car_id: string; status: string; total_ms: number | null; penalty_ms: number | null; splits_ms: number[] | null;
  flags: string[]; cause: RetireCause | null; started_at: string; submitted_at: string | null;
}
export interface DayResult { ranking: DayRow[]; attempts: LeagueAttempt[] }
export interface Grant { id: string; sprint_id: string; condition: Condition; hour: Hour; car_id: string; wear: Wear; levels: Levels; damage: DamageLevel; retire: RetireRule }

/** Todas las ligas de mis salas, la más reciente primero. */
export const leagues = async () =>
  get<League[]>((await supabase()).from('leagues').select('id, group_id, name, status, starts_on, config').order('created_at', { ascending: false }));
export const createLeague = (group: string, name: string, days: number, startsOn: string, config: Partial<LeagueConfig>) =>
  rpc<string>('create_league', { p_group: group, p_name: name, p_days: days, p_starts_on: startsOn, p_config: config });
/** Con sala propia: quien la crea la administra e invita con un enlace. */
export const newLeague = (name: string, days: number, startsOn: string, config: Partial<LeagueConfig>) =>
  rpc<string>('new_league', { p_name: name, p_days: days, p_starts_on: startsOn, p_config: config });

interface Kept { code: string; until: number }
const LINKS = 'enlaces';
/** Enlace de invitación de una liga: 50 usos y 30 días. Se guarda en este dispositivo para poder volver a compartirlo. */
export async function inviteLink(group: string, fresh = false): Promise<string> {
  const kept = storage.load<Record<string, Kept>>(LINKS, {});
  const now = Date.now();
  // Si en la sala ya no queda ninguna invitación viva, la guardada tampoco vale.
  if (!fresh && kept[group]?.until > now && (await invitations(group)).some((i) => i.uses < i.max_uses)) return kept[group].code;
  const code = await createInvitation(group, 50, 720);
  storage.save(LINKS, { ...Object.fromEntries(Object.entries(kept).filter(([, k]) => k.until > now)), [group]: { code, until: now + 29 * 86400_000 } });
  return code;
}

export const joinLeague = (league: string, cars: string[]) => rpc('join_league', { p_league: league, p_cars: cars });
export const cancelLeague = (league: string) => rpc('cancel_league', { p_league: league });
/** La borra entera, con los tiempos de todos. Solo quien la creó. */
export const deleteLeague = (league: string) => rpc('delete_league', { p_league: league });
export const setActive = (league: string, user: string, active: boolean) => rpc('league_set_active', { p_league: league, p_user: user, p_active: active });
export const leagueState = (league: string) => rpc<LeagueState>('league_state', { p_league: league });
/** Tiempos en revisión que aún se pueden resolver. Con un servidor sin esta función, ninguno. */
export const leaguePending = (league: string) => rpc<{ day_id: string; n: number; count: number }[]>('league_pending', { p_league: league }).catch(() => []);
export type GoalId = 'limpia' | 'entero' | 'progreso';
export interface Goals { goals: { id: GoalId; done: boolean }[]; full_days: number; milestones: { at: number; item: string }[] }
/** Objetivos de hoy y piezas por ganar. Con un servidor sin esta función, nada. */
export const leagueGoals = (league: string) => rpc<Goals>('league_goals', { p_league: league }).catch(() => null);
export const leagueDay = (day: string) => rpc<DayResult>('league_day', { p_day: day });
export interface DayReplay {
  day: { n: number; sprint_id: string; condition: Condition; hour: Hour; closed: boolean };
  runs: { user_id: string; name: string; car_id: string; total_ms: number | null; review?: boolean; data: string; look: unknown }[];
  /** Quien aún no tiene ningún recorrido guardado. */
  missing: string[];
}
/** Todos los recorridos de una jornada. El servidor solo los da a quien ya ha gastado sus intentos, o con el día cerrado. */
export interface DayTapes {
  sprint_id: string; condition: Condition; damage: DamageLevel; retire: RetireRule;
  runs: { id: string; user_id: string; name: string; car_id: string; tyre: Tyre; wear: Wear; levels: Levels; total_ms: number; penalty_ms: number; review: boolean; tape: string | null }[];
}
/** Mandos de los cinco primeros y de los tiempos en duda, para volver a simularlos aquí. */
export const leagueTapes = (day: string) => rpc<DayTapes>('league_tapes', { p_day: day });
/** Resumen de la pantalla de la liga. Nulo si el servidor no tiene la función: entonces se recarga siempre. */
export const leagueMark = (league: string) => rpc<string>('league_mark', { p_league: league }).catch(() => null);
export const leagueReplay = (day: string) => rpc<DayReplay>('league_replay', { p_day: day });
export const leagueStart = (day: string, car: string, tyre: Tyre) => rpc<Grant>('league_start', { p_day: day, p_car: car, p_tyre: tyre });
export const leagueDrop = (day: string) => rpc('league_drop', { p_day: day });
export const leagueRepair = (league: string, car: string, parts: Part[]) => rpc<string>('league_repair', { p_league: league, p_car: car, p_parts: parts });
export const leagueUpgrade = (league: string, car: string, item: Upgrade) => rpc<number>('league_upgrade', { p_league: league, p_car: car, p_item: item });
export const leagueExtra = (league: string, item: string) => rpc('league_extra', { p_league: league, p_item: item });
export const leagueVote = (day: string, yes: boolean) => rpc<boolean>('league_vote', { p_day: day, p_yes: yes });
export const reviewLeague = (id: string, status: 'valido' | 'no_valido' | 'anulado') => rpc('review_league_attempt', { p_id: id, p_status: status });

/** Fecha en Madrid, la que manda en las ligas, como AAAA-MM-DD. */
export const madridToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
export const madridHour = (now = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(now));
