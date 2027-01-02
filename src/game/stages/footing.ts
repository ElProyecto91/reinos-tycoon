import type { Terrain } from './terrain';

/** Planta de un edificio, con su lado `w` girado `rot`. */
export interface Plan {
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
}

/** Cuerpo de casa que se dibuja: cada fachada arranca en la cota de su propia acera. */
export interface Volume extends Plan {
  /** Hasta dónde baja el cimiento. */
  bottom: number;
  roof: number;
  /** Cota donde empiezan puertas y ventanas en cada fachada, en el orden de `CORNERS`. */
  base: [number, number, number, number];
}

/** Esquinas en medias medidas; la fachada `i` va de la esquina `i` a la siguiente. */
export const CORNERS = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
/** La planta más baja que se da por buena, y el pretil de la azotea. */
export const STOREY = 2.7;
const PARAPET = 0.45;

export const spot = (p: Plan, a: number, b: number): [number, number] => {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  return [p.x + (a * c * p.w + b * s * p.d) / 2, p.z + (-a * s * p.w + b * c * p.d) / 2];
};

/** Cota más alta y más baja del suelo dibujado a lo largo de una fachada. */
function kerb(p: Plan, side: number, terrain: Terrain): [number, number] {
  const [a0, b0] = CORNERS[side];
  const [a1, b1] = CORNERS[(side + 1) % 4];
  const n = Math.max(2, Math.ceil((side % 2 ? p.d : p.w) / 1));
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i <= n; i++) {
    const g = terrain.drawn(...spot(p, a0 + ((a1 - a0) * i) / n, b0 + ((b1 - b0) * i) / n));
    low = Math.min(low, g);
    high = Math.max(high, g);
  }
  return [low, high];
}

/**
 * Asienta un edificio en la ladera como se hace en las islas: la fachada de arriba entra a pie de calle,
 * la de abajo enseña una planta más, y los edificios largos bajan escalonados. El terreno no se toca.
 */
export function standOn(plan: Plan, height: number, terrain: Terrain): Volume[] {
  const edge = (a: number, b: number) => terrain.drawn(...spot(plan, a, b));
  const slopeW = Math.abs(edge(1, 0) - edge(-1, 0));
  const slopeD = Math.abs(edge(0, 1) - edge(0, -1));
  const long = slopeW >= slopeD;
  const [drop, size] = long ? [slopeW, plan.w] : [slopeD, plan.d];
  const n = drop > 3 ? Math.max(1, Math.min(Math.floor(size / 6), Math.ceil(drop / 2.5))) : 1;
  const list = Array.from({ length: n }, (_, i): Volume => {
    const k = (2 * i + 1) / n - 1;
    const [x, z] = spot(plan, long ? k : 0, long ? 0 : k);
    const p: Plan = { x, z, w: long ? plan.w / n : plan.w, d: long ? plan.d : plan.d / n, rot: plan.rot };
    const kerbs = [0, 1, 2, 3].map((side) => kerb(p, side, terrain));
    const low = Math.min(...kerbs.map((e) => e[0]));
    const high = Math.max(terrain.drawn(x, z), ...kerbs.map((e) => e[1]));
    return { ...p, bottom: low - 4, roof: Math.max(low + height, high + STOREY + 0.1), base: kerbs.map((e) => e[1] + 0.06) as Volume['base'] };
  });
  // Donde dos cuerpos se tocan, el alto asoma por encima de la azotea del bajo.
  for (let i = 0; i + 1 < n; i++) {
    const [here, there] = long ? [1, 3] : [0, 2];
    const [a, b] = [list[i], list[i + 1]];
    a.base[here] = Math.max(a.base[here], b.roof + PARAPET);
    b.base[there] = Math.max(b.base[there], a.roof + PARAPET);
  }
  return list;
}
