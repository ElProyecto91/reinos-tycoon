import * as THREE from 'three';
import type { Moments } from '../vehicles/interior';
import { clamp, smoothstep } from '../../utils/math';
import type { StageData } from '../engine/world';
import type { PropKind } from '../stages/scenery';

export type ReplayCamera = 'tv' | 'lateral' | 'helicoptero' | 'coche';
export const REPLAY_CAMERAS: ReplayCamera[] = ['tv', 'lateral', 'helicoptero', 'coche'];

/** Metros de tramo que cubre cada cámara de televisión. */
const WINDOW = 110;
/** Radio y altura de lo que puede tapar un plano. */
const TALL: Partial<Record<PropKind, [number, number]>> = { pino: [1.4, 9], laurel: [2, 6], palmera: [0.7, 8], brezo: [1.2, 3], persona: [0.35, 1.8], pancarta: [1.5, 2], bandera: [0.3, 4] };
const UP = new THREE.Vector3(0, 1, 0);

/** Planos que no son los de conducir: salida, meta, resultados y repetición. */
export class Director {
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly spots = new Map<number, THREE.Vector3 | null>();
  private readonly aim = new THREE.Vector3();
  private shot: unknown = null;
  private orbit = 0;
  private flank = 1;

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly data: StageData) {}

  /** Olvida el plano anterior: el siguiente empieza de golpe, como un corte de realización. */
  cut() {
    this.shot = null;
  }

  private place(fov: number, mix = 1) {
    this.pos.y = Math.max(this.pos.y, this.data.terrain.height(this.pos.x, this.pos.z) + 0.55);
    this.quat.setFromRotationMatrix(this.matrix.lookAt(this.pos, this.look, UP));
    if (mix >= 1) {
      this.camera.position.copy(this.pos);
      this.camera.quaternion.copy(this.quat);
    } else {
      this.camera.position.lerpVectors(this.camera.position, this.pos, mix);
      this.camera.quaternion.slerp(this.quat, mix);
      fov += (this.camera.fov - fov) * (1 - mix);
    }
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Cuenta atrás: rodea el coche desde el morro y termina en la cámara de conducir (`left`: segundos que faltan). */
  intro(car: THREE.Vector3, quat: THREE.Quaternion, left: number) {
    const k = smoothstep(0, 1, clamp((3 - left) / 2.5, 0, 1));
    if (k >= 1) return;
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const heading = Math.atan2(fwd.x, fwd.z);
    const a = heading + 0.55 + (Math.PI - 0.55) * k;
    const r = 4.6 + 1.6 * k;
    this.pos.set(car.x + Math.sin(a) * r, car.y + 0.35 + 1.5 * k, car.z + Math.cos(a) * r);
    this.look.copy(car).addScaledVector(fwd, 5 * k);
    this.look.y += 0.15 + 0.6 * k;
    this.place(42 + 17 * k, 1 - smoothstep(0.62, 1, k));
  }

  /**
   * La tripulación sube al coche: la puerta desde atrás, el casco y el cinturón de cerca, y las notas por encima del
   * hombro. `place` lleva un punto del habitáculo al mundo.
   */
  board(t: number, m: Moments, place: (v: THREE.Vector3) => THREE.Vector3) {
    const shot = t < m.cabina ? 'puerta' : t < m.notas ? 'casco' : 'notas';
    const at = (x: number, y: number, z: number) => place(new THREE.Vector3(x, y, z));
    if (shot === 'puerta') {
      const k = smoothstep(0, m.cabina, t);
      if (this.shot !== shot) {
        // Más cerca si en su sitio hay alguien, algo o un talud.
        this.room = [1, 0.85, 0.72, 0.6].find((f) => {
          const p = at(0.6 + 2.1 * f, 1.55, 0.05 - 2.3 * f);
          return this.data.terrain.height(p.x, p.z) < p.y - 0.8 && !this.data.props.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.8);
        }) ?? 0.6;
      }
      const r = this.room * (1 - 0.1 * k);
      this.pos.copy(at(0.6 + 2.1 * r, 1.55 - 0.15 * k, 0.05 - 2.3 * r));
      this.look.copy(at(0.68, 0.78, 0.05));
    } else if (shot === 'casco') {
      this.pos.copy(at(-0.1, 1.11, 0.36));
      this.look.copy(at(0.33, 0.91, -0.18));
    } else {
      this.pos.copy(at(-0.1, 1.17, -0.12));
      this.look.copy(at(-0.34, 0.68, 0.2));
    }
    this.shot = shot;
    this.place(shot === 'puerta' ? 42 : shot === 'casco' ? 66 : 44);
  }
  private room = 1;

  /** Meta: cámara a pie de cuneta, pasada la pancarta, que espera al coche y lo sigue. */
  finish(car: THREE.Vector3) {
    if (this.shot !== 'meta') {
      this.shot = 'meta';
      const { track } = this.data;
      this.pos.copy(this.spotNear(track.finishS - 6, track.finishS + 34) ?? this.beside(track.finishS + 24, 1, 3.4, 1.4));
    }
    this.look.copy(car);
    this.look.y += 0.35;
    this.place(clamp((Math.atan(4.2 / Math.max(3, this.pos.distanceTo(car))) * 360) / Math.PI, 13, 52));
  }

  /** Vuelta lenta alrededor del coche parado, detrás de los resultados. */
  around(car: THREE.Vector3, dt: number) {
    if (this.shot !== 'vuelta') {
      this.shot = 'vuelta';
      this.orbit = Math.atan2(this.camera.position.x - car.x, this.camera.position.z - car.z);
    }
    this.orbit += dt * 0.16;
    this.pos.set(car.x + Math.sin(this.orbit) * 6.4, car.y + 1.3, car.z + Math.cos(this.orbit) * 6.4);
    this.look.copy(car);
    this.look.y += 0.2;
    this.place(44, Math.min(1, dt * 2.2));
  }

  /** Televisión: cámaras fijas en la cuneta que se van relevando. Devuelve false si en ese punto no hay buen sitio. */
  tv(car: THREE.Vector3, s: number, dt: number): boolean {
    const w = Math.floor(s / WINDOW);
    let spot = this.spots.get(w);
    if (spot === undefined) this.spots.set(w, (spot = this.spotNear(w * WINDOW, (w + 1) * WINDOW)));
    if (!spot) return false;
    const target = this.look.copy(car);
    target.y += 0.35;
    if (this.shot !== spot) {
      this.shot = spot;
      this.aim.copy(target);
    }
    // El operador sigue al coche con un pelín de retraso.
    this.aim.lerp(target, 1 - Math.exp(-dt * 14));
    this.look.copy(this.aim);
    this.pos.copy(spot);
    this.place(clamp((Math.atan(4.6 / Math.max(3, spot.distanceTo(car))) * 360) / Math.PI, 9, 58));
    return true;
  }

  /** Lateral: a la altura de la rueda, en paralelo al coche y sin salirse de la carretera. */
  side(car: THREE.Vector3, s: number, dt: number) {
    const p = this.data.track.at(s);
    const [rx, rz] = [-Math.cos(p.h), Math.sin(p.h)];
    const off = (car.x - p.x) * rx + (car.z - p.z) * rz;
    const edge = p.width / 2 + 0.7;
    const room = (side: number) => edge - side * off;
    // Va por el lado con más sitio y solo cruza cuando el suyo se queda estrecho.
    const change = this.shot !== 'lateral' || (room(this.flank) < 3 && room(-this.flank) > 3.6);
    if (change) this.flank = room(1) > room(-1) ? 1 : -1;
    const out = this.flank * Math.min(4.6, Math.max(2.7, room(this.flank)));
    const want = new THREE.Vector3(car.x + rx * out + Math.sin(p.h) * 0.9, car.y + 0.28, car.z + rz * out + Math.cos(p.h) * 0.9);
    if (change) {
      this.shot = 'lateral';
      this.pos.copy(want);
    }
    // A lo largo del tramo no se retrasa: solo se suaviza de lado, como una cámara sobre otro coche.
    const lag = this.pos.clone().sub(want);
    const along = lag.x * Math.sin(p.h) + lag.z * Math.cos(p.h);
    lag.x -= along * Math.sin(p.h);
    lag.z -= along * Math.cos(p.h);
    this.pos.copy(want).addScaledVector(lag, change ? 0 : Math.exp(-dt * 5));
    this.look.set(car.x + Math.sin(p.h) * 0.25, car.y + 0.12, car.z + Math.cos(p.h) * 0.25);
    this.place(58);
  }

  helicopter(car: THREE.Vector3, velocity: THREE.Vector3, dt: number) {
    const go = Math.atan2(velocity.x, velocity.z);
    const want = new THREE.Vector3(car.x - Math.sin(go + 0.5) * 24, car.y + 17, car.z - Math.cos(go + 0.5) * 24);
    if (this.shot !== 'aire') {
      this.shot = 'aire';
      this.pos.copy(want);
      this.aim.copy(car);
    }
    const k = 1 - Math.exp(-dt * 1.6);
    this.pos.lerp(want, k);
    this.aim.lerp(car, 1 - Math.exp(-dt * 7));
    this.look.copy(this.aim);
    this.place(38);
  }

  private beside(s: number, side: number, out: number, up: number) {
    const p = this.data.track.at(s);
    const off = side * (p.width / 2 + out);
    // La derecha del tramo es −X cuando se mira a +Z.
    const x = p.x - Math.cos(p.h) * off;
    const z = p.z + Math.sin(p.h) * off;
    return new THREE.Vector3(x, Math.max(p.y - 0.5, this.data.terrain.height(x, z)) + up, z);
  }

  /** El mejor sitio junto a la carretera desde el que se ve pasar al coche entre `a` y `b`. */
  private spotNear(a: number, b: number): THREE.Vector3 | null {
    const { track, terrain, houses, props, barriers } = this.data;
    const mid = track.at((a + b) / 2);
    // Solo estorba lo que tapa: casas (con su planta girada), árboles, carteles y personas.
    const near = (o: { x: number; z: number }, r: number) => Math.hypot(o.x - mid.x, o.z - mid.z) < WINDOW + r;
    const boxes = houses.filter((h) => near(h, Math.hypot(h.w, h.d) / 2));
    const posts = props.filter((p) => TALL[p.kind] && near(p, 0));
    const walls = barriers.filter((b) => b.kind === 'muro' && near(b, b.len));
    /** ¿Pasa la línea de `p` a `q` por debajo del borde de algún muro? */
    const walled = (p: THREE.Vector3, q: THREE.Vector3) => walls.some((b) => {
      const [fx, fz] = [Math.sin(b.rot), Math.cos(b.rot)];
      const [dx, dz] = [q.x - p.x, q.z - p.z];
      const cross = dx * fz - dz * fx;
      if (Math.abs(cross) < 1e-6) return false;
      const [ox, oz] = [b.x - p.x, b.z - p.z];
      const k = (ox * fz - oz * fx) / cross;
      const along = (ox * dz - oz * dx) / cross;
      return k > 0 && k < 1 && Math.abs(along) <= b.len / 2 + 0.1 && p.y + (q.y - p.y) * k < b.y - Math.sin(b.pitch) * along + 1.05;
    });
    const blocked = (x: number, y: number, z: number, gap: number) =>
      boxes.some((h) => {
        if (y > h.y + h.h + gap) return false;
        const [dx, dz, c, n] = [x - h.x, z - h.z, Math.cos(h.rot), Math.sin(h.rot)];
        return Math.abs(dx * c - dz * n) < h.w / 2 + gap && Math.abs(dx * n + dz * c) < h.d / 2 + gap;
      }) || posts.some((p) => {
        const [r, top] = TALL[p.kind]!;
        return y < p.y + top + gap && (x - p.x) ** 2 + (z - p.z) ** 2 < (r * p.scale + gap) ** 2;
      });
    const targets: THREE.Vector3[] = [];
    for (let s = a; s <= b; s += 10) {
      const p = track.at(s);
      targets.push(new THREE.Vector3(p.x, p.y + 0.8, p.z));
    }
    const sees = (from: THREE.Vector3, to: THREE.Vector3) => {
      if (walled(from, to)) return false;
      const len = from.distanceTo(to);
      for (let d = 1.5; d < len - 1.5; d += 2.5) {
        const k = d / len;
        const x = from.x + (to.x - from.x) * k;
        const y = from.y + (to.y - from.y) * k;
        const z = from.z + (to.z - from.z) * k;
        if (y < terrain.height(x, z) + 0.12) return false;
        if (blocked(x, y, z, 0)) return false;
      }
      return true;
    };
    let best: THREE.Vector3 | null = null;
    let top = targets.length * 0.45;
    for (const at of [0.55, 0.8, 0.3]) {
      for (const side of [1, -1]) {
        for (const [out, up] of [[3.2, 1.5], [5.5, 2.6], [9, 5]]) {
          const c = this.beside(a + (b - a) * at, side, out, up);
          if (blocked(c.x, c.y, c.z, 0.8)) continue;
          // A igual vista, mejor cerca y a ras de suelo.
          const score = targets.filter((t) => sees(c, t)).length - out * 0.12;
          if (score > top) {
            top = score;
            best = c;
          }
        }
      }
    }
    return best;
  }
}
