import { beforeAll, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import type { Condition } from '../src/game/physics/surfaces';
import { readStage } from './stage-files';

beforeAll(initPhysics);

/** Tiempo de cada coche con el mismo conductor (el piloto automático), en porcentaje sobre el mejor. */
function gaps(stages: string[], condition: Condition) {
  const times = CARS.map((car) => stages.reduce((sum, id) => {
    const sim = new Simulation({ data: buildStageData(getStage(id), readStage(id)), car, condition, tyre: condition === 'seco' ? 'asfalto' : 'lluvia', automatic: true });
    for (let n = 0; sim.session.phase !== 'finished' && n < 120 * 600; n++) sim.step(autopilot(sim));
    const total = sim.session.result?.total ?? Infinity;
    sim.dispose();
    return sum + total;
  }, 0));
  const best = Math.min(...times);
  const out = Object.fromEntries(CARS.map((c, i) => [c.id, (times[i] / best - 1) * 100]));
  console.log(condition, Object.entries(out).map(([id, g]) => `${id} +${g.toFixed(2)} %`).join(' · '));
  return Object.values(out);
}

it('en seco ningún coche da ventaja', () => {
  expect(Math.max(...gaps(['las-palmas', 'maguez-arrieta'], 'seco'))).toBeLessThan(1);
}, 180000);

it('en mojado, con neumático de lluvia, las diferencias siguen siendo pequeñas', () => {
  expect(Math.max(...gaps(['las-palmas', 'maguez-arrieta'], 'mojado'))).toBeLessThan(4);
}, 180000);
