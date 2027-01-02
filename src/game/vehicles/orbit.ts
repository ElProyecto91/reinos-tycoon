import * as THREE from 'three';

/** Desde dónde se mira: punto, ángulo alrededor (0 = de frente, + hacia la izquierda del coche), altura y distancia. */
export interface Shot {
  at: readonly [number, number, number];
  turn: number;
  tilt: number;
  far: number;
}

export interface Box {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const TILT: [number, number] = [0.015, 1.25];
/** Aire entre la cámara y la chapa (m). */
const GAP = 0.45;

/** Distancia desde `from`, en la dirección `dir`, hasta salir de la caja. */
function exit(box: Box, from: readonly number[], dir: readonly number[]): number {
  let t = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-6) continue;
    t = Math.min(t, ((dir[i] > 0 ? box.max[i] : box.min[i]) - from[i]) / dir[i]);
  }
  return Math.max(0, t);
}

/**
 * Cámara que gira alrededor del coche: va suave a donde se le pide, nunca lo atraviesa y nunca sale de la nave.
 * No sabe nada de la pantalla: se le dan radianes y metros.
 */
export class Orbit {
  readonly eye = new THREE.Vector3();
  readonly target = new THREE.Vector3();
  private goal: Shot;
  private now: Shot;
  private zoom = 1;

  /** El coche y su aire alrededor: ahí no entra la cámara. */
  private air!: Box;

  constructor(shot: Shot, private readonly room: Box, car: Box) {
    this.setCar(car);
    this.goal = this.now = shot;
    this.place();
  }

  get shot(): Shot { return this.goal; }

  setCar(car: Box) {
    const [a, b, c] = car.min;
    const [d, e, f] = car.max;
    this.air = { min: [a - GAP, b - GAP, c - GAP], max: [d + GAP, e + GAP, f + GAP] };
  }

  /** Va hacia otro encuadre por el camino más corto. `cut`: sin recorrido. */
  go(shot: Shot, cut = false) {
    const lap = Math.PI * 2;
    this.goal = { ...shot, turn: shot.turn + Math.round((this.now.turn - shot.turn) / lap) * lap };
    this.zoom = 1;
    if (cut) { this.now = this.goal; this.place(); }
  }

  /** Arrastre: gira y sube. */
  drag(turn: number, tilt: number) {
    this.goal = { ...this.goal, turn: this.goal.turn + turn, tilt: clamp(this.goal.tilt + tilt, ...TILT) };
  }

  /** Acerca (k < 1) o aleja. Devuelve si aún quedaba margen. */
  pinch(k: number): boolean {
    const before = this.zoom;
    this.zoom = clamp(this.zoom * k, 0.45, 1.35);
    return this.zoom !== before;
  }

  /** Dirección de la cámara y distancia válida entre la chapa y las paredes. */
  private place() {
    const { at, turn, tilt, far } = this.now;
    const flat = Math.cos(tilt);
    const dir = [Math.sin(turn) * flat, Math.sin(tilt), Math.cos(turn) * flat] as const;
    const near = exit(this.air, at, dir);
    const most = exit(this.room, at, dir);
    const d = Math.min(Math.max(far, near), Math.max(near, most));
    this.target.set(...(at as [number, number, number]));
    this.eye.set(at[0] + dir[0] * d, at[1] + dir[1] * d, at[2] + dir[2] * d);
  }

  /** `rate`: rapidez con que alcanza lo pedido (1/s). */
  update(dt: number, rate = 3.4) {
    const k = 1 - Math.exp(-dt * rate);
    const mix = (a: number, b: number) => a + (b - a) * k;
    const { now, goal } = this;
    this.now = {
      at: [0, 1, 2].map((i) => mix(now.at[i], goal.at[i])) as [number, number, number],
      turn: mix(now.turn, goal.turn), tilt: mix(now.tilt, goal.tilt), far: mix(now.far, goal.far * this.zoom),
    };
    this.place();
  }
}
