import * as THREE from 'three';

const RADIUS = 0.62;
/** Hundimiento máximo de la chapa (m). */
const MAX = 0.26;

/** Arruga de la chapa: suma de ondas cortas, distinta en cada golpe. */
const wrinkle = (x: number, y: number, z: number, k: number) =>
  0.66 + 0.22 * Math.sin(x * 9 + y * 13 + k) + 0.22 * Math.sin(x * 21 + k) * Math.sin(y * 24 + z * 8 + k * 1.7) * Math.sin(z * 19 + k * 2.3);

/**
 * Hunde la chapa alrededor de un punto. Mueve cada vértice según su posición, así que las caras
 * siguen unidas, y corrige las normales con la derivada del hundimiento para que brille como chapa doblada.
 * El atributo "scar" guarda cuánto se ha hundido cada punto: lo usa el material para arañar la pintura.
 */
export function dent(g: THREE.BufferGeometry, offset: THREE.Vector3, at: THREE.Vector3, dir: THREE.Vector3, depth: number, seed: number) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  let scar = g.getAttribute('scar') as THREE.BufferAttribute | undefined;
  if (!scar) g.setAttribute('scar', (scar = new THREE.BufferAttribute(new Float32Array(pos.count), 1)));
  const height = (x: number, y: number, z: number) => {
    const r2 = ((x - at.x) ** 2 + ((y - at.y) * 1.15) ** 2 + (z - at.z) ** 2) / (RADIUS * RADIUS);
    return r2 >= 1 ? 0 : depth * (1 - r2) ** 2 * wrinkle(x, y, z, seed);
  };
  const E = 0.004;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offset.x;
    const y = pos.getY(i) + offset.y;
    const z = pos.getZ(i) + offset.z;
    const h0 = height(x, y, z);
    if (h0 < 1e-4) continue;
    const old = scar.getX(i);
    const room = Math.max(0, 1 - old / MAX);
    const h = h0 * room;
    const gx = ((height(x + E, y, z) - h0) / E) * room;
    const gy = ((height(x, y + E, z) - h0) / E) * room;
    const gz = ((height(x, y, z + E) - h0) / E) * room;
    const nx = nor.getX(i);
    const ny = nor.getY(i);
    const nz = nor.getZ(i);
    const k = (nx * dir.x + ny * dir.y + nz * dir.z) / Math.max(0.35, 1 + gx * dir.x + gy * dir.y + gz * dir.z);
    const [ax, ay, az] = [nx - gx * k, ny - gy * k, nz - gz * k];
    const len = Math.hypot(ax, ay, az) || 1;
    nor.setXYZ(i, ax / len, ay / len, az / len);
    pos.setXYZ(i, pos.getX(i) + dir.x * h, pos.getY(i) + dir.y * h, pos.getZ(i) + dir.z * h);
    scar.setX(i, old + h);
  }
  pos.needsUpdate = nor.needsUpdate = scar.needsUpdate = true;
}
