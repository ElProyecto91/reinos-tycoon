import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AIR_LIGHT, HOURS } from '../src/game/world/hours';
import { atmosphere, fogAt } from '../src/game/world/sky';

const visible = (density: number, m: number) => Math.exp(-((density * m) ** 2));

describe('luz y cielo', () => {
  it('cada hora tiene su cielo, en seco y en mojado', () => {
    for (const [hour] of HOURS) for (const condition of ['seco', 'mojado'] as const) {
      const a = atmosphere(condition, hour);
      expect(existsSync(`public/materiales/${a.sky.image}.webp`), a.sky.image).toBe(true);
      expect(a.sunDir.length()).toBeCloseTo(1);
      expect(a.sunDir.y).toBeGreaterThan(0.1);
      expect(AIR_LIGHT[hour]).toBeGreaterThan(0);
    }
  });

  it('el sol sale por el este y se pone por el oeste', () => {
    expect(atmosphere('seco', 'amanecer').sunDir.x).toBeGreaterThan(0.5);
    expect(atmosphere('seco', 'tarde').sunDir.x).toBeLessThan(-0.5);
  });

  it('con niebla la curva de aquí al lado se ve y el fondo no, en cualquier punto del tramo', () => {
    for (const condition of ['seco', 'mojado'] as const) {
      const a = atmosphere(condition, 'niebla');
      const all = Array.from({ length: 1500 }, (_, i) => fogAt(a, i * 10));
      expect(Math.min(...all.map((d) => visible(d, 40)))).toBeGreaterThan(0.45);
      expect(Math.max(...all.map((d) => visible(d, 250)))).toBeLessThan(0.05);
      expect(Math.max(...all) / Math.min(...all)).toBeGreaterThan(1.3);
    }
  });

  it('sin niebla el aire es igual en todo el tramo', () => {
    const a = atmosphere('seco', 'nublado');
    expect(fogAt(a, 0)).toBe(fogAt(a, 5000));
  });
});
