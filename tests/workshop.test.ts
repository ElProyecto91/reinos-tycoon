import { existsSync, readFileSync, statSync } from 'node:fs';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HEARD, pause } from '../src/game/audio/workshopSound';
import { cutOut } from '../src/game/vehicles/body/cut';
import { noWear, PARTS } from '../src/game/vehicles/damage';
import { ROOM } from '../src/game/vehicles/hall';
import { Orbit, type Box, type Shot } from '../src/game/vehicles/orbit';
import { POSTS, postsFor } from '../src/game/vehicles/workshopCrew';

const CAR: Box = { min: [-0.95, 0, -2.1], max: [0.95, 1.5, 2.1] };
const START: Shot = { at: [0, 0.7, 0], turn: 0.6, tilt: 0.2, far: 5 };
const within = (b: Box, v: THREE.Vector3, air = 0) => v.toArray().every((c, i) => c > b.min[i] - air && c < b.max[i] + air);

describe('cámara del taller', () => {
  it('ni atraviesa el coche ni sale de la nave, se haga lo que se haga', () => {
    const o = new Orbit(START, ROOM, CAR);
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 6000; i++) {
      const r = rand();
      if (r < 0.1) o.drag((rand() - 0.5) * 3, (rand() - 0.5) * 2);
      else if (r < 0.2) o.pinch(0.5 + rand());
      else if (r < 0.22) o.go({ at: [(rand() - 0.5) * 1.6, rand() * 1.2, (rand() - 0.5) * 3.6], turn: rand() * 12 - 6, tilt: rand() * 1.1, far: rand() * 9 });
      o.update(1 / 30);
      expect(within(CAR, o.eye, 0.1)).toBe(false);
      expect(within(ROOM, o.eye, 0.01)).toBe(true);
    }
  });
  it('llega al encuadre por el camino más corto', () => {
    const o = new Orbit({ ...START, turn: 3 }, ROOM, CAR);
    o.go({ ...START, turn: -3 });
    expect(o.shot.turn).toBeCloseTo(-3 + Math.PI * 2);
    for (let i = 0; i < 300; i++) o.update(1 / 30);
    expect(o.target.toArray()).toEqual(START.at.map((v) => expect.closeTo(v, 3)));
  });
  it('el zum tiene tope y avisa al llegar', () => {
    const o = new Orbit(START, ROOM, CAR);
    for (let i = 0; i < 20; i++) o.pinch(0.8);
    expect(o.pinch(0.8)).toBe(false);
    expect(o.pinch(1.2)).toBe(true);
  });
});

describe('equipo del taller', () => {
  it('cada pieza tiene un puesto y suena a lo que se hace en él', () => {
    for (const p of PARTS) expect(HEARD[POSTS[p]].length, p).toBeGreaterThan(0);
  });
  it('empieza por lo más dañado y no repite puesto', () => {
    const wear = { ...noWear(), motor: 0.2, radiador: 0.9, carroceria: 0.5, frenos_del: 0.3, neumaticos: 0.4 };
    expect(postsFor(['motor', 'radiador', 'carroceria', 'frenos_del', 'neumaticos'], wear, 3)).toEqual(['motor', 'chapa', 'delante']);
    expect(postsFor(['motor', 'radiador', 'carroceria'], wear, 1)).toEqual(['motor']);
    expect(postsFor([], wear, 3)).toEqual([]);
  });
  it('los ruidos dejan silencio entre uno y otro', () => {
    expect(pause(true, 0)).toBeGreaterThan(2);
    expect(pause(false, 0)).toBeGreaterThan(pause(true, 0));
  });
});

describe('chapa que se abre', () => {
  it('corta por el contorno sin perder superficie', () => {
    const sheet = new THREE.PlaneGeometry(2, 2, 7, 5);
    const { inside, rest } = cutOut(sheet, [[-0.5, -0.4], [0.6, -0.4], [0.6, 0.5], [-0.5, 0.5]], (x, y) => [x, y], () => false);
    const area = (g: THREE.BufferGeometry) => {
      const p = g.getAttribute('position');
      const v = [0, 1, 2].map(() => new THREE.Vector3());
      let sum = 0;
      for (let i = 0; i < p.count; i += 3) sum += new THREE.Triangle(...(v.map((w, k) => w.fromBufferAttribute(p, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])).getArea();
      return sum;
    };
    expect(area(inside)).toBeCloseTo(1.1 * 0.9, 4);
    expect(area(inside) + area(rest)).toBeCloseTo(4, 4);
  });
});

describe('ficheros de la nave', () => {
  it('la malla se abre, cabe en su caja y pesa lo previsto', async () => {
    await MeshoptDecoder.ready;
    const index = JSON.parse(readFileSync('public/taller/nave.json', 'utf8')) as { mallas: Record<string, { vertices: number[]; caras: number[] }> };
    const bin = readFileSync('public/taller/nave.bin');
    expect(Object.keys(index.mallas)).toEqual(['suelo', 'sala', 'utillaje']);
    for (const [name, m] of Object.entries(index.mallas)) {
      const [at, size, count] = m.vertices;
      const rows = new Uint8Array(count * 16);
      MeshoptDecoder.decodeVertexBuffer(rows, count, 16, bin.subarray(at, at + size));
      const faces = new Uint8Array(m.caras[2] * 4);
      MeshoptDecoder.decodeIndexBuffer(faces, m.caras[2], 4, bin.subarray(m.caras[0], m.caras[0] + m.caras[1]));
      expect(Math.max(...[...new Uint32Array(faces.buffer)].slice(0, 90_000)), name).toBeLessThan(count);
      for (const f of [`${name}.webp`, `hd/${name}.webp`]) expect(existsSync(`public/taller/${f}`), f).toBe(true);
    }
    const tris = Object.values(index.mallas).reduce((s, m) => s + m.caras[2] / 3, 0);
    expect(tris).toBeLessThan(110_000);
    const all = ['nave.bin', 'nave.json', 'suelo.webp', 'sala.webp', 'utillaje.webp', 'entorno.webp'].reduce((s, f) => s + statSync(`public/taller/${f}`).size, 0);
    expect(all).toBeLessThan(1.8e6);
  });
  it('el índice de sonidos tiene todas las herramientas', () => {
    const index = JSON.parse(readFileSync('public/sonidos/taller.json', 'utf8')) as Record<string, number[][]>;
    for (const k of ['fondo', ...Object.values(HEARD).flat()]) expect(index[k]?.length, k).toBeGreaterThan(0);
  });
});
