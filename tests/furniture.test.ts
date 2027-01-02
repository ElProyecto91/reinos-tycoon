import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Prop } from '../src/game/stages/scenery';
import type { Terrain } from '../src/game/stages/terrain';
import { Furniture } from '../src/game/world/furniture';
import { instanced } from '../src/game/world/instancing';

const flat = { surface: () => 0 } as unknown as Terrain;
const prop = (kind: Prop['kind'], x: number, z: number, rot = 0): Prop => ({ kind, x, y: 0, z, rot, scale: 1, s: 0, variant: 0 });

describe('señales que se derriban', () => {
  const posts = [prop('baliza', 0, 10), prop('baliza', 6, 10)];
  const build = () => {
    const f = new Furniture(flat);
    const mesh = instanced(posts, new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial(), { rot: (p) => [p.rot, 0] });
    f.add(posts, mesh);
    const top = (i: number) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return new THREE.Vector3(0, 1, 0).applyMatrix4(m); };
    return { f, top };
  };

  it('cae hacia donde va el coche la que toca, y solo esa', () => {
    const { f, top } = build();
    expect(f.strike(0, 0.3, 2, 0, 0, 20)).toBe(0);
    expect(f.strike(0.5, 0.3, 8.5, 0, 0, 20)).toBeGreaterThan(0);
    // Ya en el suelo no vuelve a sonar.
    expect(f.strike(0.5, 0.3, 9, 0, 0, 20)).toBe(0);
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    expect(top(0).y).toBeLessThan(0.15);
    expect(top(0).z).toBeGreaterThan(10.9);
    expect(top(1).toArray()).toEqual([6, 1, 10]);
    f.reset();
    expect(top(0).distanceTo(new THREE.Vector3(0, 1, 10))).toBeLessThan(1e-5);
    expect(f.strike(0.5, 0.3, 8.5, 0, 0, 20)).toBeGreaterThan(0);
  });

  it('un coche casi parado, o que pasa por encima volando, no tira nada', () => {
    const { f } = build();
    expect(f.strike(0, 0.3, 9, 0, 0, 0.3)).toBe(0);
    expect(f.strike(0, 5, 9, 0, 0, 20)).toBe(0);
  });

  it('una pancarta ancha cae de cara aunque se roce por una punta, sin mover las demás', () => {
    const signs = [prop('valla', 20, 0), prop('pancarta', 0, 10), prop('pancarta', 0, 30)];
    const geo = new THREE.BufferGeometry();
    const quad = signs.flatMap((p) => [[-2, 1], [2, 1], [-2, 0], [2, 0]].flatMap(([x, y]) => [p.x + x, y, p.z]));
    geo.setAttribute('position', new THREE.Float32BufferAttribute(quad, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(signs.flatMap(() => [0, 1, 2, 3].flatMap(() => [0, 0, 1])), 3));
    const f = new Furniture(flat);
    f.addMerged(signs, new THREE.Mesh(geo), 4);
    // El coche pasa a 2,3 m del centro: solo toca la punta. La valla no se derriba: tiene patas de acero.
    expect(f.strike(20, 0.3, 0, 0, 0, 20)).toBe(0);
    expect(f.strike(2.3, 0.3, 9, 0, 0, 20)).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(geo.attributes.position as THREE.BufferAttribute, i);
    expect(at(4).y).toBeLessThan(0.15);
    expect(at(4).z).toBeGreaterThan(10.9);
    expect(at(6).distanceTo(new THREE.Vector3(-2, 0, 10))).toBeLessThan(1e-4);
    expect([...Array.from({ length: 4 }, (_, i) => at(i)), ...Array.from({ length: 4 }, (_, i) => at(8 + i))].flatMap((p) => p.toArray())).toEqual([...quad.slice(0, 12), ...quad.slice(24)]);
    f.reset();
    expect(at(4).distanceTo(new THREE.Vector3(-2, 1, 10))).toBeLessThan(1e-4);
  });
});
