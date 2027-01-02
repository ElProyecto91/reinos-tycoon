export type QualityName = 'bajo' | 'medio' | 'alto';

export interface Quality {
  name: QualityName;
  maxPixelRatio: number;
  /** Nitidez mínima: el ajuste automático nunca baja de aquí. */
  minPixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowSize: number;
  /** Media anchura en metros de la zona con sombras alrededor del coche. */
  shadowRange: number;
  drawDistance: number;
  /** Fracción de hierba y matorral que se dibuja. */
  density: number;
  /** Resplandor, gradación de color y desenfoque de velocidad en los bordes. */
  post: boolean;
}

export const QUALITY: Record<QualityName, Quality> = {
  bajo: { name: 'bajo', maxPixelRatio: 1.5, minPixelRatio: 1.25, antialias: true, shadows: false, shadowSize: 512, shadowRange: 30, drawDistance: 300, density: 0.35, post: false },
  medio: { name: 'medio', maxPixelRatio: 2, minPixelRatio: 1.5, antialias: true, shadows: true, shadowSize: 1024, shadowRange: 40, drawDistance: 520, density: 0.65, post: false },
  alto: { name: 'alto', maxPixelRatio: 2, minPixelRatio: 1.5, antialias: true, shadows: true, shadowSize: 2048, shadowRange: 70, drawDistance: 900, density: 1, post: true },
};

export function detectQuality(): QualityName {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
  const mem = nav.deviceMemory ?? 4;
  const cores = nav.hardwareConcurrency ?? 4;
  if (mobile) return mem >= 6 && cores >= 8 ? 'medio' : 'bajo';
  return mem >= 4 && cores >= 4 ? 'alto' : 'medio';
}

export function hasWebGL(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}
