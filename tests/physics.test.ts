import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { CARS, getCar, type CarSpec } from '../src/data/cars';
import { STEP } from '../src/game/engine/session';
import { initPhysics } from '../src/game/engine/world';
import { surfaceProps, type Condition, type Surface, type Tyre } from '../src/game/physics/surfaces';
import { NO_INPUT, Vehicle, type DriveInput } from '../src/game/vehicles/vehicleSim';

beforeAll(initPhysics);

function bench(car: CarSpec, opts: { surface?: Surface; condition?: Condition; tyre?: Tyre; automatic?: boolean } = {}) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, -1, 0));
  const vehicle = new Vehicle(world, car, {
    surfaceAt: () => opts.surface ?? 'asfalto',
    props: (s) => surfaceProps(s, opts.condition ?? 'seco', opts.tyre ?? 'asfalto'),
  }, opts.automatic ?? true);
  vehicle.place(0, 0, 0, 0);
  const run = (input: Partial<DriveInput>, seconds: number) => {
    for (let i = 0; i < seconds / STEP; i++) {
      vehicle.update({ ...NO_INPUT, ...input }, STEP);
      world.step();
    }
  };
  run({}, 1);
  const kmh = () => vehicle.speed * 3.6;
  const until = (input: Partial<DriveInput>, done: () => boolean, max = 30) => {
    let t = 0;
    while (!done() && t < max) {
      run(input, STEP);
      t += STEP;
    }
    return t;
  };
  return { world, vehicle, run, until, kmh, pos: () => vehicle.body.translation() };
}

const zeroTo100 = (car: CarSpec) => {
  const b = bench(car);
  return b.until({ throttle: 1 }, () => b.kmh() >= 100);
};

const brakingFrom100 = (opts: Parameters<typeof bench>[1]) => {
  const b = bench(getCar('toyoda-yariz-r2'), opts);
  b.until({ throttle: 1 }, () => b.kmh() >= 100, 60);
  const from = { ...b.pos() };
  b.until({ brake: 1 }, () => b.kmh() < 2);
  return Math.hypot(b.pos().x - from.x, b.pos().z - from.z);
};

describe('físicas del vehículo', () => {
  it('reposa a la altura del centro de gravedad y sobre las cuatro ruedas', () => {
    for (const car of CARS) {
      const b = bench(car);
      expect(b.pos().y).toBeGreaterThan(car.cogHeight - 0.08);
      expect(b.pos().y).toBeLessThan(car.cogHeight + 0.08);
      expect(b.vehicle.wheels.every((w) => w.contact)).toBe(true);
      expect(Math.hypot(b.pos().x, b.pos().z)).toBeLessThan(0.3);
    }
  });

  it('acelera en tiempos creíbles y el Rally2 es el más rápido', () => {
    const times = Object.fromEntries(CARS.map((c) => [c.id, zeroTo100(c)]));
    for (const t of Object.values(times)) {
      expect(t).toBeGreaterThan(2.5);
      expect(t).toBeLessThan(9);
    }
    expect(times['toyoda-yariz-r2']).toBeLessThan(times['peugiot-208-r4']);
    expect(times['toyoda-yariz-r2']).toBeLessThan(times['bmv-m3-e30']);
  });

  it('no supera su velocidad punta', () => {
    for (const car of CARS) {
      const b = bench(car);
      b.run({ throttle: 1 }, 40);
      const top = car.gears.at(-1)! * 3.6;
      expect(b.kmh()).toBeLessThanOrEqual(top * 1.02);
      expect(b.kmh()).toBeGreaterThan(top * 0.85);
    }
  });

  it('frena peor en mojado, y el neumático de lluvia ayuda', () => {
    const dry = brakingFrom100({});
    const wetSlick = brakingFrom100({ condition: 'mojado' });
    const wetRain = brakingFrom100({ condition: 'mojado', tyre: 'lluvia' });
    expect(dry).toBeGreaterThan(28);
    expect(dry).toBeLessThan(60);
    expect(wetSlick).toBeGreaterThan(dry * 1.2);
    expect(wetRain).toBeLessThan(wetSlick);
  });

  it('en tierra frena peor que en asfalto', () => {
    expect(brakingFrom100({ surface: 'tierra' })).toBeGreaterThan(brakingFrom100({}) * 1.3);
  });

  it('gira hacia el lado que indica el volante (derecha = -X mirando a +Z)', () => {
    for (const dir of [1, -1]) {
      const b = bench(getCar('skoba-favia-r2'));
      b.run({ throttle: 0.5 }, 3);
      b.run({ throttle: 0.3, steer: dir * 0.4 }, 1.5);
      expect(Math.sign(b.pos().x)).toBe(-dir);
      expect(b.vehicle.up.y).toBeGreaterThan(0.95);
    }
  });

  it('a alta velocidad y volante a tope no vuelca', () => {
    for (const car of CARS) {
      const b = bench(car);
      b.run({ throttle: 1 }, 9);
      b.run({ throttle: 1, steer: 1 }, 3);
      b.run({ throttle: 1, steer: -1 }, 3);
      expect(b.vehicle.up.y).toBeGreaterThan(0.8);
    }
  });

  it('el freno de mano hace que la trasera derrape', () => {
    const slide = (handbrake: boolean) => {
      const b = bench(getCar('peugiot-208-r4'));
      b.until({ throttle: 1 }, () => b.kmh() >= 70);
      let max = 0;
      for (let i = 0; i < 90; i++) {
        b.run({ steer: 1, handbrake }, STEP);
        const v = b.vehicle.body.linvel();
        const f = b.vehicle.forward;
        max = Math.max(max, Math.abs(Math.atan2(v.x * f.z - v.z * f.x, v.x * f.x + v.z * f.z)));
      }
      return max;
    };
    expect(slide(true)).toBeGreaterThan(slide(false) * 1.5);
  });

  it('entra en marcha atrás al mantener el freno parado y vuelve a primera', () => {
    const b = bench(getCar('peugiot-208-r4'));
    b.run({ brake: 1 }, 3);
    expect(b.vehicle.gear).toBe(-1);
    expect(b.kmh()).toBeLessThan(-8);
    b.run({ throttle: 1 }, 5);
    expect(b.vehicle.gear).toBeGreaterThan(0);
    expect(b.kmh()).toBeGreaterThan(20);
  });

  it('con cambio manual solo sube de marcha cuando se pide', () => {
    const b = bench(getCar('peugiot-208-r4'), { automatic: false });
    b.run({ throttle: 1 }, 6);
    expect(b.vehicle.gear).toBe(1);
    b.run({ throttle: 1, shiftUp: true }, 0.1);
    expect(b.vehicle.gear).toBe(2);
  });

  it('parado en la salida no se mueve aunque se pise el gas', () => {
    const b = bench(getCar('toyoda-yariz-r2'));
    for (let i = 0; i < 360; i++) {
      b.vehicle.update({ ...NO_INPUT, throttle: 1 }, STEP, true);
      b.world.step();
    }
    expect(Math.hypot(b.pos().x, b.pos().z)).toBeLessThan(0.3);
  });
});
