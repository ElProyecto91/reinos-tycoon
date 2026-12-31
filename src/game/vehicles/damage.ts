import { clamp } from '../../utils/math';

export type DamageLevel = 'no' | 'leves' | 'reales';
/** Cuánto se estropea el coche con cada golpe. */
export const DAMAGE: Record<DamageLevel, number> = { no: 0, leves: 0.45, reales: 1 };
export const DAMAGE_OPTIONS: [DamageLevel, string][] = [['no', 'Sin daños'], ['leves', 'Leves'], ['reales', 'Reales']];

export type Part = 'motor' | 'direccion' | 'suspension' | 'cambio';
export const PARTS: Part[] = ['motor', 'direccion', 'suspension', 'cambio'];
export const PART_NAMES: Record<Part, string> = { motor: 'Motor', direccion: 'Dirección', suspension: 'Suspensión', cambio: 'Cambio' };
/** Desgaste de cada parte: 0 nueva … 1 destrozada. */
export type Wear = Record<Part, number>;
export const noWear = (): Wear => ({ motor: 0, direccion: 0, suspension: 0, cambio: 0 });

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
 * Daños mecánicos. Nunca impiden acabar: el coche corre menos, tira hacia el lado
 * golpeado, agarra peor o tarda más en cambiar de marcha.
 */
export class Damage {
  readonly wear: Wear;
  /** Hacia dónde tira la dirección: −1 izquierda … +1 derecha. */
  pull = 0;
  private total = 0;
  private since = 9;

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
    add('motor', nose);
    add('direccion', nose * (0.35 + 0.5 * corner) + side * 0.7);
    add('suspension', side + nose * 0.45 * corner + under * 0.5);
    add('cambio', tail * 0.8 + nose * 0.35 + under * 0.25);
    // Local +X es la izquierda; en el volante, la izquierda es negativa.
    if (nose + side > 0.4) this.pull = clamp(this.pull - Math.sign(at.x) * corner * k * 5, -1, 1);
    return PARTS.filter((p) => wearStage(this.wear[p]) > wearStage(old[p]));
  }

  step(dt: number) {
    this.since += dt;
  }

  get power() { return 1 - 0.42 * this.wear.motor; }
  get steering() { return 1 - 0.3 * this.wear.direccion; }
  /** Desvío de volante (fracción del giro disponible). */
  get drift() { return 0.2 * this.wear.direccion * this.pull; }
  get grip() { return 1 - 0.17 * this.wear.suspension; }
  get damping() { return 1 - 0.55 * this.wear.suspension; }
  /** Segundos de más en cada cambio de marcha. */
  get shiftDelay() { return 0.45 * this.wear.cambio; }
}

/** 0 bien, 1 tocado, 2 dañado, 3 muy dañado. */
export const wearStage = (v: number) => (v < 0.08 ? 0 : v < 0.3 ? 1 : v < 0.65 ? 2 : 3);
export const STAGE_NAMES = ['bien', 'tocado', 'dañado', 'muy dañado'];
