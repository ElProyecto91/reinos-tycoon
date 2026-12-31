import type { BodyId } from '../../game/vehicles/body/models';

export type Drive = 'fwd' | 'rwd' | 'awd';
export const DRIVES: Record<Drive, string> = { fwd: 'Tracción delantera', rwd: 'Tracción trasera', awd: 'Tracción total' };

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
  /**
   * Adherencia del chasis. Es la palanca del equilibrio entre coches: los menos potentes pasan más
   * rápido por curva, de modo que todos tardan lo mismo en un tramo (lo vigila tests/balance.test.ts).
   */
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
  /** Retoques que solo dan las mejoras de liga: tiempo de cambio, carga del turbo, rapidez de volante (factores), tacto del freno (0-1) y apoyo aerodinámico. */
  tune?: { shift?: number; boost?: number; steer?: number; bite?: number; downforce?: number };
  /** Carrocería (ver game/vehicles/body/models). */
  body: BodyId;
}

/**
 * Nombres y rasgos son guiños a coches habituales en los rallyes canarios; sin logotipos
 * ni marcas reales. Los datos físicos parten de las cifras públicas de cada categoría, y potencia y
 * agarre se ajustan después para que gane quien conduzca mejor y no quien elija un coche concreto.
 */
export const CARS: CarSpec[] = [
  {
    id: 'peugiot-208-r4', name: 'Peugiot 208 R4', category: 'Rally 4',
    description: 'Tracción delantera, ligero y noble. Perdona errores y premia llevar velocidad en curva.',
    mass: 1090, power: 165_000, drive: 'fwd', turbo: true, redline: 7000, gears: [15, 23, 31, 39, 48],
    brakeG: 1.15, brakeBiasFront: 0.66, grip: 1.122, spring: 34_000, damper: 3600,
    wheelbase: 2.54, track: 1.56, cogHeight: 0.48, weightFront: 0.6, steerMax: 0.58, body: 'p208',
  },
  {
    id: 'citroem-saxo-n2', name: 'Citroem Saxo VTZ', category: 'Grupo N',
    description: 'El clásico de las cunetas isleñas: atmosférico, corto y nervioso. Corre poco en recta y vuela en las curvas.',
    mass: 960, power: 138_000, drive: 'fwd', turbo: false, redline: 7600, gears: [14, 21, 28, 36, 45],
    brakeG: 1.05, brakeBiasFront: 0.68, grip: 1.168, spring: 30_000, damper: 3200,
    wheelbase: 2.385, track: 1.47, cogHeight: 0.49, weightFront: 0.62, steerMax: 0.6, body: 'saxo',
  },
  {
    id: 'skoba-favia-r2', name: 'Skoba Favia R2', category: 'Rally 2',
    description: 'Tracción total y reacciones previsibles. El escalón natural: sale de las horquillas con decisión.',
    mass: 1230, power: 200_000, drive: 'awd', turbo: true, redline: 7400, gears: [16, 25, 34, 44, 54],
    brakeG: 1.24, brakeBiasFront: 0.62, grip: 1.049, spring: 41_000, damper: 4300,
    wheelbase: 2.564, track: 1.64, cogHeight: 0.46, weightFront: 0.56, steerMax: 0.58, body: 'favia',
  },
  {
    id: 'toyoda-yariz-r2', name: 'Toyoda Yariz R2', category: 'Rally 2',
    description: 'Tracción total, batalla corta y los mejores frenos. Gana en la salida de cada curva y exige precisión al entrar.',
    mass: 1230, power: 205_000, drive: 'awd', turbo: true, redline: 7500, gears: [17, 26, 35, 45, 55],
    brakeG: 1.3, brakeBiasFront: 0.61, grip: 1.044, spring: 44_000, damper: 4600,
    wheelbase: 2.56, track: 1.66, cogHeight: 0.45, weightFront: 0.54, steerMax: 0.6, body: 'yaris',
  },
  {
    id: 'subaro-impresa-n4', name: 'Subaro Impresa STi', category: 'Grupo N4',
    description: 'Berlina bóxer de tracción total. Pesada en el cambio de apoyo, imparable sobre mojado.',
    mass: 1380, power: 206_000, drive: 'awd', turbo: true, redline: 6800, gears: [16, 24, 33, 43, 54],
    brakeG: 1.14, brakeBiasFront: 0.63, grip: 1.059, spring: 42_000, damper: 4400,
    wheelbase: 2.54, track: 1.56, cogHeight: 0.47, weightFront: 0.58, steerMax: 0.58, body: 'impreza',
  },
  {
    id: 'mitsubichi-evo-n4', name: 'Mitsubichi Lanzer Evo IX', category: 'Grupo N4',
    description: 'La otra gran berlina del Grupo N: más incisiva de morro, con empuje a medio régimen.',
    mass: 1360, power: 210_000, drive: 'awd', turbo: true, redline: 7000, gears: [16, 24, 33, 43, 54],
    brakeG: 1.17, brakeBiasFront: 0.62, grip: 1.05, spring: 42_000, damper: 4400,
    wheelbase: 2.625, track: 1.6, cogHeight: 0.48, weightFront: 0.57, steerMax: 0.6, body: 'evo',
  },
  {
    id: 'bmv-m3-e30', name: 'BMV M3 E30', category: 'Histórico',
    description: 'Propulsión trasera a la vieja usanza. Frena antes, dosifica el gas y disfruta de la cruzada.',
    mass: 1080, power: 185_000, drive: 'rwd', turbo: false, redline: 8200, gears: [16, 24, 33, 41, 50],
    brakeG: 1.0, brakeBiasFront: 0.62, grip: 1.073, spring: 30_000, damper: 3200,
    wheelbase: 2.565, track: 1.52, cogHeight: 0.48, weightFront: 0.51, steerMax: 0.64, body: 'm3',
  },
];

export const getCar = (id: string): CarSpec => CARS.find((c) => c.id === id) ?? CARS[0];

/** Indicadores 0-100 para el garaje, derivados de los datos físicos (no decorativos). */
export function carStats(c: CarSpec) {
  const pw = c.power / c.mass;
  const norm = (v: number, min: number, max: number) => Math.round(25 + 75 * Math.min(1, Math.max(0, (v - min) / (max - min))));
  return {
    potencia: norm(c.power, 125_000, 212_000),
    aceleracion: norm(pw * (c.drive === 'awd' ? 1.1 : 1), 115, 195),
    punta: norm(c.gears[c.gears.length - 1], 46, 56),
    frenada: norm(c.brakeG, 0.9, 1.32),
    agarre: norm(c.grip, 1.0, 1.18),
  };
}
