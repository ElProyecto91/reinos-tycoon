import * as THREE from 'three';
import type { Track } from '../stages/track';
import { decodeReplay, REPLAY_HZ, type Frame } from './recorder';

/** Trayectoria grabada: posición suave en cualquier instante y tiempo de paso por cada punto del tramo. */
export class ReplayPath {
  readonly frames: Frame[];
  /** Metro más avanzado alcanzado hasta cada fotograma. */
  private readonly reach: Float64Array;

  constructor(encoded: string, track: Track) {
    this.frames = decodeReplay(encoded);
    this.reach = new Float64Array(this.frames.length);
    let index = track.at(track.startS).i;
    let far = 0;
    this.frames.forEach((f, i) => {
      const q = track.queryNear(f.x, f.z, index, 24);
      index = q.index;
      this.reach[i] = far = Math.max(far, q.s);
    });
  }

  get duration() {
    return Math.max(0, (this.frames.length - 1) / REPLAY_HZ);
  }

  /** Segundo en que pasó por el metro `s`, o null si no llegó. */
  timeAt(s: number): number | null {
    const { reach } = this;
    if (!reach.length || s > reach[reach.length - 1]) return null;
    let lo = 0;
    let hi = reach.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (reach[mid] >= s) hi = mid;
      else lo = mid + 1;
    }
    if (!lo) return 0;
    const span = reach[lo] - reach[lo - 1];
    return (lo - 1 + (span > 0 ? (s - reach[lo - 1]) / span : 1)) / REPLAY_HZ;
  }

  /** Metro del tramo en el segundo `t`. */
  distanceAt(t: number): number {
    const f = Math.min(this.reach.length - 1, Math.max(0, t * REPLAY_HZ));
    const i = Math.floor(f);
    const a = this.reach[i] ?? 0;
    return a + ((this.reach[i + 1] ?? a) - a) * (f - i);
  }

  private velocity(i: number, out: THREE.Vector3) {
    const n = this.frames.length;
    const a = this.frames[Math.max(0, i - 1)];
    const b = this.frames[Math.min(n - 1, i + 1)];
    const k = REPLAY_HZ / Math.max(1, Math.min(n - 1, i + 1) - Math.max(0, i - 1));
    out.set((b.x - a.x) * k, (b.y - a.y) * k, (b.z - a.z) * k);
    // Un salto de decenas de metros es una vuelta a la carretera, no velocidad.
    return out.lengthSq() > 90 * 90 ? out.set(0, 0, 0) : out;
  }

  private readonly va = new THREE.Vector3();
  private readonly vb = new THREE.Vector3();
  private readonly qb = new THREE.Quaternion();

  /** Coloca `pos`, `quat` y `vel` en el instante `t`, con una curva que pasa por todos los puntos grabados. */
  sample(t: number, pos: THREE.Vector3, quat: THREE.Quaternion, vel?: THREE.Vector3) {
    const n = this.frames.length;
    const f = Math.min(n - 1, Math.max(0, t * REPLAY_HZ));
    const i = Math.min(n - 2, Math.floor(f));
    const a = this.frames[Math.max(0, i)];
    const b = this.frames[Math.max(0, i) + 1] ?? a;
    const k = Math.min(1, f - i);
    const va = this.velocity(Math.max(0, i), this.va);
    const vb = this.velocity(Math.max(0, i) + 1, this.vb);
    vel?.lerpVectors(va, vb, k);
    if ((b.x - a.x) ** 2 + (b.z - a.z) ** 2 > 81) {
      pos.set(a.x, a.y, a.z);
      quat.set(a.qx, a.qy, a.qz, a.qw).normalize();
      return;
    }
    const k2 = k * k;
    const k3 = k2 * k;
    const h = 1 / REPLAY_HZ;
    const [h0, h1, m0, m1] = [2 * k3 - 3 * k2 + 1, -2 * k3 + 3 * k2, (k3 - 2 * k2 + k) * h, (k3 - k2) * h];
    pos.set(a.x * h0 + b.x * h1 + va.x * m0 + vb.x * m1, a.y * h0 + b.y * h1 + va.y * m0 + vb.y * m1, a.z * h0 + b.z * h1 + va.z * m0 + vb.z * m1);
    quat.set(a.qx, a.qy, a.qz, a.qw).normalize().slerp(this.qb.set(b.qx, b.qy, b.qz, b.qw).normalize(), k);
  }
}
