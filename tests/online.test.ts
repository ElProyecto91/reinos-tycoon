import { readFileSync } from 'node:fs';
import { noWear } from '../src/game/vehicles/damage';
import { describe, expect, it } from 'vitest';
import { errorText, isFinalError, isNetworkError } from '../src/systems/online/errors';
import { safeLook } from '../src/systems/online/ghosts';
import { submission } from '../src/systems/online/sync';
import { GameStorage, memoryStore, type AttemptRecord } from '../src/systems/persistence/storage';
import { toCsv } from '../src/utils/csv';

const attempt = (patch: Partial<AttemptRecord> = {}): AttemptRecord => ({
  id: 'a1', player: 'Ana', stageId: 'las-palmas', carId: 'peugiot-208-r4', condition: 'seco', tyre: 'asfalto', automatic: true,
  date: '2026-12-30T10:00:00.000Z', driveTime: 100.4567, total: 110.4567, penalties: [{ reason: 'recuperacion', seconds: 10, s: 900 }],
  splits: [40.1234, 100.4567], attempt: 1, status: 'valido', flags: [], pendingSync: true, online: { userId: 'u', groupId: 'g' }, ...patch,
});

describe('envío de tiempos', () => {
  it('un tiempo libre va a la sala en milisegundos y con su identificador', () => {
    expect(submission(attempt())).toEqual({
      fn: 'submit_free_attempt',
      args: {
        p_id: 'a1', p_group: 'g', p_stage: 'las-palmas', p_car: 'peugiot-208-r4', p_condition: 'seco', p_tyre: 'asfalto',
        p_drive_ms: 100457, p_penalty_ms: 10000, p_splits_ms: [40123, 100457], p_flags: [],
      },
    });
  });

  it('un intento oficial usa el identificador concedido y se envía aunque no sea válido', () => {
    const s = submission(attempt({ status: 'no_valido', flags: ['recorrido_incompleto'], online: { userId: 'u', groupId: 'g', attemptId: 'oficial' } }))!;
    expect(s.fn).toBe('submit_attempt');
    expect(s.args).toMatchObject({ p_id: 'oficial', p_flags: ['recorrido_incompleto'] });
    expect(s.args).not.toHaveProperty('p_group');
  });

  it('en pruebas con daños viaja el estado del coche', () => {
    const wear = { ...noWear(), motor: 20, suspension_del: 5 };
    expect(submission(attempt({ wear, online: { userId: 'u', groupId: 'g', attemptId: 'oficial' } }))!.args).toMatchObject({ p_wear: wear });
    expect(submission(attempt({ wear }))!.args).not.toHaveProperty('p_wear');
  });

  it('los intentos de liga van por su propia función', () => {
    const s = submission(attempt({ online: { userId: 'u', groupId: 'g', attemptId: 'de-liga', league: 'l' } }))!;
    expect(s.fn).toBe('league_submit');
    expect(s.args).toMatchObject({ p_id: 'de-liga' });
  });

  it('un abandono se envía como abandono, nunca como tiempo', () => {
    const online = { userId: 'u', groupId: 'g', attemptId: 'de-liga', league: 'l' };
    const wear = { ...noWear(), motor: 100 };
    expect(submission(attempt({ retired: 'motor', status: 'no_valido', splits: [17], wear, online }))).toEqual({
      fn: 'league_retire', args: { p_id: 'de-liga', p_splits_ms: [17000], p_cause: 'motor', p_wear: wear },
    });
  });

  it('las repeticiones pendientes se limitan y el rival solo sale en su tramo', () => {
    const s = new GameStorage(memoryStore());
    const look = safeLook({}, 'peugiot-208-r4');
    for (const id of ['0', '1', '2', '3', '4', '5']) s.keepReplay({ id, remoteId: id, userId: 'u', data: 'x', look });
    expect(s.replays().map((r) => r.id)).toEqual(['1', '2', '3', '4', '5']);
    s.dropReplay('3');
    expect(s.replays().map((r) => r.id)).toEqual(['1', '2', '4', '5']);
    s.setRival({ stageId: 'moya-galdar', condition: 'seco', name: 'Nira', look, ghost: { attemptId: 'a', carId: 'peugiot-208-r4', total: 1, splits: [1], replay: '' } });
    expect(s.rival('moya-galdar', 'seco')?.name).toBe('Nira');
    expect(s.rival('moya-galdar', 'mojado')).toBeNull();
    expect(s.rival('las-palmas', 'seco')).toBeNull();
  });

  it('el aspecto que llega de otro piloto se limpia', () => {
    const l = safeLook({ body: 'url(x)', accent: '#ABCDEF', livery: 'pirata', number: 1e9, plate: 'X'.repeat(50), helmet: 3 }, 'peugiot-208-r4');
    expect(l).toMatchObject({ body: '#e9e9e4', accent: '#ABCDEF', livery: 'franjas', number: 7, plate: 'X'.repeat(10) });
    expect(l.helmet).toBeUndefined();
    expect(safeLook(null, 'no-existe').body).toMatch(/^#/);
  });

  it('no se envían los de sin cuenta, los ya enviados ni los libres no válidos', () => {
    expect(submission(attempt({ online: undefined }))).toBeNull();
    expect(submission(attempt({ pendingSync: false }))).toBeNull();
    expect(submission(attempt({ status: 'no_valido' }))).toBeNull();
  });

  it('marcar como enviado no toca los demás', () => {
    const s = new GameStorage(memoryStore());
    s.addAttempt(attempt());
    s.addAttempt(attempt({ id: 'a2' }));
    s.updateAttempt('a1', { pendingSync: false, serverStatus: 'valido' });
    expect(s.attempts().map((a) => [a.id, a.pendingSync, a.serverStatus])).toEqual([['a1', false, 'valido'], ['a2', true, undefined]]);
  });
});

describe('errores del servidor', () => {
  it('distingue un rechazo definitivo de un corte de red', () => {
    expect(isFinalError({ code: 'P0001', message: 'fuera_de_plazo' })).toBe(true);
    expect(isFinalError({ code: '42501', message: 'sin_permiso' })).toBe(true);
    expect(isFinalError({ code: '', message: 'TypeError: Failed to fetch' })).toBe(false);
    expect(isFinalError({ code: 'PGRST303', message: 'JWT expired' })).toBe(false);
    expect(isNetworkError({ message: 'TypeError: Failed to fetch' })).toBe(true);
  });

  it('todos los errores que lanza la base de datos tienen texto propio', () => {
    const generic = errorText({ message: 'xyz' });
    const files = ['20261230000200_seguridad', '20261230000400_cuentas', '20261231000100_competicion'].map((f) => readFileSync(`supabase/migrations/${f}.sql`, 'utf8')).join('\n');
    const fn = readFileSync('supabase/functions/cuentas/index.ts', 'utf8');
    const codes = [...files.matchAll(/raise exception '(\w+)'/g), ...fn.matchAll(/fail\('(\w+)'/g)].map((m) => m[1]);
    const missing = [...new Set(codes)].filter((c) => errorText({ message: c }) === generic);
    expect(missing).toEqual(['metodo_no_valido', 'accion_no_valida', 'error_del_servidor']);
  });
});

it('el CSV neutraliza fórmulas en los nombres', () => {
  expect(toCsv([['=1+1', 'a,b', 3]])).toBe(`'=1+1,"a,b",3`);
});

it('en el código del juego no hay claves secretas', () => {
  const client = readFileSync('src/systems/online/client.ts', 'utf8');
  expect(client).not.toMatch(/sb_secret_|eyJhbGci/);
});
