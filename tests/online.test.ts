import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { errorText, isFinalError, isNetworkError } from '../src/systems/online/errors';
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
    const files = ['20261230000200_seguridad', '20261230000400_cuentas'].map((f) => readFileSync(`supabase/migrations/${f}.sql`, 'utf8')).join('\n');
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
