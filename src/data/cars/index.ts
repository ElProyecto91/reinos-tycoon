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
  /** Cuánto cambia esa adherencia en mojado: iguala a los de propulsión, que con agua pierden más. */
  wet: number;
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
 * Agarre trasero frente al delantero. Los de propulsión llevan detrás goma más ancha; los demás,
 * menos sujeción, para que la zaga acompañe al soltar gas o frenar dentro de la curva.
 */
export const REAR_GRIP: Record<CarSpec['drive'], number> = { fwd: 0.82, awd: 0.86, rwd: 1.17 };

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
    brakeG: 1.15, brakeBiasFront: 0.74, grip: 1.1251, wet: 1.0154, spring: 34_000, damper: 3600,
    wheelbase: 2.54, track: 1.56, cogHeight: 0.48, weightFront: 0.6, steerMax: 0.58, body: 'p208',
  },
  {
    id: 'citroem-saxo-n2', name: 'Citroem Saxo VTZ', category: 'Grupo N',
    description: 'El clásico de las cunetas isleñas: atmosférico, corto y nervioso. Corre poco en recta y vuela en las curvas.',
    mass: 960, power: 138_000, drive: 'fwd', turbo: false, redline: 7600, gears: [14, 21, 28, 36, 45],
    brakeG: 1.05, brakeBiasFront: 0.76, grip: 1.1286, wet: 0.9958, spring: 30_000, damper: 3200,
    wheelbase: 2.385, track: 1.47, cogHeight: 0.49, weightFront: 0.62, steerMax: 0.6, body: 'saxo',
  },
  {
    id: 'skoba-favia-r2', name: 'Skoba Favia R2', category: 'Rally 2',
    description: 'Tracción total y reacciones previsibles. El escalón natural: sale de las horquillas con decisión.',
    mass: 1230, power: 200_000, drive: 'awd', turbo: true, redline: 7400, gears: [16, 25, 34, 44, 54],
    brakeG: 1.24, brakeBiasFront: 0.70, grip: 1.0622, wet: 1.0078, spring: 41_000, damper: 4300,
    wheelbase: 2.564, track: 1.64, cogHeight: 0.46, weightFront: 0.56, steerMax: 0.58, body: 'favia',
  },
  {
    id: 'toyoda-yariz-r2', name: 'Toyoda Yariz R2', category: 'Rally 2',
    description: 'Tracción total, batalla corta y los mejores frenos. Gana en la salida de cada curva y exige precisión al entrar.',
    mass: 1230, power: 205_000, drive: 'awd', turbo: true, redline: 7500, gears: [17, 26, 35, 45, 55],
    brakeG: 1.3, brakeBiasFront: 0.69, grip: 1.0636, wet: 1.0074, spring: 44_000, damper: 4600,
    wheelbase: 2.56, track: 1.66, cogHeight: 0.45, weightFront: 0.54, steerMax: 0.6, body: 'yaris',
  },
  {
    id: 'subaro-impresa-n4', name: 'Subaro Impresa STi', category: 'Grupo N4',
    description: 'Berlina bóxer de tracción total. Pesada en el cambio de apoyo, imparable sobre mojado.',
    mass: 1380, power: 206_000, drive: 'awd', turbo: true, redline: 6800, gears: [16, 24, 33, 43, 54],
    brakeG: 1.14, brakeBiasFront: 0.71, grip: 1.0673, wet: 1.0009, spring: 42_000, damper: 4400,
    wheelbase: 2.54, track: 1.56, cogHeight: 0.47, weightFront: 0.58, steerMax: 0.58, body: 'impreza',
  },
  {
    id: 'mitsubichi-evo-n4', name: 'Mitsubichi Lanzer Evo IX', category: 'Grupo N4',
    description: 'La otra gran berlina del Grupo N: más incisiva de morro, con empuje a medio régimen.',
    mass: 1360, power: 210_000, drive: 'awd', turbo: true, redline: 7000, gears: [16, 24, 33, 43, 54],
    brakeG: 1.17, brakeBiasFront: 0.70, grip: 1.0624, wet: 1.0056, spring: 42_000, damper: 4400,
    wheelbase: 2.625, track: 1.6, cogHeight: 0.48, weightFront: 0.57, steerMax: 0.6, body: 'evo',
  },
  {
    id: 'bmv-m3-e30', name: 'BMV M3 E30', category: 'Histórico',
    description: 'Propulsión trasera a la vieja usanza. Frena antes, dosifica el gas y disfruta de la cruzada.',
    mass: 1080, power: 185_000, drive: 'rwd', turbo: false, redline: 8200, gears: [16, 24, 33, 41, 50],
    brakeG: 1.0, brakeBiasFront: 0.62, grip: 1.0792, wet: 1.0127, spring: 30_000, damper: 3200,
    wheelbase: 2.565, track: 1.52, cogHeight: 0.48, weightFront: 0.51, steerMax: 0.64, body: 'm3',
  },
  {
    id: 'peugiot-106-a', name: 'Peugiot 106 Rallie', category: 'Grupo A',
    description: 'Menos de una tonelada y un motor que solo canta arriba. Se conduce a base de no levantar el pie.',
    mass: 930, power: 133_000, drive: 'fwd', turbo: false, redline: 7800, gears: [14, 21, 28, 36, 45],
    brakeG: 1.05, brakeBiasFront: 0.76, grip: 1.1306, wet: 0.9930, spring: 29_000, damper: 3100,
    wheelbase: 2.385, track: 1.45, cogHeight: 0.48, weightFront: 0.62, steerMax: 0.6, body: 'p106',
  },
  {
    id: 'susuki-zwift-n2', name: 'Susuki Zwift N2', category: 'Grupo N',
    description: 'Corto, ancho y honrado. El coche de copa con el que media isla aprendió a correr.',
    mass: 1010, power: 137_000, drive: 'fwd', turbo: false, redline: 7400, gears: [14, 21, 29, 37, 46],
    brakeG: 1.08, brakeBiasFront: 0.75, grip: 1.1407, wet: 0.9871, spring: 31_000, damper: 3300,
    wheelbase: 2.38, track: 1.5, cogHeight: 0.5, weightFront: 0.62, steerMax: 0.6, body: 'swift',
  },
  {
    id: 'renolt-klio-r3', name: 'Renolt Klio R3', category: 'Rally 3',
    description: 'El atmosférico más fino de la lista: gira por la rueda de dentro y estira hasta la última vuelta.',
    mass: 1090, power: 160_000, drive: 'fwd', turbo: false, redline: 8400, gears: [15, 23, 31, 39, 48],
    brakeG: 1.16, brakeBiasFront: 0.74, grip: 1.1288, wet: 0.9954, spring: 34_000, damper: 3600,
    wheelbase: 2.585, track: 1.56, cogHeight: 0.48, weightFront: 0.61, steerMax: 0.58, body: 'clio',
  },
  {
    id: 'fort-fiexta-r2', name: 'Fort Fiexta R2', category: 'Rally 2',
    description: 'Tracción total muy viva de reacciones. Entra solo en la curva y pide manos rápidas.',
    mass: 1230, power: 203_000, drive: 'awd', turbo: true, redline: 7400, gears: [16, 25, 35, 45, 55],
    brakeG: 1.27, brakeBiasFront: 0.69, grip: 1.0634, wet: 1.0086, spring: 43_000, damper: 4500,
    wheelbase: 2.49, track: 1.65, cogHeight: 0.46, weightFront: 0.55, steerMax: 0.6, body: 'fiesta',
  },
  {
    id: 'fort-fokus-wrc', name: 'Fort Fokus WRC', category: 'WRC',
    description: 'El mundialista de principios de siglo: par en cualquier marcha y un aplomo de otra época.',
    mass: 1240, power: 210_000, drive: 'awd', turbo: true, redline: 6800, gears: [17, 26, 35, 45, 55],
    brakeG: 1.26, brakeBiasFront: 0.69, grip: 1.0552, wet: 1.0108, spring: 43_000, damper: 4500,
    wheelbase: 2.615, track: 1.62, cogHeight: 0.46, weightFront: 0.55, steerMax: 0.58, body: 'focus',
  },
  {
    id: 'folkswagen-golz-gti', name: 'Folkswagen Golz GTI', category: 'Histórico',
    description: 'El compacto que lo empezó todo. Levanta la rueda trasera en cada horquilla y nunca se queja.',
    mass: 980, power: 138_000, drive: 'fwd', turbo: false, redline: 7600, gears: [14, 21, 29, 37, 46],
    brakeG: 1.02, brakeBiasFront: 0.75, grip: 1.1263, wet: 0.9946, spring: 29_000, damper: 3100,
    wheelbase: 2.475, track: 1.47, cogHeight: 0.49, weightFront: 0.62, steerMax: 0.6, body: 'golf2',
  },
  {
    id: 'fort-siera-cosword', name: 'Fort Siera Cosword', category: 'Histórico',
    description: 'Turbo de los de antes: primero nada y luego todo, y todo a las ruedas de atrás.',
    mass: 1170, power: 191_000, drive: 'rwd', turbo: true, redline: 6800, gears: [16, 24, 33, 42, 52],
    brakeG: 1.04, brakeBiasFront: 0.62, grip: 1.0853, wet: 1.0277, spring: 32_000, damper: 3400,
    wheelbase: 2.608, track: 1.5, cogHeight: 0.47, weightFront: 0.52, steerMax: 0.64, body: 'sierra',
  },
  {
    id: 'opol-manda-400', name: 'Opol Manda 400', category: 'Histórico',
    description: 'Cupé largo y noble de propulsión. Se deja llevar de lado todo el día.',
    mass: 1050, power: 180_000, drive: 'rwd', turbo: false, redline: 7400, gears: [16, 24, 32, 41, 50],
    brakeG: 1.0, brakeBiasFront: 0.62, grip: 1.0781, wet: 1.0194, spring: 30_000, damper: 3200,
    wheelbase: 2.518, track: 1.52, cogHeight: 0.46, weightFront: 0.52, steerMax: 0.64, body: 'manta',
  },
  {
    id: 'bmv-m3-e36', name: 'BMV M3 E36', category: 'Grupo A',
    description: 'Seis cilindros y batalla larga: el más estable de los de propulsión, y el que más corre en recta.',
    mass: 1190, power: 203_000, drive: 'rwd', turbo: false, redline: 8000, gears: [17, 25, 34, 43, 53],
    brakeG: 1.1, brakeBiasFront: 0.61, grip: 1.0830, wet: 1.0112, spring: 34_000, damper: 3600,
    wheelbase: 2.7, track: 1.54, cogHeight: 0.46, weightFront: 0.51, steerMax: 0.62, body: 'm36',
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
