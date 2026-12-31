import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { UPGRADES } from '../src/data/cars/upgrades';
import { SPRINTS, STAGES } from '../src/data/stages';
import { cutFiles } from '../src/game/stages/cut';
import { PARTS, RETIRE, VITAL } from '../src/game/vehicles/damage';
import { RaceSession } from '../src/game/engine/session';
import { Track } from '../src/game/stages/track';
import { readStage } from './stage-files';

const sql = readFileSync('supabase/migrations/20261230000300_catalogo.sql', 'utf8');

describe('el catálogo de la base de datos coincide con el juego', () => {
  it('coches', () => {
    for (const c of CARS) expect(sql).toContain(`('${c.id}', '${c.name}', '${c.category}', ${c.gears.at(-1)})`);
  });

  it('tramos construidos: longitud y número de parciales', () => {
    for (const s of STAGES) {
      const track = new Track(s.seed, readStage(s.id));
      expect(Math.round(track.finishS - track.startS)).toBe(s.lengthM);
      const splits = new RaceSession(track).checkpoints.length + 1;
      expect(sql).toContain(`('${s.id}', '${s.name}', ${Math.round(track.finishS - track.startS)}, ${splits})`);
    }
  });

  it('tramos cortos: recorte, tres sectores y tiempo de referencia entre 45 y 60 s', () => {
    const own = readFileSync('supabase/migrations/20261231000400_tramos_cortos.sql', 'utf8');
    expect(SPRINTS.length).toBeGreaterThanOrEqual(30);
    expect(own.match(/^ {2}\('/gm)).toHaveLength(SPRINTS.length);
    for (const s of SPRINTS) {
      const track = new Track(s.seed, cutFiles(readStage(s.base!), s.from!, s.lengthM));
      expect(Math.round(track.finishS - track.startS)).toBe(s.lengthM);
      expect(track.length).toBeGreaterThan(track.finishS + 100); // sitio para frenar tras la meta
      expect(track.startS).toBeGreaterThan(50);
      expect(new RaceSession(track).checkpoints).toHaveLength(2);
      expect(s.refS).toBeGreaterThan(45);
      expect(s.refS).toBeLessThan(60);
      expect(own).toContain(`('${s.id}', '${s.base}', ${s.lengthM}, 3, ${Math.round(s.refS * 1000)})`);
    }
  });

  it('piezas y mejoras de las ligas', () => {
    expect(readFileSync('supabase/migrations/20261231000200_diez_piezas.sql', 'utf8')).toContain(`array[${PARTS.map((p) => `'${p}'`).join(',')}]`);
    const own = readFileSync('supabase/migrations/20261231000300_ligas.sql', 'utf8');
    for (const u of UPGRADES) expect(own).toContain(`'${u.id}'`);
    expect(own).toContain(`array[${VITAL.map((p) => `'${p}'`).join(',')}]`);
    expect(own).toContain(`'roto' then ${RETIRE.roto!.limit} when c ->> 'retire' = 'critico' then ${RETIRE.critico!.limit} end`);
    const free = CARS.filter((c) => !c.turbo).map((c) => `'${c.id}'`).join(', ');
    expect(own).toContain(`set turbo = false where id in (${free})`);
  });
});
