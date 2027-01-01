import { beforeAll, describe, expect, it } from 'vitest';
import { getCar } from '../src/data/cars';
import { SPRINTS } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { STEP } from '../src/game/engine/session';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import type { Condition } from '../src/game/physics/surfaces';
import { cutFiles } from '../src/game/stages/cut';
import { NO_INPUT } from '../src/game/vehicles/vehicleSim';
import { readStage } from './stage-files';

beforeAll(initPhysics);

const sprint = (i: number) => {
  const sp = SPRINTS[i];
  return buildStageData(sp, cutFiles(readStage(sp.base!), sp.from!, sp.lengthM));
};
const make = (i: number, condition: Condition) =>
  new Simulation({ data: sprint(i), car: getCar(i % 2 ? 'subaro-impresa-n4' : 'peugiot-208-r4'), condition, tyre: 'asfalto', automatic: true, damage: 0 });

/** Acabada la carrera, con el gas a fondo: segundos hasta pararse y lo que se mueve en los seis siguientes. */
function rest(sim: Simulation) {
  const gas = { ...NO_INPUT, throttle: 1, steer: 1 };
  const { body } = sim.vehicle;
  const pace = () => { const v = body.linvel(); return Math.hypot(v.x, v.y, v.z); };
  let time = 0;
  for (; pace() > 0.1 && time < 15; time += STEP) sim.step(gas);
  const from = { ...body.translation() };
  let moved = 0;
  for (let t = 0; t < 6; t += STEP) {
    sim.step(gas);
    const p = body.translation();
    moved = Math.max(moved, Math.hypot(p.x - from.x, p.z - from.z));
  }
  return { time, moved };
}

describe('al acabar la carrera el coche se queda parado', () => {
  for (const [i, condition] of [[0, 'seco'], [25, 'mojado'], [48, 'seco'], [57, 'mojado']] as const) {
    it(`frena tras la meta en ${SPRINTS[i].id}, ${condition}`, () => {
      const sim = make(i, condition);
      for (let n = 0; sim.session.phase !== 'finished' && n < 120 * 120; n++) sim.step(autopilot(sim));
      expect(sim.session.phase).toBe('finished');
      const { time, moved } = rest(sim);
      expect(time).toBeLessThan(6);
      expect(moved).toBeLessThan(0.3);
      expect(Math.abs(sim.offset)).toBeLessThan(sim.config.data.track.samples[sim.trackIndex].width / 2);
      sim.dispose();
    }, 30000);
  }

  it('averiado también, aunque fuera marcha atrás', () => {
    for (const reverse of [false, true]) {
      const sim = make(0, 'seco');
      while (sim.session.phase === 'countdown') sim.step();
      for (let t = 0; t < 4; t += STEP) sim.step(reverse ? { ...NO_INPUT, brake: 1 } : autopilot(sim));
      expect(sim.vehicle.speed * (reverse ? -1 : 1)).toBeGreaterThan(2);
      sim.session.retire('motor');
      const { time, moved } = rest(sim);
      expect(time).toBeLessThan(12);
      expect(moved).toBeLessThan(0.3);
      sim.dispose();
    }
  }, 30000);
});
