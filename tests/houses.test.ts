import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { CORNERS, spot, STOREY } from '../src/game/stages/footing';
import { buildHouses } from '../src/game/stages/scenery';
import { Terrain } from '../src/game/stages/terrain';
import { Track } from '../src/game/stages/track';
import { readStage } from './stage-files';

describe('ninguna ladera atraviesa una fachada', () => {
  it.each(STAGES)('$name', (def) => {
    const track = new Track(def.seed, readStage(def.id));
    const terrain = new Terrain(track);
    let worst = 0;
    let roofless = 0;
    let floating = 0;
    for (const h of buildHouses(track, terrain)) {
      for (const p of h.parts) {
        for (let side = 0; side < 4; side++) {
          // Pared ciega: no hay puertas ni ventanas que tapar.
          const blind = p.roof - p.base[side] < STOREY;
          const [a0, b0] = CORNERS[side];
          const [a1, b1] = CORNERS[(side + 1) % 4];
          const n = Math.ceil((side % 2 ? p.d : p.w) / 0.7);
          for (let i = 0; i <= n; i++) {
            const ground = terrain.drawn(...spot(p, a0 + ((a1 - a0) * i) / n, b0 + ((b1 - b0) * i) / n));
            if (!blind) worst = Math.max(worst, ground - p.base[side]);
            if (ground > p.roof - 1) roofless++;
            if (ground < p.bottom) floating++;
          }
        }
      }
    }
    expect(worst).toBeLessThan(0.3);
    expect([roofless, floating]).toEqual([0, 0]);
  });
});
