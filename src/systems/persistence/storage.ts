import type { Condition, Tyre } from '../../game/physics/surfaces';
import type { Penalty } from '../../game/engine/session';
import type { ResultStatus } from '../anti-cheat/validate';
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
  /** Cuenta y sala a las que pertenece; attemptId si es un intento oficial de campeonato. */
  online?: { userId: string; groupId: string; attemptId?: string };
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

const PREFIX = 'rc:v1:';
const MAX_RECORDS = 400;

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
