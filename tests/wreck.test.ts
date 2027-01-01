import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { noWear, PARTS, type Wear } from '../src/game/vehicles/damage';
import { puddles } from '../src/game/vehicles/repair';
import { wreckage } from '../src/game/vehicles/wreck';

function car() {
  const shell = new THREE.Group();
  const wheels = [0, 1, 2, 3].map((i) => {
    const w = new THREE.Group();
    w.rotation.order = 'YXZ';
    w.position.set(i % 2 ? -0.7 : 0.7, 0, i < 2 ? 1.2 : -1.3);
    return w;
  });
  const lip = new THREE.Mesh();
  const pipe = new THREE.Object3D();
  pipe.name = 'escape';
  const mirror = new THREE.Object3D();
  mirror.userData.mirror = true;
  shell.add(lip, pipe, mirror);
  const disc = new THREE.MeshPhysicalMaterial({ color: '#888888' });
  const broken = { crack: { value: 0 }, dead: { value: 0 } };
  const wreck = wreckage(shell, wheels, lip, disc, 2.5, broken);
  /** Todo lo que se ve, en números: sirve para comparar dos estados. */
  const look = (w: Partial<Wear>) => {
    wreck.show({ ...noWear(), ...w });
    wheels.forEach((x) => x.updateMatrix());
    shell.updateMatrix();
    lip.updateMatrix();
    return [...wheels.flatMap((x) => x.matrix.elements), ...shell.matrix.elements, ...lip.matrix.elements, pipe.rotation.x, Number(mirror.visible), ...disc.color.toArray(), broken.crack.value, broken.dead.value].map((n) => Number(n.toFixed(5)) + 0);
  };
  return { look };
}

describe('averías a la vista', () => {
  it('cada pieza en estado crítico cambia algo del coche', () => {
    const { look } = car();
    const clean = look({});
    for (const p of PARTS) expect(look({ [p]: 0.9 }), p).not.toEqual(clean);
  });

  it('reparar deja el coche exactamente como salió', () => {
    const { look } = car();
    const clean = look({});
    look(Object.fromEntries(PARTS.map((p) => [p, 1])) as Wear);
    expect(look({})).toEqual(clean);
  });

  it('un roce leve no tuerce nada', () => {
    const { look } = car();
    const clean = look({});
    expect(look(Object.fromEntries(PARTS.map((p) => [p, 0.05])) as Wear)).toEqual(clean);
  });

  it('solo hay charcos si algo pierde líquido', () => {
    expect(puddles(noWear()).children).toHaveLength(0);
    expect(puddles({ ...noWear(), carroceria: 1, frenos_del: 1 }).children).toHaveLength(0);
    expect(puddles({ ...noWear(), radiador: 0.6, motor: 0.6, transmision: 0.6 }).children).toHaveLength(3);
  });
});
