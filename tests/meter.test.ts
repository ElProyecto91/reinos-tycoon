import { describe, expect, it } from 'vitest';
import { Meter } from '../src/game/engine/meter';

const run = (seconds: number, time: (t: number) => number) => {
  const m = new Meter(seconds);
  let t = 0;
  for (let i = 0; i < 60; i++) m.frame(1, 1, 9999, 9999); // la carga
  for (let dt = time(t); !m.frame(dt, 0.004, 400, 300000); dt = time(t)) t += dt;
  return m.report();
};

describe('medidor de rendimiento', () => {
  it('a 60 FPS constantes da 60, sin tirones ni caída, y no cuenta la carga', () => {
    const r = run(180, () => 1 / 60);
    expect(r.fps).toBeCloseTo(60, 1);
    expect(r.low).toBeCloseTo(60, 1);
    expect(r.end / r.start).toBeCloseTo(1, 2);
    expect([r.calls, r.triangles]).toEqual([400, 300000]);
  });

  it('nota los tirones y el calentamiento', () => {
    let n = 0;
    expect(run(60, () => (++n % 200 === 0 ? 0.2 : 1 / 60)).low).toBeLessThan(15);
    const hot = run(180, (t) => (t < 90 ? 1 / 60 : 1 / 30));
    expect(hot.start).toBeCloseTo(60, 0);
    expect(hot.end).toBeCloseTo(30, 0);
  });
});
