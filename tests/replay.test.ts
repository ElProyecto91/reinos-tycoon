import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { getCar } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { Director } from '../src/game/cameras/director';
import { autopilot } from '../src/game/engine/autopilot';
import { Simulation } from '../src/game/engine/simulation';
import { buildPhysicsWorld, buildStageData, initPhysics, type StageData } from '../src/game/engine/world';
import { pack, unpack } from '../src/game/replay/pack';
import { ReplayPath } from '../src/game/replay/path';
import { decodeReplay } from '../src/game/replay/recorder';
import { readStage } from './stage-files';

describe('repeticiones', () => {
  let data: StageData;
  let text = '';
  let splits: number[] = [];
  let drive = 0;
  beforeAll(async () => {
    await initPhysics();
    data = buildStageData(getStage('las-palmas'), readStage('las-palmas'));
    const sim = new Simulation({ data, car: getCar('peugiot-208-r4'), condition: 'seco', tyre: 'asfalto', automatic: true });
    while (sim.session.phase !== 'finished') sim.step(autopilot(sim));
    for (let i = 0; i < 240; i++) sim.step();
    text = sim.recorder.encode();
    ({ splits, driveTime: drive } = sim.session.result!);
    sim.dispose();
  }, 60000);

  it('comprimir no pierde nada y ahorra espacio', async () => {
    const small = await pack(text);
    console.log('repetición', text.length, '→', small.length);
    expect(small).toMatch(/^gz:[0-9A-Za-z+/=]+$/);
    expect(small.length).toBeLessThan(text.length * 0.65);
    expect(await unpack(small)).toBe(text);
    expect(await unpack(text)).toBe(text);
  });

  it('una grabación estropeada no rompe nada', async () => {
    expect(decodeReplay('1,2,%%,4')).toEqual([]);
    await expect(unpack('gz:AAAA')).rejects.toBeDefined();
  });

  it('el tiempo de paso coincide con los parciales y con la meta', () => {
    const path = new ReplayPath(text, data.track);
    const { track } = data;
    expect(path.duration).toBeGreaterThan(drive + 1.5);
    splits.slice(0, -1).forEach((t, i) => expect(path.timeAt(track.startS + 1000 * (i + 1))!).toBeCloseTo(t, 0));
    expect(Math.abs(path.timeAt(track.finishS)! - drive)).toBeLessThan(0.25);
    expect(path.timeAt(track.length + 500)).toBeNull();
    expect(path.distanceAt(path.timeAt(1500)!)).toBeCloseTo(1500, 0);
  });

  it('se mueve sin tirones entre fotogramas grabados', () => {
    const path = new ReplayPath(text, data.track);
    const [p, last, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const q = new THREE.Quaternion();
    let worst = 0;
    path.sample(20, last, q);
    for (let t = 20 + 1 / 60; t < 60; t += 1 / 60) {
      path.sample(t, p, q, v);
      worst = Math.max(worst, Math.abs(p.distanceTo(last) * 60 - v.length()));
      last.copy(p);
    }
    expect(worst).toBeLessThan(2.5);
  });

  it('en la repetición el coche rueda con marcha, giro y ruedas en el suelo', () => {
    const sim = new Simulation({ data, car: getCar('peugiot-208-r4'), condition: 'seco', tyre: 'asfalto', automatic: true });
    sim.step();
    const path = new ReplayPath(text, data.track);
    const [p, v] = [new THREE.Vector3(), new THREE.Vector3()];
    const q = new THREE.Quaternion();
    let ground = 0;
    let top = 0;
    let n = 0;
    for (let t = 5; t < drive; t += 1 / 30) {
      path.sample(t, p, q, v);
      sim.follow(path.distanceAt(t));
      sim.vehicle.mimic(p, q, v, 0, 1 / 30);
      ground += sim.vehicle.wheels.filter((w) => w.contact).length / 4;
      top = Math.max(top, sim.vehicle.gear);
      n++;
    }
    expect(ground / n).toBeGreaterThan(0.95);
    expect(top).toBeGreaterThanOrEqual(3);
    sim.dispose();
  });

  it('en las tomas de televisión casi nunca hay un muro o una casa delante del coche', () => {
    // Comprobación aparte: rayos contra los mismos sólidos con los que choca el coche.
    const world = buildPhysicsWorld(data);
    world.step();
    const camera = new THREE.PerspectiveCamera(50, 1.8);
    const director = new Director(camera, data);
    let hidden = 0;
    let n = 0;
    for (let s = data.track.startS; s < data.track.finishS; s += 5) {
      const at = data.track.at(s);
      const car = new THREE.Vector3(at.x, at.y + 0.9, at.z);
      if (!director.tv(car, s, 0.016)) continue;
      const to = car.clone().sub(camera.position);
      const far = to.length();
      to.normalize();
      const hit = world.castRay(new RAPIER.Ray(camera.position, to), far - 1.2, true);
      if (hit) hidden++;
      n++;
    }
    world.free();
    console.log('coche tapado en', hidden, 'de', n);
    expect(hidden / n).toBeLessThan(0.12);
  });

  it('hay cámara de televisión con vista en casi todo el tramo', () => {
    const director = new Director(new THREE.PerspectiveCamera(50, 1.8), data);
    let seen = 0;
    let n = 0;
    for (let s = data.track.startS; s < data.track.finishS; s += 55) {
      const at = data.track.at(s);
      if (director.tv(new THREE.Vector3(at.x, at.y + 0.5, at.z), s, 0.016)) seen++;
      n++;
    }
    console.log('cámaras de televisión', seen, 'de', n);
    expect(seen / n).toBeGreaterThan(0.7);
  });
});
