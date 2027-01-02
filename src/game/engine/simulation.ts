import RAPIER from '@dimforge/rapier3d-compat';
import type { CarSpec } from '../../data/cars';
import { ROUGH, surfaceProps, type Condition, type Surface, type Tyre } from '../physics/surfaces';
import { Tape } from '../replay/inputs';
import { Recorder, REPLAY_EVERY } from '../replay/recorder';
import { archHalf, SHOULDER } from '../stages/track';
import { Damage, hitPoint, type Hit, type Part, type RetireCause, type RetireRule, type Wear } from '../vehicles/damage';
import { NO_INPUT, rotate, Vehicle, type DriveInput } from '../vehicles/vehicleSim';
import { PENALTY_CUT, PENALTY_RECOVER, RaceSession, STEP } from './session';
import { buildPhysicsWorld, Obstacles, type StageData } from './world';

export interface SimConfig {
  data: StageData;
  car: CarSpec;
  condition: Condition;
  tyre: Tyre;
  automatic: boolean;
  /** Ayudas a la conducción (0..1). */
  assist?: number;
  /** Daños mecánicos: 0 ninguno … 1 reales. */
  damage?: number;
  /** Estado en que sale el coche. */
  wear?: Wear;
  /** Si los daños pueden dejar el coche parado en el tramo. */
  retire?: RetireRule;
}

export type SimEvent =
  | { type: 'go' }
  | { type: 'split'; index: number; time: number }
  | { type: 'finish' }
  | { type: 'retire'; cause: RetireCause }
  | { type: 'penalty'; reason: 'recuperacion' | 'recorte'; seconds: number }
  | { type: 'impact'; strength: number; hit: Hit; push: number }
  | { type: 'damage'; part: Part };

/**
 * Versión de la física. Una carrera solo se puede repetir con la misma con la que se corrió: súbela cuando cambie
 * algo que mueva un tiempo (coches, neumáticos, daños, recorridos o penalizaciones). `tests/rerun.test.ts` avisa.
 */
export const PHYSICS = 4;

/** Del borde de la calzada al centro del coche con las cuatro ruedas ya fuera (m). */
const CUT = 0.8;
/** Por debajo de esta velocidad (m/s), con la carrera acabada, el coche está parado. */
const PARKED = 0.6;

/** Simulación completa sin gráficos: la usan el juego y las pruebas. */
export class Simulation {
  world!: RAPIER.World;
  vehicle!: Vehicle;
  session!: RaceSession;
  recorder = new Recorder();
  /** Mandos de toda la carrera, para poder repetir la simulación y comprobar el tiempo. */
  tape = new Tape();
  events: SimEvent[] = [];
  trackIndex = 0;
  offset = 0;
  private queue!: RAPIER.EventQueue;
  private obstacles!: Obstacles;
  private safeIndex = 0;
  private beforeFinish = 0;
  private troubleTime = 0;
  private farTime = 0;
  private wedgedTime = 0;
  private tick = 0;
  private cutSpan = -1;
  private prevPos = { x: 0, y: 0, z: 0 };

  constructor(readonly config: SimConfig) {
    this.reset();
    this.session.telemetry.resets = 0;
  }

  /** Reinicia el tramo desde la salida. */
  reset() {
    const resets = this.session && this.session.phase !== 'countdown' ? this.session.telemetry.resets + 1 : (this.session?.telemetry.resets ?? 0);
    this.world?.free();
    this.queue?.free();
    const { data, car, condition, tyre } = this.config;
    const track = data.track;
    this.world = buildPhysicsWorld(data);
    this.world.timestep = STEP;
    this.obstacles = new Obstacles(this.world, data);
    this.queue = new RAPIER.EventQueue(true);
    this.session = new RaceSession(track);
    this.session.telemetry.resets = resets;
    this.vehicle = new Vehicle(
      this.world,
      condition === 'mojado' ? { ...car, grip: car.grip * car.wet } : car,
      { surfaceAt: (x, z) => this.surfaceAt(x, z), props: (s) => surfaceProps(s, condition, tyre), rough: (s) => ROUGH[s] },
      this.config.automatic,
      this.config.assist,
      new Damage(this.config.damage, this.config.wear),
    );
    const start = track.at(track.startS - 3);
    this.trackIndex = this.safeIndex = start.i;
    this.beforeFinish = track.at(track.finishS - 30).i;
    this.vehicle.place(start.x, start.y, start.z, start.h);
    this.prevPos = { ...this.vehicle.body.translation() };
    this.recorder = new Recorder();
    this.tape = new Tape();
    this.events = [];
    this.tick = 0;
    this.troubleTime = this.farTime = this.wedgedTime = 0;
    this.cutSpan = -1;
  }

  /** Mandos de la carrera, con la versión de la física y el tipo de cambio con que se corrió. */
  get recording() {
    return `${PHYSICS},${this.config.automatic ? 1 : 0}:${this.tape.encode()}`;
  }

  /** En una repetición no hay física que avance el tramo: se le dice por dónde va. */
  follow(s: number) {
    this.trackIndex = this.config.data.track.at(s).i;
  }

  private surfaceAt(x: number, z: number): Surface {
    const q = this.config.data.track.queryNear(x, z, this.trackIndex, 6);
    const half = this.config.data.track.samples[q.index].width / 2;
    const off = Math.abs(q.offset);
    return off <= half ? 'asfalto' : off <= half + SHOULDER ? 'arcen' : 'tierra';
  }

  /** Quien conduce pide volver a la carretera. */
  recover() {
    if (this.session.phase !== 'running') return;
    this.tape.recover();
    this.rescue();
  }

  /** Devuelve el coche a la carretera en el último punto seguro, con penalización. */
  private rescue() {
    const p = this.config.data.track.samples[this.safeIndex];
    this.vehicle.place(p.x, p.y, p.z, p.h);
    this.trackIndex = this.safeIndex;
    this.prevPos = { ...this.vehicle.body.translation() };
    this.troubleTime = this.farTime = this.wedgedTime = 0;
    this.session.addPenalty('recuperacion', PENALTY_RECOVER);
    this.events.push({ type: 'penalty', reason: 'recuperacion', seconds: PENALTY_RECOVER });
  }

  /** Red de seguridad: si el centro del coche queda bajo el suelo, lo deja encima, sin penalizar. */
  private keepAboveGround() {
    const { body, spec } = this.vehicle;
    const p = body.translation();
    const ground = this.vehicle.groundBelow(3);
    if (ground === null || p.y > ground + 0.05) return;
    body.setTranslation({ x: p.x, y: ground + spec.cogHeight, z: p.z }, true);
    const v = body.linvel();
    body.setLinvel({ x: v.x * 0.6, y: Math.max(0, v.y), z: v.z * 0.6 }, true);
  }

  step(asked: DriveInput = NO_INPUT) {
    const { track } = this.config.data;
    const before = this.session.phase;
    const input = before === 'finished' ? asked : this.tape.push(asked);
    const over = before === 'finished';
    const v = this.vehicle.body.linvel();
    // Acabada la carrera, el coche frena y se queda quieto: pisar el freno ya parado metería la marcha atrás.
    const hold = before === 'countdown' || (over && Math.hypot(v.x, v.y, v.z) < PARKED);
    this.vehicle.update(over ? this.stopping() : input, STEP, hold);
    const from = this.vehicle.body.translation();
    this.obstacles.update(from.x, from.z);
    const { body, damage } = this.vehicle;
    const v0 = { ...body.linvel() };
    const w0 = body.angvel().y;
    this.world.step(this.queue);
    this.tick++;
    this.keepAboveGround();

    let hardest = 0;
    this.queue.drainContactForceEvents((e) => {
      const strength = e.totalForceMagnitude() / (this.vehicle.spec.mass * 9.81);
      if (strength > 2.5) {
        this.session.telemetry.impacts++;
        hardest = Math.max(hardest, strength);
      }
    });
    damage.step(STEP);
    if (hardest) {
      const v1 = body.linvel();
      const q = body.rotation();
      const d = rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, { x: v1.x - v0.x, y: v1.y - v0.y, z: v1.z - v0.z });
      const jolt = { ...d, yaw: body.angvel().y - w0 };
      this.events.push({ type: 'impact', strength: Math.min(1, hardest / 25), hit: hitPoint(jolt), push: Math.hypot(d.x, d.z) });
      if (this.session.phase === 'running') {
        for (const part of damage.jolt(jolt)) this.events.push({ type: 'damage', part });
        const cause = damage.retire(this.config.retire ?? 'no');
        if (cause) {
          this.session.retire(cause);
          this.events.push({ type: 'retire', cause });
        }
      }
    }

    const pos = this.vehicle.body.translation();
    const q = track.queryNear(pos.x, pos.z, this.trackIndex, 16);
    this.trackIndex = q.index;
    this.offset = q.offset;
    const sample = track.samples[q.index];
    const half = sample.width / 2;
    const upY = this.vehicle.up.y;

    if (before === 'running') {
      const moved = Math.hypot(pos.x - this.prevPos.x, pos.y - this.prevPos.y, pos.z - this.prevPos.z);
      const t = this.session.telemetry;
      t.maxStepDistance = Math.max(t.maxStepDistance, moved);
      t.maxSpeed = Math.max(t.maxSpeed, Math.abs(this.vehicle.speed));
    }
    this.prevPos = { x: pos.x, y: pos.y, z: pos.z };

    const splits = this.session.splits.length;
    this.session.step(q.s, Math.abs(q.offset) < archHalf(sample));
    if (before === 'countdown' && this.session.phase === 'running') {
      this.tape.go();
      this.events.push({ type: 'go' });
    }
    if (this.session.splits.length > splits) this.events.push({ type: 'split', index: splits, time: this.session.splits[splits] });
    if (before === 'running' && this.session.phase === 'finished' && !this.session.retired) this.events.push({ type: 'finish' });

    if (this.session.phase !== 'running') {
      if (this.session.phase === 'finished' && this.tick % REPLAY_EVERY === 0) this.recorder.push(pos, this.vehicle.body.rotation());
      return;
    }
    if (this.tick % REPLAY_EVERY === 0) this.recorder.push(pos, this.vehicle.body.rotation());

    // Recorte: las cuatro ruedas fuera de la calzada por el interior de una curva.
    if (Math.abs(q.offset) > half + CUT && Math.abs(q.offset) < half + 12) {
      const index = track.corners.findIndex((c) => q.s >= c.s0 && q.s <= c.s1);
      if (index >= 0 && index !== this.cutSpan && Math.sign(q.offset) === Math.sign(track.corners[index].angle)) {
        this.cutSpan = index;
        this.session.addPenalty('recorte', PENALTY_CUT);
        this.events.push({ type: 'penalty', reason: 'recorte', seconds: PENALTY_CUT });
      }
    }

    if (Math.abs(q.offset) <= half && upY > 0.85 && this.tick % 30 === 0) {
      // Punto seguro: unos metros antes para recuperar con margen.
      // Nunca más allá de la meta: quien la pasa por fuera del arco vuelve a salir delante de él.
      this.safeIndex = Math.max(this.safeIndex, Math.min(q.index - 4, this.beforeFinish));
    }

    // Se puede volver conduciendo: solo se rescata al que ha volcado, ha caído lejos, se aleja del tramo
    // o lleva cinco segundos empotrado, aunque sea contra una barrera de la propia calzada, sin dejar de acelerar.
    const lost = q.dist > half + 28 || pos.y < sample.y - 12;
    this.farTime = q.dist > half + 16 ? this.farTime + STEP : 0;
    this.troubleTime = upY < 0.35 ? this.troubleTime + STEP : 0;
    const wedged = Math.abs(this.vehicle.speed) < 0.6 && !input.handbrake && Math.max(input.throttle, input.brake) > 0.3;
    this.wedgedTime = wedged ? this.wedgedTime + STEP : 0;
    if (lost || this.troubleTime > 2.2 || this.farTime > 6 || this.wedgedTime > 5) this.rescue();
  }

  /** Mandos tras la meta: frenar siguiendo la carretera. Averiado, con el motor parado, rueda más hasta detenerse. */
  private stopping(): DriveInput {
    const { retired } = this.session;
    const brake = retired ? 0.3 : this.config.condition === 'mojado' ? 0.5 : 0.7;
    // Marcha atrás los pedales están cambiados.
    const back = this.vehicle.gear === -1;
    return { throttle: back ? brake : 0, brake: back ? 0 : brake, steer: retired ? 0 : this.followSteer(), handbrake: false };
  }

  private followSteer(): number {
    const { track } = this.config.data;
    const pos = this.vehicle.body.translation();
    const s = track.samples[this.trackIndex].s;
    const target = track.at(Math.min(track.length, s + 12));
    const f = this.vehicle.forward;
    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const right = -dx * f.z + dz * f.x;
    const ahead = dx * f.x + dz * f.z;
    return Math.max(-1, Math.min(1, Math.atan2(right, ahead) * 2.4));
  }

  dispose() {
    this.world.free();
    this.queue.free();
  }
}
