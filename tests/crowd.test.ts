import { existsSync, readFileSync, statSync } from 'node:fs';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { buildStageData } from '../src/game/engine/world';
import { QUALITY } from '../src/game/engine/quality';
import type { Prop } from '../src/game/stages/scenery';
import { SHOULDER } from '../src/game/stages/track';
import { assignCast, BAGS, castOf, geometries, PEOPLE, performers, type PersonModel } from '../src/game/world/crowd';
import { pointsOf, worn, type Worn } from '../src/game/world/crowdGear';
import { ITEMS } from '../src/game/world/crowdItems';
import { readStage } from './stage-files';

type Chunk = [number, number, number, number];
const folders = [['gente', [...PEOPLE]], ['taller', ['mecanico_a', 'mecanico_b', 'jefe']]] as const;
const index = (folder: string) => JSON.parse(readFileSync(`public/${folder}/gente.json`, 'utf8'));

/** Un grupo como los que reparte scenery.ts: el primero vigila y los demás salen de la baraja. */
const group = (x0: number, count = 22) => Array.from({ length: count }, (_, n) => ({ kind: 'persona', x: x0 + n * 0.9, y: 0, z: (n * 7) % 5, s: 0, rot: 0, scale: 1, variant: n ? 1 + ((n * 5) % 13) : 0 }) as Prop);
const spots = Array.from({ length: 7 }, (_, g) => group(g * 100)).flat();

describe('público', () => {
  it('cada persona tiene su malla, sus láminas y las finas de calidad alta', () => {
    for (const [folder, names] of folders) {
      expect(Object.keys(index(folder).personas)).toEqual(names);
      for (const n of names) for (const f of [`${n}.bin`, `${n}.webp`, `${n}_n.webp`, `hd/${n}_n.webp`, `hd/${n}_cara.webp`]) expect(existsSync(`public/${folder}/${f}`), f).toBe(true);
    }
    // Lo que se guarda para jugar sin conexión tiene un tope.
    const size = PEOPLE.flatMap((n) => ['.bin', '.webp', '_n.webp'].map((e) => statSync(`public/gente/${n}${e}`).size)).reduce((a, b) => a + b, 0);
    expect(size).toBeLessThan(5.8e6);
  });

  it('las mallas se leen: triángulos dentro de rango, pesos completos y menos detalle en cada nivel', async () => {
    await MeshoptDecoder.ready;
    for (const [folder, names] of folders) {
      const { personas, huesos } = index(folder);
      for (const n of names) {
        const bin = new Uint8Array(readFileSync(`public/${folder}/${n}.bin`));
        const chunk = (name: string) => personas[n].trozos[name] as Chunk;
        const vertices = (name: string) => {
          const [offset, length, count, size] = chunk(name);
          const out = new Uint8Array(count * size);
          MeshoptDecoder.decodeVertexBuffer(out, count, size, bin.subarray(offset, offset + length));
          return out;
        };
        const total = chunk('pos')[2];
        let last = Infinity;
        for (const k of ['n0', 'n1', 'n2']) {
          const [offset, length, count, size] = chunk(k);
          const out = new Uint8Array(count * size);
          MeshoptDecoder.decodeIndexBuffer(out, count, size, bin.subarray(offset, offset + length));
          expect(Math.max(...new Uint16Array(out.buffer)), `${n} ${k}`).toBeLessThan(total);
          expect(count).toBeLessThan(last);
          last = count;
        }
        const [pull, joint] = [vertices('peso'), vertices('hueso')];
        for (let i = 0; i < pull.length; i += 4) if (pull[i] + pull[i + 1] + pull[i + 2] + pull[i + 3] !== 255) throw new Error(`${n}: los pesos no suman uno`);
        expect(Math.max(...joint)).toBeLessThan(huesos);
      }
    }
  });

  it('cada puesto lo ocupa quien toca, con cualquier calidad', () => {
    for (const quality of Object.values(QUALITY)) {
      const cast = castOf(quality);
      const names = assignCast(spots, cast.length).map((i) => cast[i]);
      expect(names.every(Boolean)).toBe(true);
      spots.forEach((p, i) => {
        if (p.variant === 0) expect(['comisario', 'comisaria']).toContain(names[i]);
        else expect(['comisario', 'comisaria']).not.toContain(names[i]);
      });
      // Prensa y sanitarios solo en la salida y la meta: los cuatro primeros grupos.
      names.slice(22 * 4).forEach((n) => expect(['prensa', 'sanitario', 'jefe', 'jefa']).not.toContain(n));
    }
    const all = assignCast(spots, PEOPLE.length).map((i) => PEOPLE[i]);
    for (const n of ['foto', 'prensa', 'sanitario', 'comisaria', 'jefe', 'jefa']) expect(all, n).toContain(n);
  });

  it('los gestos y los objetos existen, y quien trabaja no se disfraza', () => {
    const { segundos } = index('gente').gestos as { segundos: Record<'f' | 'm', number[]> };
    for (const p of performers(spots, PEOPLE.length)) {
      for (const g of [p.idle, p.cheer]) for (const sex of ['f', 'm'] as const) expect(segundos[sex][g]).toBeGreaterThan(0.5);
      if (p.item) expect(ITEMS[p.item]).toBeDefined();
      if (['comisario', 'comisaria', 'foto', 'prensa', 'sanitario'].includes(PEOPLE[p.who])) expect([p.cloth[3], p.mood[0]]).toEqual([0, 1]);
      if (['jefe', 'jefa'].includes(PEOPLE[p.who])) expect(p.gear).toBe('cascos');
    }
    expect(performers(spots, 24)).toEqual(performers(spots, 24));
  });

  it('las mochilas y los auriculares se ajustan a cada cuerpo', async () => {
    await MeshoptDecoder.ready;
    const { personas } = index('gente');
    const wearers: [number, Worn][] = [...[...BAGS, PEOPLE.indexOf('foto')].map((who): [number, Worn] => [who, 'mochila']), ...(['jefe', 'jefa'] as const).map((n): [number, Worn] => [PEOPLE.indexOf(n), 'cascos'])];
    for (const [who, gear] of wearers) {
      const name = PEOPLE[who];
      const person = { levels: geometries(new Uint8Array(readFileSync(`public/gente/${name}.bin`)), personas[name]), body: personas[name] } as PersonModel;
      const skin = pointsOf(person, gear === 'cascos' ? [5] : [1, 2, 3, 6, 16]);
      for (const g of worn(gear, person, who).parts()) {
        const { position, joint, pull } = g.attributes;
        expect(joint.count).toBe(position.count);
        for (let i = 0; i < position.count; i += 5) {
          const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
          // Pegado a la persona: la mochila sobresale, pero nada queda suelto en el aire.
          const near = Math.min(...skin.map((p) => Math.hypot(p.x - x, p.y - y, p.z - z)));
          expect(near, `${name} ${gear}`).toBeLessThan(gear === 'cascos' ? 0.09 : 0.27);
          expect(pull.getX(i) + pull.getY(i) + pull.getZ(i)).toBeLessThan(1.01);
          expect(joint.getX(i)).toBeLessThan(26);
        }
      }
    }
  });

  it.each(['valleseco-artenara', 'moya-galdar', 'la-salemera'])('en %s nadie pisa la calzada', (id) => {
    const def = STAGES.find((x) => x.id === id)!;
    const { props, track } = buildStageData(def, readStage(id));
    const crowd = props.filter((p) => p.kind === 'persona');
    expect(crowd.length).toBeGreaterThan(80);
    for (const p of crowd) {
      const near = track.nearest(p.x, p.z, 40)!;
      expect(near.dist - track.samples[near.index].width / 2 - SHOULDER).toBeGreaterThan(0.3);
    }
  });
});
