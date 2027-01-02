import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { SPRINTS } from '../src/data/stages';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { cutFiles } from '../src/game/stages/cut';
import { Flight } from '../src/game/world/drone';
import { readStage } from './stage-files';

const DT = 1 / 60;

describe('dron', () => {
  beforeAll(initPhysics);
  const stage = (i: number) => {
    const def = SPRINTS[i];
    return buildStageData(def, cutFiles(readStage(def.base!), def.from!, def.lengthM));
  };

  it('acompaña al coche sin acercarse al suelo ni a las casas, y sin tirones', () => {
    for (const i of [0, 7, 15]) {
      const data = stage(i);
      const { track, terrain, houses } = data;
      const flight = new Flight(data);
      const before = new THREE.Vector3();
      for (let t = 0, s = track.startS; s < track.finishS; t += DT) {
        const speed = Math.min(32, t * 5);
        s += speed * DT;
        flight.update(DT, s, speed);
        const p = flight.position;
        expect(p.y - 0.75 - terrain.height(p.x, p.z), `suelo en ${SPRINTS[i].id} ${s | 0}`).toBeGreaterThan(4);
        for (const h of houses) if (Math.hypot(h.x - p.x, h.z - p.z) < Math.min(h.w, h.d) / 2 + 1) expect(p.y - 0.75, `casa en ${SPRINTS[i].id} ${s | 0}`).toBeGreaterThan(h.y + h.h);
        const car = track.at(s);
        expect(Math.hypot(car.x - p.x, car.z - p.z)).toBeLessThan(75);
        if (t) expect(p.distanceTo(before) / DT, `tirón en ${SPRINTS[i].id} ${s | 0}`).toBeLessThan(60);
        before.copy(p);
      }
    }
  });

  it('con el coche parado da la vuelta entera a su alrededor', () => {
    const data = stage(0);
    const flight = new Flight(data);
    const car = data.track.at(data.track.startS + 40);
    const sectors = new Set<number>();
    for (let t = 0; t < 16; t += DT) {
      flight.update(DT, car.s, 0);
      const { x, z } = flight.position;
      expect(Math.hypot(x - car.x, z - car.z)).toBeGreaterThan(4);
      sectors.add(Math.floor(((Math.atan2(x - car.x, z - car.z) + Math.PI) / (2 * Math.PI)) * 7.999));
    }
    expect(sectors.size).toBe(8);
  });

  it('en pausa no se mueve, y tras un salto aparece ya colocado', () => {
    const data = stage(0);
    const flight = new Flight(data);
    flight.update(DT, data.track.startS, 0);
    const at = flight.position.clone();
    flight.update(0, data.track.startS, 0);
    expect(flight.position.equals(at)).toBe(true);
    const s = data.track.finishS - 200;
    flight.update(DT, s, 20);
    const car = data.track.at(s);
    expect(Math.hypot(flight.position.x - car.x, flight.position.z - car.z)).toBeLessThan(50);
  });
});
