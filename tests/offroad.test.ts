import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { readStage } from './stage-files';

const EXITS = 45;
const LIMIT = 120 * 24;

/** Un conductor sin maña: apunta a la carretera y, si no avanza, da marcha atrás. */
function drivers() {
  let stuck = 0;
  let back = 0;
  return (sim: Simulation, step: number) => {
    if (step < 60) return { throttle: 0, brake: 0, steer: 0, handbrake: false };
    const p = sim.vehicle.body.translation();
    const f = sim.vehicle.forward;
    const { track } = sim.config.data;
    const goal = track.at(track.samples[sim.trackIndex].s + 14);
    const dx = goal.x - p.x;
    const dz = goal.z - p.z;
    const steer = Math.max(-1, Math.min(1, Math.atan2(-dx * f.z + dz * f.x, dx * f.x + dz * f.z) * 2));
    stuck = Math.abs(sim.vehicle.speed) < 0.7 ? stuck + 1 : 0;
    if (stuck > 90 && back <= 0) back = 260;
    if (back-- > 0) return { throttle: 0, brake: 1, steer: -steer, handbrake: false };
    return { throttle: sim.vehicle.speed < 9 ? 0.8 : 0, brake: 0, steer, handbrake: false };
  };
}

describe('salirse de la carretera', () => {
  beforeAll(initPhysics);

  it.each(['valleseco-artenara', 'arona-vilaflor', 'aguamansa'])('%s: el coche no se hunde y puede volver conduciendo', (id) => {
    const data = buildStageData(getStage(id), readStage(id));
    const { samples } = data.track;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let exits = 0;
    let solved = 0;
    let sunk = 0;
    let immobile = 0;
    for (let n = 0; n < EXITS; n++) {
      const sim = new Simulation({ data, car: CARS[0], condition: 'seco', tyre: 'asfalto', automatic: true, assist: 0.6 });
      while (sim.session.phase !== 'running') sim.step();
      const i = 60 + Math.floor(random() * (samples.length - 260));
      const p = samples[i];
      const speed = 8 + random() * 18;
      const heading = p.h - (random() < 0.5 ? -1 : 1) * (0.35 + random() * 0.6);
      sim.trackIndex = i;
      sim['safeIndex'] = i;
      sim.vehicle.place(p.x, p.y, p.z, heading);
      sim.vehicle.body.setLinvel({ x: Math.sin(heading) * speed, y: 0, z: Math.cos(heading) * speed }, true);
      const drive = drivers();
      let left = false;
      let under = false;
      let ok = false;
      let lately = 0;
      for (let t = 0; t < LIMIT && !ok; t++) {
        const pos = sim.vehicle.body.translation();
        const half = samples[sim.trackIndex].width / 2;
        const off = Math.abs(sim.offset);
        left ||= off > half + 0.8;
        if (t > LIMIT - 120 * 8) lately = Math.max(lately, Math.abs(sim.vehicle.speed));
        const ray = new RAPIER.Ray({ x: pos.x, y: pos.y + 4, z: pos.z }, { x: 0, y: -1, z: 0 });
        const hit = sim.world.castRay(ray, 30, true, undefined, 0xffff0001, undefined, sim.vehicle.body);
        under ||= !hit || hit.timeOfImpact < 3.95;
        sim.events.length = 0;
        sim.step(drive(sim, t));
        const rescued = sim.events.some((e) => e.type === 'penalty' && e.reason === 'recuperacion');
        ok = rescued || (left && t > 240 && off < half && sim.vehicle.up.y > 0.8);
      }
      sim.dispose();
      if (!left) continue;
      exits++;
      if (ok) solved++;
      else if (lately < 1.5) immobile++;
      if (under) sunk++;
    }
    console.log(id, { exits, solved, sunk, immobile });
    expect(exits).toBeGreaterThan(8);
    expect(sunk).toBe(0);
    expect(immobile).toBe(0);
    // El resto sigue maniobrando al acabar el tiempo: este conductor no sabe rodear un guardarraíl.
    expect(solved / exits).toBeGreaterThanOrEqual(0.75);
  });
});
