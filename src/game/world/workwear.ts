import * as THREE from 'three';
import type { PersonModel } from './crowd';
import { box, ITEMS, paint, rod, type Spec } from './crowdItems';

/** Herramientas y gorra del equipo. En la mano: X hacia los dedos, Y sale de la palma y Z hacia el pulgar. */
const STEEL = '#c3c8cd';
const DARK = '#191a1d';
const turned = (g: THREE.BufferGeometry, axis: 'x' | 'y' | 'z') => (axis === 'x' ? g.rotateZ(Math.PI / 2) : axis === 'z' ? g.rotateX(Math.PI / 2) : g);

/** Pistola de impacto: el vaso llega a 25 cm de la muñeca. */
const gun: Spec = {
  parts: () => [
    paint(new THREE.CapsuleGeometry(0.02, 0.085, 4, 12).rotateX(Math.PI / 2), DARK, [0.078, 0.034, -0.005]),
    paint(box(0.062, 0.05, 0.05), '#1f2023', [0.078, 0.034, -0.078]), paint(box(0.064, 0.052, 0.012), '#f2b705', [0.078, 0.034, -0.05]),
    paint(turned(rod(0.032, 0.15, 18), 'x'), '#c81f18', [0.085, 0.034, 0.058]), paint(turned(rod(0.034, 0.012, 18), 'x'), '#f2b705', [0.15, 0.034, 0.058]),
    paint(turned(rod(0.024, 0.04, 16), 'x'), '#85898e', [0.178, 0.034, 0.058]), paint(turned(rod(0.0155, 0.06, 14), 'x'), STEEL, [0.226, 0.034, 0.058]),
    paint(box(0.014, 0.012, 0.03), '#c81f18', [0.108, 0.034, 0.02]),
  ],
  idle: ['derecha', [0, 0, 0], [0, 0, 0]], roughness: 0.38,
};

/** Carraca con alargadera: gira sobre una tuerca a 20 cm del puño. */
const ratchet: Spec = {
  parts: () => [
    paint(turned(rod(0.0125, 0.13, 12), 'z'), DARK, [0.085, 0.034, 0]), paint(turned(rod(0.0075, 0.15, 10), 'z'), STEEL, [0.085, 0.034, 0.12]),
    paint(rod(0.021, 0.022, 16), STEEL, [0.085, 0.034, 0.2]), paint(rod(0.006, 0.07, 10), STEEL, [0.085, 0.075, 0.2]), paint(rod(0.011, 0.03, 12), '#9aa0a6', [0.085, 0.12, 0.2]),
  ],
  idle: ['derecha', [0, 0, 0], [0, 0, 0]], roughness: 0.25,
};

/** Taco de lijar con su asa. */
const sander: Spec = {
  parts: () => [
    paint(box(0.17, 0.014, 0.085), '#f2b705', [0.1, 0.044, 0]), paint(box(0.168, 0.006, 0.083), '#5d3a26', [0.1, 0.054, 0]),
    paint(turned(new THREE.CapsuleGeometry(0.015, 0.09, 4, 10), 'x'), DARK, [0.095, 0.03, 0]),
  ],
  idle: ['derecha', [0, 0, 0], [0, 0, 0]], roughness: 0.6,
};

/** Amoladora, para la chapa que hay que enderezar. */
const grinder: Spec = {
  parts: () => [
    paint(turned(new THREE.CapsuleGeometry(0.027, 0.13, 5, 14), 'x'), '#f2b705', [0.075, 0.036, 0]), paint(turned(rod(0.0285, 0.05, 16), 'x'), DARK, [0.03, 0.036, 0]),
    paint(rod(0.03, 0.045, 18), '#8c9196', [0.17, 0.045, 0]), paint(rod(0.062, 0.006, 28), '#4a3a30', [0.172, 0.075, 0]), paint(rod(0.012, 0.012, 12), STEEL, [0.172, 0.079, 0]),
    paint(new THREE.CylinderGeometry(0.067, 0.067, 0.024, 20, 1, false, 0, Math.PI), DARK, [0.168, 0.064, 0], [0, 180, 0]),
    paint(turned(rod(0.012, 0.09, 12), 'z'), DARK, [0.17, 0.045, 0.07]),
  ],
  idle: ['derecha', [0, 0, 0], [0, 0, 0]], roughness: 0.45,
};

export const TOOLS = { amoladora: grinder, pistola: gun, carraca: ratchet, lija: sander, carpeta: ITEMS.carpeta } satisfies Record<string, Spec>;
export type Tool = keyof typeof TOOLS;

/** Gorra a la medida de la cabeza. En ese hueso, X va hacia la coronilla e Y hacia la cara. */
export function cap(person: PersonModel, crown: string, brim: string): Spec {
  const rest = person.body.reposo[5];
  const q = new THREE.Quaternion(rest[1], rest[2], rest[3], rest[0]).invert();
  const at = new THREE.Vector3(rest[4], rest[5], rest[6]);
  const p = person.levels[0].getAttribute('position');
  const v = new THREE.Vector3();
  const skull = new THREE.Box3();
  const { min, max } = person.body;
  // La caja de la cabeza por encima de las cejas.
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (let k = 0; k < 3; k++) v.setComponent(k, min[k] + v.getComponent(k) * (max[k] - min[k]));
    if (v.y > person.body.cima - 0.11 && Math.abs(v.x) < 0.14) skull.expandByPoint(v.sub(at).applyQuaternion(q));
  }
  const c = skull.getCenter(new THREE.Vector3());
  const h = skull.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const band = skull.min.x + 0.034;
  const tall = skull.max.x - band + 0.014;
  const [deep, wide] = [h.y + 0.007, h.z + 0.006];
  return {
    parts: () => {
      // Copa: media esfera algo cuadrada, con la costura central.
      const dome = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      const d = dome.getAttribute('position');
      for (let i = 0; i < d.count; i++) {
        const up = Math.pow(Math.max(0, d.getY(i)), 0.82);
        const r = Math.hypot(d.getX(i), d.getZ(i));
        const round = r > 1e-5 ? Math.pow(r, 0.8) / r : 1;
        // Por detrás baja hasta la nuca: el hueso de la cabeza va inclinado.
        const back = Math.max(0, -d.getZ(i) * round);
        d.setXYZ(i, band + up * tall - (1 - up) * back * 0.05, c.y + d.getZ(i) * round * (deep + 0.008 * back), c.z + d.getX(i) * round * wide);
      }
      dome.computeVertexNormals();
      // Visera: media luna que cae hacia los lados.
      const visor = new THREE.RingGeometry(0.35, 1, 24, 4, 0, Math.PI);
      const b = visor.getAttribute('position');
      for (let i = 0; i < b.count; i++) {
        const [x, y] = [b.getX(i), b.getY(i)];
        b.setXYZ(i, band + 0.014 - 0.02 * x * x + 0.004 * y, c.y + deep * 0.6 + y * (deep * 0.4 + 0.058), c.z + x * wide * 0.93);
      }
      visor.computeVertexNormals();
      const under = visor.clone().translate(-0.004, 0, 0);
      const flip = under.index!;
      for (let i = 0; i < flip.count; i += 3) { const t = flip.getX(i); flip.setX(i, flip.getX(i + 1)); flip.setX(i + 1, t); }
      under.computeVertexNormals();
      return [
        paint(dome, crown), paint(box(0.026, 0.004, 0.05), brim, [band + 0.042, c.y + deep * 0.945, c.z], [0, 0, 14]),
        paint(visor, (_x, y) => (y > c.y + deep + 0.047 ? brim : crown)), paint(under, '#141517'),
        paint(turned(rod(0.007, 0.006, 10), 'x'), brim, [band + tall, c.y, c.z]),
      ];
    },
    idle: ['cabeza', [0, 0, 0], [0, 0, 0]], roughness: 0.85,
  };
}
