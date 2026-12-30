export type QualityName = 'bajo' | 'medio' | 'alto';

export interface Quality {
  name: QualityName;
  maxPixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowSize: number;
  drawDistance: number;
  /** Fracción del decorado que se dibuja. */
  density: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  bajo: { name: 'bajo', maxPixelRatio: 1, antialias: false, shadows: false, shadowSize: 512, drawDistance: 280, density: 0.45 },
  medio: { name: 'medio', maxPixelRatio: 1.5, antialias: true, shadows: false, shadowSize: 1024, drawDistance: 480, density: 0.75 },
  alto: { name: 'alto', maxPixelRatio: 2, antialias: true, shadows: true, shadowSize: 2048, drawDistance: 800, density: 1 },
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
