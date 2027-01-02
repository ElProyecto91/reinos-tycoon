import * as THREE from 'three';

/** Separa de una chapa lo que cae dentro de un contorno convexo, cortando los triángulos por donde pase. `skip`: caras que no entran. */
export function cutOut(skin: THREE.BufferGeometry, poly: readonly (readonly [number, number])[], flatten: (x: number, y: number, z: number) => readonly [number, number], skip: (tri: number[][], at: number) => boolean): { inside: THREE.BufferGeometry; rest: THREE.BufferGeometry } {
  const flat = skin.index ? skin.toNonIndexed() : skin;
  const names = Object.keys(flat.attributes);
  const sizes = names.map((n) => flat.getAttribute(n).itemSize);
  const n = flat.getAttribute('position').count;
  const read = (i: number) => names.flatMap((name, k) => Array.from({ length: sizes[k] }, (_, c) => flat.getAttribute(name).getComponent(i, c)));
  const at = names.slice(0, names.indexOf('position')).reduce((s, _, k) => s + sizes[k], 0);
  const [inside, outside]: number[][][] = [[], []];
  const area = poly.reduce((s, [a, b], i) => { const [a2, b2] = poly[(i + 1) % poly.length]; return s + a * b2 - a2 * b; }, 0);
  const emit = (out: number[][], p: number[][]) => { for (let i = 1; i + 1 < p.length; i++) out.push(p[0], p[i], p[i + 1]); };
  for (let i = 0; i < n; i += 3) {
    let piece = [read(i), read(i + 1), read(i + 2)];
    if (skip(piece, at)) { emit(outside, piece); continue; }
    for (let e = 0; e < poly.length && piece.length > 2; e++) {
      const [a0, b0] = poly[e];
      const [a1, b1] = poly[(e + 1) % poly.length];
      const side = piece.map((v) => {
        const [a, b] = flatten(v[at], v[at + 1], v[at + 2]);
        return ((a1 - a0) * (b - b0) - (b1 - b0) * (a - a0)) * Math.sign(area);
      });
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
  return { inside: build(inside), rest: build(outside) };
}
