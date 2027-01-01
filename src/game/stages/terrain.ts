import { smoothstep, valueNoise } from '../../utils/math';
import { Dem } from './dem';
import { SHOULDER, type Track } from './track';

/** Trozo cercano: 80 m de lado; coincide con 4 celdas del relieve de 20 m. */
export const CHUNK = 80;
export const NEAR_CELL = 4;
/**
 * Terraplén: llano junto al arcén, luego una rampa que un coche puede volver a subir
 * y, más lejos, la caída fuerte. El llano es más ancho que la diagonal de una celda:
 * así la malla de 4 m nunca deja un escalón en el borde de la carretera.
 */
const DROP_MARGIN = 5;
const RAMP = 9;
const fall = (out: number) => Math.max(0, Math.min(out, DROP_MARGIN + RAMP) - DROP_MARGIN) * 0.3 + Math.max(0, out - DROP_MARGIN - RAMP) * 0.95;
/** Los taludes de subida empiezan más lejos: así la malla de 4 m nunca asoma sobre el asfalto. */
const CUT_MARGIN = 4.8;
const REACH = 60;

export interface TerrainGrid {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export interface TerrainChunk extends TerrainGrid {
  cx: number;
  cz: number;
}

/**
 * Terreno = relieve real, excavado y terraplenado alrededor de la carretera:
 * junto a cada punto del eje la altura queda acotada entre dos taludes.
 */
export class Terrain {
  readonly dem: Dem;
  private readonly cache = new Map<number, number>();
  private near: Set<string> | null = null;

  constructor(readonly track: Track) {
    this.dem = new Dem(track.files);
  }

  height(x: number, z: number): number {
    const key = Math.round(x * 4) * 131072 + Math.round(z * 4);
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const h = this.compute(x, z);
    this.cache.set(key, h);
    return h;
  }

  /** Altura del suelo tal como se dibuja: la malla de 4 m, cuyos vértices hay que calcular de todos modos. */
  surface(x: number, z: number, cell = NEAR_CELL): number {
    const i = Math.floor(x / cell);
    const j = Math.floor(z / cell);
    const u = x / cell - i;
    const v = z / cell - j;
    const at = (a: number, b: number) => this.height((i + a) * cell, (j + b) * cell);
    const [b, c] = [at(1, 0), at(0, 1)];
    if (u + v <= 1) return at(0, 0) * (1 - u - v) + b * u + c * v;
    return at(1, 1) * (u + v - 1) + b * (1 - v) + c * (1 - u);
  }

  /** Lo mismo en cualquier punto: lejos de la carretera la malla es la del relieve, de celdas más grandes. */
  drawn(x: number, z: number): number {
    this.near ??= new Set(this.nearChunks().map(([a, b]) => `${a},${b}`));
    return this.near.has(`${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`) ? this.surface(x, z) : this.surface(x, z, this.track.files.meta.relieve.cell);
  }

  private compute(x: number, z: number): number {
    const samples = this.track.samples;
    let lower = -Infinity;
    let upper = Infinity;
    let edge = Infinity;
    this.track.forEachNear(x, z, REACH, (i) => {
      const p = samples[i];
      const out = Math.hypot(x - p.x, z - p.z) - (p.width / 2 + SHOULDER);
      if (out < edge) edge = out;
      if (out > 48) return;
      const base = p.y - 0.14;
      lower = Math.max(lower, base - fall(out));
      upper = Math.min(upper, base + Math.max(0, out - CUT_MARGIN) * 2.2);
    });
    let h = this.dem.height(x, z);
    // Relieve fino que el modelo de 30 m no recoge.
    const rough = smoothstep(3, 16, edge);
    h += (valueNoise(x / 9, z / 9, this.track.seed) * 0.55 + valueNoise(x / 3.3, z / 3.3, this.track.seed + 3) * 0.18) * rough;
    // Manda el talud superior: ningún tramo vecino puede tapar la calzada.
    return Math.min(upper, Math.max(lower, h));
  }

  /** Claves de los trozos de 80 m que tocan la carretera (con su vecindad). */
  nearChunks(): [number, number][] {
    const set = new Map<string, [number, number]>();
    const margin = 46;
    for (let i = 0; i < this.track.samples.length; i += 5) {
      const p = this.track.samples[i];
      for (let cx = Math.floor((p.x - margin) / CHUNK); cx <= Math.floor((p.x + margin) / CHUNK); cx++) {
        for (let cz = Math.floor((p.z - margin) / CHUNK); cz <= Math.floor((p.z + margin) / CHUNK); cz++) {
          set.set(`${cx},${cz}`, [cx, cz]);
        }
      }
    }
    return [...set.values()];
  }

  private normal(x: number, z: number, e: number, out: Float32Array, k: number) {
    const dx = this.height(x + e, z) - this.height(x - e, z);
    const dz = this.height(x, z + e) - this.height(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out[k] = -dx / l;
    out[k + 1] = (2 * e) / l;
    out[k + 2] = -dz / l;
  }

  /**
   * Malla rectangular con faldón perimetral. `keep` permite saltarse celdas
   * (las que ya cubre un nivel de más detalle).
   */
  grid(x0: number, z0: number, cell: number, nx: number, nz: number, skirt: number, keep?: (i: number, j: number) => boolean, sink = 0): TerrainGrid | null {
    const side = nx + 1;
    const border = 2 * (nx + nz);
    const total = side * (nz + 1) + border;
    const positions = new Float32Array(total * 3);
    const normals = new Float32Array(total * 3);
    const indices: number[] = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (keep && !keep(i, j)) continue;
        const a = j * side + i;
        const c = a + side;
        indices.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    if (!indices.length) return null;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = x0 + i * cell;
        const z = z0 + j * cell;
        const k = (j * side + i) * 3;
        positions[k] = x;
        positions[k + 1] = this.height(x, z) - sink;
        positions[k + 2] = z;
        this.normal(x, z, Math.min(cell, 8) / 2, normals, k);
      }
    }
    if (skirt > 0 && !keep) {
      const ring: number[] = [];
      for (let i = 0; i < nx; i++) ring.push(i);
      for (let j = 0; j < nz; j++) ring.push(j * side + nx);
      for (let i = nx; i > 0; i--) ring.push(nz * side + i);
      for (let j = nz; j > 0; j--) ring.push(j * side);
      const base = side * (nz + 1);
      ring.forEach((v, i) => {
        const k = (base + i) * 3;
        positions.set([positions[v * 3], positions[v * 3 + 1] - skirt, positions[v * 3 + 2]], k);
        normals.set(normals.subarray(v * 3, v * 3 + 3), k);
      });
      ring.forEach((v, i) => {
        const next = (i + 1) % ring.length;
        indices.push(v, ring[next], base + i, ring[next], base + next, base + i);
      });
    }
    return { positions, normals, indices: new Uint32Array(indices) };
  }

  chunk(cx: number, cz: number): TerrainChunk {
    const n = CHUNK / NEAR_CELL;
    return { cx, cz, ...this.grid(cx * CHUNK, cz * CHUNK, NEAR_CELL, n, n, 2.5)! };
  }

  /** Triángulos a menos de `margin` metros del eje, para la física. */
  collisionMesh(margin = 36): { positions: Float32Array; indices: Uint32Array } {
    const positions: number[] = [];
    const indices: number[] = [];
    const index = new Map<string, number>();
    const cells = new Set<string>();
    for (let i = 0; i < this.track.samples.length; i += 2) {
      const p = this.track.samples[i];
      for (let a = Math.floor((p.x - margin) / NEAR_CELL); a <= Math.floor((p.x + margin) / NEAR_CELL); a++) {
        for (let b = Math.floor((p.z - margin) / NEAR_CELL); b <= Math.floor((p.z + margin) / NEAR_CELL); b++) cells.add(`${a},${b}`);
      }
    }
    const vertex = (a: number, b: number) => {
      const key = `${a},${b}`;
      let v = index.get(key);
      if (v === undefined) {
        v = positions.length / 3;
        positions.push(a * NEAR_CELL, this.height(a * NEAR_CELL, b * NEAR_CELL), b * NEAR_CELL);
        index.set(key, v);
      }
      return v;
    };
    for (const key of cells) {
      const [a, b] = key.split(',').map(Number);
      const v00 = vertex(a, b);
      const v10 = vertex(a + 1, b);
      const v01 = vertex(a, b + 1);
      const v11 = vertex(a + 1, b + 1);
      indices.push(v00, v01, v10, v10, v01, v11);
    }
    return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
  }
}
