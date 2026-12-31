import type { Levels, Upgrade } from '../../data/cars/upgrades';
import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { DamageLevel, Part, RetireCause, RetireRule, Wear } from '../../game/vehicles/damage';
import type { Hour } from '../../game/world/hours';
import { get, rpc } from './api';
import { supabase } from './client';

export type Severity = 'leve' | 'moderado' | 'importante' | 'grave' | 'critico';
export interface LeagueConfig {
  prizes: number[]; bonus: number; points: number[]; repair: Record<Severity, number>; costs: number[];
  max_levels: number; start_levels: number; level_days: number; garage: number; damage: DamageLevel; retire: RetireRule; wet: number;
}
export interface League { id: string; group_id: string; name: string; status: 'activa' | 'finalizada' | 'cancelada'; starts_on: string; config: LeagueConfig }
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
export interface Movement { id: number; kind: 'puesto' | 'participacion' | 'mejora' | 'estetica'; amount: number; detail: { day?: number; pos?: number; tied?: number; car?: string; item?: string; level?: number }; created_at: string }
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

export const leagues = async (group: string) =>
  get<League[]>((await supabase()).from('leagues').select('id, group_id, name, status, starts_on, config').eq('group_id', group).order('created_at', { ascending: false }));
export const createLeague = (group: string, name: string, days: number, startsOn: string, config: Partial<LeagueConfig>) =>
  rpc<string>('create_league', { p_group: group, p_name: name, p_days: days, p_starts_on: startsOn, p_config: config });
export const joinLeague = (league: string, cars: string[]) => rpc('join_league', { p_league: league, p_cars: cars });
export const cancelLeague = (league: string) => rpc('cancel_league', { p_league: league });
export const setActive = (league: string, user: string, active: boolean) => rpc('league_set_active', { p_league: league, p_user: user, p_active: active });
export const leagueState = (league: string) => rpc<LeagueState>('league_state', { p_league: league });
export const leagueDay = (day: string) => rpc<DayResult>('league_day', { p_day: day });
export const leagueStart = (day: string, car: string, tyre: Tyre) => rpc<Grant>('league_start', { p_day: day, p_car: car, p_tyre: tyre });
export const leagueDrop = (day: string) => rpc('league_drop', { p_day: day });
export const leagueRepair = (league: string, car: string, parts: Part[]) => rpc<string>('league_repair', { p_league: league, p_car: car, p_parts: parts });
export const leagueUpgrade = (league: string, car: string, item: Upgrade) => rpc<number>('league_upgrade', { p_league: league, p_car: car, p_item: item });
export const leagueExtra = (league: string, item: string) => rpc('league_extra', { p_league: league, p_item: item });
export const leagueVote = (day: string, yes: boolean) => rpc<boolean>('league_vote', { p_day: day, p_yes: yes });
export const reviewLeague = (id: string, status: 'valido' | 'no_valido' | 'anulado') => rpc('review_league_attempt', { p_id: id, p_status: status });

/** Fecha de hoy en Madrid, la que manda en las ligas, como AAAA-MM-DD. */
export const madridToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
