import { SHOULDER, type Track } from './track';

export interface RibbonData {
  positions: Float32Array;
  indices: Uint32Array;
  uvs: Float32Array;
}

/** Cinta a lo largo del tramo entre dos desplazamientos laterales (positivo = derecha). */
export function ribbon(
  track: Track,
  from: (half: number) => number,
  to: (half: number) => number,
  liftFrom: number,
  liftTo: number = liftFrom,
  s0 = 0,
  s1 = Infinity,
  vScale = 12,
): RibbonData {
  const list = track.samples.filter((p) => p.s >= s0 && p.s <= s1);
  const positions = new Float32Array(list.length * 6);
  const uvs = new Float32Array(list.length * 4);
  const indices: number[] = [];
  list.forEach((p, i) => {
    const rx = -Math.cos(p.h);
    const rz = Math.sin(p.h);
    const half = p.width / 2;
    const a = from(half);
    const b = to(half);
    positions.set([p.x + rx * a, p.y + liftFrom, p.z + rz * a, p.x + rx * b, p.y + liftTo, p.z + rz * b], i * 6);
    uvs.set([0, p.s / vScale, 1, p.s / vScale], i * 4);
    if (i > 0) {
      const k = i * 2;
      indices.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  });
  return { positions, indices: new Uint32Array(indices), uvs };
}

/** Calzada y sus dos bordes: rampas que se meten bajo el terreno, para subir y bajar sin tropezar. */
export const driveRibbons = (t: Track) => [
  ribbon(t, (h) => -(h + SHOULDER), (h) => h + SHOULDER, 0),
  ribbon(t, (h) => -(h + SHOULDER + 2.4), (h) => -(h + SHOULDER), -0.6, 0),
  ribbon(t, (h) => h + SHOULDER, (h) => h + SHOULDER + 2.4, 0, -0.6),
];
