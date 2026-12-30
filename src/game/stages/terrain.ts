import { clamp, smoothstep, valueNoise } from '../../utils/math';
import { SHOULDER, type Track } from './track';
import type { SideType, Zone } from './types';

export const CHUNK = 64;
export const NEAR_CELL = 4;
export const FAR_CELL = 16;
/** Margen llano más allá del arcén antes de que empiece el talud. */
export const FLAT_MARGIN = 5.5;
const REACH = 220;

export interface TerrainChunk {
  cx: number;
  cz: number;
  near: boolean;
  positions: Float32Array;
  indices: Uint32Array;
  colors: Float32Array;
}

const SIDE: Record<SideType, number> = { pared: 1, llano: 0, barranco: -1 };

const PALETTE: Record<Zone, [number, number, number][]> = {
  pueblo: [[0.33, 0.43, 0.2], [0.45, 0.42, 0.24], [0.4, 0.31, 0.22]],
  laurisilva: [[0.11, 0.27, 0.13], [0.17, 0.35, 0.15], [0.3, 0.24, 0.17]],
  pinar: [[0.24, 0.32, 0.15], [0.42, 0.31, 0.18], [0.38, 0.27, 0.2]],
  roca: [[0.45, 0.28, 0.19], [0.37, 0.29, 0.22], [0.55, 0.38, 0.24]],
  cumbre: [[0.5, 0.43, 0.22], [0.34, 0.37, 0.17], [0.48, 0.31, 0.2]],
};

export class Terrain {
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly cache = new Map<string, number>();

  constructor(private readonly track: Track) {
    const n = track.samples.length;
    this.left = new Float32Array(n);
    this.right = new Float32Array(n);
    // Suaviza el cambio pared/barranco a lo largo de ~40 m.
    const win = 10;
    for (let i = 0; i < n; i++) {
      let l = 0;
      let r = 0;
      for (let j = i - win; j <= i + win; j++) {
        const p = track.samples[clamp(j, 0, n - 1)];
        l += SIDE[p.left];
        r += SIDE[p.right];
      }
      this.left[i] = l / (2 * win + 1);
      this.right[i] = r / (2 * win + 1);
    }
  }

  private profile(i: number, x: number, z: number): { h: number; u: number } {
    const p = this.track.samples[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.hypot(dx, dz);
    const offset = -dx * Math.cos(p.h) + dz * Math.sin(p.h);
    const u = d - (p.width / 2 + SHOULDER + FLAT_MARGIN);
    if (u <= 0) return { h: p.y - 0.12, u };
    const f = offset > 0 ? this.right[i] : this.left[i];
    const n1 = valueNoise(x / 23, z / 23, this.track.def.seed);
    const n2 = valueNoise(x / 71, z / 71, this.track.def.seed + 7);
    const rise = Math.min(u * 1.25, 8 + n1 * 3) + Math.max(0, u - 8) * 0.2;
    const fall = Math.min(u * 0.95, 22 + n2 * 6) + Math.max(0, u - 24) * 0.12;
    const side = f >= 0 ? f * rise : f * fall;
    // Bancales en las zonas llanas para que el paisaje no sea una planicie.
    const terraces = (1 - Math.abs(f)) * Math.round((u / 17 + n2 * 2) * 1) * 1.6 * smoothstep(6, 20, u) * Math.sign(n2 || 1);
    const bumps = n1 * 1.4 * smoothstep(1, 12, u) + n2 * 9 * smoothstep(12, 90, u) + terraces;
    return { h: p.y - 0.12 + side + bumps, u };
  }

  /** Altura del terreno en (x, z). */
  height(x: number, z: number): number {
    const key = `${x}|${z}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const near = this.track.nearest(x, z, REACH + 60);
    let h: number;
    if (!near) {
      h = this.track.def.startElevation - 30 + valueNoise(x / 130, z / 130, this.track.def.seed) * 30;
    } else {
      const own = this.profile(near.index, x, z);
      if (own.u <= 0) h = own.h;
      else {
        // Mezcla con otros tramos de carretera cercanos (horquillas) para evitar escalones.
        const radius = Math.min(near.dist + 45, REACH);
        let sum = own.h / (own.u + 1) ** 4;
        let wsum = 1 / (own.u + 1) ** 4;
        const samples = this.track.samples;
        for (let i = 0; i < samples.length; i += 5) {
          const p = samples[i];
          if (Math.abs(p.x - x) > radius || Math.abs(p.z - z) > radius || Math.abs(i - near.index) < 30) continue;
          const o = this.profile(i, x, z);
          const w = 1 / (Math.max(o.u, 0) + 1) ** 4;
          sum += o.h * w;
          wsum += w;
        }
        h = sum / wsum;
      }
    }
    this.cache.set(key, h);
    return h;
  }

  private color(x: number, z: number, slope: number): [number, number, number] {
    const near = this.track.nearest(x, z, REACH);
    const zone = near ? this.track.samples[near.index].zone : 'pinar';
    const pal = PALETTE[zone];
    const n = valueNoise(x / 11, z / 11, 5);
    let c = n > 0.15 ? pal[1] : pal[0];
    if (slope > 0.75) c = pal[2];
    const tone = 1 + valueNoise(x / 4.3, z / 4.3, 9) * 0.1;
    return [c[0] * tone, c[1] * tone, c[2] * tone];
  }

  private chunk(cx: number, cz: number, near: boolean): TerrainChunk {
    const cell = near ? NEAR_CELL : FAR_CELL;
    const n = CHUNK / cell;
    const side = n + 1;
    const skirt = n * 4;
    const positions = new Float32Array((side * side + skirt) * 3);
    const colors = new Float32Array((side * side + skirt) * 3);
    const indices: number[] = [];
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const x = cx * CHUNK + i * cell;
        const z = cz * CHUNK + j * cell;
        const y = this.height(x, z);
        const k = (j * side + i) * 3;
        positions.set([x, y, z], k);
        const slope = Math.abs(this.height(x + cell, z) - y) / cell + Math.abs(this.height(x, z + cell) - y) / cell;
        colors.set(this.color(x, z, slope), k);
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * side + i;
        const b = a + 1;
        const c = a + side;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    // Faldón perimetral que tapa las rendijas entre trozos de distinta resolución.
    const border: number[] = [];
    for (let i = 0; i < n; i++) border.push(i);
    for (let i = 0; i < n; i++) border.push(i * side + n);
    for (let i = n; i > 0; i--) border.push(n * side + i);
    for (let i = n; i > 0; i--) border.push(i * side);
    const base = side * side;
    border.forEach((v, i) => {
      const k = (base + i) * 3;
      positions.set([positions[v * 3], positions[v * 3 + 1] - (near ? 3 : 10), positions[v * 3 + 2]], k);
      colors.set([colors[v * 3] * 0.8, colors[v * 3 + 1] * 0.8, colors[v * 3 + 2] * 0.8], k);
    });
    border.forEach((v, i) => {
      const next = (i + 1) % border.length;
      const w = border[next];
      indices.push(v, w, base + i, w, base + next, base + i);
    });
    return { cx, cz, near, positions, indices: new Uint32Array(indices), colors };
  }

  /** Genera los trozos de terreno a menos de `reach` metros de la carretera. */
  *chunks(reach: number, nearOnly = false): Generator<TerrainChunk> {
    const b = this.track.bounds();
    const half = CHUNK / Math.SQRT2;
    for (let cz = Math.floor((b.minZ - reach) / CHUNK); cz <= Math.floor((b.maxZ + reach) / CHUNK); cz++) {
      for (let cx = Math.floor((b.minX - reach) / CHUNK); cx <= Math.floor((b.maxX + reach) / CHUNK); cx++) {
        const q = this.track.nearest((cx + 0.5) * CHUNK, (cz + 0.5) * CHUNK, reach + half);
        if (!q) continue;
        const near = q.dist < half + 22;
        if (nearOnly && !near) continue;
        yield this.chunk(cx, cz, near);
      }
    }
  }
}
