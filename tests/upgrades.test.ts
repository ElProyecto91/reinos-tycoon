import { beforeAll, describe, expect, it } from 'vitest';
import { CARS, getCar, type CarSpec } from '../src/data/cars';
import { carFigures } from '../src/data/cars/figures';
import { MAX_LEVEL, UPGRADES, upgraded, type Upgrade } from '../src/data/cars/upgrades';
import { STEP } from '../src/game/engine/session';
import { initPhysics } from '../src/game/engine/world';
import { noWear, type Wear } from '../src/game/vehicles/damage';
import { bench } from './bench';

beforeAll(initPhysics);

const KMH100 = 100 / 3.6;
function sprint(spec: CarSpec, wear: Wear = noWear()) {
  const b = bench(wear, spec);
  let t = 0;
  for (; b.vehicle.speed < KMH100 && t < 30; t += STEP) b.run({ throttle: 1 }, STEP);
  return t;
}
function stop(spec: CarSpec, wear: Wear = noWear()) {
  const b = bench(wear, spec);
  while (b.vehicle.speed < KMH100) b.run({ throttle: 1 }, STEP);
  const z = b.vehicle.body.translation().z;
  while (b.vehicle.speed > 0.5) b.run({ brake: 1 }, STEP);
  return b.vehicle.body.translation().z - z;
}
/** Grados que gira en un segundo desde 90 km/h con el volante a tope. */
function turn(spec: CarSpec, seconds: number) {
  const b = bench(noWear(), spec);
  while (b.vehicle.speed < 25) b.run({ throttle: 1 }, STEP);
  const x = b.vehicle.body.translation().x;
  b.run({ steer: 1, throttle: 0.4 }, seconds);
  return Math.abs(b.vehicle.body.translation().x - x);
}

describe('mejoras de liga', () => {
  const evo = getCar('toyoda-yariz-r2');
  const saxo = getCar('citroem-saxo-n2');
  const with3 = (c: CarSpec, id: Upgrade) => upgraded(c, { [id]: 3 });

  it('cada una se nota en lo suyo', () => {
    const base = sprint(evo);
    for (const id of ['motor', 'transmision'] as Upgrade[]) expect(sprint(with3(evo, id)), id).toBeLessThan(base);
    expect(sprint(with3(saxo, 'admision'))).toBeLessThan(sprint(saxo));
    const recovery = (spec: CarSpec) => {
      const b = bench(noWear(), spec);
      b.run({ throttle: 1 }, 4);
      b.run({}, 1.2);
      const v = b.vehicle.speed;
      b.run({ throttle: 1 }, 1);
      return b.vehicle.speed - v;
    };
    expect(recovery(with3(evo, 'turbo'))).toBeGreaterThan(recovery(evo));
    expect(stop(with3(evo, 'frenos'))).toBeLessThan(stop(evo) * 0.985);
    expect(stop(with3(evo, 'neumaticos'))).toBeLessThanOrEqual(stop(evo));
    expect(turn(with3(evo, 'direccion'), 0.6)).toBeGreaterThan(turn(evo, 0.6));
    expect(turn(with3(evo, 'aerodinamica'), 2)).toBeGreaterThan(turn(evo, 2));
    expect(turn(with3(evo, 'neumaticos'), 2)).toBeGreaterThan(turn(evo, 2));
    expect(turn(with3(evo, 'suspension'), 2)).toBeGreaterThan(turn(evo, 2));
  });

  it('ni lo incompatible ni lo inventado cambian nada, y el nivel tiene tope', () => {
    expect(upgraded(saxo, { turbo: 3 })).toEqual(saxo);
    expect(upgraded(evo, { admision: 3 })).toEqual(evo);
    expect(upgraded(evo, null)).toEqual(evo);
    expect(upgraded(evo, { motor: -4 })).toEqual(evo);
    expect(upgraded(evo, { motor: 99 }).power).toBe(upgraded(evo, { motor: MAX_LEVEL }).power);
    expect(evo.power).toBe(getCar('toyoda-yariz-r2').power);
    for (const c of CARS) expect(UPGRADES.filter((u) => u.fits(c))).toHaveLength(8);
  });

  it('las cifras del garaje siguen a la simulación', () => {
    const hurt = { ...noWear(), motor: 0.6, frenos_del: 0.8 };
    for (const c of CARS) {
      const f = carFigures(c, noWear());
      expect(f.aceleracion / sprint(c), `${c.id} 0-100`).toBeGreaterThan(0.85);
      expect(f.aceleracion / sprint(c), `${c.id} 0-100`).toBeLessThan(1.15);
      expect(f.frenada / stop(c), `${c.id} frenada`).toBeGreaterThan(0.85);
      expect(f.frenada / stop(c), `${c.id} frenada`).toBeLessThan(1.15);
    }
    const worse = carFigures(evo, hurt);
    expect(worse.aceleracion / sprint(evo, hurt)).toBeGreaterThan(0.85);
    expect(worse.aceleracion / sprint(evo, hurt)).toBeLessThan(1.15);
    expect(worse.frenada / stop(evo, hurt)).toBeGreaterThan(0.85);
    expect(worse.frenada / stop(evo, hurt)).toBeLessThan(1.15);
  });
});
