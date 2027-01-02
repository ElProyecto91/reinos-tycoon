import { rng, valueNoise } from '../../utils/math';
import type { Barrier, House, Prop } from './scenery';
import type { Terrain } from './terrain';
import { SHOULDER, type Track } from './track';
import type { TrackSample } from './types';

/** Bancales, hoyos de La Geria y dragos: lo que hay junto a la carretera y pararía un coche. La física usa la misma lista que el dibujo. */
export interface Stonework {
  /** Bancales: muros de piedra seca que siguen la ladera. */
  terraces: Barrier[];
  /** Hoyos de La Geria: picón negro, una cepa y su medio corro de piedra. */
  pits: Prop[];
  dragos: Prop[];
}

export type Mesh = { positions: Float32Array; indices: Uint32Array };

/** Sitio libre de casas y a más de `gap` metros del arcén, contando cualquier otra parte del tramo que pase cerca. */
export function freeSpots(track: Track, houses: House[]) {
  const taken = new Set<string>();
  for (const h of houses) {
    const r = Math.ceil((Math.max(h.w, h.d) / 2 + 1) / 4);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) taken.add(`${Math.floor(h.x / 4) + i},${Math.floor(h.z / 4) + j}`);
  }
  return (x: number, z: number, gap: number) => {
    if (taken.has(`${Math.floor(x / 4)},${Math.floor(z / 4)}`)) return false;
    const near = track.nearest(x, z, 40);
    return !near || near.dist > track.samples[near.index].width / 2 + SHOULDER + gap;
  };
}
/** Punto a `lateral` metros del eje. */
export const beside = (p: TrackSample, lateral: number): [number, number] => [p.x - Math.cos(p.h) * lateral, p.z + Math.sin(p.h) * lateral];
export const steepness = (terrain: Terrain, x: number, z: number) =>
  Math.hypot(terrain.surface(x + 2, z) - terrain.surface(x - 2, z), terrain.surface(x, z + 2) - terrain.surface(x, z - 2)) / 4;
const openSide = (p: TrackSample, sgn: number) => ['llano', 'barranco'].includes(sgn > 0 ? p.right : p.left);
/** Viñas en hoyos, a trechos, en el malpaís de Lanzarote. */
export const isGeria = (track: Track, p: TrackSample, sgn: number) =>
  track.files.meta.fondo.isla === 'lanzarote' && openSide(p, sgn) && p.zone === 'volcan' && valueNoise(p.s / 95, sgn * 3.7, track.seed + 5) > 0.16;

export function buildStonework(track: Track, terrain: Terrain, houses: House[]): Stonework {
  const { isla } = track.files.meta.fondo;
  const list = track.samples;
  const free = freeSpots(track, houses);
  const rand = rng(track.seed * 59 + 7);
  const pits: Prop[] = [];
  const dragos: Prop[] = [];
  const terraces: Barrier[] = [];
  const dragons = { 'la-palma': 0.035, tenerife: 0.02, 'gran-canaria': 0.006, 'la-gomera': 0.012, 'el-hierro': 0.01 }[isla] ?? 0;
  for (let i = 0; i < list.length; i += 3) {
    const p = list[i];
    const edge = p.width / 2 + SHOULDER;
    for (const sgn of [-1, 1]) {
      if (i % 6 === 0 && isGeria(track, p, sgn)) {
        for (let d = 9 + (i % 12 ? 3 : 0); d < 62; d += 6.2) {
          const [x, z] = beside(p, sgn * (edge + d));
          if (steepness(terrain, x, z) > 0.32 || !free(x, z, 6)) continue;
          pits.push({ kind: 'vid', x, z, y: terrain.surface(x, z), rot: 0, scale: 0.9 + rand() * 0.2, s: p.s, variant: 0 });
        }
      }
      if (rand() < dragons && p.y < 700 && (p.zone === 'pueblo' || p.zone === 'huerta')) {
        const [x, z] = beside(p, sgn * (edge + 12 + rand() * 22));
        const [rot, scale] = [rand() * 6.283, 0.8 + rand() * 0.5];
        if (free(x, z, 10)) dragos.push({ kind: 'drago', x, z, y: terrain.surface(x, z) - 0.05, rot, scale, s: p.s, variant: Math.floor(rand() * 4) });
      }
    }
  }
  if (isla === 'lanzarote' || isla === 'fuerteventura') return { terraces, pits, dragos };

  // Bancales: tres o cuatro muros seguidos ladera arriba o abajo, en las medianías cultivadas.
  for (const sgn of [-1, 1]) {
    for (const d of [10.5, 17, 24, 32, 41]) {
      for (let i = 0; i + 2 < list.length; i += 2) {
        const p = list[i];
        if (p.zone !== 'huerta' && p.zone !== 'pueblo' && p.zone !== 'laurisilva') continue;
        if (valueNoise(p.s / 70, sgn * 2.3 + 9 + Math.floor(d / 14), track.seed + 31) < 0.06) continue;
        const wave = valueNoise(p.s / 45, d, track.seed + 2) * 2.4;
        const [ax, az] = beside(p, sgn * (p.width / 2 + SHOULDER + d + wave));
        const q = list[i + 2];
        const [bx, bz] = beside(q, sgn * (q.width / 2 + SHOULDER + d + valueNoise(q.s / 45, d, track.seed + 2) * 2.4));
        const len = Math.hypot(bx - ax, bz - az);
        const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
        if (len < 1.5 || len > 7 || !free(x, z, 9.5)) continue;
        const k = steepness(terrain, x, z);
        if (k < 0.14 || k > 0.95) continue;
        const [ya, yb] = [terrain.surface(ax, az), terrain.surface(bx, bz)];
        terraces.push({ kind: 'muro', x, z, y: (ya + yb) / 2 - 0.12, rot: Math.atan2(bx - ax, bz - az), pitch: -Math.atan2(yb - ya, len), len: len + 0.15, s: p.s });
      }
    }
  }
  return { terraces, pits, dragos };
}

/** Medio corro de piedra de un hoyo: ángulos y sección (radio, alto). Lo comparten dibujo y choque. */
export const PIT_ARC = Array.from({ length: 10 }, (_, k) => -Math.PI / 4 + (k / 9 - 0.5) * 3.1);
export const PIT_WALL: [number, number][] = [[1.55, 0], [1.6, 0.62], [1.92, 0.62], [2, -0.1]];
export const pitHeight = (k: number, h: number) => (k === 0 || k === PIT_ARC.length - 1 ? Math.min(h, 0.2) : h);

/** Muros de piedra fundidos en mallas de ~300 m: miles de cajas sueltas cuestan mucho más. `half` es medio grueso y `top`, el alto. */
export function wallMeshes(walls: Barrier[], half: number, top: number, pits: Prop[] = [], terrain?: Terrain): Mesh[] {
  const groups = new Map<number, { positions: number[]; indices: number[] }>();
  const group = (s: number) => {
    const key = Math.floor(s / 300);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { positions: [], indices: [] }));
    return g;
  };
  for (const b of walls) {
    const g = group(b.s);
    const fx = Math.sin(b.rot);
    const fz = Math.cos(b.rot);
    const rise = -Math.sin(b.pitch) * (b.len / 2);
    const base = g.positions.length / 3;
    // Prisma sin tapas inferiores: 4 esquinas por extremo.
    for (const end of [-1, 1]) {
      const x = b.x + (fx * end * b.len) / 2;
      const z = b.z + (fz * end * b.len) / 2;
      const y = b.y + rise * end;
      for (const [side, up] of [[-1, 0], [1, 0], [1, top], [-1, top]]) g.positions.push(x + fz * side * half, y + up, z - fx * side * half);
    }
    for (const [a, c] of [[1, 2], [2, 3], [3, 0]]) g.indices.push(base + a, base + c, base + 4 + a, base + c, base + 4 + c, base + 4 + a);
  }
  if (terrain) {
    for (const p of pits) {
      const g = group(p.s);
      const base = g.positions.length / 3;
      PIT_ARC.forEach((a, k) => {
        for (const [r, h] of PIT_WALL) {
          const x = p.x + Math.cos(a) * r * p.scale;
          const z = p.z + Math.sin(a) * r * p.scale;
          g.positions.push(x, terrain.surface(x, z) + pitHeight(k, h), z);
        }
        if (k) for (let i = 0; i < 3; i++) { const q = base + (k - 1) * 4 + i; g.indices.push(q, q + 1, q + 4, q + 1, q + 5, q + 4); }
      });
    }
  }
  return [...groups.values()].map((g) => ({ positions: new Float32Array(g.positions), indices: new Uint32Array(g.indices) }));
}
