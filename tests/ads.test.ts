import { beforeAll, describe, expect, it } from 'vitest';
import { SPRINTS } from '../src/data/stages';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { cutFiles } from '../src/game/stages/cut';
import type { Prop } from '../src/game/stages/scenery';
import { SPONSOR_SHARE, sponsored } from '../src/game/world/ads';
import { readStage } from './stage-files';

/** El 30 % al cartel más cercano, sin dos seguidos ni más de cuatro ajenos entre uno y otro. */
function check(list: Prop[], name: string) {
  const ours = sponsored(list);
  expect(Math.abs(ours.size - list.length * SPONSOR_SHARE), name).toBeLessThanOrEqual(0.5);
  expect([...list].sort((a, b) => a.s - b.s).map((p) => (ours.has(p) ? 'S' : '-')).join(''), name).not.toMatch(/SS|-----/);
}

describe('carteles de Semitua', () => {
  beforeAll(initPhysics);

  it('son el 30 % haya los que haya', () => {
    for (let n = 0; n <= 200; n++) check(Array.from({ length: n }, (_, i) => ({ s: (i * 37) % 211 }) as Prop), `${n} carteles`);
  });

  it('y en tramos de verdad', () => {
    for (const def of SPRINTS.slice(0, 3)) {
      const { props } = buildStageData(def, cutFiles(readStage(def.base!), def.from!, def.lengthM));
      const list = props.filter((p) => p.kind === 'pancarta' || p.kind === 'valla');
      expect(list.length, def.id).toBeGreaterThan(3);
      check(list, def.id);
    }
  });
});
