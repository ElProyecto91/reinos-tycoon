import * as THREE from 'three';
import { cutOut } from './cut';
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

/** Separa de la chapa la puerta de quien conduce. */
export function cutDoor(skin: THREE.BufferGeometry, def: BodyDef, l: Loft): { door: THREE.BufferGeometry; rest: THREE.BufferGeometry; hinge: THREE.Vector3 } {
  const poly = outline(def, l);
  // Solo el costado izquierdo (x positiva).
  const { inside, rest } = cutOut(skin, poly, (_x, y, z) => [z, y], (tri, at) => tri.some((v) => v[at] < 0.3));
  const z = Math.max(...poly.map((p) => p[0]));
  return { door: inside, rest, hinge: new THREE.Vector3(l.skin(z, 0.5) - 0.02, 0, z) };
}

/** Contorno del capó, visto desde arriba en (x, z): de la base del parabrisas al borde del frontal. `front`: hasta dónde llega. */
export function bonnetOutline(def: BodyDef, l: Loft, front: number): [number, number][] {
  const back = def.screen[0] + 0.03;
  const mid = (back + front) / 2;
  const wide = (z: number) => l.rail(z) - 0.02;
  return [[wide(back), back], [wide(mid), mid], [wide(front) - 0.05, front], [-wide(front) + 0.05, front], [-wide(mid), mid], [-wide(back), back]];
}

/** Separa el capó, con su bisagra al pie del parabrisas. */
export function cutBonnet(skin: THREE.BufferGeometry, def: BodyDef, l: Loft, front: number) {
  const { inside, rest } = cutOut(skin, bonnetOutline(def, l, front), (x, _y, z) => [x, z], (tri, at) => {
    const mid = tri.reduce((s, v) => s + v[at + 1], 0) / 3;
    const z = tri.reduce((s, v) => s + v[at + 2], 0) / 3;
    return z < def.screen[0] - 0.2 || z > front + 0.3 || mid < l.top(Math.min(z, l.z1)) - 0.2;
  });
  const z = def.screen[0] + 0.03;
  return { bonnet: inside, rest, hinge: new THREE.Vector3(0, l.top(z), z) };
}
