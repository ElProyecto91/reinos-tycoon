import { beforeAll, describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { STEP } from '../src/game/engine/session';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { Damage, fromPercent, hitPoint, noWear, PARTS, toPercent, type Wear } from '../src/game/vehicles/damage';
import { NO_INPUT } from '../src/game/vehicles/vehicleSim';
import { bench } from './bench';
import { readStage } from './stage-files';

beforeAll(initPhysics);

const wrecked = Object.fromEntries(PARTS.map((p) => [p, 1])) as Wear;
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

  it('un golpe lateral daña la suspensión y uno trasero la transmisión', () => {
    const side = new Damage(1);
    crash(side, 10, { x: -1, z: 0 });
    expect(side.wear.suspension_del).toBeGreaterThan(0.3);
    expect(side.wear.motor).toBe(0);
    const rear = new Damage(1);
    crash(rear, 10, { x: 0, z: 1 });
    expect(rear.wear.transmision).toBeGreaterThan(0.2);
    expect(rear.wear.motor).toBe(0);
  });

  it('viaja al servidor en porcentajes y aguanta datos rotos', () => {
    expect(fromPercent(toPercent({ ...noWear(), motor: 0.336, radiador: 2, transmision: -1 }))).toEqual({ ...noWear(), motor: 0.34, radiador: 1 });
    expect(fromPercent(null)).toEqual(noWear());
    expect(fromPercent({ motor: 'x' as unknown as number })).toEqual(noWear());
  });

  it('cada daño se nota al conducir', () => {
    const speedAfter = (wear: Wear) => {
      const b = bench(wear);
      b.run({ throttle: 1 }, 8);
      return b.vehicle.speed;
    };
    const fresh = speedAfter(noWear());
    expect(speedAfter({ ...noWear(), motor: 1 })).toBeLessThan(fresh * 0.9);
    expect(speedAfter({ ...noWear(), transmision: 1 })).toBeLessThan(fresh * 0.97);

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
    const good = stop(noWear());
    expect(stop({ ...noWear(), suspension_del: 1, suspension_tra: 1 })).toBeGreaterThan(good * 1.05);
    expect(stop({ ...noWear(), frenos_del: 1, frenos_tra: 1 })).toBeGreaterThan(good * 1.3);
    expect(stop({ ...noWear(), neumaticos: 1 })).toBeGreaterThan(good * 1.03);

    const after = (wear: Wear, seconds: number) => {
      const b = bench(wear);
      b.run({ throttle: 1 }, seconds);
      return b.vehicle;
    };
    expect(after({ ...noWear(), carroceria: 1 }, 14).speed).toBeLessThan(after(noWear(), 14).speed - 0.3);
    // El radiador roto no se nota al salir, sino cuando el motor ya ha cogido temperatura.
    const hot = { ...noWear(), radiador: 1 };
    expect(after(hot, 2).damage.power).toBeGreaterThan(0.95);
    expect(after(hot, 20).damage.power).toBeLessThan(0.75);
  });

  it('la regla de abandono para el coche según la gravedad', () => {
    const hit = (dv: number, start = noWear(), level = 1) => {
      const d = new Damage(level, start);
      crash(d, dv);
      return d;
    };
    // Un golpe normal nunca saca de carrera; uno brutal, sí, según la regla.
    expect(hit(8).retire('critico')).toBeNull();
    expect(hit(15).retire('critico')).toBe('accidente');
    expect(hit(15).retire('roto')).toBeNull();
    expect(hit(25).retire('roto')).toBe('accidente');
    expect(hit(40).retire('no')).toBeNull();
    expect(hit(40, noWear(), 0).retire('critico')).toBeNull();
    // Y sumando golpes, por la pieza vital que se rompe; ruedas o chapa no paran el coche.
    expect(hit(6, { ...noWear(), direccion: 0.75 }).retire('critico')).toBe('direccion');
    expect(new Damage(1, { ...noWear(), direccion: 0.75 }).retire('critico')).toBeNull();
    expect(new Damage(1, { ...noWear(), motor: 0.99 }).retire('roto')).toBeNull();
    expect(new Damage(1, { ...noWear(), motor: 1 }).retire('roto')).toBe('motor');
    expect(new Damage(1, { ...noWear(), carroceria: 1, neumaticos: 1, frenos_del: 1 }).retire('critico')).toBeNull();
  });

  it('al abandonar en un tramo real se para el reloj y el coche acaba detenido, sin llegar a meta', () => {
    const data = buildStageData(getStage('valleseco-artenara'), readStage());
    const sim = new Simulation({ data, car: CARS[0], condition: 'seco', tyre: 'asfalto', automatic: true, damage: 1, retire: 'critico', wear: { ...noWear(), motor: 0.7, radiador: 0.7, direccion: 0.7 } });
    for (let i = 0; i < 120 * 60 && sim.session.phase !== 'finished'; i++) sim.step({ ...NO_INPUT, throttle: 1 });
    const events = sim.events.map((e) => e.type);
    expect(sim.session.retired).not.toBeNull();
    expect(events).toContain('retire');
    expect(events).not.toContain('finish');
    const time = sim.session.driveTime;
    for (let i = 0; i < 120 * 12; i++) sim.step({ ...NO_INPUT, throttle: 1 });
    expect(sim.session.driveTime).toBe(time);
    expect(Math.abs(sim.vehicle.speed)).toBeLessThan(1);
    sim.reset();
    expect(sim.session.retired).toBeNull();
    sim.dispose();
  });

  it('gomas y frenos se gastan con el uso, sin llegar nunca a mal estado solo por eso', () => {
    const d = new Damage(1);
    for (let i = 0; i < 50 / STEP; i++) d.use(STEP, 1, 0.3, 0.2);
    expect(d.wear.neumaticos).toBeGreaterThan(0.03);
    expect(d.wear.frenos_del).toBeGreaterThan(0.03);
    for (let i = 0; i < 3000; i++) d.use(1, 1, 1, 1);
    expect(d.wear.neumaticos).toBeLessThanOrEqual(0.46);
    const off = new Damage(0);
    off.use(100, 1, 1, 1);
    expect(off.wear).toEqual(noWear());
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
