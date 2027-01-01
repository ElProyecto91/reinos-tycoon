import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CARS } from '../src/data/cars';
import { ChaseCamera } from '../src/game/cameras/chaseCamera';
import { CAMERA_MODES, CAMERA_NAMES } from '../src/game/cameras/modes';
import { assistFor, homeCar, useSettings } from '../src/stores/settings';

const [a, b, c] = CARS.map((x) => x.id);

describe('coche de la portada', () => {
  it('manda el favorito; si no, el último elegido o corrido', () => {
    expect(homeCar({ carId: a, favorite: null, lastCar: null })).toEqual({ carId: a, why: 'ultimo' });
    expect(homeCar({ carId: a, favorite: null, lastCar: b })).toEqual({ carId: b, why: 'ultimo' });
    expect(homeCar({ carId: a, favorite: c, lastCar: b })).toEqual({ carId: c, why: 'favorito' });
  });
  it('ignora coches que ya no existen', () => {
    expect(homeCar({ carId: a, favorite: 'nada', lastCar: 'tampoco' }).carId).toBe(a);
  });
  it('elegir coche lo apunta como último; correr en un campeonato no cambia el elegido', () => {
    const { set } = useSettings.getState();
    set({ carId: b });
    expect(useSettings.getState().lastCar).toBe(b);
    set({ lastCar: c });
    expect(useSettings.getState().carId).toBe(b);
    expect(homeCar(useSettings.getState()).carId).toBe(c);
  });
});

describe('cámaras', () => {
  const mount = () => new THREE.Vector3(0.36, 0.6, 0.2);
  it('todas dan una imagen válida y las del coche van pegadas a él', () => {
    for (const mode of CAMERA_MODES) {
      expect(CAMERA_NAMES[mode]).toBeTruthy();
      const cam = new ChaseCamera();
      cam.mode = mode;
      cam.mounts = { eye: mount(), hood: mount(), bumper: mount(), side: mount() };
      const at = new THREE.Vector3(10, 5, 20);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
      for (let i = 0; i < 90; i++) cam.update(1 / 60, at, q, 20, new THREE.Vector3(Math.sin(0.7) * 20, 0, Math.cos(0.7) * 20), () => 0);
      const view = cam.camera.getWorldDirection(new THREE.Vector3());
      expect(view.x * Math.sin(0.7) + view.z * Math.cos(0.7), mode).toBeGreaterThan(0.9);
      if (['capo', 'interior', 'parachoques', 'lateral'].includes(mode)) expect(cam.camera.position.distanceTo(at)).toBeLessThan(1);
      else expect(cam.camera.position.distanceTo(at)).toBeGreaterThan(2);
    }
  });
});

it('en ligas y campeonatos nadie lleva ayudas, diga lo que diga su ajuste', () => {
  for (const level of ['altas', 'medias', 'ninguna'] as const) expect(assistFor(level, true)).toBe(0);
  expect(assistFor('altas')).toBe(1);
  expect(assistFor('medias')).toBeGreaterThan(0);
});
