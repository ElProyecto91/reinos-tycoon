import * as THREE from 'three';

/** Grupos visibles según la distancia a la cámara (con nivel de detalle opcional). */
export interface Sector {
  near: THREE.Object3D;
  /** Un objeto propio o su parte de una malla común. */
  far?: { visible: boolean };
  x: number;
  z: number;
  r: number;
  /** Distancia a la que entra `far`; si falta, la de la vegetación. */
  detail?: number;
  /** Decorado que el ajuste automático puede acortar (el suelo y la carretera, no). */
  scenery?: boolean;
  /** Factor sobre la distancia de dibujado. */
  reach: number;
}

export interface Placed {
  x: number;
  y: number;
  z: number;
  s: number;
}

export function bySector<T extends Placed>(list: T[], size: number): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const item of list) {
    const k = Math.floor(item.s / size);
    const bucket = out.get(k);
    if (bucket) bucket.push(item);
    else out.set(k, [item]);
  }
  return out;
}

export function centre(items: Placed[]): { x: number; z: number; r: number } {
  let x = 0;
  let z = 0;
  for (const p of items) {
    x += p.x;
    z += p.z;
  }
  x /= items.length;
  z /= items.length;
  let r = 0;
  for (const p of items) r = Math.max(r, Math.hypot(p.x - x, p.z - z));
  return { x, z, r };
}

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const vPos = new THREE.Vector3();
const vScale = new THREE.Vector3();
const tint = new THREE.Color();

export function instanced<T extends Placed>(
  items: T[],
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  opts: { scale?: (t: T) => [number, number, number]; rot?: (t: T) => [number, number]; tint?: (t: T) => number; cast?: boolean; receive?: boolean },
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  items.forEach((t, i) => {
    const [yaw, pitch] = opts.rot?.(t) ?? [0, 0];
    euler.set(pitch, yaw, 0);
    quat.setFromEuler(euler);
    const s = opts.scale?.(t) ?? [1, 1, 1];
    matrix.compose(vPos.set(t.x, t.y, t.z), quat, vScale.set(s[0], s[1], s[2]));
    mesh.setMatrixAt(i, matrix);
    if (opts.tint) mesh.setColorAt(i, tint.setScalar(opts.tint(t)));
  });
  mesh.castShadow = opts.cast ?? false;
  mesh.receiveShadow = opts.receive ?? false;
  mesh.computeBoundingSphere();
  return mesh;
}
