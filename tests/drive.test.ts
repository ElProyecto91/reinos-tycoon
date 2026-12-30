import { beforeAll, describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { STEP } from '../src/game/engine/session';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { readStage } from './stage-files';

const vallesecoArtenara = getStage('valleseco-artenara');

beforeAll(initPhysics);

describe('tramo completo con piloto automático', () => {
  for (const car of CARS) {
    it(`${car.name} completa el tramo`, () => {
      const sim = new Simulation({ data: buildStageData(vallesecoArtenara, readStage()), car, condition: 'seco', tyre: 'asfalto', automatic: true });
      let n = 0;
      const log: string[] = [];
      while (sim.session.phase !== 'finished' && n < 120 * 900) {
        sim.step(autopilot(sim));
        for (const e of sim.events.splice(0)) if (e.type === 'penalty') log.push(`${e.reason}@${Math.round(sim.session.s)}`);
        n++;
      }
      console.log(car.id, sim.session.phase, (sim.session.driveTime).toFixed(1), Math.round(sim.session.s), 'vmax', (sim.session.telemetry.maxSpeed * 3.6).toFixed(0), 'impacts', sim.session.telemetry.impacts, log.slice(0, 12).join(' '), 'sim s', (n * STEP).toFixed(0));
      expect(sim.session.phase).toBe('finished');
      sim.dispose();
    });
  }
});
