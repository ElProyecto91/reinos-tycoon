import { beforeAll, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { SPRINTS } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import type { Condition } from '../src/game/physics/surfaces';
import { cutFiles } from '../src/game/stages/cut';
import { readStage } from './stage-files';

beforeAll(initPhysics);

const stages = [2, 30, 58].map((i) => SPRINTS[i % SPRINTS.length]);

/** Segundos que pierde de media cada coche frente al mejor en un tramo de liga, sin ayudas y con el mismo conductor. */
function gaps(condition: Condition, grip: number) {
  const times = CARS.map(() => 0);
  for (const sp of stages) {
    const data = buildStageData(sp, cutFiles(readStage(sp.base!), sp.from!, sp.lengthM));
    CARS.forEach((car, i) => {
      const sim = new Simulation({ data, car, condition, tyre: condition === 'seco' ? 'asfalto' : 'lluvia', automatic: true, assist: 0 });
      for (let n = 0; sim.session.phase !== 'finished' && n < 120 * 120; n++) sim.step(autopilot(sim, grip));
      times[i] += (sim.session.result?.total ?? Infinity) / stages.length;
      sim.dispose();
    });
  }
  const best = Math.min(...times);
  console.log(condition, CARS.map((c, i) => `${c.id} +${(times[i] - best).toFixed(2)} s`).join(' · '));
  return times.map((t) => t - best);
}

it('en seco ningún coche da ventaja', () => {
  expect(Math.max(...gaps('seco', 7.2))).toBeLessThan(0.5);
}, 180000);

it('en mojado, con neumático de lluvia, tampoco', () => {
  expect(Math.max(...gaps('mojado', 5.5))).toBeLessThan(1);
}, 180000);
