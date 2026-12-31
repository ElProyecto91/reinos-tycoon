import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { CARS, getCar } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { STEP } from '../src/game/engine/session';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { surfaceProps } from '../src/game/physics/surfaces';
import { Damage, fromPercent, hitPoint, noWear, PARTS, toPercent, type Wear } from '../src/game/vehicles/damage';
import { NO_INPUT, Vehicle } from '../src/game/vehicles/vehicleSim';
import { readStage } from './stage-files';

beforeAll(initPhysics);

const wrecked: Wear = { motor: 1, direccion: 1, suspension: 1, cambio: 1 };
const crash = (d: Damage, dv: number, dir = { x: 0, z: -1 }) => {
  for (let i = 0; i < 6; i++) d.jolt({ x: (dir.x * dv) / 6, y: 0, z: (dir.z * dv) / 6, yaw: 0 });
};

describe('daños', () => {
  it('localiza el golpe por cómo empuja y hace girar al coche', () => {
    expect(hitPoint({ x: 0, y: 0, z: -5, yaw: 0 })).toMatchObject({ x: expect.closeTo(0, 5), z: 1.95 });
    // Esquina izquierda contra un muro: la nariz se va hacia la izquierda (guiñada positiva).
    expect(hitPoint({ x: 0, y: 0, z: -5, yaw: 1.5 }).x).toBeGreaterThan(0.4);
    expect(hitPoint({ x: 0, y: 0, z: -5, yaw: -1.5 }).x).toBeLessThan(-0.4);
    expect(hitPoint({ x: -4, y: 0, z: 0, yaw: 0 }).x).toBeGreaterThan(0.8);
    expect(hitPoint({ x: 0, y: 0, z: 4, yaw: 0 }).z).toBeLessThan(0);
  });

  it('un roce no cuenta, un golpe fuerte sí, y sin daños nunca pasa nada', () => {
    const soft = new Damage(1);
    crash(soft, 2);
    expect(soft.wear).toEqual(noWear());
    const real = new Damage(1);
    crash(real, 14);
    expect(real.wear.motor).toBeGreaterThan(0.4);
    expect(real.wear.motor).toBeLessThan(0.7);
    const mild = new Damage(0.45);
    crash(mild, 14);
    expect(mild.wear.motor).toBeCloseTo(real.wear.motor * 0.45, 5);
    const off = new Damage(0);
    crash(off, 60);
    expect(off.wear).toEqual(noWear());
  });

  it('un golpe lateral daña la suspensión y uno trasero el cambio', () => {
    const side = new Damage(1);
    crash(side, 10, { x: -1, z: 0 });
    expect(side.wear.suspension).toBeGreaterThan(0.3);
    expect(side.wear.motor).toBe(0);
    const rear = new Damage(1);
    crash(rear, 10, { x: 0, z: 1 });
    expect(rear.wear.cambio).toBeGreaterThan(0.2);
    expect(rear.wear.motor).toBe(0);
  });

  it('viaja al servidor en porcentajes y aguanta datos rotos', () => {
    expect(fromPercent(toPercent({ motor: 0.336, direccion: 0, suspension: 2, cambio: -1 }))).toEqual({ motor: 0.34, direccion: 0, suspension: 1, cambio: 0 });
    expect(fromPercent(null)).toEqual(noWear());
    expect(fromPercent({ motor: 'x' as unknown as number })).toEqual(noWear());
  });

  function bench(wear: Wear) {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, -1, 0));
    const vehicle = new Vehicle(world, getCar('toyoda-yariz-r2'), { surfaceAt: () => 'asfalto', props: (s) => surfaceProps(s, 'seco', 'asfalto') }, true, 0.6, new Damage(1, wear));
    vehicle.place(0, 0, 0, 0);
    const run = (input: object, seconds: number) => {
      for (let i = 0; i < seconds / STEP; i++) {
        vehicle.update({ ...NO_INPUT, ...input }, STEP);
        world.step();
      }
    };
    run({}, 1);
    return { vehicle, run };
  }

  it('cada daño se nota al conducir', () => {
    const speedAfter = (wear: Wear) => {
      const b = bench(wear);
      b.run({ throttle: 1 }, 8);
      return b.vehicle.speed;
    };
    const fresh = speedAfter(noWear());
    expect(speedAfter({ ...noWear(), motor: 1 })).toBeLessThan(fresh * 0.9);
    expect(speedAfter({ ...noWear(), cambio: 1 })).toBeLessThan(fresh * 0.97);

    const drifted = (wear: Wear) => {
      const b = bench(wear);
      b.run({ throttle: 0.6 }, 5);
      return Math.abs(b.vehicle.body.translation().x);
    };
    expect(drifted(noWear())).toBeLessThan(1);
    expect(drifted({ ...noWear(), direccion: 1 })).toBeGreaterThan(4);

    const stop = (wear: Wear) => {
      const b = bench(wear);
      b.run({ throttle: 1 }, 6);
      const z = b.vehicle.body.translation().z;
      const v = b.vehicle.speed;
      while (b.vehicle.speed > 1) b.run({ brake: 1 }, STEP);
      return (b.vehicle.body.translation().z - z) / (v * v);
    };
    expect(stop({ ...noWear(), suspension: 1 })).toBeGreaterThan(stop(noWear()) * 1.08);
  });

  it('estrellarse de frente en un tramo real estropea el motor, y reiniciar lo deja nuevo', () => {
    const data = buildStageData(getStage('valleseco-artenara'), readStage());
    const crashes = (level: number) => {
      const sim = new Simulation({ data, car: CARS[0], condition: 'seco', tyre: 'asfalto', automatic: true, damage: level });
      while (sim.session.phase !== 'running') sim.step();
      // A fondo y sin tocar el volante: se sale en la primera curva y acaba dando contra algo.
      let hits = 0;
      for (let i = 0; i < 120 * 60; i++) {
        sim.step({ ...NO_INPUT, throttle: 1 });
        hits += sim.events.splice(0).filter((e) => e.type === 'impact').length;
      }
      const wear = { ...sim.vehicle.damage.wear };
      sim.reset();
      const after = { ...sim.vehicle.damage.wear };
      sim.dispose();
      return { hits, wear, after };
    };
    const real = crashes(1);
    expect(real.hits).toBeGreaterThan(0);
    expect(Math.max(...PARTS.map((p) => real.wear[p]))).toBeGreaterThan(0.1);
    expect(real.after).toEqual(noWear());
    expect(crashes(0).wear).toEqual(noWear());
  });

  it('con el coche destrozado se puede llegar a meta', () => {
    const data = buildStageData(getStage('las-palmas'), readStage('las-palmas'));
    const time = (wear: Wear) => {
      const sim = new Simulation({ data, car: CARS[0], condition: 'seco', tyre: 'asfalto', automatic: true, damage: 1, wear });
      let n = 0;
      while (sim.session.phase !== 'finished' && n++ < 120 * 900) sim.step(autopilot(sim));
      const t = sim.session.phase === 'finished' ? sim.session.driveTime : Infinity;
      console.log('meta con desgaste', wear, t.toFixed(1), toPercent(sim.vehicle.damage.wear));
      sim.dispose();
      return t;
    };
    const fresh = time(noWear());
    const bad = time(wrecked);
    expect(bad).toBeLessThan(fresh * 2);
    expect(bad).toBeGreaterThan(fresh * 1.02);
  });
});
