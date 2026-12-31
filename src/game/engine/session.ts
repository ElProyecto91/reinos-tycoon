import type { Track } from '../stages/track';
import type { RetireCause } from '../vehicles/damage';

export const STEP = 1 / 120;
export const COUNTDOWN = 3;
export const PENALTY_RECOVER = 10;
export const PENALTY_CUT = 5;

export type Phase = 'countdown' | 'running' | 'finished';

export interface Penalty {
  seconds: number;
  reason: 'recuperacion' | 'recorte';
  s: number;
}

export interface Telemetry {
  maxSpeed: number;
  maxStepDistance: number;
  resets: number;
  impacts: number;
  /** Pausas que cuentan para la revisión: todas las pedidas, y las forzadas a partir de la segunda. */
  pauses: number;
  /** Veces que el dispositivo cortó la carrera: una llamada, otra aplicación, la pantalla apagada. */
  cuts: number;
  /** Tiempo real transcurrido (s) mientras el cronómetro corría, sin contar pausas. */
  wallTime: number;
}

export interface RaceResult {
  /** Tiempo de conducción sin penalizaciones (s). */
  driveTime: number;
  penalties: Penalty[];
  total: number;
  splits: number[];
  telemetry: Telemetry;
}

/** Reglas de carrera: cuenta atrás, cronómetro, parciales, penalizaciones y meta. */
export class RaceSession {
  phase: Phase = 'countdown';
  countdown = COUNTDOWN;
  private ticks = 0;
  readonly penalties: Penalty[] = [];
  readonly splits: number[] = [];
  readonly telemetry: Telemetry = { maxSpeed: 0, maxStepDistance: 0, resets: 0, impacts: 0, pauses: 0, cuts: 0, wallTime: 0 };
  readonly checkpoints: number[] = [];
  s: number;
  result: RaceResult | null = null;
  /** El coche se quedó en el tramo: por qué. */
  retired: RetireCause | null = null;

  constructor(private readonly track: Track) {
    this.s = track.startS - 3;
    for (let s = track.startS + track.sector; s < track.finishS - 100; s += track.sector) this.checkpoints.push(s);
  }

  /** El tiempo se cuenta en pasos de física: es independiente de los FPS y se detiene en pausa. */
  get driveTime() {
    return this.ticks * STEP;
  }

  get penaltyTime() {
    return this.penalties.reduce((a, p) => a + p.seconds, 0);
  }

  get progress() {
    return Math.min(1, Math.max(0, (this.s - this.track.startS) / (this.track.finishS - this.track.startS)));
  }

  addPenalty(reason: Penalty['reason'], seconds: number) {
    if (this.phase !== 'running') return;
    this.penalties.push({ reason, seconds, s: Math.round(this.s) });
  }

  /** Abandono por avería o accidente: el cronómetro se para sin tiempo oficial. */
  retire(cause: RetireCause) {
    if (this.phase !== 'running') return;
    this.phase = 'finished';
    this.retired = cause;
    this.result = this.summary([...this.splits]);
  }

  private summary(splits: number[]): RaceResult {
    return { driveTime: this.driveTime, penalties: [...this.penalties], total: this.driveTime + this.penaltyTime, splits, telemetry: { ...this.telemetry } };
  }

  /** Ha pasado de la meta por fuera del arco: el tiempo sigue corriendo hasta que vuelva y lo cruce. */
  get missedFinish() {
    return this.phase === 'running' && this.s >= this.track.finishS;
  }

  /** Avanza un paso. `s` es la posición actual del coche en el tramo; `inside`, si va entre los postes del arco. */
  step(s: number, inside = true) {
    if (this.phase === 'countdown') {
      this.countdown -= STEP;
      this.s = s;
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.phase = 'running';
      }
      return;
    }
    if (this.phase !== 'running') return;
    this.ticks++;
    const crossing = this.s < this.track.finishS && s >= this.track.finishS;
    this.s = s;
    const next = this.checkpoints[this.splits.length];
    if (next !== undefined && s >= next) this.splits.push(this.driveTime);
    if (crossing && inside && this.splits.length === this.checkpoints.length) {
      this.phase = 'finished';
      this.result = this.summary([...this.splits, this.driveTime]);
    }
  }
}
