import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getCar } from '../src/data/cars';
import { upgraded } from '../src/data/cars/upgrades';
import { getStage, SPRINTS } from '../src/data/stages';
import { autopilot } from '../src/game/engine/autopilot';
import { PHYSICS, Simulation, type SimConfig } from '../src/game/engine/simulation';
import { buildStageData, initPhysics } from '../src/game/engine/world';
import { decodeTape, Tape } from '../src/game/replay/inputs';
import { pack } from '../src/game/replay/pack';
import { rerun } from '../src/game/replay/rerun';
import { cutFiles } from '../src/game/stages/cut';
import { fromPercent, noWear } from '../src/game/vehicles/damage';
import { recheck } from '../src/systems/anti-cheat/recheck';
import type { DayTapes } from '../src/systems/online/league';
import { readStage } from './stage-files';

beforeAll(initPhysics);
afterEach(() => { vi.restoreAllMocks(); });

const WEAR = { ...noWear(), motor: 20, transmision: 15, direccion: 10, suspension_del: 30, frenos_tra: 12, neumaticos: 5, carroceria: 25 };
function world(id: string) {
  const def = getStage(id);
  return buildStageData(def, cutFiles(readStage(def.base!), def.from!, def.lengthM));
}
/** Una carrera con volante nervioso y pasadas de frenada, como las de verdad. */
function race(config: SimConfig, seed: number, grip = 8.6) {
  const sim = new Simulation(config);
  let drift = 0;
  let s = seed;
  for (let n = 0; n < 120 * 240 && sim.session.phase !== 'finished'; n++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    if (n % 2 === 0) drift = drift * 0.97 + (s / 2147483648 - 0.5) * 0.06;
    // La tripulación tarda en subir: la cuenta atrás se queda parada un rato.
    if (n < 200) sim.session.countdown = 3;
    if (n === 3000) sim.recover();
    const a = autopilot(sim, grip);
    sim.step({ ...a, steer: a.steer + drift });
    sim.events.length = 0;
  }
  return sim;
}
const ids = [3, 27, 61].map((i) => SPRINTS[i].id);
const config = (i: number): SimConfig => ({
  data: world(ids[i]), car: upgraded(getCar(['peugiot-208-r4', 'bmv-m3-e30', 'toyoda-yariz-r2'][i]), { motor: 2 }), condition: i === 1 ? 'mojado' : 'seco', tyre: 'asfalto',
  automatic: i !== 2, assist: 0, damage: 1, wear: undefined, retire: 'no',
});

describe('grabación de mandos', () => {
  it('se guarda y se lee igual, con la salida y las vueltas a la pista', () => {
    const tape = new Tape();
    const asked = [{ steer: 0.1234, throttle: 1.7, brake: -1, handbrake: false }, { steer: -0.5, throttle: 0.333, brake: 0, handbrake: true, shiftUp: true }, { steer: -0.5, throttle: 0.333, brake: 0, handbrake: true, shiftUp: true }, { steer: NaN, throttle: 0, brake: 1, handbrake: false, shiftDown: true }];
    const used = asked.map((a, i) => { if (i === 3) tape.recover(); const u = tape.push(a); if (i === 2) tape.go(); return u; });
    const { steps, physics, automatic } = decodeTape(`7,1:${tape.encode()}`);
    expect([physics, automatic]).toEqual([7, true]);
    expect(steps.map((s) => s.input)).toEqual(used);
    expect(steps.map((s) => s.go)).toEqual([false, false, true, false]);
    expect(steps.map((s) => s.recover)).toEqual([false, false, false, true]);
  });

  it('una grabación rota o interminable no rompe nada', () => {
    for (const bad of ['', '1,1', '1,1:x', '1,1:1,2,3', '1,1:zzzzz,0,0,0,0', '1,1:0,0,0,0,0', '1,1:-5,0,0,0,0']) expect(decodeTape(bad).steps).toEqual([]);
  });
});

describe('volver a correr una carrera', () => {
  for (const i of [0, 1, 2]) {
    it(`${ids[i]} da el mismo tiempo, también con los redondeos de otro navegador`, async () => {
      const sim = race(config(i), 11 + i);
      const { result, recording } = { result: sim.session.result!, recording: sim.recording };
      expect(result.total).toBeGreaterThan(30);
      expect(result.penalties.some((p) => p.reason === 'recuperacion')).toBe(true);
      expect((await rerun(config(i), recording)).result).toEqual({ ...result, telemetry: expect.anything() });
      // Cada navegador calcula los senos a su manera en la última cifra.
      let s = 5;
      for (const f of ['sin', 'cos', 'tan', 'atan', 'atan2', 'hypot', 'exp', 'pow', 'log'] as const) {
        const real = Math[f] as (...a: number[]) => number;
        vi.spyOn(Math, f).mockImplementation(((...a: number[]) => { s = (s * 1103515245 + 12345) % 2147483648; return real(...a) * (1 + (s % 3 - 1) * 2.2e-16); }) as never);
      }
      expect((await rerun(config(i), recording)).result!.total).toBeCloseTo(result.total, 6);
      sim.dispose();
    }, 60000);
  }

  it('la física no ha cambiado sin subir PHYSICS', () => {
    // Si falla porque has tocado la física a propósito: sube PHYSICS en simulation.ts y pon aquí los tiempos nuevos.
    const times = [0, 1, 2].map((i) => { const sim = race(config(i), 11 + i); sim.dispose(); return Math.round(sim.session.result!.total * 1000); });
    expect([PHYSICS, ...times]).toEqual([1, 58133, 119492, 66925]);
  }, 60000);
});

describe('comprobación de los tiempos de una jornada', () => {
  const day = (over: Partial<DayTapes['runs'][number]> = {}): DayTapes => ({
    sprint_id: ids[0], condition: 'seco', damage: 'reales', retire: 'no',
    runs: [{ id: 'a', user_id: 'u', name: 'Dácil', car_id: 'peugiot-208-r4', tyre: 'asfalto', wear: WEAR, levels: { motor: 2 }, total_ms: 0, penalty_ms: 0, review: false, tape: null, ...over }],
  });
  let honest: Partial<DayTapes['runs'][number]>;
  beforeAll(async () => {
    const sim = race({ ...config(0), wear: fromPercent(WEAR) }, 21);
    const r = sim.session.result!;
    honest = { total_ms: Math.round(r.driveTime * 1000) + 10000 * r.penalties.length, penalty_ms: Math.round((r.total - r.driveTime) * 1000), tape: await pack(sim.recording) };
    sim.dispose();
  }, 60000);
  const check = async (over: Partial<DayTapes['runs'][number]>) => { const d = day({ ...honest, ...over }); return recheck(d, d.runs[0]); };

  it('uno honrado cuadra', async () => { expect(await check({})).toMatchObject({ verdict: 'cuadra' }); });
  it('uno rebajado dos décimas, no', async () => { expect(await check({ total_ms: honest.total_ms! - 200 })).toMatchObject({ verdict: 'no_cuadra', ms: honest.total_ms }); });
  it('quitarse la penalización se nota aunque el total coincida', async () => { expect(await check({ penalty_ms: 0 })).toMatchObject({ verdict: 'no_cuadra' }); });
  it('correr con un coche mejor que el que consta se nota', async () => { expect(await check({ levels: {} })).toMatchObject({ verdict: 'no_cuadra' }); });
  it('correr con el coche sano cuando salía tocado se nota', async () => { expect(await check({ wear: noWear() })).toMatchObject({ verdict: 'no_cuadra' }); });
  it('los mandos de un tramo no valen para otro tiempo inventado', async () => { expect(await check({ tape: await pack(`${PHYSICS},1:${'50,0,2s,0,0:'.repeat(20)}1,0,0,0,g`) })).toMatchObject({ verdict: 'no_cuadra', ms: null }); });
  it('sin grabación, o con otra versión, se dice que no se puede saber', async () => {
    expect(await check({ tape: null })).toEqual({ verdict: 'sin_grabacion', ms: null });
    expect(await check({ tape: '999,1:1,0,0,0,g' })).toEqual({ verdict: 'otra_version', ms: null });
    expect(await check({ tape: 'gz:roto' })).toMatchObject({ verdict: 'no_cuadra' });
  });
});
