/**
 * Superficie de choque de las rocas, sacada de los mismos modelos que se dibujan.
 * Uso: node scripts/rocas.mjs   (después de tools/blender/riscos.py)
 *
 * Riscos: cara frontal muestreada en una rejilla; los cantos llegan hasta `back`, dentro del talud.
 * Peñascos: envolvente convexa. `muestra` son los puntos con que se decide cuánto sobresale del talud.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';

const shapes = JSON.parse(readFileSync(new URL('../public/materiales/riscos.json', import.meta.url)));
const r2 = (v) => Math.round(v * 100) / 100;

/** Lo más adelantado de la roca en (x, y), o nada si ahí no hay. */
export function front({ p, i }, x, y) {
  let best = null;
  for (let t = 0; t < i.length; t += 3) {
    const [a, b, c] = [i[t] * 3, i[t + 1] * 3, i[t + 2] * 3];
    const d = (p[b + 1] - p[c + 1]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 1] - p[c + 1]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((p[b + 1] - p[c + 1]) * (x - p[c]) + (p[c] - p[b]) * (y - p[c + 1])) / d;
    const v = ((p[c + 1] - p[a + 1]) * (x - p[c]) + (p[a] - p[c]) * (y - p[c + 1])) / d;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const z = u * p[a + 2] + v * p[b + 2] + (1 - u - v) * p[c + 2];
    if (best === null || z > best) best = z;
  }
  return best;
}

const span = (p, axis) => {
  let [lo, hi] = [Infinity, -Infinity];
  for (let k = axis; k < p.length; k += 3) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); }
  return [lo, hi];
};

const out = { riscos: {}, penas: {} };
for (const [name, [fine, coarse]] of Object.entries(shapes)) {
  if (name.startsWith('pena')) {
    const hull = new ConvexHull().setFromPoints(Array.from({ length: coarse.p.length / 3 }, (_, k) => new Vector3(...coarse.p.slice(k * 3, k * 3 + 3))));
    const seen = new Map();
    for (const f of hull.faces) {
      let e = f.edge;
      do { const q = e.head().point; seen.set(`${q.x},${q.y},${q.z}`, [q.x, q.y, q.z].map(r2)); e = e.next; } while (e !== f.edge);
    }
    out.penas[name] = [...seen.values()].flat();
    continue;
  }
  const [x0, x1] = span(fine.p, 0);
  const [y0, y1] = span(fine.p, 1);
  const cols = Math.round((x1 - x0 - 0.1) / 0.52) + 1;
  const xs = Array.from({ length: cols }, (_, k) => r2(x0 + 0.05 + (k * (x1 - x0 - 0.1)) / (cols - 1)));
  // Más filas donde llega un coche; por encima de donde alcanza no hace falta choque.
  const ys = [Math.max(y0 + 0.05, -0.3), 0.2, 0.7, 1.15, 1.6, 2.1, 2.8, 3.7, 4.8].filter((y) => y < y1 - 0.25).map(r2);
  const z = ys.flatMap((y) => xs.map((x) => front(fine, x, y)));
  const back = r2(Math.min(...z.filter((v) => v !== null)) - 0.6);
  const muestra = [];
  for (let k = 0; k < coarse.p.length; k += 57) muestra.push(...coarse.p.slice(k, k + 3).map(r2));
  out.riscos[name] = { xs, ys, z: z.map((v) => (v === null ? null : r2(v))), back, muestra };
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const text = JSON.stringify(out);
  writeFileSync(new URL('../src/data/rocas.json', import.meta.url), `${text}\n`);
  for (const [n, c] of Object.entries(out.riscos)) console.log(n, c.xs.length, 'x', c.ys.length, 'fondo', c.back, 'huecos', c.z.filter((v) => v === null).length, 'z', Math.min(...c.z.filter((v) => v !== null)), Math.max(...c.z));
  for (const [n, c] of Object.entries(out.penas)) console.log(n, c.length / 3, 'vértices');
  console.log(text.length, 'bytes');
}
