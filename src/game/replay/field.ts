import * as THREE from 'three';
import { getCar } from '../../data/cars';
import { clamp, smoothstep } from '../../utils/math';
import type { Track } from '../stages/track';
import { createCarMesh, type CarLook, type CarMesh } from '../vehicles/carModel';
import { WHEEL_OUT, WHEEL_RADIUS } from '../vehicles/vehicleSim';
import { ReplayPath } from './path';
import { decodeReplay } from './recorder';

/** Quien sale en una repetición conjunta. `total` es su tiempo con penalizaciones, o null si no llegó a meta. */
export interface Entrant { id: string; name: string; carId: string; look: CarLook; data: string; total: number | null }
export interface FieldRow { id: string; name: string; carId: string; pos: number; state: 'corre' | 'meta' | 'fuera'; /** Segundos respecto a quien va delante de todos. */ gap: number; total: number | null }

/** Lo grabado termina en la meta: desde ahí el coche frena y se aparta a su hueco, para que no se amontonen. */
export class RacePath extends ReplayPath {
  private readonly end = { s: 0, side: 0, up: 0, speed: 0, quat: new THREE.Quaternion() };
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');

  /** `slot`: orden en que cruza la meta (0 el primero), o null si se quedó por el camino. */
  constructor(encoded: string, private readonly track: Track, private readonly slot: number | null) {
    super(encoded, track);
    if (this.frames.length < 2) return;
    const [pos, vel] = [new THREE.Vector3(), new THREE.Vector3()];
    super.sample(this.duration, pos, this.end.quat, vel);
    const near = track.at(super.distanceAt(this.duration));
    // El metro guardado va de muestra en muestra del trazado: se afina para que no dé un salto.
    this.end.s = near.s + (pos.x - near.x) * Math.sin(near.h) + (pos.z - near.z) * Math.cos(near.h);
    const p = this.road(this.end.s);
    this.end.side = (pos.x - p.x) * -Math.cos(p.h) + (pos.z - p.z) * Math.sin(p.h);
    this.end.up = pos.y - p.y;
    this.end.speed = Math.max(8, vel.length());
  }

  /** Eje de la carretera en el metro `s`, sin escalones entre muestras. */
  private road(s: number) {
    const a = this.track.at(s);
    const b = this.track.samples[a.i + 1] ?? a;
    const k = b === a ? 0 : clamp((s - a.s) / (b.s - a.s), 0, 1);
    const turn = Math.atan2(Math.sin(b.h - a.h), Math.cos(b.h - a.h));
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, h: a.h + turn * k, width: a.width + (b.width - a.width) * k };
  }

  /** Metros rodados desde el final de la grabación, a los que se detiene, y velocidad en ese instante. */
  private roll(t: number): [number, number, number] {
    const over = t - this.duration;
    if (this.slot === null || over <= 0) return [0, 1, 0];
    const stop = Math.min(this.track.length - this.end.s - 6, 95 - ((Math.floor(this.slot / 2) * 9) % 45));
    const { speed } = this.end;
    const brake = (speed * speed) / (2 * stop);
    const k = Math.min(over, speed / brake);
    return [speed * k - (brake * k * k) / 2, stop, speed - brake * k];
  }

  override distanceAt(t: number) {
    return super.distanceAt(t) + this.roll(t)[0];
  }

  override sample(t: number, pos: THREE.Vector3, quat: THREE.Quaternion, vel?: THREE.Vector3) {
    super.sample(t, pos, quat, vel);
    if (t <= this.duration || this.frames.length < 2) return;
    const [d, stop, speed] = this.roll(t);
    if (this.slot === null) {
      vel?.set(0, 0, 0);
      return;
    }
    const p = this.road(this.end.s + d);
    const ahead = this.road(this.end.s + d + 4);
    const k = smoothstep(0, 1, d / stop);
    // El primero a la derecha, el segundo a la izquierda, y así por parejas.
    const side = this.end.side + ((this.slot % 2 ? -1 : 1) * Math.max(0, p.width / 2 - 1.1) - this.end.side) * k;
    pos.set(p.x - Math.cos(p.h) * side, p.y + this.end.up, p.z + Math.sin(p.h) * side);
    this.q.setFromEuler(this.e.set(-Math.atan2(ahead.y - p.y, 4), p.h, 0));
    quat.copy(this.end.quat).slerp(this.q, clamp((t - this.duration) / 0.6, 0, 1));
    vel?.set(Math.sin(p.h) * speed, 0, Math.cos(p.h) * speed);
  }
}

/** Clasificación en el instante `t`: quien ha llegado, por su tiempo; luego los que corren, por metros; al final los parados. */
export function standings(runs: { id: string; name: string; carId: string; total: number | null; path: ReplayPath }[], t: number): FieldRow[] {
  const rows = runs.map((r) => ({ r, over: t >= r.path.duration, s: r.path.distanceAt(Math.min(t, r.path.duration)) }));
  const rank = (x: (typeof rows)[number]) => (!x.over ? 1 : x.r.total !== null ? 0 : 2);
  rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.r.total! - b.r.total! : b.s - a.s) || a.r.name.localeCompare(b.r.name));
  const lead = rows[0];
  return rows.map(({ r, over, s }, i) => {
    const state = !over ? 'corre' : r.total !== null ? 'meta' : 'fuera';
    let gap = 0;
    if (i && state === 'meta') gap = r.total! - lead.r.total!;
    // En carrera, cuánto hace que el primero pasó por aquí.
    else if (i && state === 'corre') gap = Math.max(0, t - (lead.r.path.timeAt(s) ?? t));
    return { id: r.id, name: r.name, carId: r.carId, pos: i + 1, state, gap, total: r.total };
  });
}

/** Orden de llegada por el reloj de la grabación, que es el hueco donde aparcará cada uno. */
export function arrivals(runs: { total: number | null; frames: number }[]): (number | null)[] {
  const order = runs.map((r, i) => ({ i, ...r })).filter((r) => r.total !== null).sort((a, b) => a.frames - b.frames);
  return runs.map((_, i) => { const at = order.findIndex((o) => o.i === i); return at < 0 ? null : at; });
}

/** Rótulo con el nombre, siempre del mismo tamaño en pantalla. */
function nameTag(name: string, color: string) {
  const c = document.createElement('canvas');
  const font = 'italic 800 44px "Barlow Condensed", sans-serif';
  const g = c.getContext('2d')!;
  g.font = font;
  c.width = Math.ceil(g.measureText(name.toUpperCase()).width) + 44;
  c.height = 64;
  g.fillStyle = 'rgba(8,10,13,0.78)';
  g.fillRect(0, 0, c.width, 64);
  g.fillStyle = color;
  g.fillRect(0, 0, 10, 64);
  g.font = font;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(name.toUpperCase(), 24, 34);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }));
  tag.center.set(0.5, 0);
  tag.renderOrder = 10;
  return { tag, wide: c.width / 64 };
}

interface Runner extends Entrant { path: RacePath; mesh: CarMesh; tag: THREE.Sprite; wide: number; wheel: number; steer: number; pos: THREE.Vector3; quat: THREE.Quaternion }

/** Todos los coches de una jornada a la vez. El que se sigue lo dibuja el juego; los demás, esta clase. */
export class Field {
  readonly runs: Runner[];
  readonly duration: number;
  private last = 0;

  constructor(entrants: Entrant[], track: Track, scene: THREE.Scene, tags: THREE.Scene, detail: number) {
    const frames = entrants.map((e) => ({ total: e.total, frames: decodeReplay(e.data).length }));
    const slots = arrivals(frames);
    // Con mucha gente se reparte la memoria de las pinturas.
    const paint = detail * (entrants.length <= 6 ? 0.5 : entrants.length <= 14 ? 0.35 : 0.25);
    this.runs = entrants.flatMap((e, i) => {
      if (frames[i].frames < 2) return [];
      const mesh = createCarMesh(getCar(e.carId), e.look, false, paint, true);
      const spec = getCar(e.carId);
      const mid = spec.wheelbase * (0.5 - spec.weightFront);
      mesh.wheels.forEach((w, n) => w.position.set((n % 2 ? -1 : 1) * (spec.track / 2) * WHEEL_OUT, WHEEL_RADIUS - spec.cogHeight, mid + (n < 2 ? 1 : -1) * (spec.wheelbase / 2)));
      scene.add(mesh.group);
      const { tag, wide } = nameTag(e.name, e.look.body);
      tags.add(tag);
      return [{ ...e, wide, path: new RacePath(e.data, track, slots[i]), mesh, tag, wheel: 0, steer: 0, pos: new THREE.Vector3(), quat: new THREE.Quaternion() }];
    });
    this.duration = Math.max(0, ...this.runs.map((r) => r.path.duration)) + 7;
  }

  get(id: string) {
    return this.runs.find((r) => r.id === id);
  }

  update(t: number, focus: string, camera: THREE.PerspectiveCamera) {
    // Altura del rótulo: una fracción fija de la pantalla, sea cual sea el teleobjetivo.
    const size = 0.045 * 2 * Math.tan((camera.fov * Math.PI) / 360);
    const step = t - this.last;
    this.last = t;
    const order = [...this.runs].sort((a, b) => Number(b.id === focus) - Number(a.id === focus) || (a.total ?? Infinity) - (b.total ?? Infinity));
    const vel = new THREE.Vector3();
    const next = new THREE.Quaternion();
    const at = new THREE.Vector3();
    order.forEach((r, i) => {
      r.path.sample(t + 0.05, at, next);
      r.path.sample(t, r.pos, r.quat, vel);
      const { group, wheels } = r.mesh;
      group.position.copy(r.pos);
      group.quaternion.copy(r.quat);
      const speed = vel.dot(at.set(0, 0, 1).applyQuaternion(r.quat));
      const turn = next.multiply(r.quat.clone().invert());
      const yaw = (2 * turn.y * Math.sign(turn.w || 1)) / 0.05;
      const spec = getCar(r.carId);
      r.steer += (clamp((yaw * spec.wheelbase) / Math.max(5, speed), -0.5, 0.5) - r.steer) * 0.25;
      r.wheel += (speed * step) / 0.33;
      wheels.forEach((w, n) => w.rotation.set(r.wheel % (Math.PI * 2), n < 2 ? r.steer : 0, 0));
      // Van por la misma carretera sin tocarse: el que está encima de otro más importante no se dibuja, y reaparece al separarse.
      let near = Infinity;
      let stack = 0;
      for (let j = 0; j < i; j++) {
        const d = order[j].pos.distanceTo(r.pos);
        near = Math.min(near, d);
        stack += smoothstep(9, 4, d);
      }
      const seen = i === 0 ? 1 : smoothstep(1.5, 4.2, near);
      r.mesh.fade(seen);
      group.visible = r.id !== focus && seen > 0.02;
      const far = camera.position.distanceTo(r.pos);
      // Si van pegados, los nombres se apilan en vez de taparse.
      r.tag.scale.set(size * r.wide, size, 1);
      r.tag.position.copy(r.pos).setY(r.pos.y + 1.3 + stack * size * far * 1.15);
      r.tag.material.opacity = smoothstep(420, 260, far) * smoothstep(5, 4, stack);
      r.tag.visible = far < 420 && stack < 5 && far > (i ? 2 : 8);
    });
  }

  dispose() {
    for (const r of this.runs) {
      r.mesh.dispose();
      r.tag.material.map?.dispose();
      r.tag.material.dispose();
    }
  }
}
