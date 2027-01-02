import { describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { RALLIES, SPRINTS, STAGES } from '../src/data/stages';
import { ACHIEVEMENTS, advance, fromAttempts, REWARDS, unlocked, type Progress, type Run } from '../src/systems/progress/achievements';
import type { AttemptRecord } from '../src/systems/persistence/storage';
import { safeLook } from '../src/systems/online/ghosts';

const none: Progress = { metres: 0, stages: [], cars: [], hours: [], feats: [], earned: {} };
const run: Run = { stageId: STAGES[0].id, carId: CARS[0].id, wet: false, hour: 'dia', penalties: 1, automatic: true, unaided: false, improved: false, unscathed: false };
const all = (runs: Partial<Run>[]) => runs.reduce((p, r) => advance(p, { ...run, ...r }).progress, none);
const ids = (p: Progress) => Object.keys(p.earned);

describe('logros', () => {
  it('la primera meta da solo la primera meta, y una vez', () => {
    const first = advance(none, run);
    expect(first.won.map((a) => a.id)).toEqual(['primera']);
    expect(advance(first.progress, run).won).toEqual([]);
  });

  it('cada hazaña se reconoce por lo que se hizo', () => {
    const won = (r: Partial<Run>) => advance(all([{}]), { ...run, ...r }).won.map((a) => a.id);
    expect(won({ penalties: 0 })).toEqual(['limpio']);
    expect(won({ penalties: 0, wet: true })).toEqual(['limpio', 'mojado']);
    expect(won({ wet: true })).toEqual([]);
    expect(won({ unaided: true })).toEqual(['sin-ayudas']);
    expect(won({ automatic: false })).toEqual(['manual']);
    expect(won({ hour: 'niebla' })).toEqual(['niebla']);
    expect(won({ hour: 'noche' })).toEqual(['noche']);
    expect(won({ improved: true, unscathed: true })).toEqual(['mejora', 'intacto']);
  });

  it('los tramos cortos de liga suman kilómetros pero no completan tramos', () => {
    const p = all([{ stageId: SPRINTS[0].id, penalties: 0 }]);
    expect(p.stages).toEqual([]);
    expect(p.metres).toBeGreaterThan(500);
    expect(ids(p)).toEqual(['limpio']);
  });

  it('un rally entero, todas las islas y todos los coches', () => {
    const rally = RALLIES[0].id;
    const stages = STAGES.filter((s) => s.rally === rally);
    expect(ids(all(stages.slice(1).map((s) => ({ stageId: s.id }))))).not.toContain('rally');
    expect(ids(all(stages.map((s) => ({ stageId: s.id }))))).toContain('rally');
    const islands = [...new Set(RALLIES.map((r) => r.isla))].map((i) => ({ stageId: STAGES.find((s) => s.isla === i)!.id }));
    expect(ids(all(islands.slice(1)))).not.toContain('islas');
    expect(ids(all(islands))).toContain('islas');
    expect(ids(all(CARS.map((c) => ({ carId: c.id }))))).toContain('garaje');
  });

  it('todos se pueden conseguir', () => {
    const p = all([
      ...STAGES.flatMap((s) => Array.from({ length: 6 }, () => ({ stageId: s.id }))),
      ...CARS.map((c) => ({ carId: c.id })),
      ...(['dia', 'amanecer', 'nublado', 'niebla', 'tarde', 'noche'] as const).map((hour) => ({ hour })),
      { wet: true, penalties: 0, unaided: true, automatic: false, improved: true, unscathed: true },
    ]);
    expect(ids(p).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
    expect(REWARDS.every((r) => unlocked(p, r.id))).toBe(true);
  });

  it('lo corrido antes de que existieran cuenta, salvo lo anulado y los abandonos', () => {
    const past = { id: 'x', player: 'A', stageId: STAGES[0].id, carId: CARS[0].id, condition: 'mojado', automatic: true, date: '2026-01-02T00:00:00Z', penalties: [], status: 'valido' } as unknown as AttemptRecord;
    const p = fromAttempts([past, { ...past, stageId: STAGES[1].id, status: 'no_valido' }, { ...past, stageId: STAGES[2].id, retired: 'motor' }]);
    expect(p.stages).toEqual([STAGES[0].id]);
    expect(p.earned.mojado).toBe('2026-01-02T00:00:00Z');
  });

  it('el coche de otro piloto llega con sus detalles, sin nada inventado', () => {
    expect(safeLook({ livery: 'bandera', extras: ['faros', 'cohete', 3] }, CARS[0].id)).toMatchObject({ livery: 'bandera', extras: ['faros'] });
    expect(safeLook({ extras: 'faros' }, CARS[0].id).extras).toBeUndefined();
  });
});
