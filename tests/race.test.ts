import { beforeAll, describe, expect, it } from 'vitest';
import { getCar } from '../src/data/cars';
import { getStage } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { COUNTDOWN, PENALTY_RECOVER, RaceSession, STEP } from '../src/game/engine/session';
import { Simulation } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { readStage } from './stage-files';
import { decodeReplay, Recorder } from '../src/game/replay/recorder';
import { archHalf, Track } from '../src/game/stages/track';
import { validateResult } from '../src/systems/anti-cheat/validate';
import { recordAttempt } from '../src/systems/persistence/record';
import { GameStorage, memoryStore, type KeyValue } from '../src/systems/persistence/storage';

const vallesecoArtenara = getStage('valleseco-artenara');

beforeAll(initPhysics);

const track = new Track(vallesecoArtenara.seed, readStage());
const car = getCar('peugiot-208-r4');

function idealRun() {
  const s = new RaceSession(track);
  let pos = track.startS;
  while (s.phase !== 'finished') {
    s.step(pos);
    if (s.phase === 'running') {
      pos += 30 * STEP;
      s.telemetry.wallTime += STEP;
    }
  }
  return s;
}

const check = (r = idealRun().result!) => validateResult(r, car, track.finishS - track.startS, idealRun().checkpoints.length + 1);
const ctx = { player: 'Ana', stageId: vallesecoArtenara.id, carId: car.id, condition: 'seco' as const, tyre: 'asfalto' as const, automatic: true };

describe('cronómetro', () => {
  it('no cuenta durante la cuenta atrás y luego suma pasos exactos', () => {
    const s = new RaceSession(track);
    for (let i = 0; i < COUNTDOWN / STEP - 2; i++) s.step(track.startS);
    expect(s.phase).toBe('countdown');
    expect(s.driveTime).toBe(0);
    for (let i = 0; i < 4; i++) s.step(track.startS);
    expect(s.phase).toBe('running');
    const t = s.driveTime;
    for (let i = 0; i < 1200; i++) s.step(track.startS + 1);
    expect(s.driveTime - t).toBeCloseTo(10, 6);
  });

  it('suma las penalizaciones al total y guarda parciales crecientes', () => {
    const s = new RaceSession(track);
    let pos = track.startS;
    while (s.phase !== 'finished') {
      s.step(pos);
      if (s.phase === 'running') {
        if (s.penalties.length === 0) s.addPenalty('recuperacion', PENALTY_RECOVER);
        pos += 40 * STEP;
      }
    }
    const r = s.result!;
    expect(r.total).toBeCloseTo(r.driveTime + PENALTY_RECOVER, 6);
    expect(r.splits.length).toBe(s.checkpoints.length + 1);
    expect([...r.splits].sort((a, b) => a - b)).toEqual(r.splits);
  });
});

describe('antitrampas (comprobaciones de coherencia)', () => {
  it('acepta una carrera normal', () => expect(check()).toEqual({ status: 'valido', flags: [] }));

  it('rechaza tiempos imposibles y recorridos incompletos', () => {
    const r = idealRun().result!;
    expect(check({ ...r, driveTime: 20, total: 20, splits: r.splits.map((_, i) => ((i + 1) / r.splits.length) * 20) }).status).toBe('no_valido');
    expect(check({ ...r, splits: r.splits.slice(2) }).flags).toContain('recorrido_incompleto');
  });

  it('marca para revisión saltos, velocidad, pausas y reloj alterado', () => {
    const r = idealRun().result!;
    const with_ = (t: Partial<typeof r.telemetry>) => check({ ...r, telemetry: { ...r.telemetry, ...t } });
    expect(with_({ maxStepDistance: 30 }).flags).toContain('salto_de_posicion');
    expect(with_({ maxSpeed: 90 }).flags).toContain('velocidad_excesiva');
    expect(with_({ pauses: 1 }).status).toBe('revision');
    expect(with_({ cuts: 1 }).status).toBe('valido');
    expect(with_({ wallTime: r.driveTime * 2 }).flags).toContain('simulacion_ralentizada');
    expect(with_({ wallTime: r.driveTime / 2 }).flags).toContain('reloj_acelerado');
  });
});

describe('guardado local', () => {
  const r = () => idealRun().result!;

  it('conserva los intentos, los numera y ordena por tiempo total', () => {
    const kv = memoryStore();
    const store = new GameStorage(kv);
    const base = r();
    for (const total of [200, 180, 190]) recordAttempt(store, { ...base, total }, { status: 'valido', flags: [] }, ctx, 'x', false);
    const reopened = new GameStorage(kv);
    expect(reopened.ranking(ctx.stageId).map((a) => a.total)).toEqual([180, 190, 200]);
    expect(reopened.attempts().map((a) => a.attempt)).toEqual([1, 2, 3]);
    expect(new Set(reopened.attempts().map((a) => a.id)).size).toBe(3);
    expect(reopened.attempts().every((a) => a.pendingSync)).toBe(true);
  });

  it('no duplica un intento, separa seco de mojado y excluye los no válidos', () => {
    const store = new GameStorage(memoryStore());
    const { record } = recordAttempt(store, r(), { status: 'valido', flags: [] }, ctx, 'x', false);
    store.addAttempt(record);
    expect(store.attempts()).toHaveLength(1);
    recordAttempt(store, { ...r(), total: 1 }, { status: 'no_valido', flags: ['x'] }, ctx, 'x', false);
    expect(store.ranking(ctx.stageId)).toHaveLength(1);
    expect(store.ranking(ctx.stageId, 'mojado')).toHaveLength(0);
  });

  it('el fantasma solo se sustituye si mejora', () => {
    const store = new GameStorage(memoryStore());
    const go = (total: number) => recordAttempt(store, { ...r(), total }, { status: 'valido', flags: [] }, ctx, `replay-${total}`, false);
    go(200);
    go(210);
    expect(store.ghost(ctx.stageId, 'seco')!.total).toBe(200);
    go(150);
    expect(store.ghost(ctx.stageId, 'seco')!.replay).toBe('replay-150');
  });

  it('la demostración no guarda nada y un almacenamiento lleno se notifica', () => {
    const store = new GameStorage(memoryStore());
    expect(recordAttempt(store, r(), { status: 'valido', flags: [] }, ctx, 'x', true).saved).toBe(false);
    expect(store.attempts()).toHaveLength(0);
    const full: KeyValue = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => {} };
    expect(recordAttempt(new GameStorage(full), r(), { status: 'valido', flags: [] }, ctx, 'x', false).saved).toBe(false);
  });

  it('el CSV escapa comas y neutraliza fórmulas', () => {
    const store = new GameStorage(memoryStore());
    recordAttempt(store, r(), { status: 'valido', flags: [] }, { ...ctx, player: '=HYPERLINK("x"),a' }, 'x', false);
    expect(store.exportCsv()).toContain(`"'=HYPERLINK(""x""),a"`);
  });
});

describe('repetición', () => {
  it('codifica y decodifica sin pérdida apreciable', () => {
    const rec = new Recorder();
    for (let i = 0; i < 50; i++) rec.push({ x: i * 1.37, y: 950 - i * 0.01, z: -i * 2.5 }, { x: 0, y: Math.sin(i / 20), z: 0, w: Math.cos(i / 20) });
    const frames = decodeReplay(rec.encode());
    expect(frames).toHaveLength(50);
    expect(frames[49].x).toBeCloseTo(49 * 1.37, 1);
    expect(frames[49].z).toBeCloseTo(-49 * 2.5, 1);
    expect(frames[49].qy).toBeCloseTo(Math.sin(49 / 20), 3);
  });
});

describe('simulación en el tramo real', () => {
  const make = () => new Simulation({ data: buildStageData(vallesecoArtenara, readStage()), car, condition: 'seco', tyre: 'asfalto', automatic: true });
  const run = (sim: Simulation, seconds: number) => {
    for (let i = 0; i < seconds / STEP; i++) sim.step(autopilot(sim));
  };

  it('es determinista: las mismas entradas dan el mismo resultado', () => {
    const a = make();
    const b = make();
    run(a, 20);
    run(b, 20);
    expect(a.vehicle.body.translation()).toEqual(b.vehicle.body.translation());
  });

  it('recuperar penaliza y devuelve a la carretera; reiniciar vuelve a la salida y se cuenta', () => {
    const sim = make();
    run(sim, 12);
    sim.recover();
    expect(sim.session.penaltyTime).toBe(PENALTY_RECOVER);
    expect(Math.abs(sim.session.s - track.startS)).toBeGreaterThan(20);
    sim.step();
    expect(Math.abs(sim.offset)).toBeLessThan(1);
    sim.reset();
    expect(sim.session.phase).toBe('countdown');
    expect(sim.session.telemetry.resets).toBe(1);
    expect(sim.session.penaltyTime).toBe(0);
  });

  it('la meta solo vale pasando por el arco', () => {
    // En Maspalomas la meta no tiene quitamiedos: se puede pasar por fuera.
    const sim = new Simulation({ data: buildStageData(getStage('maspalomas'), readStage('maspalomas')), car, condition: 'seco', tyre: 'asfalto', automatic: true });
    const t = sim.config.data.track;
    /** Pone el coche `behind` metros antes de la meta, apartado del eje, y lo lleva recto hacia ella. */
    const cross = (side: number, seconds: number) => {
      const p = t.at(t.finishS - 6);
      const goal = t.at(t.finishS);
      sim.vehicle.place(p.x + Math.cos(goal.h) * side, p.y + 0.3, p.z - Math.sin(goal.h) * side, goal.h);
      sim.trackIndex = p.i;
      sim.vehicle.body.setLinvel({ x: Math.sin(goal.h) * 14, y: 0, z: Math.cos(goal.h) * 14 }, true);
      for (let i = 0; i < seconds / STEP && sim.session.phase === 'running'; i++) sim.step();
    };
    run(sim, 4);
    sim.session.splits.push(...sim.session.checkpoints.slice(sim.session.splits.length).map(() => 1));
    const edge = archHalf(t.at(t.finishS));
    cross(edge + 1.6, 0.7);
    expect(sim.session.phase).toBe('running');
    expect(sim.session.missedFinish).toBe(true);
    // Volver a la pista deja el coche delante del arco, no detrás.
    sim.recover();
    sim.step();
    expect(sim.session.missedFinish).toBe(false);
    expect(sim.session.s).toBeLessThan(t.finishS);
    cross(edge - 2, 0.7);
    expect(sim.session.phase).toBe('finished');
    sim.dispose();
  });

  it('salirse del tramo recupera el coche automáticamente', () => {
    const sim = make();
    run(sim, 8);
    const p = sim.vehicle.body.translation();
    sim.vehicle.body.setTranslation({ x: p.x + 60, y: p.y + 5, z: p.z }, true);
    sim.step();
    expect(sim.session.penalties.map((x) => x.reason)).toContain('recuperacion');
  });
});
