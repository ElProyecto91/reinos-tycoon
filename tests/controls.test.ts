import { beforeAll, describe, expect, it } from 'vitest';
import { CARS, getCar } from '../src/data/cars';
import { SPRINTS } from '../src/data/stages';
import { InputManager } from '../src/game/controls/input';
import { autopilot } from '../src/game/engine/autopilot';
import { STEP } from '../src/game/engine/session';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { cutFiles } from '../src/game/stages/cut';
import { bench } from './bench';
import { readStage } from './stage-files';

beforeAll(initPhysics);

const sprint = (i: number) => {
  const sp = SPRINTS[i];
  return buildStageData(sp, cutFiles(readStage(sp.base!), sp.from!, sp.lengthM));
};

describe('mandos', () => {
  it('el botón de gas sube a fondo en medio segundo y se suelta al instante', () => {
    const input = new InputManager();
    input.press('throttle', true);
    const first = input.read(STEP).throttle;
    expect(first).toBeGreaterThan(0.3);
    expect(first).toBeLessThan(0.5);
    let t = STEP;
    while (input.read(STEP).throttle < 1) t += STEP;
    expect(t).toBeLessThan(0.7);
    input.press('throttle', false);
    for (let i = 0; i < 0.15 / STEP; i++) input.read(STEP);
    expect(input.read(STEP).throttle).toBe(0);
    input.press('brake', true);
    expect(input.read(STEP).brake).toBe(1);
  });

  it('los mandos deslizantes dan valores intermedios y se sueltan al levantar el dedo', () => {
    const input = new InputManager();
    input.slide('wheel', -0.4);
    input.slide('throttle', 0.6);
    input.slide('brake', 0.3);
    expect(input.read(STEP)).toMatchObject({ steer: -0.4, throttle: 0.6, brake: 0.3 });
    input.press('right', true);
    expect(input.read(STEP).steer).toBe(1);
    input.press('right', false);
    input.slide('throttle', null);
    input.clear();
    expect(input.read(STEP)).toMatchObject({ steer: 0, throttle: 0, brake: 0 });
  });
});

/** Un pulgar: todo o nada, decide diez veces por segundo, tarda una décima y suelta el gas si el coche se cruza. */
function thumbs(sim: Simulation, grip: number) {
  const input = new InputManager();
  const held = { throttle: false, brake: false, left: false, right: false };
  let next = { ...held };
  let n = 0;
  let phase = 0;
  const drifts: number[] = [];
  return () => {
    const { vehicle } = sim;
    const v = vehicle.body.linvel();
    const f = vehicle.forward;
    drifts.push(Math.hypot(v.x, v.z) > 4 ? Math.abs(Math.atan2(v.x * -f.z + v.z * f.x, v.x * f.x + v.z * f.z)) : 0);
    if (n++ % 12 === 0) {
      for (const b of Object.keys(held) as (keyof typeof held)[]) {
        if (held[b] !== next[b]) input.press(b, next[b]);
        held[b] = next[b];
      }
      const want = autopilot(sim, grip);
      phase = (phase + 0.38) % 1;
      const turn = Math.abs(want.steer) > Math.max(0.05, phase);
      next = { throttle: want.throttle > phase && (drifts.at(-20) ?? 0) < 0.16, brake: want.brake > phase, left: turn && want.steer < 0, right: turn && want.steer > 0 };
    }
    return input.read(STEP);
  };
}

describe('sin ayudas', () => {
  it('con botones, los 16 coches acaban un tramo de liga en seco y en mojado', () => {
    for (const [stage, condition, tyre] of [[5, 'seco', 'asfalto'], [41, 'mojado', 'lluvia']] as const) {
      const data = sprint(stage);
      for (const car of CARS) {
        const sim = new Simulation({ data, car, condition, tyre, automatic: true, assist: 0, damage: 0 });
        const drive = thumbs(sim, 5);
        for (let n = 0; sim.session.phase !== 'finished' && n < 120 * 130; n++) {
          sim.step(drive());
          sim.events.length = 0;
        }
        expect(sim.session.result, `${car.id} en ${condition}`).toBeTruthy();
        sim.dispose();
      }
    }
  }, 180000);

  it('el cambio automático no baila entre marchas al patinar en curva', () => {
    const { vehicle, run } = bench(undefined, getCar('bmv-m3-e36'));
    let shifts = 0;
    let gear = vehicle.gear;
    for (let i = 0; i < 4 / STEP; i++) {
      run({ throttle: 1, steer: 1 }, STEP);
      if (vehicle.gear !== gear) shifts++;
      gear = vehicle.gear;
    }
    expect(shifts).toBeLessThan(5);
  });

  it('al frenar girando, la zaga de un tracción total acompaña sin llegar al trompo', () => {
    const { vehicle, run } = bench(undefined, getCar('subaro-impresa-n4'));
    while (vehicle.speed < 20) run({ throttle: 1 }, STEP);
    run({ steer: 1, throttle: 0.5 }, 0.8);
    let most = 0;
    for (let i = 0; i < 0.7 / STEP; i++) {
      run({ steer: 1, brake: 1 }, STEP);
      const v = vehicle.body.linvel();
      const f = vehicle.forward;
      most = Math.max(most, Math.abs(Math.atan2(v.x * -f.z + v.z * f.x, v.x * f.x + v.z * f.z)));
    }
    expect(most * 57.3).toBeGreaterThan(3);
    expect(most * 57.3).toBeLessThan(25);
  });
});

it('cortar una curva con las cuatro ruedas fuera se sanciona, sea cual sea su radio; pisar el borde no', () => {
  const data = sprint(2);
  const { track } = data;
  const corner = track.corners.find((c) => c.s0 > track.startS + 40 && Math.abs(c.angle) > 30)!;
  const penalty = (beyond: number) => {
    const sim = new Simulation({ data, car: CARS[0], condition: 'seco', tyre: 'asfalto', automatic: true, assist: 0, damage: 0 });
    while (sim.session.phase !== 'running') sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    while (sim.session.s < corner.s0 - 5) sim.step(autopilot(sim, 5));
    const at = track.at((corner.s0 + corner.s1) / 2);
    const off = (at.width / 2 + beyond) * Math.sign(corner.angle);
    const from = sim.session.penaltyTime;
    sim.vehicle.body.setTranslation({ x: at.x - Math.cos(at.h) * off, y: at.y + 0.6, z: at.z + Math.sin(at.h) * off }, true);
    sim.trackIndex = track.at((corner.s0 + corner.s1) / 2).i;
    sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    const { offset } = sim;
    const got = sim.session.penaltyTime - from;
    sim.dispose();
    return { got, offset: Math.abs(offset) - at.width / 2 };
  };
  const out = penalty(1.3);
  expect(out.offset).toBeGreaterThan(0.8);
  expect(out.got).toBe(5);
  expect(penalty(0.3).got).toBe(0);
});
