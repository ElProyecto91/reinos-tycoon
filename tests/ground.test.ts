import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { oneDraw } from '../src/game/world/ground';

describe('varias piezas en un solo dibujo', () => {
  const { mesh, parts } = oneDraw([0, 5, 10].map((x) => new THREE.PlaneGeometry(1, 1).translate(x, 0, 0)), new THREE.MeshBasicMaterial());
  /** Centro de las piezas que se ven, disparando un rayo a cada una. */
  const seen = () => [0, 5, 10].filter((x) => new THREE.Raycaster(new THREE.Vector3(x, 0.1, 5), new THREE.Vector3(0, 0, -1)).intersectObject(mesh).length);

  it('cada pieza se apaga y se enciende sin tocar las demás', () => {
    const whole = Array.from(mesh.geometry.index!.array);
    expect(seen()).toEqual([0, 5, 10]);
    parts[1].visible = false;
    expect(seen()).toEqual([0, 10]);
    parts[0].visible = false;
    parts[1].visible = true;
    expect(seen()).toEqual([5, 10]);
    parts[0].visible = true;
    expect(Array.from(mesh.geometry.index!.array)).toEqual(whole);
  });

  it('solo se reenvía a la tarjeta lo que cambia', () => {
    const index = mesh.geometry.index!;
    index.clearUpdateRanges();
    const before = index.version;
    parts[2].visible = true;
    expect(index.version).toBe(before);
    parts[2].visible = false;
    expect(index.updateRanges).toEqual([{ start: 12, count: 6 }]);
    expect(index.version).toBe(before + 1);
  });
});
