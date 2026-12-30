import RAPIER from '@dimforge/rapier3d-compat';
import type { CarSpec } from '../../data/cars';
import { clamp, lerp } from '../../utils/math';
import type { Surface, SurfaceProps } from '../physics/surfaces';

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
const REST = 0.34;
const G = 9.81;

export interface WheelState {
  /** Posición local de anclaje de la suspensión. */
  local: { x: number; y: number; z: number };
  front: boolean;
  contact: boolean;
  compression: number;
  load: number;
  slip: number;
  surface: Surface;
  spin: number;
  steerAngle: number;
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

export interface VehicleEnv {
  surfaceAt(x: number, z: number): Surface;
  props(surface: Surface): SurfaceProps;
}

/**
 * Vehículo "simcade": cuerpo rígido de Rapier + suspensión por raycast
 * + modelo de neumático propio (curva de deriva, círculo de fricción).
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
  private reverseArm = 0;
  /** Velocidad longitudinal en m/s (positiva hacia delante). */
  speed = 0;
  /** Magnitud media de deslizamiento (0..1) para audio y efectos. */
  skid = 0;
  private prevShiftUp = false;
  private prevShiftDown = false;

  constructor(
    private readonly world: RAPIER.World,
    readonly spec: CarSpec,
    private readonly env: VehicleEnv,
    readonly automatic = true,
  ) {
    const m = spec.mass;
    const desc = RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.25);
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
    const col = RAPIER.ColliderDesc.roundCuboid(0.76, 0.22, 1.85, 0.12)
      .setTranslation(0, 0.18, 0)
      .setDensity(0)
      .setFriction(0.25)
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
      local: v(x, ay, z), front, contact: false, compression: 0, load: 0, slip: 0, surface: 'asfalto', spin: 0, steerAngle: 0,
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
    this.rpm = 0.2;
    this.steer = 0;
    this.speed = 0;
    this.skid = 0;
    for (const w of this.wheels) {
      w.compression = 0;
      w.contact = false;
    }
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
        if (this.gear < gears.length && speed > top * 0.95 && this.shiftTimer === 0) {
          this.gear++;
          this.shiftTimer = 0.14;
        } else if (this.gear > 1 && speed < gears[this.gear - 2] * 0.72 && this.shiftTimer === 0) {
          this.gear--;
          this.shiftTimer = 0.1;
        }
      } else {
        if (input.shiftUp && !this.prevShiftUp && this.gear < gears.length) {
          this.gear++;
          this.shiftTimer = 0.14;
        }
        if (input.shiftDown && !this.prevShiftDown && this.gear > 1 && speed < gears[this.gear - 2] * 1.05) {
          this.gear--;
          this.shiftTimer = 0.1;
        }
      }
    }
    this.prevShiftUp = !!input.shiftUp;
    this.prevShiftDown = !!input.shiftDown;
    return { throttle, brake };
  }

  /** Fuerza total de tracción disponible (N) en la marcha actual. */
  private engineForce(throttle: number): number {
    const gears = this.spec.gears;
    const top = this.gear === -1 ? 9 : gears[this.gear - 1];
    const dir = this.gear === -1 ? -1 : 1;
    const along = Math.max(0, this.speed * dir);
    const x = along / top;
    this.rpm = clamp(Math.max(x, 0.18 + throttle * (x < 0.3 ? 0.45 : 0)), 0.18, 1.05);
    if (throttle <= 0 || this.shiftTimer > 0 || x >= 1) return 0;
    const curve = x < 0.3 ? 0.85 : x < 0.92 ? 1 : lerp(1, 0.7, (x - 0.92) / 0.08);
    const p = this.spec.power * 0.86;
    const gearMax = p / (0.48 * top);
    return dir * throttle * curve * Math.min(gearMax, p / Math.max(along, 3));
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

    // Dirección: menos ángulo cuanto más rápido, con velocidad de giro limitada.
    const target = clamp(input.steer, -1, 1);
    const rate = Math.abs(target) > Math.abs(this.steer) && Math.sign(target) === Math.sign(this.steer || target) ? 3.2 : 6;
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);
    const steerAngle = this.steer * (spec.steerMax / (1 + Math.max(0, planar - 6) / 22));

    const drive = this.engineForce(throttle);
    const split = spec.drive === 'fwd' ? [1, 0] : spec.drive === 'rwd' ? [0, 1] : [0.45, 0.55];
    const down = mul(up, -1);
    const maxToi = REST + WHEEL_RADIUS;

    // Primera pasada: suspensión.
    const hits = this.wheels.map((w) => {
      const origin = add(pos, rotate(rot, w.local));
      const ray = new RAPIER.Ray(origin, down);
      const hit = this.world.castRayAndGetNormal(ray, maxToi, true, undefined, undefined, undefined, body);
      const prev = w.compression;
      w.contact = !!hit && up.y > 0.2;
      if (!hit || !w.contact) {
        w.compression = 0;
        w.load = 0;
        return null;
      }
      w.compression = maxToi - hit.timeOfImpact;
      const contact = add(origin, mul(down, hit.timeOfImpact));
      const rate = prev === 0 ? -dot(body.velocityAtPoint(origin), up) : (w.compression - prev) / dt;
      let f = spec.spring * w.compression + spec.damper * clamp(rate, -4, 4);
      if (w.compression > REST * 0.8) f += spec.spring * 6 * (w.compression - REST * 0.8);
      w.load = f;
      return { origin, contact, normal: hit.normal as V3 };
    });

    // Estabilizadoras.
    for (const [l, r] of [[0, 1], [2, 3]]) {
      const a = this.wheels[l];
      const b = this.wheels[r];
      const f = (a.compression - b.compression) * spec.spring * 0.35;
      if (a.contact) a.load += f;
      if (b.contact) b.load -= f;
    }

    let skid = 0;
    const totalBrake = spec.brakeG * spec.mass * G;
    this.wheels.forEach((w, i) => {
      const h = hits[i];
      w.steerAngle = w.front ? -steerAngle : 0;
      if (!h) {
        w.spin += (this.speed / WHEEL_RADIUS) * dt;
        w.slip = 0;
        return;
      }
      const load = clamp(w.load, 0, spec.mass * G);
      body.applyImpulseAtPoint(mul(up, load * dt), h.origin, true);

      w.surface = this.env.surfaceAt(h.contact.x, h.contact.z);
      const sp = this.env.props(w.surface);
      const n = h.normal;
      // Ejes de la rueda proyectados sobre el suelo.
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
      const vLong = dot(vel, f);
      const vLat = dot(vel, r);
      const effMass = Math.max(load / G, 40);
      const loadSens = 1 - 0.08 * clamp(load / ((spec.mass * G) / 4) - 1, 0, 1.5);
      const muF = sp.mu * spec.grip * load * loadSens;

      // Longitudinal
      let fx = (drive * (w.front ? split[0] : split[1])) / 2;
      const bias = w.front ? spec.brakeBiasFront : 1 - spec.brakeBiasFront;
      const brakeF = (hold ? 1 : brake) * totalBrake * bias * 0.5;
      const stopF = (Math.abs(vLong) * effMass) / dt;
      if (brakeF > 0) fx -= Math.sign(vLong) * Math.min(brakeF, stopF, muF * 0.96);
      fx -= Math.sign(vLong) * Math.min(sp.rolling * load, stopF) + sp.drag * vLong;
      if (throttle === 0 && brake === 0 && !w.front === (spec.drive === 'rwd')) {
        fx -= Math.sign(vLong) * Math.min(spec.mass * 0.25, stopF); // freno motor
      }
      const locked = input.handbrake && !w.front && !hold;
      if (locked) fx = -Math.sign(vLong) * Math.min(muF * 0.55, stopF);

      // Lateral
      const alpha = Math.atan2(Math.abs(vLat), Math.max(Math.abs(vLong), 2.5));
      const shape = alpha < sp.peak
        ? Math.sin((alpha / sp.peak) * (Math.PI / 2))
        : 1 - (1 - sp.slide) * clamp((alpha - sp.peak) / 0.55, 0, 1);
      let lat = muF * shape * (w.front ? 1 : 1.07);
      if (Math.abs(vLong) < 2.5) lat = muF;
      if (locked) lat *= 0.4;

      // Círculo de fricción: el control de tracción deja algo de agarre lateral.
      const driveCap = spec.drive === 'rwd' ? 0.93 : 0.88;
      fx = clamp(fx, -muF, muF * driveCap);
      const usedX = Math.abs(fx) / Math.max(muF, 1);
      lat = Math.min(lat, muF * Math.sqrt(Math.max(0.12, 1 - (usedX * 0.82) ** 2)) * 1.07);
      const fy = -Math.sign(vLat) * Math.min(lat, (Math.abs(vLat) * effMass * 0.55) / dt);

      w.slip = Math.max(clamp((alpha - sp.peak) / 0.3, 0, 1), locked && planar > 4 ? 1 : 0, brake > 0.9 && planar > 8 ? 0.35 : 0);
      if (planar < 3) w.slip = 0;
      skid += w.slip / 4;
      w.spin += (locked ? 0 : vLong / WHEEL_RADIUS) * dt;

      // El punto de aplicación sube hacia el CdG para limitar el balanceo.
      const arm = dot(sub(pos, h.contact), up);
      const at = add(h.contact, mul(up, arm * 0.72));
      body.applyImpulseAtPoint(mul(add(mul(f, fx), mul(r, fy)), dt), at, true);
    });
    this.skid = skid;

    this.aeroAndAssists(steerAngle, input.handbrake, dt, planar, up);
    if (hold) {
      const lv = body.linvel();
      body.setLinvel(v(lv.x * 0.5, lv.y, lv.z * 0.5), true);
    }
  }

  private aeroAndAssists(steerAngle: number, handbrake: boolean, dt: number, planar: number, up: V3) {
    const body = this.body;
    const spec = this.spec;
    const lv = body.linvel();
    const sp = Math.hypot(lv.x, lv.y, lv.z);
    const top = spec.gears[spec.gears.length - 1];
    const cd = (spec.power * 0.86) / (top * top * top) * 0.75;
    body.applyImpulse(mul(lv, -cd * sp * dt), true);

    const grounded = this.wheels.filter((w) => w.contact).length;
    const av = body.angvel();
    if (grounded >= 3 && planar > 4 && this.speed > 0) {
      // Control de estabilidad suave: acerca la guiñada a la que pide el volante.
      const yaw = dot(av, up);
      const muMax = this.env.props(this.wheels[0].surface).mu * spec.grip * G;
      const want = clamp((-this.speed * Math.tan(steerAngle)) / spec.wheelbase, -muMax / planar, muMax / planar);
      const gain = handbrake ? 0 : 2.2;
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
