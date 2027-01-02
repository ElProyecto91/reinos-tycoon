import * as THREE from 'three';
import type { Loft } from './loft';
import type { Mouth, Pt } from './sheet';

/** Hondura de la boca y de su rejilla por detrás de la chapa (m). */
const DEEP = 0.085;
const MESH = 0.022;

/** Tramo de una recta que queda dentro del contorno. */
function clip(pts: Pt[], ox: number, oy: number, dx: number, dy: number): [number, number] | null {
  let [a, b] = [Infinity, -Infinity];
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    const [ex, ey] = [x1 - x0, y1 - y0];
    const det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-9) continue;
    const u = ((ox - x0) * dy - (oy - y0) * dx) / det;
    if (u < 0 || u > 1) continue;
    const t = Math.abs(dx) > Math.abs(dy) ? (x0 + ex * u - ox) / dx : (y0 + ey * u - oy) / dy;
    a = Math.min(a, t);
    b = Math.max(b, t);
  }
  return b - a > 0.01 ? [a, b] : null;
}

/** Bocas del frontal con fondo: paredes, chapa negra detrás y la rejilla (panal, lamas o barras) en medio. */
export function mouthGeometry(l: Loft, mouths: Mouth[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  type V = [number, number, number];
  const quad = (a: V, b: V, c: V, d: V, n: V, k: number) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(...p);
      nor.push(...n);
      col.push(k, k, k * 1.06);
    }
  };
  /** Varilla de sección rectangular que sigue la curva del frontal. */
  const bar = (x0: number, y0: number, x1: number, y1: number, w: number, k: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(-(y1 - y0) / len) * w * 0.5, ((x1 - x0) / len) * w * 0.5];
    const n = Math.max(1, Math.ceil(len / 0.16));
    const at = (i: number): V => {
      const t = i / n;
      const [x, y] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
      return [x, y, l.face(x, y) - MESH];
    };
    for (let i = 0, a = at(0); i < n; i++) {
      const b = at(i + 1);
      const s = (p: V, side: number, back: number): V => [p[0] + ux * side, p[1] + uy * side, p[2] - back];
      quad(s(a, -1, 0), s(b, -1, 0), s(b, 1, 0), s(a, 1, 0), [0, 0, 1], k);
      const up = uy >= 0 ? 1 : -1;
      quad(s(a, up, 0), s(b, up, 0), s(b, up, 0.03), s(a, up, 0.03), [(ux / w) * 2 * up, (uy / w) * 2 * up, 0], k * 0.8);
      a = b;
    }
  };
  for (const { pts, kind, step } of mouths) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.12));
      for (let k = 0; k < n; k++) {
        const e = (t: number): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        const [a, b] = [e(k / n), e((k + 1) / n)];
        const [za, zb] = [l.face(...a), l.face(...b)];
        const m: V = [cx - (a[0] + b[0]) / 2, cy - (a[1] + b[1]) / 2, 0];
        const len = Math.hypot(m[0], m[1]) || 1;
        quad([...a, za - 0.003], [...b, zb - 0.003], [...b, zb - DEEP], [...a, za - DEEP], [m[0] / len, m[1] / len, 0], 0.05);
      }
    });
    const rows = Math.max(2, Math.ceil((y1 - y0) / 0.07));
    const strip = (y: number) => clip(pts, 0, y, 1, 0);
    for (let j = 0; j < rows; j++) {
      const ya = y0 + 0.002 + ((y1 - y0 - 0.004) * j) / rows;
      const yb = y0 + 0.002 + ((y1 - y0 - 0.004) * (j + 1)) / rows;
      const [a, b] = [strip(ya), strip(yb)];
      if (!a || !b) continue;
      for (let i = 0; i < 6; i++) {
        const g = (r: [number, number], y: number, k: number): V => {
          const x = r[0] + ((r[1] - r[0]) * k) / 6;
          return [x, y, l.face(x, y) - DEEP];
        };
        quad(g(a, ya, i), g(a, ya, i + 1), g(b, yb, i + 1), g(b, yb, i), [0, 0, 1], 0.012);
      }
    }
    const lay = (ox: number, oy: number, dx: number, dy: number, w: number, k: number) => {
      const r = clip(pts, ox, oy, dx, dy);
      if (r) bar(ox + dx * r[0], oy + dy * r[0], ox + dx * r[1], oy + dy * r[1], w, k);
    };
    if (kind === 'lamas') for (let y = y0 + step * 0.5; y < y1; y += step) lay(0, y, 1, 0, step * 0.34, 0.04);
    else if (kind === 'barras') for (let x = step * 0.5; x < x1; x += step) for (const s of [x, -x]) lay(s, cy, 0, 1, step * 0.34, 0.07);
    else {
      // Malla en rombos: dos familias de varillas cruzadas.
      const gap = step * 1.15;
      for (const s of [1, -1]) for (let x = x0 - (y1 - y0); x < x1 + (y1 - y0); x += gap) lay(x + gap / 2, cy, 0.64 * s, 0.77, step * 0.16, 0.028);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
