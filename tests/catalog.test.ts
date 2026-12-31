import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { UPGRADES } from '../src/data/cars/upgrades';
import { ISLAS, RALLIES, SPRINTS, STAGES } from '../src/data/stages';
import trazados from '../src/data/stages/trazados.json';
import { cutFiles } from '../src/game/stages/cut';
import { PARTS, RETIRE, VITAL } from '../src/game/vehicles/damage';
import { RaceSession } from '../src/game/engine/session';
import { Track } from '../src/game/stages/track';
import { readStage } from './stage-files';

const sql = readFileSync('supabase/migrations/20261230000300_catalogo.sql', 'utf8');
// Los tramos añadidos después del catálogo inicial.
const added = readFileSync('supabase/migrations/20261231001000_tramos_nuevos.sql', 'utf8');

describe('el catálogo de la base de datos coincide con el juego', () => {
  it('coches', () => {
    const later = readFileSync('supabase/migrations/20261231000800_repeticion_conjunta.sql', 'utf8');
    // Los siete primeros van en el catálogo; los demás llegaron después, ya con su columna de turbo.
    for (const c of CARS.slice(0, 7)) expect(sql).toContain(`('${c.id}', '${c.name}', '${c.category}', ${c.gears.at(-1)})`);
    for (const c of CARS.slice(7)) expect(later).toContain(`('${c.id}', '${c.name}', '${c.category}', ${c.gears.at(-1)}, ${c.turbo})`);
  });

  it('cada tramo tiene rally, isla y trazado dibujado dentro de su isla', () => {
    for (const s of STAGES) {
      expect(RALLIES.find((r) => r.id === s.rally)?.isla, s.id).toBe(s.isla);
      const route = (trazados as unknown as Record<string, [number, number][]>)[s.id];
      expect(route?.length, s.id).toBeGreaterThan(10);
      const [w, so, e, n] = ISLAS[s.isla].box;
      expect(route.every(([lon, lat]) => lon > w && lon < e && lat > so && lat < n), s.id).toBe(true);
    }
    for (const r of RALLIES) expect(STAGES.some((s) => s.rally === r.id), r.id).toBe(true);
  });

  it('tramos construidos: longitud y número de parciales', () => {
    for (const s of STAGES) {
      const track = new Track(s.seed, readStage(s.id));
      expect(Math.round(track.finishS - track.startS)).toBe(s.lengthM);
      const splits = new RaceSession(track).checkpoints.length + 1;
      expect(sql + added).toContain(`('${s.id}', '${s.name}', ${Math.round(track.finishS - track.startS)}, ${splits})`);
    }
  });

  it('tramos cortos: recorte, tres sectores y tiempo de referencia entre 45 y 60 s', () => {
    const own = readFileSync('supabase/migrations/20261231000400_tramos_cortos.sql', 'utf8') + added.slice(added.indexOf('insert into public.sprints'));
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
    const free = CARS.slice(0, 7).filter((c) => !c.turbo).map((c) => `'${c.id}'`).join(', ');
    expect(own).toContain(`set turbo = false where id in (${free})`);
  });
});
