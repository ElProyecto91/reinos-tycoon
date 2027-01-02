import type { CarSpec } from '.';

/** Mejoras de liga. Cada una tiene tres niveles y cambia un dato real de la física. */
export type Upgrade = 'motor' | 'turbo' | 'admision' | 'transmision' | 'suspension' | 'frenos' | 'direccion' | 'neumaticos' | 'aerodinamica';
export type Levels = Partial<Record<Upgrade, number>>;
export const MAX_LEVEL = 3;

interface Item {
  id: Upgrade;
  name: string;
  /** Qué se nota al volante. */
  text: string;
  fits(c: CarSpec): boolean;
  apply(c: CarSpec, level: number): CarSpec;
}

const all = () => true;
const tune = (c: CarSpec, patch: CarSpec['tune']): CarSpec => ({ ...c, tune: { ...c.tune, ...patch } });

export const UPGRADES: Item[] = [
  { id: 'motor', name: 'Motor', text: 'Más potencia en toda la gama.', fits: all, apply: (c, n) => ({ ...c, power: c.power * (1 + 0.014 * n) }) },
  { id: 'turbo', name: 'Turbo', text: 'El turbo carga antes al volver a acelerar.', fits: (c) => c.turbo, apply: (c, n) => tune({ ...c, power: c.power * (1 + 0.005 * n) }, { boost: 1 + 0.25 * n }) },
  { id: 'admision', name: 'Admisión', text: 'Motor atmosférico más lleno a medio régimen.', fits: (c) => !c.turbo, apply: (c, n) => ({ ...c, power: c.power * (1 + 0.009 * n) }) },
  { id: 'transmision', name: 'Transmisión', text: 'Cambios de marcha más rápidos.', fits: all, apply: (c, n) => tune(c, { shift: 1 - 0.2 * n }) },
  { id: 'suspension', name: 'Suspensión', text: 'Centro de gravedad más bajo y mejor apoyo.', fits: all, apply: (c, n) => ({ ...c, cogHeight: c.cogHeight - 0.006 * n, damper: c.damper * (1 + 0.05 * n), grip: c.grip * (1 + 0.002 * n) }) },
  { id: 'frenos', name: 'Frenos', text: 'Más mordiente y menos bloqueos: frenadas más cortas.', fits: all, apply: (c, n) => tune({ ...c, brakeG: c.brakeG * (1 + 0.012 * n) }, { bite: n / 3 }) },
  { id: 'direccion', name: 'Dirección', text: 'El volante responde antes.', fits: all, apply: (c, n) => tune(c, { steer: 1 + 0.12 * n }) },
  { id: 'neumaticos', name: 'Neumáticos', text: 'Más agarre en curva y en frenada.', fits: all, apply: (c, n) => ({ ...c, grip: c.grip * (1 + 0.005 * n) }) },
  { id: 'aerodinamica', name: 'Aerodinámica', text: 'Apoyo que crece con la velocidad.', fits: all, apply: (c, n) => tune(c, { downforce: 0.012 * n }) },
];
export const getUpgrade = (id: Upgrade) => UPGRADES.find((u) => u.id === id)!;

/** Coche con sus mejoras puestas. Lo que no le vale o no existe se ignora. */
export function upgraded(car: CarSpec, levels: Levels | null | undefined): CarSpec {
  return UPGRADES.reduce((c, u) => {
    const n = Math.min(MAX_LEVEL, Math.max(0, Math.round(Number(levels?.[u.id]) || 0)));
    return n && u.fits(car) ? u.apply(c, n) : c;
  }, car);
}
