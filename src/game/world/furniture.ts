import * as THREE from 'three';
import type { Prop } from '../stages/scenery';
import type { Terrain } from '../stages/terrain';

/** Un dibujo de la pieza: una copia dentro de una malla repetida o un trozo de una malla común. */
type Part = { mesh: THREE.InstancedMesh; index: number } | { mesh: THREE.Mesh; from: number; count: number };
interface Piece {
  at: Prop;
  /** Medio ancho y alto, en metros. */
  half: number;
  tall: number;
  parts: Part[];
  /** Cómo estaba cada dibujo antes de caer. */
  still: (THREE.Matrix4 | { position: Float32Array; normal: Float32Array })[] | null;
  axis: THREE.Vector3;
  angle: number;
  rest: number;
  spin: number;
}

/** Medio ancho y alto de lo que un coche tira al suelo. Ni lo para ni lo frena: pesa entre tres y quince kilos. */
const SIZE = { chevron: [0.6, 1.7], hito: [0.18, 1], baliza: [0.06, 1], pancarta: [1.9, 1], bandera: [0.05, 5.6] } as const;
const CELL = 8;
/** Medio ancho y medio largo del coche. */
const CAR = [0.9, 2.05] as const;
const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
const turn = new THREE.Quaternion();
const move = new THREE.Matrix4();
const v = new THREE.Vector3();

/** Señales, hitos, pancartas y banderas: no son un muro, así que el coche las derriba y ahí se quedan. Solo dibujo, no toca los tiempos. */
export class Furniture {
  private readonly pieces = new Map<Prop, Piece>();
  private readonly cells = new Map<string, Piece[]>();
  private readonly falling = new Set<Piece>();
  private readonly down = new Set<Piece>();

  constructor(private readonly terrain: Terrain) {}

  /** Apunta qué dibujo corresponde a cada pieza; `owners` va en el orden de la malla. */
  add(owners: Prop[], mesh: THREE.InstancedMesh) {
    owners.forEach((p, index) => this.piece(p)?.parts.push({ mesh, index }));
  }
  /** Lo mismo cuando todas comparten una malla con `count` vértices por pieza. */
  addMerged(owners: Prop[], mesh: THREE.Mesh, count: number) {
    owners.forEach((p, n) => this.piece(p)?.parts.push({ mesh, from: n * count, count }));
  }

  private piece(p: Prop): Piece | null {
    const size = SIZE[p.kind as keyof typeof SIZE];
    if (!size) return null;
    let piece = this.pieces.get(p);
    if (!piece) {
      piece = { at: p, half: size[0], tall: size[1], parts: [], still: null, axis: new THREE.Vector3(), angle: 0, rest: 0, spin: 0 };
      this.pieces.set(p, piece);
      const spots = new Set([-1, 0, 1].map((k) => key(p.x + Math.cos(p.rot) * size[0] * k, p.z - Math.sin(p.rot) * size[0] * k)));
      for (const k of spots) this.cells.set(k, [...(this.cells.get(k) ?? []), piece]);
    }
    return piece;
  }

  /** Tira lo que el coche se lleve por delante. Devuelve lo fuerte que suena (0-1), o 0 si nada. */
  strike(x: number, y: number, z: number, heading: number, vx: number, vz: number): number {
    const speed = Math.hypot(vx, vz);
    if (speed < 0.8) return 0;
    const [fx, fz] = [Math.sin(heading), Math.cos(heading)];
    let loud = 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const p of this.cells.get(key(x + i * CELL, z + j * CELL)) ?? []) {
          if (p.still || Math.abs(y - p.at.y) > 2.2) continue;
          const steps = Math.ceil(p.half / 0.5);
          let hit = false;
          for (let k = -steps; k <= steps && !hit; k++) {
            const along = (p.half * k) / steps;
            const dx = p.at.x + Math.cos(p.at.rot) * along - x;
            const dz = p.at.z - Math.sin(p.at.rot) * along - z;
            hit = Math.abs(dx * fz - dz * fx) < CAR[0] && Math.abs(dx * fx + dz * fz) < CAR[1];
          }
          if (!hit) continue;
          this.fell(p, vx / speed, vz / speed, speed);
          loud = Math.max(loud, Math.min(1, speed / 30) * (p.at.kind === 'baliza' ? 0.5 : 1));
        }
      }
    }
    return loud;
  }

  private fell(p: Piece, dx: number, dz: number, speed: number) {
    // Una pancarta ancha cae de cara o de espaldas; un poste, hacia donde lo empujan.
    if (p.half > 0.3) {
      const [nx, nz] = [Math.sin(p.at.rot), Math.cos(p.at.rot)];
      const side = dx * nx + dz * nz < 0 ? -1 : 1;
      [dx, dz] = [nx * side, nz * side];
    }
    p.axis.set(dz, 0, -dx);
    const rise = this.terrain.surface(p.at.x + dx * p.tall, p.at.z + dz * p.tall) - p.at.y;
    p.rest = Math.PI / 2 - Math.atan2(rise + 0.06, p.tall);
    p.angle = 0;
    p.spin = Math.min(9, 2 + speed * 0.35) / Math.sqrt(p.tall);
    p.still = p.parts.map((part) => {
      if ('index' in part) { const m = new THREE.Matrix4(); part.mesh.getMatrixAt(part.index, m); return m; }
      const { position, normal } = part.mesh.geometry.attributes;
      const cut = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => (a.array as Float32Array).slice(part.from * 3, (part.from + part.count) * 3);
      return { position: cut(position), normal: cut(normal) };
    });
    this.falling.add(p);
    this.down.add(p);
  }

  update(dt: number) {
    for (const p of this.falling) {
      // Cada vez más deprisa, como cae un poste.
      p.spin += 9 * Math.sin(Math.max(0.15, p.angle)) * dt;
      p.angle = Math.min(p.rest, p.angle + p.spin * dt);
      this.pose(p);
      if (p.angle >= p.rest) this.falling.delete(p);
    }
  }

  private pose(p: Piece) {
    const { x, y, z } = p.at;
    turn.setFromAxisAngle(p.axis, p.angle);
    p.parts.forEach((part, n) => {
      const still = p.still![n];
      if ('index' in part) {
        move.makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(turn)).multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z)).multiply(still as THREE.Matrix4);
        part.mesh.setMatrixAt(part.index, move);
        part.mesh.instanceMatrix.needsUpdate = true;
        return;
      }
      const old = still as { position: Float32Array; normal: Float32Array };
      const { position, normal } = part.mesh.geometry.attributes;
      for (let i = 0; i < part.count; i++) {
        v.fromArray(old.position, i * 3);
        v.x -= x; v.y -= y; v.z -= z;
        v.applyQuaternion(turn);
        position.setXYZ(part.from + i, v.x + x, v.y + y, v.z + z);
        v.fromArray(old.normal, i * 3).applyQuaternion(turn);
        normal.setXYZ(part.from + i, v.x, v.y, v.z);
      }
      position.needsUpdate = normal.needsUpdate = true;
    });
  }

  /** Tramo recién montado: todo otra vez en pie. */
  reset() {
    for (const p of this.down) {
      p.angle = 0;
      this.pose(p);
      p.still = null;
    }
    this.down.clear();
    this.falling.clear();
  }
}
