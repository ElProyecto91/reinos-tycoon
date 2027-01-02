import RAPIER from '@dimforge/rapier3d-compat';
import { REAR_GRIP, type CarSpec } from '../../data/cars';
import { clamp, lerp, valueNoise } from '../../utils/math';
import type { Surface, SurfaceProps } from '../physics/surfaces';
import { Damage } from './damage';

export interface DriveInput {
  throttle: number;
  brake: number;
  /** -1 izquierda … +1 derecha. */
  steer: number;
  handbrake: boolean;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export const NO_INPUT: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export const WHEEL_RADIUS = 0.32;
/** Posición visual de la rueda respecto a la media vía, para que enrase con la aleta. */
export const WHEEL_OUT = 0.98;
const REST = 0.34;
const G = 9.81;
/** Muros, casas, árboles y rocas: chocan con la carrocería, pero las ruedas no se apoyan en ellos. */
export const OBSTACLE = 0x0002ffff;
const GROUND_ONLY = 0xffff0001;
/** El rayo de la suspensión nace por encima del anclaje: si el coche entra en el suelo, las ruedas lo sacan. */
const RAY_LIFT = 0.9;
/** Dureza creciente de los topes de la suspensión. */
const STOP = 60;

export interface WheelState {
  /** Posición local de anclaje de la suspensión. */
  local: { x: number; y: number; z: number };
  front: boolean;
  contact: boolean;
  compression: number;
  /** Del anclaje al eje (m), sin contar los baches: la carretera que se ve es lisa. */
  drop: number;
  load: number;
  slip: number;
  surface: Surface;
  spin: number;
  steerAngle: number;
  /** Velocidad de giro (rad/s) y deslizamiento longitudinal (+ patina, − bloquea). */
  omega: number;
  kappa: number;
  /** Altura de los baches que pisa, suavizada al cambiar de firme. */
  rough: number;
}

interface V3 { x: number; y: number; z: number }
const v = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
const add = (a: V3, b: V3) => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: V3, b: V3) => v(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: V3, s: number) => v(a.x * s, a.y * s, a.z * s);
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V3, b: V3) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a: V3) => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return mul(a, 1 / l);
};

export function rotate(q: { x: number; y: number; z: number; w: number }, p: V3): V3 {
  const u = v(q.x, q.y, q.z);
  const t = mul(cross(u, p), 2);
  return add(add(p, mul(t, q.w)), cross(u, t));
}

/** Curva de par (régimen relativo, par relativo): turbo con meseta y clásico atmosférico puntiagudo. */
const TORQUE: Record<'turbo' | 'atmosferico', [number, number][]> = {
  turbo: [[0, 0.3], [0.18, 0.42], [0.32, 0.7], [0.45, 0.96], [0.56, 1], [0.7, 0.95], [0.86, 0.82], [1, 0.66]],
  atmosferico: [[0, 0.4], [0.18, 0.55], [0.4, 0.78], [0.6, 0.95], [0.75, 1], [0.88, 0.95], [1, 0.82]],
};
const torqueAt = (kind: keyof typeof TORQUE, x: number) => {
  const c = TORQUE[kind];
  for (let i = 1; i < c.length; i++) {
    if (x <= c[i][0]) return lerp(c[i - 1][1], c[i][1], (x - c[i - 1][0]) / (c[i][0] - c[i - 1][0]));
  }
  return c[c.length - 1][1];
};
/** Máximo de par × régimen de cada curva: convierte la potencia declarada en par. */
const PEAK_POWER = { turbo: 0.705, atmosferico: 0.836 };
const WHEEL_INERTIA = 1.1;
const ENGINE_INERTIA = 0.07;
/** Rapidez del volante (recorridos por segundo) despacio y deprisa, al girar y al volver. */
const TURN_IN = [6, 3.6];
const TURN_BACK = [10, 7];
/**
 * Avance de la dirección: al soltar el volante, las ruedas de cualquier coche se alinean solas con la marcha.
 * Es la parte del derrape que corrigen; con el volante en la mano manda quien conduce.
 */
const CASTER = 0.9;
/**
 * Agarre lateral de más respecto al real. Con el de verdad una curva de 90° a 60 km/h son dos segundos y medio de volante
 * a tope, y en una pantalla el coche parece que no gira. Solo de lado: aceleración y frenada no cambian.
 */
const CORNER = 1.4;
/** Cuánto deja de bloquear el freno al girar el volante: una rueda bloqueada no dirige. */
const EASE = 0.8;
const SUBSTEPS = 6;
/** Perfil del firme en [-1, 1]: ondas largas que mueven la carrocería y cortas que trabajan las ruedas. */
const bumps = (x: number, z: number) => valueNoise(x / 7, z / 7, 3) * 0.7 + valueNoise(x / 1.9, z / 1.9, 11) * 0.3;

export interface VehicleEnv {
  surfaceAt(x: number, z: number): Surface;
  props(surface: Surface): SurfaceProps;
  /** Altura (m) de los baches de cada firme; sin esto, es liso. */
  rough?(surface: Surface): number;
}

/**
 * Vehículo "simcade": cuerpo rígido de Rapier + suspensión por raycast + motor,
 * embrague, diferenciales y giro propio de cada rueda. El neumático combina
 * deslizamiento longitudinal y lateral, de modo que acelerar, frenar y girar
 * compiten por el mismo agarre: hay patinada en la salida, bloqueo y derrape.
 * El eje adelante local es +Z y la derecha local es -X.
 */
export class Vehicle {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly wheels: WheelState[];
  gear = 1;
  rpm = 0.2;
  steer = 0;
  private shiftTimer = 0;
  /** Segundos desde que subió de marcha: sin esta espera, patinando en curva bailaría entre dos. */
  private sinceUp = 9;
  private reverseArm = 0;
  /** Velocidad longitudinal en m/s (positiva hacia delante). */
  speed = 0;
  /** Magnitud media de deslizamiento (0..1) para audio y efectos. */
  skid = 0;
  /** Ángulo de volante (rad) disponible a la velocidad actual. */
  steerLimit = 0.5;
  /** Carga del turbo (0..1). */
  boost = 0;
  /** Segundos pidiendo gas sin moverse: a partir de ahí el coche recibe un empujón para salir. */
  private stuck = 0;
  /** Aceleración suavizada durante una repetición. */
  private pushed = 0;
  private clutchOpen = false;
  private prevShiftUp = false;
  private prevShiftDown = false;

  constructor(
    private readonly world: RAPIER.World,
    readonly spec: CarSpec,
    private readonly env: VehicleEnv,
    readonly automatic = true,
    /** Ayudas a la conducción: 0 ninguna … 1 máximas. */
    readonly assist = 0.6,
    readonly damage = new Damage(),
  ) {
    const m = spec.mass;
    const desc = RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(1);
    this.body = world.createRigidBody(desc);
    const sx = 1.8;
    const sy = 1.0;
    const sz = 4.0;
    this.body.setAdditionalMassProperties(
      m,
      v(0, 0, 0),
      v((m / 12) * (sy * sy + sz * sz) * 1.05, (m / 12) * (sx * sx + sz * sz) * 1.0, (m / 12) * (sx * sx + sy * sy) * 1.5),
      { x: 0, y: 0, z: 0, w: 1 },
      true,
    );
    const col = RAPIER.ColliderDesc.roundCuboid(0.76, 0.19, 1.85, 0.12)
      .setTranslation(0, 0.21, 0)
      .setDensity(0)
      .setFriction(0.12)
      .setRestitution(0.12)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(m * G * 1.5);
    this.collider = world.createCollider(col, this.body);

    const a = spec.wheelbase * (1 - spec.weightFront);
    const b = spec.wheelbase * spec.weightFront;
    const hx = spec.track / 2;
    // Altura de anclaje para que, en reposo, el CdG quede a `cogHeight` del suelo.
    const staticComp = (m * G) / 4 / spec.spring;
    const ay = REST + WHEEL_RADIUS - staticComp - spec.cogHeight;
    const mk = (x: number, z: number, front: boolean): WheelState => ({
      local: v(x, ay, z), front, contact: false, compression: 0, drop: REST, load: 0, slip: 0, surface: 'asfalto', spin: 0, steerAngle: 0, omega: 0, kappa: 0, rough: 0,
    });
    // Orden: delantera izq, delantera der, trasera izq, trasera der.
    this.wheels = [mk(hx, a, true), mk(-hx, a, true), mk(hx, -b, false), mk(-hx, -b, false)];
  }

  place(x: number, y: number, z: number, heading: number) {
    this.body.setTranslation(v(x, y + this.spec.cogHeight + 0.05, z), true);
    this.body.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true);
    this.body.setLinvel(v(), true);
    this.body.setAngvel(v(), true);
    this.gear = 1;
    this.sinceUp = 9;
    this.rpm = 0.2;
    this.steer = 0;
    this.speed = 0;
    this.skid = 0;
    this.boost = 0;
    this.stuck = 0;
    for (const w of this.wheels) {
      w.omega = 0;
      w.kappa = 0;
      w.compression = 0;
      w.contact = false;
    }
  }

  /** Cota del suelo bajo el centro del coche, buscándola desde `from` metros por encima. */
  groundBelow(from: number): number | null {
    const p = this.body.translation();
    const hit = this.world.castRay(new RAPIER.Ray(v(p.x, p.y + from, p.z), v(0, -1, 0)), from + 8, true, undefined, GROUND_ONLY, undefined, this.body);
    return hit && p.y + from - hit.timeOfImpact;
  }

  get forward(): V3 {
    return rotate(this.body.rotation(), v(0, 0, 1));
  }

  get up(): V3 {
    return rotate(this.body.rotation(), v(0, 1, 0));
  }

  private gearbox(input: DriveInput, dt: number): { throttle: number; brake: number } {
    const gears = this.spec.gears;
    let { throttle, brake } = input;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.sinceUp += dt;
    const speed = this.speed;

    if (this.gear === -1) {
      // En marcha atrás el freno acelera y el acelerador frena.
      [throttle, brake] = [brake, throttle];
      if (brake > 0.1 && speed > -0.8) {
        this.gear = 1;
        this.shiftTimer = 0.1;
      }
    } else if (brake > 0.5 && throttle < 0.1 && Math.abs(speed) < 0.6) {
      this.reverseArm += dt;
      if (this.reverseArm > 0.35) {
        this.gear = -1;
        this.reverseArm = 0;
      }
    } else {
      this.reverseArm = 0;
    }

    if (this.gear > 0) {
      const top = gears[this.gear - 1];
      if (this.automatic) {
        // Sube al llegar al corte por velocidad o porque las ruedas patinan arriba de vueltas.
        const spinning = this.rpm > 0.97 && speed > top * 0.5;
        if (this.gear < gears.length && (speed > top * 0.95 || spinning) && this.shiftTimer === 0) {
          this.gear++;
          this.sinceUp = 0;
          this.shiftTimer = 0.14 * (this.spec.tune?.shift ?? 1) + this.damage.shiftDelay;
        } else if (this.gear > 1 && (this.sinceUp > 0.9 || brake > 0.1) && speed < gears[this.gear - 2] * (this.rpm > 0.8 ? 0.45 : 0.72) && this.shiftTimer === 0) {
          this.gear--;
          this.shiftTimer = 0.1 * (this.spec.tune?.shift ?? 1) + this.damage.shiftDelay;
        }
      } else {
        if (input.shiftUp && !this.prevShiftUp && this.gear < gears.length) {
          this.gear++;
          this.shiftTimer = 0.14 * (this.spec.tune?.shift ?? 1) + this.damage.shiftDelay;
        }
        if (input.shiftDown && !this.prevShiftDown && this.gear > 1 && speed < gears[this.gear - 2] * 1.05) {
          this.gear--;
          this.shiftTimer = 0.1 * (this.spec.tune?.shift ?? 1) + this.damage.shiftDelay;
        }
      }
    }
    this.prevShiftUp = !!input.shiftUp;
    this.prevShiftDown = !!input.shiftDown;
    return { throttle, brake };
  }

  /** Motor y embrague: par total en las ruedas motrices, retención e inercia reflejada. */
  private engine(throttle: number, driven: WheelState[], dt: number) {
    const { spec } = this;
    const dir = this.gear === -1 ? -1 : 1;
    const top = this.gear === -1 ? 9 : spec.gears[this.gear - 1];
    const kind = spec.turbo ? 'turbo' : 'atmosferico';
    const redline = (spec.redline * Math.PI) / 30;
    const ratio = (redline * WHEEL_RADIUS) / top;
    const mean = driven.reduce((t, w) => t + w.omega, 0) / driven.length;
    const x = (mean * dir * WHEEL_RADIUS) / top;
    // Por debajo del régimen de salida el embrague patina y el motor sube solo.
    const launch = 0.18 + throttle * 0.36;
    const slipping = this.clutchOpen || (Math.abs(this.gear) === 1 && x < launch);
    const rev = slipping ? Math.max(x, launch) : x;
    this.rpm += (clamp(rev, 0.16, 1.03) - this.rpm) * Math.min(1, dt * 28);
    if (spec.turbo) {
      const want = throttle * clamp((this.rpm - 0.22) / 0.28, 0, 1);
      this.boost += (want - this.boost) * Math.min(1, dt * (want > this.boost ? 4.5 * (spec.tune?.boost ?? 1) : 9));
    } else this.boost = throttle;
    const peak = spec.power / (PEAK_POWER[kind] * redline);
    if (this.clutchOpen || this.shiftTimer > 0) return { torque: 0, drag: 0, inertia: 0 };
    const cut = x >= 1 ? 0 : 1;
    const charge = spec.turbo ? 0.55 + 0.45 * this.boost : 1;
    return {
      torque: dir * throttle * cut * charge * peak * torqueAt(kind, clamp(rev, 0, 1)) * ratio * 0.88 * this.damage.power,
      drag: throttle < 0.05 && !slipping ? 0.2 * peak * clamp(x, 0, 1.2) * ratio : 0,
      inertia: slipping ? 0 : ENGINE_INERTIA * ratio * ratio,
    };
  }

  /**
   * Repetición: coloca el coche como en la grabación, sin fuerzas. Marcha, régimen, ruedas y
   * derrape se deducen del movimiento. Devuelve el gas y el freno que explicarían la aceleración.
   */
  mimic(pos: V3, rot: { x: number; y: number; z: number; w: number }, vel: V3, yaw: number, dt: number): { throttle: number; brake: number } {
    const { body, spec } = this;
    body.setTranslation(pos, true);
    body.setRotation(rot, true);
    body.setLinvel(vel, true);
    body.setAngvel(v(0, yaw, 0), true);
    const fwd = this.forward;
    const up = this.up;
    const before = this.speed;
    this.speed = dot(vel, fwd);
    const accel = dt > 0 ? clamp((this.speed - before) / dt, -14, 14) : 0;
    this.pushed += (accel - this.pushed) * Math.min(1, dt * 5);
    const { gears } = spec;
    this.gear = Math.max(1, this.gear);
    while (this.gear < gears.length && this.speed > gears[this.gear - 1] * 0.95) this.gear++;
    while (this.gear > 1 && this.speed < gears[this.gear - 2] * 0.7) this.gear--;
    this.rpm += (clamp(this.speed / gears[this.gear - 1], 0.18, 1) - this.rpm) * Math.min(1, dt * 12);
    const beta = Math.abs(this.speed) > 4 ? Math.atan2(dot(vel, cross(fwd, up)), Math.abs(this.speed)) : 0;
    const turn = Math.abs(this.speed) > 2 ? clamp(beta - Math.atan((yaw * spec.wheelbase) / this.speed), -spec.steerMax, spec.steerMax) : 0;
    this.steer += (turn - this.steer) * Math.min(1, dt * 12);
    const slip = clamp((Math.abs(beta) - 0.1) / 0.22, 0, 1);
    const down = mul(up, -1);
    const reach = REST + WHEEL_RADIUS;
    for (const w of this.wheels) {
      const origin = add(pos, rotate(rot, w.local));
      const hit = this.world.castRay(new RAPIER.Ray(add(origin, mul(up, RAY_LIFT)), down), reach + RAY_LIFT, true, undefined, GROUND_ONLY, undefined, body);
      w.contact = !!hit;
      w.compression = hit ? clamp(reach - hit.timeOfImpact + RAY_LIFT, 0, REST) : 0;
      if (hit) w.surface = this.env.surfaceAt(origin.x, origin.z);
      w.steerAngle = w.front ? -this.steer : 0;
      w.omega = this.speed / WHEEL_RADIUS;
      w.spin += w.omega * dt;
      w.slip = w.contact ? slip : 0;
    }
    this.skid = slip;
    const throttle = this.speed < 1 ? 0 : clamp(0.35 + this.pushed / 5, 0, 1);
    this.boost = spec.turbo ? throttle : 0;
    return { throttle, brake: this.pushed < -3 ? clamp(-this.pushed / 9, 0, 1) : 0 };
  }

  /** Aplica fuerzas para un paso de duración dt. Llamar antes de world.step(). */
  update(input: DriveInput, dt: number, hold = false) {
    const body = this.body;
    const spec = this.spec;
    const rot = body.rotation();
    const pos = body.translation();
    const fwd = this.forward;
    const up = this.up;
    const linvel = body.linvel();
    this.speed = dot(linvel, fwd);
    const planar = Math.hypot(linvel.x, linvel.z);

    let throttle = clamp(input.throttle, 0, 1);
    let brake = clamp(input.brake, 0, 1);
    if (!hold) ({ throttle, brake } = this.gearbox(input, dt));

    // Dirección: el tope de volante es el que aprovecha el neumático a esa velocidad.
    const target = clamp(input.steer, -1, 1);
    const hurry = Math.abs(target) > Math.abs(this.steer) && Math.sign(target) === Math.sign(this.steer || target) ? TURN_IN : TURN_BACK;
    const rate = (spec.tune?.steer ?? 1) * lerp(hurry[0], hurry[1], clamp((planar - 11) / 19, 0, 1));
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);
    const road = this.env.props(this.wheels[0].surface);
    const { damage } = this;
    const grip = road.mu * CORNER * spec.grip * damage.grip(true) * G;
    this.steerLimit = Math.min(spec.steerMax, Math.atan((spec.wheelbase * grip) / Math.max(planar * planar, 1)) + road.peak * 1.2);
    // Contravolante asistido: en el derrape las ruedas buscan la dirección de la marcha.
    let counter = 0;
    let slide = 0;
    if (planar > 5 && this.speed > 2) {
      const right = cross(fwd, up);
      const beta = Math.atan2(dot(linvel, right), this.speed);
      slide = beta;
      counter = Math.sign(beta) * Math.max(0, Math.abs(beta) - 0.06) * Math.max(this.assist, CASTER * (1 - Math.abs(this.steer)));
    }
    // El tope se mide desde la dirección de la marcha: al cruzarse, quien conduce puede contravolantear todo lo que pida el derrape.
    const wheel = this.steer * damage.steering + (planar > 2 ? damage.drift : 0);
    const room = planar > 5 && this.speed > 2 && wheel * slide > 0 ? Math.abs(slide) : 0;
    const steerAngle = clamp(wheel * (this.steerLimit + room) + counter, -spec.steerMax, spec.steerMax);

    const down = mul(up, -1);
    const maxToi = REST + WHEEL_RADIUS;

    // Primera pasada: suspensión.
    const hits = this.wheels.map((w) => {
      const origin = add(pos, rotate(rot, w.local));
      const ray = new RAPIER.Ray(add(origin, mul(up, RAY_LIFT)), down);
      const hit = this.world.castRayAndGetNormal(ray, maxToi + RAY_LIFT, true, undefined, GROUND_ONLY, undefined, body);
      const prev = w.compression;
      w.contact = !!hit && up.y > 0.2;
      if (!hit || !w.contact) {
        w.compression = 0;
        w.drop = REST;
        w.load = 0;
        return null;
      }
      const toi = hit.timeOfImpact - RAY_LIFT;
      w.drop = Math.min(REST, toi - WHEEL_RADIUS);
      // Las irregularidades del firme entran por la rueda; la malla de la carretera es lisa.
      const foot = add(origin, mul(down, toi));
      w.compression = Math.max(0, maxToi - toi + ((w.rough += ((this.env.rough?.(w.surface) ?? 0) - w.rough) * Math.min(1, dt * 20)) * bumps(foot.x, foot.z)));
      const contact = foot;
      const rate = prev === 0 ? -dot(body.velocityAtPoint(origin), up) : (w.compression - prev) / dt;
      let f = spec.spring * w.compression + spec.damper * damage.damping(w.front) * clamp(rate, -4, 4);
      // Topes de goma: se endurecen poco a poco y absorben la caída antes de que toque el chasis.
      const deep = Math.max(0, w.compression - REST * 0.55);
      f += spec.spring * deep * (1 + deep * STOP);
      w.load = f;
      return { origin, contact, normal: hit.normal as V3 };
    });

    // Estabilizadoras: más dura detrás, para que el coche rote al entrar en la curva.
    for (const [l, r, k] of [[0, 1, 0.3], [2, 3, 0.45]]) {
      const a = this.wheels[l];
      const b = this.wheels[r];
      const f = (a.compression - b.compression) * spec.spring * k;
      if (a.contact) a.load += f;
      if (b.contact) b.load -= f;
    }

    // El apoyo aerodinámico agarra sin comprimir la suspensión.
    const downforce = ((spec.tune?.downforce ?? 0) * planar * planar * spec.mass) / 4 / 40;

    // Segunda pasada: velocidad de cada huella y agarre disponible.
    const patches = this.wheels.map((w, i) => {
      const h = hits[i];
      w.steerAngle = w.front ? -steerAngle : 0;
      if (!h) return { w, muF: 0, vLong: this.speed, vLat: 0, f: fwd, r: fwd, at: pos, sp: road, load: 0, fx: 0, fy: 0, rho: 0 };
      const load = clamp(w.load, 0, spec.mass * G * 2.5);
      body.applyImpulseAtPoint(mul(up, load * dt), h.origin, true);
      w.surface = this.env.surfaceAt(h.contact.x, h.contact.z);
      const sp = this.env.props(w.surface);
      const n = h.normal;
      let f = norm(sub(fwd, mul(n, dot(fwd, n))));
      let r = norm(cross(f, n));
      if (w.front) {
        const c = Math.cos(steerAngle);
        const s = Math.sin(steerAngle);
        const nf = add(mul(f, c), mul(r, s));
        r = add(mul(r, c), mul(f, -s));
        f = nf;
      }
      const vel = body.velocityAtPoint(h.contact);
      const loadSens = 1 - 0.09 * clamp(load / ((spec.mass * G) / 4) - 1, -0.5, 1.5);
      // El punto de aplicación sube un poco: geometría antibalanceo de la suspensión.
      const at = add(h.contact, mul(up, dot(sub(pos, h.contact), up) * 0.3));
      return { w, muF: sp.mu * spec.grip * damage.grip(w.front) * (load * loadSens + downforce) * (w.front ? 1 : REAR_GRIP[spec.drive]), vLong: dot(vel, f), vLat: dot(vel, r), f, r, at, sp, load, fx: 0, fy: 0, rho: 0 };
    });

    const drives = (w: WheelState) => spec.drive === 'awd' || (spec.drive === 'fwd') === w.front;
    const driven = this.wheels.filter(drives);
    const handbrake = input.handbrake && !hold;
    this.clutchOpen = hold || (handbrake && spec.drive !== 'fwd');
    const eng = this.engine(throttle, driven, dt);
    const totalBrake = spec.brakeG * spec.mass * G * WHEEL_RADIUS;
    const h = dt / SUBSTEPS;
    const share = eng.torque / driven.length;
    const inertia = eng.inertia / driven.length;
    const { assist } = this;
    // Con mejores frenos las ruedas bloquean menos aunque se pise a fondo.
    const ease = 1 - EASE * Math.abs(this.steer);
    const lockAt = 0.5 + 0.6 * ease + (1 - assist) * 5 * (1 - (spec.tune?.bite ?? 0)) * ease;
    const W = this.wheels;

    // El giro de las ruedas es muy rígido: se integra en subpasos semiimplícitos.
    for (let k = 0; k < SUBSTEPS; k++) {
      const couple = [0, 0, 0, 0];
      const link = (a: number, b: number, rate: number, max: number) => {
        const t = clamp((W[a].omega - W[b].omega) * rate, -max, max);
        couple[a] -= t;
        couple[b] += t;
      };
      const lock = 80 + Math.abs(share) * 0.7;
      if (spec.drive !== 'rwd') link(0, 1, 30, lock);
      if (spec.drive !== 'fwd') link(2, 3, 30, lock);
      if (spec.drive === 'awd' && !handbrake) {
        const t = clamp(((W[0].omega + W[1].omega - W[2].omega - W[3].omega) / 2) * 40, -700, 700) / 2;
        couple[0] -= t;
        couple[1] -= t;
        couple[2] += t;
        couple[3] += t;
      }
      patches.forEach((p, i) => {
        const { w } = p;
        const isDriven = drives(w);
        const ref = Math.max(Math.abs(p.vLong), 3);
        const kPeak = p.sp.peak * 0.8;
        const kappa = (w.omega * WHEEL_RADIUS - p.vLong) / ref;
        const sx = kappa / kPeak;
        const sy = p.vLat / Math.max(Math.abs(p.vLong), 2.5) / p.sp.peak;
        const rho = Math.hypot(sx, sy);
        const shape = rho < 1 ? Math.sin((rho * Math.PI) / 2) : 1 - (1 - p.sp.slide) * clamp((rho - 1) / 4, 0, 1);
        const gain = rho < 1e-4 ? Math.PI / 2 : shape / rho;
        const fx = p.muF * gain * sx;
        const fy = -p.muF * CORNER * gain * sy;

        let drive = isDriven ? share : 0;
        if (drive !== 0) {
          // Control de tracción: con ayudas altas apenas deja patinar.
          const over = kappa * Math.sign(drive) - kPeak * (1.1 + (1 - assist) * 6);
          drive *= clamp(1 - over / (kPeak * 1.6), 0.12, 1);
        }
        const bias = w.front ? spec.brakeBiasFront : 1 - spec.brakeBiasFront;
        let stop = (hold ? 1 : brake * damage.braking(w.front)) * totalBrake * bias * 0.5;
        const under = -kappa * Math.sign(p.vLong || 1) - kPeak * lockAt;
        stop *= clamp(1 - under / kPeak, 0.15, 1);
        if (isDriven) stop += eng.drag / driven.length;
        if (handbrake && !w.front) stop += 4200;

        const I = WHEEL_INERTIA + (isDriven ? inertia : 0);
        const slope = (p.muF * gain * WHEEL_RADIUS * WHEEL_RADIUS) / (kPeak * ref);
        const den = I + h * slope;
        const next = w.omega + (h * (drive + couple[i] - fx * WHEEL_RADIUS)) / den;
        w.omega = Math.sign(next) * Math.max(0, Math.abs(next) - (h * stop) / den);
        w.kappa = kappa;
        p.fx += fx / SUBSTEPS;
        p.fy += fy / SUBSTEPS;
        p.rho = rho;
      });
    }

    let skid = 0;
    for (const p of patches) {
      const { w } = p;
      w.spin += w.omega * dt;
      if (p.load <= 0) {
        w.slip = 0;
        continue;
      }
      const stopF = (Math.abs(p.vLong) * p.load) / G / dt;
      const roll = Math.sign(p.vLong) * Math.min(p.sp.rolling * p.load, stopF) + p.sp.drag * p.vLong;
      body.applyImpulseAtPoint(mul(add(mul(p.f, p.fx - roll), mul(p.r, p.fy)), dt), p.at, true);
      const scrub = Math.hypot(p.vLat, w.omega * WHEEL_RADIUS - p.vLong);
      w.slip = scrub < 1 ? 0 : clamp((p.rho - 1.1) / 1.6, 0, 1);
      skid += w.slip / 4;
    }
    this.skid = skid;
    if (!hold) damage.use(dt, throttle, brake * clamp(planar / 25, 0, 1), skid);

    this.escape(throttle, steerAngle, fwd, up, dt, hold);
    this.aeroAndAssists(steerAngle, input.handbrake, dt, planar, up);
    if (hold) {
      const lv = body.linvel();
      body.setLinvel(v(lv.x * 0.5, lv.y, lv.z * 0.5), true);
    }
  }

  /**
   * Ayuda para salir de cunetas y taludes: si el coche no avanza aunque se le pida,
   * empuja en el sentido de la marcha y hacia donde apunta el volante. No actúa rodando.
   */
  private escape(throttle: number, steerAngle: number, fwd: V3, up: V3, dt: number, hold: boolean) {
    const dir = this.gear === -1 ? -1 : 1;
    const along = this.speed * dir;
    if (hold || throttle < 0.3 || along > 4 || up.y < 0.4) this.stuck = 0;
    else if (along < 1.2) this.stuck = Math.min(2, this.stuck + dt);
    const k = clamp((this.stuck - 0.5) / 0.8, 0, 1) * clamp((4 - along) / 2, 0, 1);
    if (k <= 0) return;
    const m = this.spec.mass;
    this.body.applyImpulse(add(mul(fwd, dir * throttle * k * m * G * 0.75 * dt), v(0, k * m * G * 0.25 * dt, 0)), true);
    this.body.applyTorqueImpulse(mul(up, -steerAngle * dir * k * m * 6 * dt), true);
  }

  private aeroAndAssists(steerAngle: number, handbrake: boolean, dt: number, planar: number, up: V3) {
    const body = this.body;
    const spec = this.spec;
    const lv = body.linvel();
    const sp = Math.hypot(lv.x, lv.y, lv.z);
    const top = spec.gears[spec.gears.length - 1];
    const cd = (spec.power * 0.86) / (top * top * top) * 0.75 * this.damage.drag;
    body.applyImpulse(mul(lv, -cd * sp * dt), true);

    const grounded = this.wheels.filter((w) => w.contact).length;
    const av = body.angvel();
    if (grounded >= 3 && planar > 4 && this.speed > 0) {
      // Control de estabilidad suave: acerca la guiñada a la que pide el volante.
      const yaw = dot(av, up);
      const muMax = this.env.props(this.wheels[0].surface).mu * CORNER * spec.grip * G;
      const want = clamp((-this.speed * Math.tan(steerAngle)) / spec.wheelbase, -muMax / planar, muMax / planar);
      const gain = handbrake ? 0 : 1.9 * this.assist;
      const err = want - yaw;
      body.applyTorqueImpulse(mul(up, clamp(err, -0.8, 0.8) * gain * spec.mass * dt), true);
    }
    // Antivuelco: endereza cuando se inclina en exceso.
    const tilt = cross(up, v(0, 1, 0));
    const lean = Math.hypot(tilt.x, tilt.z);
    if (lean > 0.18) {
      const k = grounded === 0 ? 1.2 : 4;
      body.applyTorqueImpulse(mul(tilt, spec.mass * k * dt), true);
    }
  }
}
