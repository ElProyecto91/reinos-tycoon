import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CARS, getCar } from '../src/data/cars';
import { SPRINTS } from '../src/data/stages';
import { keyMap, moved, NO_BINDS, snapshot, withKey, withPad, type Binds, type Target } from '../src/game/controls/binds';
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
  it('el botón de gas sube a fondo en un cuarto de segundo, en medio girando, y se suelta al instante', () => {
    const input = new InputManager();
    input.press('throttle', true);
    const first = input.read(STEP).throttle;
    expect(first).toBeGreaterThan(0.3);
    expect(first).toBeLessThan(0.5);
    let t = STEP;
    while (input.read(STEP).throttle < 1) t += STEP;
    expect(t).toBeLessThan(0.35);
    const turning = new InputManager();
    turning.press('throttle', true);
    turning.press('left', true);
    let slow = 0;
    while (turning.read(STEP).throttle < 1) slow += STEP;
    expect(slow).toBeGreaterThan(0.45);
    expect(slow).toBeLessThan(0.7);
    input.press('throttle', false);
    for (let i = 0; i < 0.15 / STEP; i++) input.read(STEP);
    expect(input.read(STEP).throttle).toBe(0);
    input.press('brake', true);
    expect(input.read(STEP).brake).toBe(1);
  });

  it('el botón de freno afloja al girar para que el coche gire, y parado pisa entero', () => {
    const input = new InputManager();
    const press = (speed: number) => { for (let i = 0; i < 0.3 / STEP; i++) input.read(STEP, speed); return input.read(STEP, speed).brake; };
    input.press('brake', true);
    expect(press(20)).toBe(1);
    input.press('left', true);
    expect(press(20)).toBe(0.5);
    expect(press(0)).toBe(1);
    input.press('left', false);
    expect(press(20)).toBe(1);
    // Quien lleva pedal con recorrido decide: no se le toca.
    input.press('brake', false);
    input.press('left', true);
    input.slide('brake', 0.9);
    expect(press(20)).toBe(0.9);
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

describe('teclas, mandos y volantes a medida', () => {
  const pad = (id: string, axes: number[], pressed: number[] = [], mapping = '') => ({ id, axes, mapping, connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) }) as unknown as Gamepad;
  const connect = (...list: Gamepad[]) => vi.stubGlobal('navigator', { getGamepads: () => list });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('una tecla nueva quita la suya a lo que la usaba, y Esc siempre es pausa', () => {
    const b = withKey(NO_BINDS, 'handbrake', 'KeyW');
    const map = keyMap(b);
    expect([map.get('KeyW'), map.get('ArrowUp'), map.get('Space'), map.get('Escape')]).toEqual(['handbrake', 'throttle', undefined, 'pause']);
    expect(keyMap(withKey(b, 'camera', 'Escape')).get('Escape')).toBe('pause');
  });

  it('sin tocar nada, un mando normal conduce como siempre', () => {
    connect(pad('Xbox', [0.6, 0, 0, 0], [7, 0], 'standard'));
    const got: string[] = [];
    const input = new InputManager();
    input.onAction = (a) => got.push(a);
    expect(input.read(STEP)).toMatchObject({ throttle: 1, brake: 0, handbrake: true });
    expect(input.read(STEP).steer).toBeCloseTo(((0.6 - 0.08) / 0.92) ** 1.3, 6);
    connect(pad('Xbox', [0.05, 0], [9], 'standard'));
    expect(input.read(STEP).steer).toBe(0);
    input.read(STEP);
    expect(got).toEqual(['pause']);
  });

  it('un volante con los pedales aparte se aprende moviéndolo', () => {
    const wheel = (x: number) => pad('Volante', [x]);
    const pedals = (gas: number, brake: number) => pad('Pedales', [gas, brake]);
    let binds: Binds = NO_BINDS;
    const learn = (target: Target, ...frames: Gamepad[][]) => {
      const rest = snapshot(frames[0]);
      for (const f of frames.slice(1)) {
        const found = moved(f, rest, target === 'throttle' || target === 'brake');
        if (found) { binds = withPad(binds, target, found, f[0].id); return; }
      }
      throw new Error(`no aprende ${target}`);
    };
    learn('left', [wheel(0), pedals(0, 0)], [wheel(-0.3), pedals(0, 0)], [wheel(-0.7), pedals(0, 0)]);
    // El gas dice 0 hasta que se pisa: entonces aparece su reposo (1) y baja hasta −1.
    learn('throttle', [wheel(0), pedals(0, 0)], [wheel(0), pedals(0.98, 0)], [wheel(0), pedals(0.2, 0)]);
    learn('brake', [wheel(0), pedals(1, 1)], [wheel(0), pedals(1, 0.3)]);
    const read = (x: number, gas: number, brake: number) => { connect(wheel(x), pedals(gas, brake)); return new InputManager(binds).read(STEP); };
    expect(read(0, 1, 1)).toMatchObject({ steer: 0, throttle: 0, brake: 0 });
    expect(read(0.5, -1, 1)).toMatchObject({ throttle: 1, brake: 0 });
    expect(read(0.5, 1, 1).steer).toBeCloseTo(0.49, 2);
    expect(read(-1, 1, 0)).toMatchObject({ steer: -1, throttle: 0 });
    expect(read(-1, 1, 0).brake).toBeCloseTo(0.485, 2);
  });

  it('un botón solo hace una cosa', () => {
    const b = withPad(NO_BINDS, 'throttle', { pad: 'Xbox', button: 0 }, 'Xbox');
    connect(pad('Xbox', [0, 0], [0], 'standard'));
    expect(new InputManager(b).read(STEP)).toMatchObject({ throttle: 1, handbrake: false });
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

  it('con botones, frenar y girar a la vez hace girar el coche, no seguir recto', () => {
    for (const id of ['peugiot-208-r4', 'toyoda-yariz-r2', 'bmv-m3-e30']) {
      const turn = (soft: boolean) => {
        const { vehicle, run } = bench(undefined, getCar(id));
        while (vehicle.speed < 17) run({ throttle: 1 }, STEP);
        const input = new InputManager();
        input.press('brake', true);
        input.press('left', true);
        let angle = 0;
        for (let i = 0; i < 0.8 / STEP; i++) {
          const a = input.read(STEP, vehicle.speed);
          run(soft ? a : { ...a, brake: 1 }, STEP);
          angle += vehicle.body.angvel().y * STEP;
        }
        return angle * 57.3;
      };
      expect(turn(true), id).toBeGreaterThan(27);
      // Pisando a fondo con un pedal también gira, aunque menos.
      expect(turn(false), id).toBeGreaterThan(22);
      expect(turn(true), id).toBeGreaterThan(turn(false));
    }
  });

  it('una curva de 90 grados a 50 km/h sale en menos de dos segundos, con cualquier coche', () => {
    for (const car of CARS) {
      const { vehicle, run } = bench(undefined, car, 0);
      while (vehicle.speed * 3.6 < 50) run({ throttle: 1 }, STEP);
      let angle = 0;
      let t = 0;
      for (; angle < 90 && t < 5; t += STEP) {
        run({ steer: 1, throttle: 0.2 }, STEP);
        angle -= vehicle.body.angvel().y * STEP * 57.3;
      }
      expect(t, car.id).toBeLessThan(2);
    }
  });

  it('sin ayudas, al soltar el volante el coche se endereza en vez de seguir cruzado', () => {
    const { vehicle, run } = bench(undefined, getCar('peugiot-208-r4'), 0);
    while (vehicle.speed * 3.6 < 110) run({ throttle: 1 }, STEP);
    run({ steer: 1, throttle: 0.3 }, 0.5);
    expect(Math.abs(vehicle.body.angvel().y)).toBeGreaterThan(0.4);
    run({ throttle: 0.3 }, 1);
    expect(Math.abs(vehicle.body.angvel().y)).toBeLessThan(0.08);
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
