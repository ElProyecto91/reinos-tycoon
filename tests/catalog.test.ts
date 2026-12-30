import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { STAGES } from '../src/data/stages';
import { RaceSession } from '../src/game/engine/session';
import { Track } from '../src/game/stages/track';
import { readStage } from './stage-files';

const sql = readFileSync('supabase/migrations/20261230000300_catalogo.sql', 'utf8');

describe('el catálogo de la base de datos coincide con el juego', () => {
  it('coches', () => {
    for (const c of CARS) expect(sql).toContain(`('${c.id}', '${c.name}', '${c.category}', ${c.gears.at(-1)})`);
  });

  it('tramos construidos: longitud y número de parciales', () => {
    for (const s of STAGES.filter((x) => x.def)) {
      const track = new Track(s.def!.seed, readStage(s.id));
      expect(Math.round(track.finishS - track.startS)).toBe(s.def!.lengthM);
      const splits = new RaceSession(track).checkpoints.length + 1;
      expect(sql).toContain(`('${s.id}', '${s.name}', ${Math.round(track.finishS - track.startS)}, ${splits})`);
    }
  });
});
