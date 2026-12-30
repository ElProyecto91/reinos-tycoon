export type Condition = 'seco' | 'mojado';
export type Tyre = 'asfalto' | 'mixto' | 'lluvia';
export type Surface = 'asfalto' | 'arcen' | 'tierra';

export interface SurfaceProps {
  mu: number;
  /** Ángulo de deriva (rad) en el que el neumático da el máximo. */
  peak: number;
  /** Fracción de agarre que queda al deslizar. */
  slide: number;
  /** Resistencia a la rodadura (fracción del peso) y arrastre proporcional a la velocidad. */
  rolling: number;
  drag: number;
}

const TYRE: Record<Tyre, Record<Condition, number>> = {
  asfalto: { seco: 1.0, mojado: 0.7 },
  mixto: { seco: 0.95, mojado: 0.88 },
  lluvia: { seco: 0.88, mojado: 1.0 },
};

export function surfaceProps(surface: Surface, condition: Condition, tyre: Tyre): SurfaceProps {
  const wet = condition === 'mojado';
  const t = TYRE[tyre][condition];
  switch (surface) {
    case 'asfalto':
      return { mu: (wet ? 0.95 : 1.25) * t, peak: wet ? 0.15 : 0.13, slide: wet ? 0.68 : 0.78, rolling: 0.015, drag: 0 };
    case 'arcen':
      return { mu: (wet ? 0.66 : 0.8) * (tyre === 'mixto' ? 1.05 : 1), peak: 0.22, slide: 0.85, rolling: 0.035, drag: 8 };
    case 'tierra':
      return { mu: wet ? 0.48 : 0.6, peak: 0.25, slide: 0.9, rolling: 0.07, drag: 45 };
  }
}
