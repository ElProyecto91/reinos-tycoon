import { beforeAll, describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { STAGES } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { readStage } from './stage-files';

beforeAll(initPhysics);

// Se puede repartir entre varios procesos: PARTE=0/3, 1/3, 2/3.
const [part, of] = (process.env.PARTE ?? '0/1').split('/').map(Number);

describe('todos los tramos se pueden terminar', () => {
  it.each(STAGES.map((s, i) => [s.name, s, CARS[i % CARS.length]] as const).filter((_, i) => i % of === part))('%s', (_, def, car) => {
    const sim = new Simulation({ data: buildStageData(def, readStage(def.id)), car, condition: 'seco', tyre: 'asfalto', automatic: true });
    let resets = 0;
    for (let n = 0; sim.session.phase !== 'finished' && n < 120 * 2400; n++) {
      sim.step(autopilot(sim));
      for (const e of sim.events.splice(0)) if (e.type === 'penalty') resets++;
    }
    const t = sim.session.driveTime;
    console.log(def.id.padEnd(24), car.id.padEnd(20), sim.session.phase, `${Math.round(sim.session.s)} m`, `${t.toFixed(0)} s`, `${((def.lengthM / t) * 3.6).toFixed(0)} km/h`, 'penalizaciones', resets);
    expect(sim.session.phase).toBe('finished');
    sim.dispose();
  });
});
