import { clamp } from '../../utils/math';
import type { StageFiles } from './types';

/** Modelo de elevaciones real (rejilla regular), con interpolación bicúbica suave. */
export class Dem {
  constructor(private readonly files: StageFiles) {}

  height(x: number, z: number): number {
    const g = this.files.meta.relieve;
    const h = this.files.relieve;
    const fx = clamp((x - g.x0) / g.cell, 1, g.cols - 2.001);
    const fz = clamp((z - g.z0) / g.cell, 1, g.rows - 2.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const spline = (a: number, b: number, c: number, d: number, t: number) =>
      b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const row = (r: number) => {
      const k = r * g.cols + i;
      return spline(h[k - 1], h[k], h[k + 1], h[k + 2], u);
    };
    return spline(row(j - 1), row(j), row(j + 1), row(j + 2), v) / 10;
  }

  /** Vegetación real: 0 suelo, 1 matorral, 2 cultivo o pasto, 3 arbolado. */
  vegetation(x: number, z: number): number {
    const g = this.files.meta.satelite;
    const { cols, rows } = this.files.meta.vegetacion;
    const i = clamp(Math.floor(((x - g.x0) / (g.x1 - g.x0)) * cols), 0, cols - 1);
    const j = clamp(Math.floor(((z - g.z0) / (g.z1 - g.z0)) * rows), 0, rows - 1);
    return this.files.vegetacion[j * cols + i];
  }
}
