import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { getCar } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics, type StageData } from '../src/game/engine/world';
import { arrivals, RacePath, standings } from '../src/game/replay/field';
import { pack } from '../src/game/replay/pack';
import { cutFiles } from '../src/game/stages/cut';
import { SPRINTS } from '../src/data/stages';
import { readStage } from './stage-files';

/** Repetición conjunta de una jornada: tres pilotos reales de la simulación, y uno que se queda por el camino. */
describe('todos los participantes a la vez', () => {
  let data: StageData;
  let runs: { id: string; name: string; carId: string; total: number | null; data: string; path: RacePath }[];
  beforeAll(async () => {
    await initPhysics();
    const def = SPRINTS[0];
    data = buildStageData(getStage(def.id), cutFiles(readStage(def.base!), def.from!, def.lengthM));
    const drive = (carId: string, grip: number, until = Infinity) => {
      const sim = new Simulation({ data, car: { ...getCar(carId), grip }, condition: 'seco', tyre: 'asfalto', automatic: true });
      while (sim.session.phase !== 'finished' && sim.session.driveTime < until) sim.step(autopilot(sim));
      const out = { data: sim.recorder.encode(), total: sim.session.result?.total ?? null };
      sim.dispose();
      return out;
    };
    const raw = [
      { id: 'a', name: 'Dácil', carId: 'renolt-klio-r3', ...drive('renolt-klio-r3', 0.98) },
      { id: 'b', name: 'Nira', carId: 'fort-siera-cosword', ...drive('fort-siera-cosword', 1.1) },
      { id: 'c', name: 'Yeray', carId: 'opol-manda-400', ...drive('opol-manda-400', 1.04) },
      { id: 'd', name: 'Airam', carId: 'susuki-zwift-n2', ...drive('susuki-zwift-n2', 1.1, 22) },
    ];
    const slots = arrivals(raw.map((r) => ({ total: r.total, frames: r.data.length ? new RacePath(r.data, data.track, null).frames.length : 0 })));
    runs = raw.map((r, i) => ({ ...r, path: new RacePath(r.data, data.track, slots[i]) }));
    if (process.env.JORNADA) {
      writeFileSync(process.env.JORNADA, JSON.stringify({
        day: { n: 3, sprint_id: def.id, condition: 'seco', hour: 'dia', closed: true }, missing: ['Guayarmina'],
        runs: await Promise.all(raw.map(async (r) => ({ user_id: r.id, name: r.name, car_id: r.carId, total_ms: r.total && Math.round(r.total * 1000), data: await pack(r.data), look: null }))),
      }));
    }
  }, 60000);

  it('salen juntos y acaban en el orden de sus tiempos, con el abandono al final', () => {
    expect(standings(runs, 0).every((r) => r.gap < 0.2 && r.state === 'corre')).toBe(true);
    const end = standings(runs, 500);
    const byTime = [...runs].filter((r) => r.total !== null).sort((a, b) => a.total! - b.total!).map((r) => r.id);
    expect(end.map((r) => r.id)).toEqual([...byTime, 'd']);
    expect(end.at(-1)!.state).toBe('fuera');
    expect(end[1].gap).toBeCloseTo(end[1].total! - end[0].total!, 5);
  });

  it('en carrera manda el que va más lejos, y la diferencia es el tiempo que le saca en ese punto', () => {
    const now = standings(runs, 15);
    const s = now.map((r) => runs.find((x) => x.id === r.id)!.path.distanceAt(15));
    expect([...s].sort((a, b) => b - a)).toEqual(s);
    const lead = runs.find((x) => x.id === now[0].id)!.path;
    now.slice(1).forEach((r, i) => expect(lead.timeAt(s[i + 1])!).toBeCloseTo(15 - r.gap, 3));
    // El que se quedó parado baja al último en cuanto se detiene.
    expect(standings(runs, 24).at(-1)!.id).toBe('d');
  });

  it('con penalización cuenta el tiempo total, no quién cruzó antes', () => {
    const slow = runs.map((r) => (r.id === 'b' ? { ...r, total: r.total! + 60 } : r));
    expect(standings(slow, 500).filter((r) => r.state === 'meta').at(-1)!.id).toBe('b');
  });

  it('pasada la meta frenan sin saltos y no se amontonan', () => {
    const done = runs.filter((r) => r.total !== null);
    const [p, last, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const q = new THREE.Quaternion();
    const parked: THREE.Vector3[] = [];
    for (const r of done) {
      const from = r.path.duration - 1;
      r.path.sample(from, last, q, v);
      for (let t = from + 0.02; t < from + 14; t += 0.02) {
        r.path.sample(t, p, q, v);
        expect(p.distanceTo(last)).toBeLessThan(1.4); // 70 m/s: nadie da un salto
        last.copy(p);
      }
      expect(v.length()).toBeLessThan(0.2);
      const at = data.track.queryNear(p.x, p.z, data.track.at(data.track.finishS + 60).i, 80);
      expect(Math.abs(at.offset)).toBeLessThan(data.track.samples[at.index].width / 2);
      parked.push(p.clone());
    }
    for (const a of parked) for (const b of parked) if (a !== b) expect(a.distanceTo(b)).toBeGreaterThan(2);
    // Quien abandonó se queda donde se paró.
    const d = runs[3].path;
    d.sample(d.duration, last, q);
    d.sample(d.duration + 20, p, q, v);
    expect(p.distanceTo(last)).toBeLessThan(0.01);
  });
});
