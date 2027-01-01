import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Passing } from '../src/game/audio/passing';
import { ChaseCamera, rush } from '../src/game/cameras/chaseCamera';
import { getStage } from '../src/data/stages';
import { buildStageData } from '../src/game/engine/world';
import { readStage } from './stage-files';

const data = buildStageData(getStage('valleseco-artenara'), readStage());

/** Cámara siguiendo a un coche en línea recta hasta que se asienta. */
function settle(speed: number, effects = true) {
  const chase = new ChaseCamera();
  chase.shake = effects;
  chase.resize(16 / 9);
  const car = new THREE.Vector3(0, 0.5, 0);
  const velocity = new THREE.Vector3(0, 0, speed);
  for (let i = 0; i < 300; i++) {
    car.z += speed / 60;
    chase.update(1 / 60, car, new THREE.Quaternion(), speed, velocity, () => -10);
  }
  const back = car.z - chase.camera.position.z;
  return { back, up: chase.camera.position.y - car.y, fov: chase.camera.fov, size: 1 / (back * Math.tan((chase.camera.fov * Math.PI) / 360)) };
}

describe('sensación de velocidad', () => {
  it('crece con la velocidad, sin saltos y con tope', () => {
    expect(rush(0)).toBe(0);
    // A 60 km/h, la media de un tramo canario, ya se nota la mitad del efecto.
    expect(rush(60 / 3.6)).toBeGreaterThan(0.5);
    for (let v = 1; v < 44; v++) expect(rush(v) - rush(v - 1)).toBeGreaterThan(0);
    expect(rush(90)).toBe(1);
  });

  it('a más velocidad la cámara baja y abre el objetivo sin perder el coche de vista', () => {
    const [slow, fast] = [settle(5), settle(35)];
    expect(fast.fov - slow.fov).toBeGreaterThan(9);
    expect(fast.up).toBeLessThan(slow.up);
    expect(fast.back).toBeLessThan(8);
    expect(fast.size / slow.size).toBeGreaterThan(0.6);
  });

  it('quien se marea puede quitarla', () => {
    expect(settle(35, false).fov).toBeLessThan(settle(35).fov - 5);
  });

  it('cada objeto suena una vez al pasar, y volver atrás no repite', () => {
    const { track } = data;
    const p = new Passing(data);
    let n = 0;
    for (let s = 0; s < 3000; s += 0.5) {
      const at = track.at(s);
      if (p.update(s, at.x, at.z)) n++;
    }
    expect(n).toBeGreaterThan(60);
    const at = track.at(1000);
    expect(p.update(1000, at.x, at.z)).toBeNull();
  });

  it('los hitos de arista van en el arcén, fuera de la calzada', () => {
    const posts = data.props.filter((p) => p.kind === 'baliza');
    expect(posts.length).toBeGreaterThan(80);
    for (const p of posts) {
      const near = data.track.nearest(p.x, p.z, 40)!;
      expect(near.dist).toBeGreaterThan(data.track.samples[near.index].width / 2 + 0.7);
    }
  });
});
