import { REAR_GRIP, type CarSpec } from '.';
import { Damage, type Wear } from '../../game/vehicles/damage';
import { clamp } from '../../utils/math';

export type Figure = 'potencia' | 'aceleracion' | 'punta' | 'frenada' | 'estabilidad' | 'agarre';
export const FIGURES: { id: Figure; name: string; unit: string; digits: number; /** Mejor cuanto más alto. */ up: boolean; from: number; to: number }[] = [
  { id: 'potencia', name: 'Potencia', unit: 'CV', digits: 0, up: true, from: 60, to: 300 },
  { id: 'aceleracion', name: 'De 0 a 100', unit: 's', digits: 2, up: false, from: 9, to: 3 },
  { id: 'punta', name: 'Velocidad punta', unit: 'km/h', digits: 0, up: true, from: 120, to: 215 },
  { id: 'frenada', name: 'Frenada desde 100', unit: 'm', digits: 1, up: false, from: 80, to: 26 },
  { id: 'estabilidad', name: 'Estabilidad', unit: 'g', digits: 2, up: true, from: 1.2, to: 1.9 },
  { id: 'agarre', name: 'Agarre lateral', unit: 'g', digits: 2, up: true, from: 0.75, to: 1.3 },
];

const G = 9.81;
/** Adherencia del asfalto seco en las físicas. */
const MU = 1.05;

/**
 * Cifras del coche calculadas con los mismos datos y la misma pérdida por daños que usan las físicas.
 * Son de cálculo, en llano y sobre seco: tests/upgrades.test.ts comprueba que siguen a la simulación.
 */
export function carFigures(c: CarSpec, wear: Wear): Record<Figure, number> {
  const d = new Damage(1, wear);
  const power = c.power * d.power;
  const front = c.weightFront;
  const mu = MU * c.grip * (front * d.grip(true) + (1 - front) * REAR_GRIP[c.drive] * d.grip(false));
  const top = c.gears[c.gears.length - 1];
  const driven = c.drive === 'awd' ? 1 : c.drive === 'fwd' ? front - 0.08 : 1 - front + 0.08;
  let v = 0;
  let t = 0;
  for (; v < 100 / 3.6 && t < 60; t += 0.01) {
    const push = Math.min((power * 0.82) / Math.max(v, 3), mu * driven * c.mass * G);
    v += ((push - 0.75 * d.drag * v * v) / c.mass - 0.13) * 0.01;
  }
  const shifts = c.gears.filter((g) => g < 100 / 3.6).length;
  const bias = c.brakeBiasFront;
  const brake = Math.min(mu * 1.08, 0.98 * c.brakeG * (bias * d.braking(true) + (1 - bias) * d.braking(false))) * (1 + 0.01 * (c.tune?.bite ?? 0));
  return {
    potencia: power / 735.5,
    aceleracion: t + shifts * (0.14 * (c.tune?.shift ?? 1) + d.shiftDelay),
    punta: Math.min(top, Math.cbrt((power * 0.82) / (0.75 * d.drag))) * 3.6,
    frenada: (100 / 3.6) ** 2 / (2 * brake * G),
    estabilidad: clamp(c.track / (2 * c.cogHeight), 0, 3) * (0.5 + 0.5 * ((d.damping(true) + d.damping(false)) / 2)),
    agarre: mu + ((c.tune?.downforce ?? 0) * 30 * 30) / 40 / G,
  };
}
