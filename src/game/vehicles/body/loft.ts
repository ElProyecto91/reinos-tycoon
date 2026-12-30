import * as THREE from 'three';
import { atlasUV, type Chart } from './sheet';

export type Curve = [number, number][];

/** Medidas y siluetas de una carrocería (m). z=0 en el centro entre ejes, y=0 en el suelo. */
export interface BodyShape {
  wheelbase: number;
  /** Perfil superior en el eje del coche: portón, techo, parabrisas y capó. */
  top: Curve;
  /** Altura de la cintura (arista superior del costado). */
  belt: Curve;
  /** Bajos. */
  bottom: Curve;
  /** Media anchura máxima en planta. */
  half: Curve;
  /** Media anchura del borde superior (canto del techo, montantes o aristas del capó). */
  rail: Curve;
  /** Cuánto cae ese borde respecto al perfil superior. */
  drop: Curve;
  /** Sección del costado: [fracción de altura bajos→cintura, fracción de anchura]. */
  side: Curve;
  /** Abombado de los testeros. */
  bulge: [number, number];
  /** Radio del hueco de rueda y vuelo de la aleta. */
  arch: { r: number; out: number; width: number; square: number };
}

/** Interpolación cúbica monótona: curvas tensas sin ondulaciones. */
export function curve(c: Curve): (z: number) => number {
  const n = c.length;
  if (n === 1) return () => c[0][1];
  const d = c.slice(1).map(([z, y], i) => (y - c[i][1]) / (z - c[i][0]));
  const m = c.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    if (d[i - 1] * d[i] <= 0) return 0;
    const h0 = c[i][0] - c[i - 1][0];
    const h1 = c[i + 1][0] - c[i][0];
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  });
  return (z) => {
    if (z <= c[0][0]) return c[0][1];
    if (z >= c[n - 1][0]) return c[n - 1][1];
    let i = 0;
    while (z > c[i + 1][0]) i++;
    const h = c[i + 1][0] - c[i][0];
    const t = (z - c[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * c[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * c[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

export interface Loft {
  shape: BodyShape;
  z0: number;
  z1: number;
  top(z: number): number;
  belt(z: number): number;
  bottom(z: number): number;
  half(z: number): number;
  rail(z: number): number;
  railY(z: number): number;
  /** Media anchura de la chapa a una altura dada, por debajo de la cintura. */
  skin(z: number, y: number): number;
}

export function loft(shape: BodyShape): Loft {
  const top = curve(shape.top);
  const beltRaw = curve(shape.belt);
  const bottom = curve(shape.bottom);
  const half = curve(shape.half);
  const rail = curve(shape.rail);
  const drop = curve(shape.drop);
  const side = curve(shape.side);
  const belt = (z: number) => Math.min(beltRaw(z), top(z) - 0.004);
  return {
    shape, z0: shape.top[0][0], z1: shape.top[shape.top.length - 1][0], top, belt, bottom, half,
    rail: (z) => Math.min(rail(z), half(z) * side(1) - 0.004),
    railY: (z) => Math.max(belt(z) + 0.002, top(z) - drop(z)),
    skin: (z, y) => half(z) * side((y - bottom(z)) / Math.max(0.05, belt(z) - bottom(z))),
  };
}

const SIDE_STEPS = [0, 0.06, 0.14, 0.24, 0.36, 0.48, 0.6, 0.7, 0.8, 0.88, 0.95, 1];
const GLASS_STEPS = [0.12, 0.35, 0.65, 0.9];
const ROOF_STEPS = [0, 0.07, 0.16, 0.3, 0.5, 0.75, 1];

/** Media sección, de los bajos al eje superior. */
function section(l: Loft, z: number): [number, number][] {
  const b = l.bottom(z);
  const w = l.belt(z);
  const out: [number, number][] = SIDE_STEPS.map((t) => {
    const y = b + (w - b) * t;
    return [l.skin(z, y), y];
  });
  const [bx] = out[out.length - 1];
  const rx = l.rail(z);
  const ry = l.railY(z);
  for (const t of GLASS_STEPS) out.push([bx + (rx - bx) * t + Math.sin(t * Math.PI) * 0.012, w + (ry - w) * t]);
  const ty = l.top(z);
  // Canto redondeado y techo ligeramente combado.
  for (const t of ROOF_STEPS) out.push([rx * (1 - t), ry + (ty - ry) * (1 - (1 - t) ** 2.6)]);
  return out;
}

class Builder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, na: THREE.Vector3, nb: THREE.Vector3, nc: THREE.Vector3, chart: Chart) {
    for (const [p, n] of [[a, na], [b, nb], [c, nc]] as const) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(...atlasUV(chart, p.x, p.y, p.z));
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** Malla en rejilla con normales suaves; cada cuadro elige su vista del atlas. */
function emit(grid: THREE.Vector3[][], out: Builder, choose: (n: THREE.Vector3, i: number, j: number, c: THREE.Vector3) => Chart | null) {
  const rows = grid.length;
  const cols = grid[0].length;
  const normals = grid.map((r) => r.map(() => new THREE.Vector3()));
  const faces: THREE.Vector3[][] = [];
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i + 1 < rows; i++) {
    faces.push([]);
    for (let j = 0; j + 1 < cols; j++) {
      const n = new THREE.Vector3().crossVectors(u.subVectors(grid[i + 1][j], grid[i][j + 1]), v.subVectors(grid[i + 1][j + 1], grid[i][j]));
      faces[i].push(n);
      const len = n.length();
      if (len < 1e-9) continue;
      // Peso por área atenuado: las caras estrechas de los cantos conservan su redondeo.
      const w = n.clone().multiplyScalar(1 / Math.sqrt(len));
      for (const [a, b] of [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) normals[a][b].add(w);
    }
  }
  for (const r of normals) for (const n of r) n.normalize();
  for (let i = 0; i + 1 < rows; i++) {
    for (let j = 0; j + 1 < cols; j++) {
      const f = faces[i][j].clone().normalize();
      if (!f.lengthSq()) continue;
      const c = new THREE.Vector3().addVectors(grid[i][j], grid[i + 1][j + 1]).multiplyScalar(0.5);
      const chart = choose(f, i, j, c);
      if (!chart) continue;
      const [a, b, d, e] = [grid[i][j], grid[i][j + 1], grid[i + 1][j], grid[i + 1][j + 1]];
      const [na, nb, nd, ne] = [normals[i][j], normals[i][j + 1], normals[i + 1][j], normals[i + 1][j + 1]];
      out.tri(a, d, b, na, nd, nb, chart);
      out.tri(b, d, e, nb, nd, ne, chart);
    }
  }
}

/** Carrocería completa (media vuelta a cada lado, más los testeros). */
export function shellGeometry(l: Loft): THREE.BufferGeometry {
  const { z0, z1, shape } = l;
  const set = new Set<number>();
  const N = 72;
  for (let i = 0; i <= N; i++) set.add(z0 + ((z1 - z0) * i) / N);
  // Más secciones donde la forma cambia deprisa.
  for (const c of [shape.top, shape.half, shape.rail]) for (const [z] of c) if (z > z0 && z < z1) set.add(z);
  for (const e of [0.006, 0.015, 0.03, 0.05, 0.08]) {
    set.add(z0 + e);
    set.add(z1 - e);
  }
  const raw = [...set].sort((a, b) => a - b);
  const zs = raw.filter((z, i) => i === 0 || i === raw.length - 1 || z - raw[i - 1] > 0.004);

  // Filas a lo largo, columnas de la izquierda (+x) por arriba a la derecha.
  const grid = zs.map((z) => {
    const half = section(l, z);
    const ring = [...half, ...half.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
    return ring.map(([x, y]) => new THREE.Vector3(x, y, z));
  });
  const out = new Builder();
  const M = SIDE_STEPS.length + GLASS_STEPS.length;
  const cols = grid[0].length;
  emit(grid.slice().reverse(), out, (n, _i, j, c) => {
    const k = Math.min(j, cols - 2 - j);
    // Las esquinas pertenecen al alzado, para que faros y pilotos sean de una pieza.
    if (n.z > 0.33 && c.z > z1 - 0.62 && n.y < 0.9) return 'front';
    if (n.z < -0.4 && c.z < z0 + 0.4 && n.y < 0.75) return 'rear';
    if (k < M) return Math.abs(n.x) > 0.55 ? (n.x > 0 ? 'left' : 'right') : Math.abs(n.z) > n.y ? (n.z > 0 ? 'front' : 'rear') : 'top';
    return n.y > 0.52 ? 'top' : n.z > 0 ? 'front' : 'rear';
  });

  // Testeros: el contorno se pliega hacia el eje con un leve abombado.
  for (const [ring, sign, bulge] of [[grid[0], -1, shape.bulge[0]], [grid[grid.length - 1], 1, shape.bulge[1]]] as const) {
    const half = ring.slice(0, (cols + 1) / 2);
    const steps = [1, 0.94, 0.85, 0.7, 0.5, 0.25, 0, -0.25, -0.5, -0.7, -0.85, -0.94, -1];
    const cap = steps.map((t) => half.map((p) => new THREE.Vector3(p.x * t, p.y, p.z + sign * bulge * (1 - t * t))));
    if (sign > 0) cap.reverse();
    emit(cap, out, () => (sign > 0 ? 'front' : 'rear'));
  }
  return out.build();
}

/** Aletas ensanchadas: un perfil que recorre el paso de rueda y se funde con la chapa. */
export function flareGeometry(l: Loft, wheelY: number): THREE.BufferGeometry {
  const { arch, wheelbase } = l.shape;
  const out = new Builder();
  if (arch.out <= 0) return out.build();
  // [avance radial 0–1, vuelo 0–1]
  const profile: [number, number][] = [[-0.02, -1.6], [-0.02, 0.9], [0.03, 1], [arch.square, 1], [arch.square + 0.1, 0.92], [0.92, 0.1], [1, -0.12]];
  const STEPS = 30;
  for (const zw of [wheelbase / 2, -wheelbase / 2]) {
    for (const side of [1, -1]) {
      const grid: THREE.Vector3[][] = [];
      for (let i = 0; i <= STEPS; i++) {
        const a = -0.12 + ((Math.PI + 0.24) * i) / STEPS;
        // Más ancha en lo alto y afinada hacia los faldones.
        const k = 0.45 + 0.55 * Math.max(0, Math.sin(a)) ** 0.7;
        grid.push(profile.map(([r, o]) => {
          const rad = arch.r + r * arch.width * (0.7 + 0.3 * k);
          const z = zw + Math.cos(a) * rad;
          const y = Math.max(l.bottom(z), wheelY + Math.sin(a) * rad);
          const cut = Math.min(y, l.belt(z));
          return new THREE.Vector3(side * (l.skin(z, cut) + arch.out * o * (o > 0 ? k : 1)), y, z);
        }));
      }
      if (side < 0) grid.reverse();
      emit(grid, out, () => (side > 0 ? 'left' : 'right'));
    }
  }
  return out.build();
}
