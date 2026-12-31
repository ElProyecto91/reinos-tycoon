import * as THREE from 'three';
import type { Loft } from './loft';
import type { BodyDef } from './types';

/** Contorno de la puerta de quien conduce, en (z, y): el de su ventanilla más el marco, hasta el estribo. */
function outline(def: BodyDef, l: Loft): [number, number][] {
  const pane = def.windows(l)[0];
  const [rear, front] = pane;
  const [a, b] = [pane[2], pane[pane.length - 1]];
  const [zr, zf] = [rear[0] - 0.05, front[0] + 0.035];
  const sill = Math.max(l.bottom(zf), l.bottom(zr)) + 0.1;
  const top = (z: number) => l.railY(z) - 0.014;
  return [[zr + 0.06, sill], [zf - 0.02, sill], [zf, sill + 0.12], [zf, l.belt(zf) - 0.01], [a[0] + 0.035, top(a[0])], [b[0] - 0.04, top(b[0])], [zr, l.belt(zr)]];
}

/** Separa de la chapa el trozo que cae dentro de un contorno convexo, cortando los triángulos por donde pase. */
export function cutDoor(skin: THREE.BufferGeometry, def: BodyDef, l: Loft): { door: THREE.BufferGeometry; rest: THREE.BufferGeometry; hinge: THREE.Vector3 } {
  const poly = outline(def, l);
  const flat = skin.index ? skin.toNonIndexed() : skin;
  const names = Object.keys(flat.attributes);
  const sizes = names.map((n) => flat.getAttribute(n).itemSize);
  const n = flat.getAttribute('position').count;
  const read = (i: number) => names.flatMap((name, k) => Array.from({ length: sizes[k] }, (_, c) => flat.getAttribute(name).getComponent(i, c)));
  const at = names.slice(0, names.indexOf('position')).reduce((s, _, k) => s + sizes[k], 0);
  const [inside, outside]: number[][][] = [[], []];
  const area = poly.reduce((s, [z, y], i) => { const [z2, y2] = poly[(i + 1) % poly.length]; return s + z * y2 - z2 * y; }, 0);
  const emit = (out: number[][], p: number[][]) => { for (let i = 1; i + 1 < p.length; i++) out.push(p[0], p[i], p[i + 1]); };
  for (let i = 0; i < n; i += 3) {
    let piece = [read(i), read(i + 1), read(i + 2)];
    // Solo el costado izquierdo (x positiva).
    if (piece.some((v) => v[at] < 0.3)) { emit(outside, piece); continue; }
    for (let e = 0; e < poly.length && piece.length > 2; e++) {
      const [z0, y0] = poly[e];
      const [z1, y1] = poly[(e + 1) % poly.length];
      const side = piece.map((v) => ((z1 - z0) * (v[at + 1] - y0) - (y1 - y0) * (v[at + 2] - z0)) * Math.sign(area));
      const [keep, drop]: number[][][] = [[], []];
      piece.forEach((v, k) => {
        const j = (k + 1) % piece.length;
        (side[k] >= 0 ? keep : drop).push(v);
        if (side[k] >= 0 !== side[j] >= 0) {
          const t = side[k] / (side[k] - side[j]);
          const cut = v.map((x, c) => x + (piece[j][c] - x) * t);
          keep.push(cut);
          drop.push(cut);
        }
      });
      if (drop.length > 2) emit(outside, drop);
      piece = keep;
    }
    if (piece.length > 2) emit(inside, piece);
  }
  if (flat !== skin) flat.dispose();
  const build = (rows: number[][]) => {
    const g = new THREE.BufferGeometry();
    let from = 0;
    names.forEach((name, k) => {
      const a = new Float32Array(rows.length * sizes[k]);
      rows.forEach((v, r) => { for (let c = 0; c < sizes[k]; c++) a[r * sizes[k] + c] = v[from + c]; });
      g.setAttribute(name, new THREE.BufferAttribute(a, sizes[k]));
      from += sizes[k];
    });
    return g;
  };
  const z = Math.max(...poly.map((p) => p[0]));
  return { door: build(inside), rest: build(outside), hinge: new THREE.Vector3(l.skin(z, 0.5) - 0.02, 0, z) };
}
