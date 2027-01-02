import * as THREE from 'three';
import type { PersonModel } from './crowd';
import { box, paint, rod, type Spec } from './crowdItems';

/** Lo que se lleva puesto. Se corta a la medida de cada cuerpo en reposo: lo rígido va con un hueso y las cintas, con la ropa que tocan. */
export type Worn = 'mochila' | 'cascos';

const CHEST = 3;
const HEAD = 5;
/** Tronco y clavículas: ni brazos, ni piernas, ni pelo. */
const TORSO = [1, 2, 3, 6, 16];

type Flat = [number, number];

/** Puntos de la malla, en metros, que mueven sobre todo esos huesos. */
export function pointsOf({ levels, body }: Pick<PersonModel, 'levels' | 'body'>, bones: readonly number[]): THREE.Vector3[] {
  const { position, joint } = levels[0].attributes;
  const list: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    if (!bones.includes(joint.getX(i) % 32)) continue;
    list.push(new THREE.Vector3(...[position.getX(i), position.getY(i), position.getZ(i)].map((v, k) => body.min[k] + v * (body.max[k] - body.min[k]))));
  }
  return list;
}

/** Va entero con un hueso. */
function stiff(g: THREE.BufferGeometry, bone: number) {
  const n = g.attributes.position.count;
  g.setAttribute('joint', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(bone), 4));
  g.setAttribute('pull', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(255).map((v, i) => (i % 4 ? 0 : v)), 4, true));
  return g;
}

/** Cada tramo de la cinta, entero, sigue al punto de la ropa que tiene más cerca. */
function sewn(g: THREE.BufferGeometry, path: THREE.Vector3[], { levels, body }: PersonModel) {
  const { position: p } = g.attributes;
  const { position, joint, pull } = levels[0].attributes;
  const cloth = Array.from({ length: position.count }, (_, i) => i).filter((i) => TORSO.includes(joint.getX(i) % 32));
  const at = [0, 1, 2].map((k) => cloth.map((i) => body.min[k] + position.getComponent(i, k) * (body.max[k] - body.min[k])));
  const bones = new Uint8Array(p.count * 4);
  const weights = new Uint8Array(p.count * 4);
  const nearest = path.map(({ x, y, z }) => {
    let [best, least] = [0, Infinity];
    for (let c = 0; c < cloth.length; c++) {
      const d = (at[0][c] - x) ** 2 + (at[1][c] - y) ** 2 + (at[2][c] - z) ** 2;
      if (d < least) [least, best] = [d, cloth[c]];
    }
    return best;
  });
  for (let v = 0; v < p.count; v++) {
    // La cinta lleva 24 vértices por tramo; los que cierran cada cara son ya del anillo siguiente.
    const best = nearest[Math.floor(v / 24) + ([2, 4, 5].includes(v % 6) ? 1 : 0)];
    for (let k = 0; k < 4; k++) {
      bones[v * 4 + k] = joint.getComponent(best, k) % 32;
      weights[v * 4 + k] = Math.round(pull.getComponent(best, k) * 255);
    }
  }
  g.setAttribute('joint', new THREE.BufferAttribute(bones, 4));
  g.setAttribute('pull', new THREE.BufferAttribute(weights, 4, true));
  return g;
}

/** Bulto de tela: caja de cantos muy redondos, más estrecha arriba y con arrugas. */
function sack(w: number, h: number, d: number, taper: number, wrinkle: number) {
  const g = new THREE.SphereGeometry(1, 36, 26);
  const p = g.attributes.position;
  const round = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const flat = Math.hypot(x, z) || 1;
    const belly = round(flat, 0.38);
    const [u, v, n] = [round(x / flat, 0.5) * belly, round(y, 0.55), round(z / flat, 0.62) * belly];
    const fold = 1 + wrinkle * (Math.sin(v * 11 + u * 3) * 0.5 + Math.sin(v * 23 - u * 7 + 1.3) * 0.3 + Math.sin(u * 13 + v * 5) * 0.35) * (n < 0 ? 1 : 0.2);
    const narrow = 1 - taper * Math.max(0, v) ** 1.5;
    p.setXYZ(i, (u * w * narrow * fold) / 2, (v * h) / 2, (n * d * narrow * fold) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** Contorno convexo, en sentido contrario a las agujas: por donde pasaría una cinta tensa. */
export function hull(points: Flat[]): Flat[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Flat[]) => {
    const out: Flat[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Recorre el contorno a pasos iguales de ángulo alrededor de un centro. */
function walk(outline: Flat[], [cx, cy]: Flat, from: number, to: number, steps: number): Flat[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    let far = 0;
    outline.forEach(([x1, y1], k) => {
      const [x2, y2] = outline[(k + 1) % outline.length];
      const [ex, ey] = [x2 - x1, y2 - y1];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-9) return;
      const t = ((x1 - cx) * ey - (y1 - cy) * ex) / det;
      const u = ((x1 - cx) * dy - (y1 - cy) * dx) / det;
      if (u >= -1e-6 && u <= 1 + 1e-6) far = Math.max(far, t);
    });
    return [cx + dx * far, cy + dy * far];
  });
}

/** Cinta con grosor a lo largo de un camino; `out` apunta hacia fuera del cuerpo en cada punto. */
function ribbon(path: THREE.Vector3[], out: THREE.Vector3[], width: (i: number) => number, thick: number, colour: string) {
  const ring = path.map((p, i) => {
    const along = path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(i - 1, 0)]).normalize();
    const side = along.clone().cross(out[i]).normalize().multiplyScalar(width(i) / 2);
    const up = side.clone().cross(along).normalize().multiplyScalar(thick);
    return [p.clone().sub(side), p.clone().add(side), p.clone().add(side).add(up), p.clone().sub(side).add(up)];
  });
  const at: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    for (const v of [a, b, c, a, c, d]) at.push(v.x, v.y, v.z);
  };
  for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < 4; k++) quad(ring[i][k], ring[i][(k + 1) % 4], ring[i + 1][(k + 1) % 4], ring[i + 1][k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return paint(g, colour);
}

const PACKS = [['#26344a', '#c8551e'], ['#3a3d41', '#d9b021'], ['#5a2430', '#c9c5ba'], ['#2f4a3a', '#c9a06a'], ['#1d1f22', '#2f74b8']];

function backpack(person: PersonModel, who: number): THREE.BufferGeometry[] {
  const torso = pointsOf(person, TORSO);
  const k = person.body.cima / 1.76;
  const arm = person.body.reposo[7].slice(4) as [number, number, number];
  const x = Math.abs(arm[0]) * 0.56;
  const shoulder = arm[1];
  const [cloth, trim] = PACKS[who % PACKS.length];
  const strap = '#1c1d20';
  // Espalda a la altura de los omóplatos, sin contar el cuello.
  const back = Math.min(...torso.filter((p) => Math.abs(p.x) < x * 1.5 && p.y < shoulder - 0.05 * k && p.y > shoulder - 0.4 * k).map((p) => p.z));
  const size: [number, number, number] = [0.29 * k, 0.43 * k, 0.15 * k];
  const mid = new THREE.Vector3(0, shoulder - 0.19 * k, back - size[2] / 2 - 0.004);
  const put = (dx: number, dy: number, dz: number): [number, number, number] => [dx * k, mid.y + dy * k, mid.z + dz * k];
  const seam = new THREE.Color(cloth).multiplyScalar(0.55).getStyle();
  const parts = [
    paint(sack(...size, 0.24, 0.035), (_, y, z) => (y > 0.115 * k ? trim : Math.abs(y - 0.105 * k) < 0.012 * k && z < 0 ? seam : cloth), [0, mid.y, mid.z]),
    paint(sack(0.235 * k, 0.2 * k, 0.085 * k, 0.1, 0.05), (_, y) => (Math.abs(y - 0.062 * k) < 0.01 * k ? seam : cloth), put(0, -0.09, -0.062)),
    paint(box(0.045 * k, 0.022 * k, 0.004), trim, put(0, -0.105, -0.106)),
    paint(rod(0.031 * k, 0.19 * k, 14, 0.026 * k), (_, y) => (y > 0.075 * k ? '#1c1d20' : '#8fa9b8'), put(0.142, -0.08, 0.005)),
    paint(new THREE.TorusGeometry(0.028 * k, 0.006 * k, 6, 10, Math.PI), strap, put(0, 0.2, 0.03)),
  ].map((g) => stiff(g, CHEST));
  // Por encima del hombro, en vertical, y luego por debajo del brazo hacia atrás.
  const low = shoulder - 0.24 * k;
  const slab = torso.filter((p) => Math.abs(Math.abs(p.x) - x) < 0.04 * k && p.y > low - 0.15 * k).map((p): Flat => [p.z, p.y]);
  const waist = torso.filter((p) => Math.abs(p.y - low) < 0.05 * k).map((p): Flat => [Math.abs(p.x), p.z]);
  waist.push(...waist.map(([a, b]): Flat => [-a, b]));
  const over = hull(slab);
  const round = hull(waist);
  const axis = (v: Flat[]) => (Math.min(...v.map((p) => p[1])) + Math.max(...v.map((p) => p[1]))) / 2;
  const depth = (Math.min(...slab.map((p) => p[0])) + Math.max(...slab.map((p) => p[0]))) / 2;
  const front = walk(over, [depth, low], Math.PI * 0.8, 0.04, 20);
  const turn = axis(round);
  const start = Math.atan2(front[front.length - 1][0] - turn, x);
  const under = walk(round, [0, turn], start, -1.05, 10).slice(1);
  for (const s of [-1, 1]) {
    const path = [...front.map(([z, y]) => new THREE.Vector3(s * x, y, z)), ...under.map(([a, z], i) => new THREE.Vector3(s * a, low - 0.09 * k * ((i + 1) / 10), z))];
    const out = [...front.map(([z, y]) => new THREE.Vector3(0, y - low, z - depth).normalize()), ...under.map(([a, z]) => new THREE.Vector3(s * a, 0, z - turn).normalize())];
    // El pecho y el costado se unen en curva, sin esquinas, y la cinta de abajo es más estrecha que la hombrera.
    const soft = (list: THREE.Vector3[]) => list.map((p, i) => (i && i + 1 < list.length ? p.clone().multiplyScalar(2).add(list[i - 1]).add(list[i + 1]).multiplyScalar(0.25) : p));
    let [line, away] = [path, out];
    for (let i = 0; i < 4; i++) [line, away] = [soft(line), soft(away).map((v) => v.normalize())];
    const lifted = line.map((p, i) => p.addScaledVector(away[i], i < front.length ? 0.012 : 0.01));
    const wide = (i: number) => k * THREE.MathUtils.lerp(0.052, 0.026, THREE.MathUtils.smoothstep(i, front.length - 5, front.length));
    parts.push(sewn(ribbon(lifted, away, wide, 0.008, strap), lifted, person));
  }
  return parts;
}

/** Auriculares con micrófono para hablar con el coche. */
function headset(person: PersonModel): THREE.BufferGeometry[] {
  const head = pointsOf(person, [HEAD]);
  const [, eyeY, eyeZ] = person.body.ojos[0];
  const ear: Flat = [eyeY - 0.022, eyeZ - 0.088];
  const slice = head.filter((p) => Math.abs(p.z - ear[1]) < 0.03 && p.y > ear[0] - 0.02).map((p): Flat => [Math.abs(p.x), p.y]);
  slice.push(...slice.map(([a, b]): Flat => [-a, b]));
  const arc = walk(hull(slice), [0, ear[0]], 0, Math.PI, 22);
  const out = arc.map(([a, y]) => new THREE.Vector3(a, y - ear[0], 0).normalize());
  const parts = [ribbon(arc.map(([a, y], i) => new THREE.Vector3(a, y, ear[1]).addScaledVector(out[i], -0.007 * out[i].y)), out, () => 0.028, 0.012, '#17181a')];
  const half = arc[0][0];
  for (const s of [-1, 1]) {
    parts.push(paint(rod(0.037, 0.022, 18, 0.04), '#101113', [s * (half + 0.006), ear[0], ear[1]], [0, 0, 90]));
    parts.push(paint(rod(0.034, 0.02, 18), '#c8551e', [s * (half + 0.024), ear[0], ear[1]], [0, 0, 90]));
  }
  // El brazo del micrófono rodea la mejilla hasta la comisura.
  const boom = new THREE.CatmullRomCurve3([[half + 0.012, ear[0] - 0.02, ear[1] + 0.02], [half + 0.002, ear[0] - 0.045, ear[1] + 0.06], [half * 0.62, ear[0] - 0.055, eyeZ + 0.026]].map((v) => new THREE.Vector3(...(v as THREE.Vector3Tuple))));
  parts.push(paint(new THREE.TubeGeometry(boom, 12, 0.0032, 6), '#17181a'));
  parts.push(paint(new THREE.SphereGeometry(0.011, 10, 8), '#0c0d0e', boom.getPoint(1).toArray()));
  return parts.map((g) => stiff(g, HEAD));
}

export const worn = (gear: Worn, person: PersonModel, who: number): Spec =>
  gear === 'mochila' ? { parts: () => backpack(person, who), idle: null, roughness: 0.95 } : { parts: () => headset(person), idle: null, roughness: 0.5 };
