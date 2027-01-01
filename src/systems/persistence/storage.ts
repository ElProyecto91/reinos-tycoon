import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { Penalty } from '../../game/engine/session';
import type { ResultStatus } from '../anti-cheat/validate';
import type { Look } from '../../game/vehicles/body/types';
import type { RetireCause, Wear } from '../../game/vehicles/damage';
import { toCsv } from '../../utils/csv';

export interface KeyValue {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface AttemptRecord {
  /** Identificador único generado en el dispositivo: evita duplicados al sincronizar. */
  id: string;
  player: string;
  stageId: string;
  carId: string;
  condition: Condition;
  tyre: Tyre;
  automatic: boolean;
  date: string;
  driveTime: number;
  total: number;
  penalties: Penalty[];
  splits: number[];
  /** Número de intento de este jugador en el tramo. */
  attempt: number;
  status: ResultStatus;
  flags: string[];
  /** Todavía no enviado al servidor (solo se envían los que llevan "online"). */
  pendingSync: boolean;
  /** Cuenta y sala a las que pertenece; attemptId si es un intento oficial de campeonato o de liga. */
  online?: { userId: string; groupId: string; attemptId?: string; league?: string };
  /** No llegó a meta: qué se rompió. */
  retired?: RetireCause;
  /** Cómo llegó el coche, en porcentajes (solo en pruebas con daños). */
  wear?: Wear;
  serverStatus?: string;
  syncError?: string;
}

export interface Ghost {
  attemptId: string;
  carId: string;
  total: number;
  splits: number[];
  replay: string;
}

/** Repetición propia a la espera de subirse a la sala. */
export interface PendingReplay {
  /** Identificador del intento en este dispositivo. */
  id: string;
  /** Identificador en el servidor. */
  remoteId: string;
  userId: string;
  data: string;
  look: Look;
  /** De una jornada de liga: se ve con las de los demás. */
  league?: boolean;
  /** Mandos de la carrera: con ellos la liga puede comprobar el tiempo. */
  tape?: string;
}

/** Piloto contra el que se corre: su fantasma sustituye al propio. */
export interface Rival {
  stageId: string;
  condition: Condition;
  name: string;
  look: Look | null;
  ghost: Ghost;
}

const PREFIX = 'rc:v1:';
const MAX_RECORDS = 400;
const MAX_REPLAYS = 5;

export function memoryStore(): KeyValue {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

export class GameStorage {
  constructor(private readonly kv: KeyValue) {}

  load<T>(key: string, fallback: T): T {
    try {
      const raw = this.kv.getItem(PREFIX + key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  }

  /** Devuelve false si el dispositivo no permite guardar (almacenamiento lleno o bloqueado). */
  save(key: string, value: unknown): boolean {
    try {
      this.kv.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  attempts(): AttemptRecord[] {
    return this.load<AttemptRecord[]>('attempts', []);
  }

  nextAttemptNumber(player: string, stageId: string) {
    return 1 + this.attempts().filter((a) => a.player === player && a.stageId === stageId).reduce((m, a) => Math.max(m, a.attempt), 0);
  }

  addAttempt(record: AttemptRecord): boolean {
    const list = this.attempts();
    if (list.some((a) => a.id === record.id)) return true;
    list.push(record);
    return this.save('attempts', list.slice(-MAX_RECORDS));
  }

  updateAttempt(id: string, patch: Partial<AttemptRecord>): boolean {
    return this.save('attempts', this.attempts().map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  /** Clasificación local de un tramo: mejores tiempos válidos primero. */
  ranking(stageId: string, condition?: Condition): AttemptRecord[] {
    return this.attempts()
      .filter((a) => a.stageId === stageId && a.status !== 'no_valido' && (!condition || a.condition === condition))
      .sort((a, b) => a.total - b.total || a.date.localeCompare(b.date));
  }

  ghost(stageId: string, condition: Condition): Ghost | null {
    return this.load<Ghost | null>(`ghost:${stageId}:${condition}`, null);
  }

  /** Guarda el fantasma solo si mejora al anterior. */
  offerGhost(stageId: string, condition: Condition, ghost: Ghost): boolean {
    const current = this.ghost(stageId, condition);
    if (current && current.total <= ghost.total) return false;
    return this.save(`ghost:${stageId}:${condition}`, ghost);
  }

  /** Cambia la repetición guardada por su versión comprimida, si sigue siendo la misma. */
  shrinkGhost(stageId: string, condition: Condition, attemptId: string, replay: string) {
    const current = this.ghost(stageId, condition);
    if (current?.attemptId === attemptId) this.save(`ghost:${stageId}:${condition}`, { ...current, replay });
  }

  replays(): PendingReplay[] {
    return this.load<PendingReplay[]>('replays', []);
  }

  keepReplay(r: PendingReplay): boolean {
    return this.save('replays', [...this.replays().filter((x) => x.id !== r.id), r].slice(-MAX_REPLAYS));
  }

  dropReplay(id: string) {
    this.save('replays', this.replays().filter((x) => x.id !== id));
  }

  /** El rival elegido, si es de este tramo y esta carretera. */
  rival(stageId: string, condition: Condition): Rival | null {
    const r = this.load<Rival | null>('rival', null);
    return r && r.stageId === stageId && r.condition === condition ? r : null;
  }

  setRival(r: Rival | null): boolean {
    return this.save('rival', r);
  }

  exportCsv(): string {
    const cols = ['id', 'player', 'stageId', 'carId', 'condition', 'tyre', 'attempt', 'date', 'driveTime', 'total', 'status', 'flags'] as const;
    return toCsv([[...cols], ...this.attempts().map((a) => cols.map((c) => a[c]))]);
  }
}

function browserStore(): KeyValue {
  try {
    const s = globalThis.localStorage;
    s.getItem(PREFIX);
    return s;
  } catch {
    return memoryStore();
  }
}

export const storage = new GameStorage(browserStore());
