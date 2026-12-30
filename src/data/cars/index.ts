export type Drive = 'fwd' | 'rwd' | 'awd';

export interface CarSpec {
  id: string;
  name: string;
  category: string;
  description: string;
  /** kg */
  mass: number;
  /** W */
  power: number;
  drive: Drive;
  /** Motor turbo (con retraso de carga) y régimen de corte (rpm). */
  turbo: boolean;
  redline: number;
  /** Velocidad a la que corta cada marcha (m/s). La última es la punta. */
  gears: number[];
  /** Deceleración máxima de los frenos en g. */
  brakeG: number;
  brakeBiasFront: number;
  /** Multiplicador de adherencia del chasis. */
  grip: number;
  /** Muelle por rueda (N/m) y amortiguador (N·s/m). */
  spring: number;
  damper: number;
  wheelbase: number;
  track: number;
  /** Altura del centro de gravedad sobre el suelo (m). */
  cogHeight: number;
  /** Fracción del peso sobre el eje delantero. */
  weightFront: number;
  /** Ángulo máximo de dirección a baja velocidad (rad). */
  steerMax: number;
  shape: 'hatch' | 'coupe' | 'wide';
}

export const CARS: CarSpec[] = [
  {
    id: 'alisio-r4', name: 'Alisio R4', category: 'Rally 4',
    description: 'Tracción delantera, ligero y noble. Perdona errores y premia llevar velocidad en curva.',
    mass: 1090, power: 155_000, drive: 'fwd', turbo: true, redline: 7000, gears: [15, 23, 31, 39, 48],
    brakeG: 1.15, brakeBiasFront: 0.66, grip: 1.0, spring: 34_000, damper: 3600,
    wheelbase: 2.5, track: 1.56, cogHeight: 0.48, weightFront: 0.6, steerMax: 0.58, shape: 'hatch',
  },
  {
    id: 'nublo-r3', name: 'Nublo R3', category: 'Rally 3',
    description: 'Tracción total y potencia contenida. El escalón natural: sale de las horquillas con decisión.',
    mass: 1210, power: 178_000, drive: 'awd', turbo: true, redline: 7000, gears: [15, 23, 31, 40, 51],
    brakeG: 1.18, brakeBiasFront: 0.62, grip: 1.03, spring: 38_000, damper: 4000,
    wheelbase: 2.55, track: 1.6, cogHeight: 0.47, weightFront: 0.56, steerMax: 0.58, shape: 'hatch',
  },
  {
    id: 'calima-r2', name: 'Calima R2', category: 'Rally 2',
    description: 'El arma de la general: tracción total, mucha potencia y frenos. Rápido y exigente.',
    mass: 1230, power: 215_000, drive: 'awd', turbo: true, redline: 7500, gears: [17, 26, 35, 45, 55],
    brakeG: 1.3, brakeBiasFront: 0.61, grip: 1.08, spring: 44_000, damper: 4600,
    wheelbase: 2.6, track: 1.66, cogHeight: 0.45, weightFront: 0.54, steerMax: 0.6, shape: 'wide',
  },
  {
    id: 'tamadaba-clasico', name: 'Tamadaba Clásico', category: 'Rally clásico',
    description: 'Propulsión trasera a la vieja usanza. Frena antes, dosifica el gas y disfruta de la cruzada.',
    mass: 1010, power: 150_000, drive: 'rwd', turbo: false, redline: 8200, gears: [16, 24, 33, 41, 49],
    brakeG: 0.98, brakeBiasFront: 0.62, grip: 0.93, spring: 28_000, damper: 3000,
    wheelbase: 2.42, track: 1.5, cogHeight: 0.5, weightFront: 0.51, steerMax: 0.64, shape: 'coupe',
  },
];

export const getCar = (id: string): CarSpec => CARS.find((c) => c.id === id) ?? CARS[0];

/** Indicadores 0-100 para el garaje, derivados de los datos físicos (no decorativos). */
export function carStats(c: CarSpec) {
  const pw = c.power / c.mass;
  const norm = (v: number, min: number, max: number) => Math.round(25 + 75 * Math.min(1, Math.max(0, (v - min) / (max - min))));
  return {
    potencia: norm(c.power, 140_000, 220_000),
    aceleracion: norm(pw * (c.drive === 'awd' ? 1.1 : 1), 130, 195),
    punta: norm(c.gears[c.gears.length - 1], 46, 56),
    frenada: norm(c.brakeG, 0.9, 1.32),
    agarre: norm(c.grip * (c.drive === 'awd' ? 1.03 : 1), 0.9, 1.12),
  };
}
