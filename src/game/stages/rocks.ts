import shapes from '../../data/rocas.json';
import { rng } from '../../utils/math';
import type { House, Prop } from './scenery';
import type { Terrain } from './terrain';
import { SHOULDER, type Track } from './track';
import type { TrackSample } from './types';

/** Risco apoyado en un talud. La física y el dibujo usan la misma lista. */
export interface Cliff {
  /** Modelo, en el orden de CLIFFS. */
  v: number;
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
  scale: number;
  tall: number;
  tint: number;
}

/** Medidas de cada risco: largo, alto, hasta dónde sobresale su frente y cuánto tiene que subir el talud. */
export const CLIFFS = [
  { name: 'risco_a', length: 19, height: 6.6, front: 2.1, from: 3.4 },
  { name: 'risco_b', length: 8, height: 4.4, front: 0.75, from: 0 },
  // Lajas dentadas.
  { name: 'risco_c', length: 10, height: 8.8, front: 0.65, from: 4 },
  // Colada de basalto en columnas.
  { name: 'risco_d', length: 9, height: 4.6, front: 1.2, from: 2.8 },
] as const;
/** Metros de carretera con la misma clase de roca: una ladera no cambia de geología a cada paso. */
const SEAM = 85;
/** Lo que queda siempre libre entre el arcén y la roca. */
const GAP = 0.3;

interface Face { xs: number[]; ys: number[]; z: (number | null)[]; back: number; muestra: number[] }
const FACES = CLIFFS.map((m) => shapes.riscos[m.name] as Face);
/** Contorno de cada risco visto desde arriba, para comprobar que no pisa el arcén: lo que más sobresale en cada columna, y el fondo. */
const FRONTS = FACES.map(({ xs, z, back }) => xs.map((x, i) => [x, Math.max(back + 0.1, ...z.filter((d, k) => d !== null && k % xs.length === i) as number[])] as const));
const BACKS = FACES.map(({ xs, back }) => xs.filter((_, i) => i % 3 === 0 || i === xs.length - 1).map((x) => [x, back] as const));

/** Riscos de los desmontes, sacados del talud hasta que asoma su frente. */
export function buildCliffs(track: Track, terrain: Terrain, houses: House[]): Cliff[] {
  const out: Cliff[] = [];
  const rand = rng(track.seed * 17 + 3);
  // En malpaís y costa seca mandan las columnas; en las medianías, los riscos partidos.
  const geology = (s: number, sgn: number, zone: string) => {
    const roll = rng(Math.floor(s / SEAM) * 31 + track.seed * 7 + sgn)();
    const columns = zone === 'volcan' || zone === 'seco' ? 0.35 : 0.16;
    return roll < columns ? 3 : roll < columns + 0.33 ? 2 : 0;
  };
  for (const sgn of [-1, 1]) {
    let next = 0;
    for (const p of track.samples) {
      if (p.s < next || (sgn > 0 ? p.right : p.left) !== 'pared') continue;
      const edge = p.width / 2 + SHOULDER;
      const ox = -Math.cos(p.h) * sgn;
      const oz = Math.sin(p.h) * sgn;
      const rise = (d: number) => terrain.height(p.x + ox * d, p.z + oz * d) - p.y;
      // Dónde empieza el talud y cuánto sube.
      let foot = 0;
      for (let d = edge; d < edge + 12 && !foot; d += 0.5) if (rise(d) > 1.1) foot = d;
      const top = foot && Math.max(rise(foot + 3), rise(foot + 5));
      if (!foot || top < 2.6) {
        next = p.s + 4;
        continue;
      }
      const seam = geology(p.s, sgn, p.zone);
      const v = top > CLIFFS[seam].from && rand() < (seam ? 0.9 : 0.7) ? seam : 1;
      const m = CLIFFS[v];
      const tall = Math.min(1.25, (top / m.height) * (0.8 + rand() * 0.35));
      const scale = Math.max(0.55, tall * (0.75 + rand() * 0.6));
      const rot = Math.atan2(-ox, -oz) + (rand() - 0.5) * 0.5;
      const c = Math.cos(rot) * scale;
      const n = Math.sin(rot) * scale;
      const y = p.y - 0.45 * tall;
      const points = FACES[v].muestra;
      const buried = (at: number) => {
        let under = 0;
        for (let i = 0; i < points.length; i += 3) {
          const h = terrain.height(p.x + ox * at + points[i] * c + points[i + 2] * n, p.z + oz * at - points[i] * n + points[i + 2] * c);
          if (h > y + points[i + 1] * tall) under++;
        }
        return under / (points.length / 3);
      };
      const nearest = edge + 0.5 + m.front * scale;
      let at = Math.max(foot - 0.3, edge + 0.5) + m.front * scale;
      while (at - 0.4 > nearest && buried(at) > 0.32) at -= 0.4;
      // Ninguna punta de la roca pisa el arcén, tampoco en curva: si hace falta, se mete en el talud.
      // Trozos de carretera cercanos: con ellos basta, y se buscan una sola vez.
      const roads: TrackSample[][] = [];
      track.forEachNear(p.x + ox * at, p.z + oz * at, m.length * scale * 0.6 + 14, (i) => { if (track.samples[i + 1]) roads.push([track.samples[i], track.samples[i + 1]]); });
      const over = (d: number, outline: (readonly [number, number])[]) => {
        let worst = 0;
        for (const [a, b] of outline) {
          const x = p.x + ox * d + a * c + b * n;
          const z = p.z + oz * d - a * n + b * c;
          for (const [q, r] of roads) {
            const [dx, dz] = [r.x - q.x, r.z - q.z];
            const t = Math.max(0, Math.min(1, ((x - q.x) * dx + (z - q.z) * dz) / (dx * dx + dz * dz)));
            worst = Math.max(worst, q.width / 2 + SHOULDER + GAP - Math.hypot(x - q.x - dx * t, z - q.z - dz * t));
          }
        }
        return worst;
      };
      let clear = false;
      for (let k = 0; k < 6 && !clear; k++) {
        const more = over(at, FRONTS[v]);
        clear = more <= 0;
        at += clear ? 0 : more + 0.05;
      }
      // En un lomo entre dos carreteras no cabe: asomaría por detrás en la otra.
      clear &&= over(at, BACKS[v]) <= 0;
      const x = p.x + ox * at;
      const z = p.z + oz * at;
      if (clear && !houses.some((h) => Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d) / 2 + m.length * scale * 0.5)) {
        out.push({ v, x, z, y, s: p.s, rot, scale, tall, tint: 0.85 + rand() * 0.25 });
      }
      next = p.s + m.length * scale * (0.72 + rand() * 0.5);
    }
  }
  return out;
}

/** Si un punto del suelo queda dentro de la roca: ahí no cabe nadie. */
export const insideCliff = (cliffs: Cliff[], x: number, z: number) => cliffs.some((c) => {
  const [dx, dz] = [x - c.x, z - c.z];
  if (Math.hypot(dx, dz) > CLIFFS[c.v].length * c.scale) return false;
  const along = (dx * Math.cos(c.rot) - dz * Math.sin(c.rot)) / c.scale;
  const out = (dx * Math.sin(c.rot) + dz * Math.cos(c.rot)) / c.scale;
  const front = FRONTS[c.v].reduce((a, b) => (Math.abs(b[0] - along) < Math.abs(a[0] - along) ? b : a));
  return Math.abs(front[0] - along) < 0.5 && out > FACES[c.v].back && out < front[1] + 0.25 / c.scale;
});

/** Cáscara sólida de un risco, ya colocado: su cara, tal como se ve, y los cantos hasta dentro del talud. Pocos triángulos: se crea en plena carrera. */
export function cliffSolid({ v, x, y, z, rot, scale, tall }: Cliff): { positions: Float32Array; indices: Uint32Array } {
  const { xs, ys, z: depth, back } = FACES[v];
  const c = Math.cos(rot) * scale;
  const n = Math.sin(rot) * scale;
  const [cols, rows] = [xs.length, ys.length];
  // Contorno de la cara, en el sentido contrario a las agujas del reloj visto de frente.
  const rim: number[] = [];
  for (let i = 0; i < cols - 1; i++) rim.push(i);
  for (let j = 0; j < rows - 1; j++) rim.push(j * cols + cols - 1);
  for (let i = cols - 1; i > 0; i--) rim.push((rows - 1) * cols + i);
  for (let j = rows - 1; j > 0; j--) rim.push(j * cols);
  const half = cols * rows;
  const positions = new Float32Array((half + rim.length) * 3);
  const put = (at: number, k: number, d: number) => {
    const px = xs[k % cols];
    positions.set([x + px * c + d * n, y + ys[Math.floor(k / cols)] * tall, z - px * n + d * c], at * 3);
  };
  for (let k = 0; k < half; k++) put(k, k, depth[k] ?? back + 0.1);
  rim.forEach((k, r) => put(half + r, k, back));
  const indices: number[] = [];
  const quad = (a: number, b: number, d: number, e: number) => indices.push(a, b, d, a, d, e);
  for (let j = 0; j + 1 < rows; j++) for (let i = 0; i + 1 < cols; i++) { const k = j * cols + i; quad(k, k + 1, k + cols + 1, k + cols); }
  rim.forEach((k, r) => { const m = (r + 1) % rim.length; quad(k, half + r, half + m, rim[m]); });
  return { positions, indices: new Uint32Array(indices) };
}

export const BOULDERS = ['pena_a', 'pena_b', 'pena_c', 'pena_d'] as const;
/** Alto del dibujo de una planta o un peñasco respecto a su escala. */
export const propHeight = (p: Prop) => p.scale * (0.86 + (p.variant % 4) * 0.09);

/** Envolvente de un peñasco, respecto a su sitio. */
export function boulderPoints(p: Prop): Float32Array {
  const hull = shapes.penas[BOULDERS[p.variant % BOULDERS.length]];
  const c = Math.cos(p.rot) * p.scale;
  const n = Math.sin(p.rot) * p.scale;
  const up = propHeight(p);
  const out = new Float32Array(hull.length);
  for (let i = 0; i < hull.length; i += 3) out.set([hull[i] * c + hull[i + 2] * n, hull[i + 1] * up, -hull[i] * n + hull[i + 2] * c], i);
  return out;
}
