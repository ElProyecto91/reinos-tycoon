import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { buildStageData } from '../src/game/engine/world';
import { SHOULDER } from '../src/game/stages/track';
import { dressStage } from '../src/game/world/stageScene';
import { native } from '../src/game/world/vegetation';
import { readStage } from './stage-files';

/** Lo que tiene tronco o piedra y no choca: ningún coche debería poder atravesarlo desde la carretera. */
const FAR = { drago: 10, platanera: 6, tunera: 2.6, pitera: 2.6, piton: 3.5 } as Record<string, number>;

// Un tramo por isla y ambiente; TODOS=1 los recorre todos.
const SOME = ['arucas-firgas-teror', 'maspalomas', 'aguamansa', 'la-salemera', 'las-indias', 'guatiza-haria'];

describe('paisaje propio de cada isla', () => {
  it.each(STAGES.filter((s) => !s.base && (process.env.TODOS || SOME.includes(s.id))).map((s) => [s.id, s] as const))('%s', (_, def) => {
    const data = buildStageData(def, readStage(def.id));
    const t = performance.now();
    const { flora, climate } = dressStage(data);
    const ms = performance.now() - t;
    const { track } = data;
    const count: Record<string, number> = {};
    for (const p of flora.plants) {
      count[p.kind] = (count[p.kind] ?? 0) + 1;
      const near = track.nearest(p.x, p.z, 40);
      if (near) expect(near.dist - track.samples[near.index].width / 2 - SHOULDER, p.kind).toBeGreaterThan(FAR[p.kind] ?? 0.6);
      expect(Number.isFinite(p.y)).toBe(true);
    }
    for (const b of [...flora.terraces, ...flora.pits]) {
      const near = track.nearest(b.x, b.z, 40);
      if (near) expect(near.dist - track.samples[near.index].width / 2 - SHOULDER).toBeGreaterThan(5.9);
    }
    // Adaptar las especies no mueve, quita ni añade nada: los choques del tramo son los mismos.
    const before = data.props.filter((p) => ['pino', 'laurel', 'palmera', 'roca'].includes(p.kind));
    const after = native(data.props, def.isla, () => climate.meanHumid);
    const solid = after.filter((p) => ['pino', 'laurel', 'arbol', 'palmera', 'roca'].includes(p.kind));
    expect(solid.map((p) => [p.x, p.y, p.z])).toEqual(before.map((p) => [p.x, p.y, p.z]));
    if (def.isla === 'lanzarote') {
      expect(flora.pits.length + (count.tunera ?? 0)).toBeGreaterThan(200);
      expect(count.helecho ?? 0).toBe(0);
      expect(after.some((p) => p.kind === 'cardon' || p.kind === 'brezo')).toBe(false);
    }
    const where = (kind: string) => flora.plants.filter((p) => p.kind === kind).map((p) => p.s).filter((_, i, a) => i === Math.floor(a.length / 3) || i === Math.floor(a.length * 0.7)).map(Math.round);
    console.log(def.id.padEnd(23), `${ms.toFixed(0)} ms`, 'humedad', climate.meanHumid.toFixed(2), 'plantas', flora.plants.length, 'de', data.props.length, 'muros', flora.terraces.length, 'hoyos', flora.pits.length, JSON.stringify(count), process.env.TODOS ? '' : JSON.stringify({ platanera: where('platanera'), vid: where('vid'), drago: where('drago'), tunera: where('tunera') }));
  });
});
