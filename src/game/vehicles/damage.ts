import { clamp } from '../../utils/math';

export type DamageLevel = 'no' | 'leves' | 'reales';
/** Cuánto se estropea el coche con cada golpe. */
export const DAMAGE: Record<DamageLevel, number> = { no: 0, leves: 0.45, reales: 1 };
export const DAMAGE_OPTIONS: [DamageLevel, string][] = [['no', 'Sin daños'], ['leves', 'Leves'], ['reales', 'Reales']];

/** Cuándo un coche ya no puede seguir en el tramo. Lo elige quien crea la liga. */
export type RetireRule = 'no' | 'roto' | 'critico';
export const RETIRE_OPTIONS: [RetireRule, string][] = [['no', 'Siempre se puede seguir'], ['roto', 'Si algo se rompe del todo'], ['critico', 'Con daños críticos']];
/** `limit`: porcentaje de daño de una pieza vital. `crash`: golpe que él solo para el coche (m/s). `app.retire_limit` repite los límites. */
export const RETIRE: Record<RetireRule, { limit: number; crash: number } | null> = { no: null, roto: { limit: 100, crash: 19 }, critico: { limit: 76, crash: 13 } };

export type Part = 'motor' | 'transmision' | 'suspension_del' | 'suspension_tra' | 'direccion' | 'frenos_del' | 'frenos_tra' | 'neumaticos' | 'radiador' | 'carroceria';
/** También los conoce la base de datos: `app.parts()` y tests/catalog.test.ts. */
export const PARTS: Part[] = ['motor', 'transmision', 'suspension_del', 'suspension_tra', 'direccion', 'frenos_del', 'frenos_tra', 'neumaticos', 'radiador', 'carroceria'];
export const PART_NAMES: Record<Part, string> = {
  motor: 'Motor', transmision: 'Transmisión', suspension_del: 'Suspensión delantera', suspension_tra: 'Suspensión trasera', direccion: 'Dirección',
  frenos_del: 'Frenos delanteros', frenos_tra: 'Frenos traseros', neumaticos: 'Neumáticos', radiador: 'Radiador', carroceria: 'Carrocería',
};
/** Qué se nota al conducir con esa parte tocada. */
export const PART_EFFECTS: Record<Part, string> = {
  motor: 'Menos potencia y aceleración', transmision: 'Cambios lentos y pérdida de tracción', suspension_del: 'El morro agarra menos y rebota', suspension_tra: 'La trasera se va antes',
  direccion: 'Tira hacia un lado y responde menos', frenos_del: 'Frenadas bastante más largas', frenos_tra: 'Frenadas algo más largas', neumaticos: 'Menos agarre en todo',
  radiador: 'El motor se calienta y pierde fuerza a mitad de tramo', carroceria: 'Más resistencia al aire',
};
/** Sin ellas el coche no anda o no se puede guiar. */
export const VITAL: Part[] = ['motor', 'transmision', 'suspension_del', 'suspension_tra', 'direccion', 'radiador'];
export type RetireCause = Part | 'accidente';
export const RETIRE_TEXTS: Partial<Record<RetireCause, string>> = {
  motor: 'Motor roto', transmision: 'Transmisión rota', suspension_del: 'Suspensión delantera rota', suspension_tra: 'Suspensión trasera rota',
  direccion: 'Dirección rota', radiador: 'Radiador roto', accidente: 'Accidente muy grave',
};
/** Desgaste de cada parte: 0 nueva … 1 destrozada. */
export type Wear = Record<Part, number>;
export const noWear = (): Wear => Object.fromEntries(PARTS.map((p) => [p, 0])) as Wear;

/** Porcentajes enteros, tal como viajan al servidor, y de vuelta. */
export const toPercent = (w: Wear): Wear => Object.fromEntries(PARTS.map((p) => [p, Math.round(clamp(w[p], 0, 1) * 100)])) as Wear;
export const fromPercent = (w: Partial<Wear> | null | undefined): Wear =>
  Object.fromEntries(PARTS.map((p) => [p, clamp(Number(w?.[p]) / 100 || 0, 0, 1)])) as Wear;

/** Cambio de velocidad (m/s) y de guiñada (rad/s) de un golpe, en ejes del coche: +X izquierda, +Z delante. */
export interface Jolt { x: number; y: number; z: number; yaw: number }

export interface Hit {
  /** Punto de la carrocería que recibe el golpe, en ejes del coche. */
  x: number;
  z: number;
  /** Dirección del empuje (unitaria, horizontal). */
  dx: number;
  dz: number;
}

/** Golpe que la carrocería aguanta sin consecuencias (m/s). */
const FREE = 2.5;
/** Golpe que, él solo, destroza la parte que lo recibe (m/s, además del anterior). */
const WRECK = 21;
/** Un rebote pasado este tiempo cuenta como otro golpe. */
const APART = 0.35;
const HALF_WIDTH = 0.86;
const HALF_LENGTH = 1.95;
/** Radio de giro al cuadrado del coche en guiñada (m²). */
const GYRATION = 1.6;

/** Dónde ha dado el golpe, deducido de cómo empuja y hace girar al coche. */
export function hitPoint(j: Jolt): Hit {
  const push = Math.hypot(j.x, j.z) || 1;
  const dx = j.x / push;
  const dz = j.z / push;
  if (Math.abs(j.z) * HALF_WIDTH > Math.abs(j.x) * HALF_LENGTH * 0.35) {
    // Frontal o trasero: el giro dice hacia qué lado.
    const z = -Math.sign(j.z) * HALF_LENGTH;
    return { x: clamp((z * j.x - GYRATION * j.yaw) / j.z, -HALF_WIDTH, HALF_WIDTH), z, dx, dz };
  }
  const x = -Math.sign(j.x) * HALF_WIDTH;
  return { x, z: clamp((GYRATION * j.yaw + x * j.z) / j.x, -HALF_LENGTH, HALF_LENGTH), dx, dz };
}

/**
 * Daños mecánicos: el coche corre menos, tira hacia el lado golpeado, agarra peor o
 * tarda más en cambiar de marcha. Solo impiden acabar si la liga lo ha elegido así (`retire`).
 */
export class Damage {
  readonly wear: Wear;
  /** Hacia dónde tira la dirección: −1 izquierda … +1 derecha. */
  pull = 0;
  private total = 0;
  private since = 9;
  /** Temperatura del motor por encima de la normal: 0 … 1. */
  heat = 0;

  constructor(readonly level = 0, start: Wear = noWear()) {
    this.wear = { ...start };
    if (start.direccion > 0) this.pull = 0.6;
  }

  /** Anota un paso de física con choque. Devuelve las partes que han cambiado de estado. */
  jolt(j: Jolt): Part[] {
    const push = Math.hypot(j.x, j.y, j.z);
    if (this.since > APART) this.total = 0;
    this.since = 0;
    const before = Math.max(0, this.total - FREE);
    this.total += push;
    const k = ((Math.max(0, this.total - FREE) - before) / WRECK) * this.level;
    if (k <= 0 || !push) return [];
    const nose = Math.max(0, -j.z) / push;
    const tail = Math.max(0, j.z) / push;
    const side = Math.abs(j.x) / push;
    const under = Math.abs(j.y) / push;
    const at = hitPoint(j);
    const corner = Math.abs(at.x) / HALF_WIDTH;
    const old = { ...this.wear };
    const add = (p: Part, v: number) => { this.wear[p] = Math.min(1, this.wear[p] + v * k); };
    const front = (at.z / HALF_LENGTH + 1) / 2;
    add('motor', nose * 0.85);
    add('radiador', nose);
    add('direccion', nose * (0.35 + 0.5 * corner) + side * 0.8 * front);
    add('suspension_del', side * (0.4 + 0.9 * front) + nose * 0.5 * corner + under * 0.5);
    add('suspension_tra', side * (1.3 - 0.9 * front) + tail * 0.5 * corner + under * 0.5);
    add('transmision', tail * 0.8 + nose * 0.35 + under * 0.25);
    add('frenos_del', nose * 0.35 * corner + side * 0.4 * front);
    add('frenos_tra', tail * 0.35 * corner + side * 0.4 * (1 - front));
    add('neumaticos', side * 0.45 + under * 0.3);
    add('carroceria', nose + tail + side);
    // Local +X es la izquierda; en el volante, la izquierda es negativa.
    if (nose + side > 0.4) this.pull = clamp(this.pull - Math.sign(at.x) * corner * k * 5, -1, 1);
    return PARTS.filter((p) => wearStage(this.wear[p]) > wearStage(old[p]));
  }

  /** Por qué el coche ya no puede seguir con esta regla, o null. */
  retire(rule: RetireRule): RetireCause | null {
    const r = RETIRE[rule];
    if (!r || !this.level) return null;
    if (this.total * this.level >= r.crash) return 'accidente';
    return VITAL.find((p) => Math.round(this.wear[p] * 100) >= r.limit) ?? null;
  }

  step(dt: number) {
    this.since += dt;
  }

  /** Desgaste por uso: goma y pastillas se gastan aunque no se choque. Se frena solo para no arruinar los tramos largos. */
  use(dt: number, throttle: number, brake: number, skid: number) {
    if (!this.level) return;
    const add = (p: Part, v: number) => { this.wear[p] += Math.max(0, 1 - this.wear[p] / 0.45) * v * dt * this.level; };
    add('neumaticos', 0.0005 + skid * 0.004);
    add('frenos_del', brake * 0.004);
    add('frenos_tra', brake * 0.0025);
    const hot = this.wear.radiador * (0.02 + 0.07 * throttle) - 0.018;
    this.heat = clamp(this.heat + hot * dt, 0, 1);
  }

  get power() { return (1 - 0.42 * this.wear.motor) * (1 - 0.08 * this.wear.transmision) * (1 - 0.3 * this.heat); }
  get steering() { return 1 - 0.3 * this.wear.direccion; }
  /** Desvío de volante (fracción del giro disponible). */
  get drift() { return 0.2 * this.wear.direccion * this.pull; }
  private spring(front: boolean) { return this.wear[front ? 'suspension_del' : 'suspension_tra']; }
  grip(front: boolean) { return (1 - 0.11 * this.spring(front)) * (1 - 0.1 * this.wear.neumaticos); }
  damping(front: boolean) { return 1 - 0.55 * this.spring(front); }
  braking(front: boolean) { return 1 - 0.55 * this.wear[front ? 'frenos_del' : 'frenos_tra']; }
  get drag() { return 1 + 0.35 * this.wear.carroceria; }
  /** Segundos de más en cada cambio de marcha. */
  get shiftDelay() { return 0.45 * this.wear.transmision; }
}

/** Gravedad por porcentaje: hasta 10 sin importancia, 30 leve, 50 moderado, 75 grave y, de ahí, crítico. */
export const wearStage = (v: number) => {
  const p = Math.round(v * 100);
  return p <= 10 ? 0 : p <= 30 ? 1 : p <= 50 ? 2 : p <= 75 ? 3 : 4;
};
export const STAGE_NAMES = ['bien', 'leve', 'moderado', 'grave', 'crítico'];
