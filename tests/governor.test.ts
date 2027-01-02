import { describe, expect, it } from 'vitest';
import { Governor, type Detail } from '../src/game/engine/governor';

/** Móvil simulado: el tiempo por fotograma depende de lo que se dibuja. */
function drive(cost: (d: Detail) => number, seconds = 60, max = 2, floor = 1.5) {
  const g = new Governor(max, floor);
  const seen: number[] = [];
  for (let t = 0; t < seconds; ) {
    const dt = Math.max(1 / 60, cost(g.detail));
    t += dt;
    g.frame(dt);
    seen.push(g.detail.ratio);
  }
  return { ...g.detail, lowest: Math.min(...seen), changes: seen.filter((r, i) => i && r !== seen[i - 1]).length };
}

describe('ajuste automático de rendimiento', () => {
  it('no toca nada si el móvil va sobrado', () => {
    expect(drive(() => 1 / 60)).toMatchObject({ ratio: 2, reach: 1 });
  });

  it('acorta el decorado antes de perder nitidez', () => {
    const r = drive((d) => 0.012 + 0.016 * d.reach);
    expect(r.ratio).toBe(2);
    expect(r.reach).toBeLessThan(1);
  });

  it('nunca baja de la nitidez mínima, por lento que sea', () => {
    expect(drive((d) => 0.03 * d.ratio * d.ratio).lowest).toBe(1.5);
  });

  it('si el límite es el procesador, conserva la resolución completa', () => {
    const r = drive(() => 0.05);
    expect(r.ratio).toBe(2);
    expect(r.changes).toBeLessThanOrEqual(2);
  });

  it('no oscila entre dos niveles', () => {
    expect(drive((d) => (d.ratio > 1.75 ? 0.034 : 0.0166), 300).changes).toBeLessThan(12);
  });
});
