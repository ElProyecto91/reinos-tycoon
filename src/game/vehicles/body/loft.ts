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
  /** Radio del hueco de rueda y vuelo de la aleta. `box`: 2 = contorno redondo; más, aleta cuadrada. */
  arch: { r: number; out: number; width: number; square: number; box?: number };
  /** Líneas del costado, de abajo arriba: su altura y cuánto sobresale o se hunde la chapa en ellas (m). */
  press?: Rib[];
  /** Nervios del capó y del techo, de fuera adentro: distancia al eje y relieve (m). */
  crown?: Rib[];
  /** Escalones del frontal y de la zaga según la altura: paragolpes, labio del maletero (m hacia fuera). */
  nose?: Curve;
  tail?: Curve;
}

export interface Rib { at: Curve; out: Curve }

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
  /** Hasta dónde llega el frontal o la zaga (z) en un punto del alzado. */
  face(x: number, y: number, end?: 'front' | 'rear'): number;
  /** Alturas de las líneas del costado y distancias al eje de los nervios, en una sección. */
  ribs(z: number): number[];
  crown(z: number): { x: number; up: number }[];
  /** Empuje de los escalones de los testeros. */
  step(z: number, y: number): number;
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
  const press = (shape.press ?? []).map((r) => ({ at: curve(r.at), out: curve(r.out) }));
  const crowns = (shape.crown ?? []).map((r) => ({ at: curve(r.at), out: curve(r.out) }));
  const nose = shape.nose && curve(shape.nose);
  const tail = shape.tail && curve(shape.tail);
  const z0 = shape.top[0][0];
  const z1 = shape.top[shape.top.length - 1][0];
  const ribs = (z: number) => {
    let last = bottom(z);
    const roof = belt(z);
    return press.map((r, i) => (last = Math.max(last + 0.006, Math.min(roof - 0.006 * (press.length - i), r.at(z)))));
  };
  /** Relieve del costado: lineal entre una línea y la siguiente, así que cada una deja arista. */
  const pressed = (z: number, y: number) => {
    if (!press.length) return 0;
    const ys = [bottom(z), ...ribs(z), belt(z)];
    if (y <= ys[0] || y >= ys[ys.length - 1]) return 0;
    let i = 0;
    while (y > ys[i + 1]) i++;
    const o = (k: number) => (k === 0 || k === ys.length - 1 ? 0 : press[k - 1].out(z));
    return o(i) + ((o(i + 1) - o(i)) * (y - ys[i])) / (ys[i + 1] - ys[i]);
  };
  const railX = (z: number) => Math.min(rail(z), half(z) * side(1) - 0.004);
  const railY = (z: number) => Math.max(belt(z) + 0.002, top(z) - drop(z));
  const skin = (z: number, y: number) => half(z) * side((y - bottom(z)) / Math.max(0.05, belt(z) - bottom(z))) + pressed(z, y);
  const step = (z: number, y: number) => {
    const c = z > 0 ? nose : tail;
    if (!c) return 0;
    const k = THREE.MathUtils.smoothstep(z > 0 ? z - z1 : z0 - z, -0.5, -0.12);
    return k && c(y) * k;
  };
  const inside = (z: number, x: number, y: number) => {
    const w = belt(z);
    if (y <= w) return x <= skin(z, y);
    const rx = railX(z);
    const ry = railY(z);
    if (x <= rx) return y <= ry + (top(z) - ry) * (1 - (x / rx) ** 2.6);
    const bx = skin(z, w);
    return x <= bx && y <= w + ((ry - w) * (bx - x)) / Math.max(1e-4, bx - rx);
  };
  return {
    shape, z0, z1, top, belt, bottom, half, rail: railX, railY, skin, ribs, step,
    crown: (z) => crowns.map((r) => ({ x: Math.min(railX(z) * 0.93, r.at(z)), up: r.out(z) })),
    face: (x, y, end = 'front') => {
      const ax = Math.abs(x);
      const s = end === 'front' ? 1 : -1;
      const tip = s > 0 ? z1 : z0;
      let z = tip;
      if (inside(tip, ax, y)) z += s * shape.bulge[s > 0 ? 1 : 0] * (1 - (ax / skin(tip, y)) ** 2);
      else {
        let [a, b] = [tip - s * 0.9, tip];
        for (let i = 0; i < 14; i++) {
          const m = (a + b) / 2;
          if (inside(m, ax, y)) a = m;
          else b = m;
        }
        z = a;
      }
      return z + s * step(s > 0 ? Math.min(z, z1) : Math.max(z, z0), y);
    },
  };
}

const SIDE_STEPS = [0, 0.06, 0.14, 0.24, 0.36, 0.48, 0.6, 0.7, 0.8, 0.88, 0.95, 1];
const GLASS_STEPS = [0.12, 0.35, 0.65, 0.9];
const ROOF_STEPS = [0, 0.07, 0.16, 0.3, 0.5, 0.75, 1];

/** Reparte columnas entre líneas: juntas cerca de cada una, para que la arista quede viva, y sueltas en medio. */
function between(stops: number[], most: number, edge = true): number[][] {
  return stops.slice(1).map((b, i) => {
    const len = b - stops[i];
    const e = Math.min(0.2, 0.009 / len);
    const n = Math.max(0, Math.round(len / most) - 1);
    const mid = Array.from({ length: n }, (_, k) => (k + 1) / (n + 1));
    return edge ? [e, ...mid, 1 - e] : mid;
  });
}

/** Cómo se reparte la sección de este coche: igual en todas, para que las columnas sigan las líneas. */
interface Plan { side: number[][] | null; roof: number[][] | null }

function plan(l: Loft, fine: boolean): Plan {
  const { press, crown } = l.shape;
  return {
    side: press?.length ? between([l.bottom(0), ...l.ribs(0), l.belt(0)], fine ? 0.085 : 0.09, fine) : null,
    // Del canto al eje; cada nervio es una columna.
    roof: crown?.length ? between([0, ...l.crown(1.3).map((c) => l.rail(1.3) - c.x), l.rail(1.3)], fine ? 0.17 : 0.13, fine) : null,
  };
}

const spread = (stops: number[], parts: number[][]) => parts.flatMap((p, i) => [stops[i], ...p.map((t) => stops[i] + (stops[i + 1] - stops[i]) * t)]).concat(stops[stops.length - 1]);

/** Media sección, de los bajos al eje superior. */
function section(l: Loft, z: number, p: Plan): [number, number][] {
  const b = l.bottom(z);
  const w = l.belt(z);
  const ys = p.side ? spread([b, ...l.ribs(z), w], p.side) : SIDE_STEPS.map((t) => b + (w - b) * t);
  const out: [number, number][] = ys.map((y) => [l.skin(z, y), y]);
  const [bx] = out[out.length - 1];
  const rx = l.rail(z);
  const ry = l.railY(z);
  for (const t of GLASS_STEPS) out.push([bx + (rx - bx) * t + Math.sin(t * Math.PI) * 0.012, w + (ry - w) * t]);
  const ty = l.top(z);
  // Canto redondeado y techo ligeramente combado.
  const ribs = p.roof ? l.crown(z) : [];
  const xs = p.roof ? spread([rx, ...ribs.map((c) => c.x), 0], p.roof) : ROOF_STEPS.map((t) => rx * (1 - t));
  const ups = [{ x: rx, up: 0 }, ...ribs, { x: 0, up: ribs[ribs.length - 1]?.up ?? 0 }];
  for (const x of xs) {
    let i = 0;
    while (i + 2 < ups.length && x < ups[i + 1].x) i++;
    const lift = ups[i].up + ((ups[i + 1].up - ups[i].up) * (ups[i].x - x)) / Math.max(1e-4, ups[i].x - ups[i + 1].x);
    out.push([x, ry + (ty - ry) * (1 - (x / rx) ** 2.6) + lift]);
  }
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

/** Carrocería completa (media vuelta a cada lado, más los testeros). Sin `fine`, la mitad de caras: fantasmas, acompañantes y calidad baja. */
export function shellGeometry(l: Loft, fine = true): THREE.BufferGeometry {
  const { z0, z1, shape } = l;
  const set = new Set<number>();
  const N = fine ? 72 : 44;
  for (let i = 0; i <= N; i++) set.add(z0 + ((z1 - z0) * i) / N);
  // Más secciones donde la forma cambia deprisa.
  for (const c of [shape.top, shape.half, shape.rail]) for (const [z] of c) if (z > z0 && z < z1) set.add(z);
  for (const e of [0.006, 0.015, 0.03, 0.05, 0.08]) {
    set.add(z0 + e);
    set.add(z1 - e);
  }
  // Y donde el perfil pasa por un escalón del testero, para que el canto del paragolpes sea un canto.
  if (fine) for (const [c, from, to] of [[shape.nose, z1, z1 - 0.5], [shape.tail, z0, z0 + 0.5]] as const) {
    for (const [y] of c ?? []) {
      if (y <= l.top(from) || y >= l.top(to)) continue;
      let [a, b] = [from, to];
      for (let i = 0; i < 16; i++) {
        const m = (a + b) / 2;
        if (l.top(m) < y) a = m;
        else b = m;
      }
      set.add(a);
    }
  }
  const raw = [...set].sort((a, b) => a - b);
  // Una zaga casi vertical gana mucha altura en milímetros: también cuenta lo que sube.
  const [near, tall] = fine ? [0.0015, 0.008] : [0.016, 0.06];
  const zs: number[] = [];
  raw.forEach((z, i) => {
    const last = zs[zs.length - 1];
    if (i === 0 || i === raw.length - 1 || z - last > near || Math.abs(l.top(z) - l.top(last)) > tall) zs.push(z);
  });
  const how = plan(l, fine);

  // Filas a lo largo, columnas de la izquierda (+x) por arriba a la derecha.
  const grid = zs.map((z) => {
    const half = section(l, z, how);
    const ring = [...half, ...half.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
    return ring.map(([x, y]) => new THREE.Vector3(x, y, z));
  });
  const out = new Builder();
  const M = (how.side ? how.side.reduce((n, s) => n + s.length + 1, 1) : SIDE_STEPS.length) + GLASS_STEPS.length;
  const cols = grid[0].length;
  const push = (p: THREE.Vector3, z: number) => {
    const d = l.step(z, p.y);
    p.z += Math.sign(z) * d;
    // El paragolpes también abraza la esquina.
    p.x *= 1 + (d * 0.35) / 0.8;
  };
  const caps = [grid[0], grid[grid.length - 1]].map((r) => r.map((p) => p.clone()));
  grid.forEach((r, i) => r.forEach((p) => push(p, zs[i])));
  emit(grid.slice().reverse(), out, (n, _i, j, c) => {
    const k = Math.min(j, cols - 2 - j);
    // La repisa del paragolpes lleva la pintura del testero, no la del capó.
    const ahead = k >= M - GLASS_STEPS.length || Math.abs(n.x) < 0.85;
    if (ahead && c.z > z1 - 0.12 && c.y < l.top(z1 - 0.12) - 0.03) return 'front';
    if (ahead && c.z < z0 + 0.12 && c.y < l.top(z0 + 0.12) - 0.03) return 'rear';
    // Las esquinas pertenecen al alzado, para que faros y pilotos sean de una pieza.
    if (n.z > 0.33 && c.z > z1 - 0.62 && n.y < 0.9) return 'front';
    if (n.z < -0.4 && c.z < z0 + 0.4 && n.y < 0.75) return 'rear';
    // En el costado, también las caras tumbadas de molduras y aristas llevan la pintura del costado.
    if (k < M - GLASS_STEPS.length && Math.abs(n.z) < 0.8) return c.x > 0 ? 'left' : 'right';
    if (k < M) return Math.abs(n.x) > 0.55 ? (n.x > 0 ? 'left' : 'right') : Math.abs(n.z) > n.y ? (n.z > 0 ? 'front' : 'rear') : 'top';
    return n.y > 0.52 ? 'top' : n.z > 0 ? 'front' : 'rear';
  });

  // Testeros: el contorno se pliega hacia el eje con un leve abombado.
  for (const [ring, sign, bulge] of [[caps[0], -1, shape.bulge[0]], [caps[1], 1, shape.bulge[1]]] as const) {
    const half = ring.slice(0, (cols + 1) / 2);
    const steps = [1, 0.94, 0.85, 0.7, 0.5, 0.25, 0, -0.25, -0.5, -0.7, -0.85, -0.94, -1];
    const cap = steps.map((t) => half.map((p) => new THREE.Vector3(p.x * t, p.y, p.z + sign * bulge * (1 - t * t))));
    for (const r of cap) for (const p of r) push(p, sign > 0 ? z1 : z0);
    if (sign > 0) cap.reverse();
    emit(cap, out, () => (sign > 0 ? 'front' : 'rear'));
  }
  return out.build();
}

/** Matrícula trasera: altura sobre el suelo y medio tamaño. Se pinta en los bajos del alzado, que ninguna chapa usa. */
export const PLATE = { y: (shape: BodyShape) => shape.bottom[0][1] + 0.3, w: 0.26, h: 0.055, at: 0.07 };

/** La placa apoya sus dos cantos en la zaga, por delante de lo que sobresalga entre ellos. */
function plate(l: Loft, out: Builder) {
  const y = PLATE.y(l.shape);
  const z = (v: number) => Math.min(...[0, 0.14, PLATE.w].map((x) => l.face(x, v, 'rear')));
  const [low, high] = [z(y - PLATE.h), z(y + PLATE.h)];
  const over = Math.min(0, ...[-0.5, -0.35, -0.2, 0, 0.2, 0.35, 0.5].map((t) => z(y + t * 2 * PLATE.h * 0.9) - (low + high) / 2 - (high - low) * t * 0.9));
  const p = (x: number, t: number) => new THREE.Vector3(x, y + t * PLATE.h, (low + high) / 2 + ((high - low) * t) / 2 + over - 0.008);
  const n = new THREE.Vector3(0, high - low, -2 * PLATE.h).normalize();
  const from = out.pos.length / 3;
  const [a, b, c, d] = [p(PLATE.w, -1), p(-PLATE.w, -1), p(-PLATE.w, 1), p(PLATE.w, 1)];
  out.tri(a, b, c, n, n, n, 'rear');
  out.tri(a, c, d, n, n, n, 'rear');
  [a, b, c, a, c, d].forEach((v, i) => {
    const [u, w] = atlasUV('rear', v.x, v.y < y ? PLATE.at - PLATE.h : PLATE.at + PLATE.h, 0);
    out.uv[(from + i) * 2] = u;
    out.uv[(from + i) * 2 + 1] = w;
  });
}

/** Aletas ensanchadas: un perfil que recorre el paso de rueda y se funde con la chapa. */
export function flareGeometry(l: Loft, wheelY: number): THREE.BufferGeometry {
  const { arch, wheelbase } = l.shape;
  const out = new Builder();
  plate(l, out);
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
        // Aleta cuadrada: el hueco sigue redondo y el contorno se estira hacia las esquinas.
        const box = arch.box ?? 2;
        const corner = (Math.abs(Math.cos(a)) ** box + Math.abs(Math.sin(a)) ** box) ** (-1 / box) - 1;
        grid.push(profile.map(([r, o]) => {
          const rad = arch.r + r * arch.width * (0.7 + 0.3 * k) + Math.max(0, r) * arch.r * corner;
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
