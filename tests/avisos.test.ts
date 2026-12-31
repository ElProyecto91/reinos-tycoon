import { describe, expect, it } from 'vitest';
import { authorization, encrypt, fromB64, newKeys, send, toB64 } from '../supabase/functions/avisos/push';
import { deliver, publicKey } from '../supabase/functions/avisos/reparto';

const text = (b: Uint8Array<ArrayBuffer>) => new TextDecoder().decode(b);
const device = { endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

describe('avisos push', () => {
  it('cifra igual que el ejemplo oficial (RFC 8291, apéndice A)', async () => {
    const pub = fromB64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', x: toB64(pub.slice(1, 33)), y: toB64(pub.slice(33)) };
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const pair = {
      publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']),
    };
    const out = await encrypt('When I grow up, I want to be a watermelon', device, { salt: fromB64('DGv6ra1nlYgDCS1FRnbzlw'), pair });
    expect(toB64(out)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });

  it('firma cada envío para su servicio', async () => {
    const keys = await newKeys();
    const head = await authorization(device.endpoint, keys, 'https://ejemplo.supabase.co', 1_800_000_000_000);
    const [, token, k] = /^vapid t=(.+), k=(.+)$/.exec(head)!;
    const [h, c, s] = token.split('.');
    expect(k).toBe(keys.public);
    expect(JSON.parse(text(fromB64(c)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_800_043_200, sub: 'https://ejemplo.supabase.co' });
    const key = await crypto.subtle.importKey('raw', fromB64(keys.public), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });

  it('distingue un dispositivo dado de baja de un fallo pasajero', async () => {
    const keys = await newKeys();
    const post = (status: number) => (async () => new Response(null, { status })) as typeof fetch;
    expect(await send(device, {}, keys, 'https://x.co', post(201))).toBe('ok');
    expect(await send(device, {}, keys, 'https://x.co', post(410))).toBe('adios');
    expect(await send(device, {}, keys, 'https://x.co', post(503))).toBe('fallo');
    expect(await send(device, {}, keys, 'https://x.co', () => Promise.reject(new Error('sin red')))).toBe('fallo');
  });

  it('reparte: reintenta lo que falla, borra bajas y no da por enviado lo que no llegó a nadie', async () => {
    let config: unknown = null;
    const done: unknown[] = [];
    const devices = ['bien', 'baja', 'cojo'].map((n) => ({ ...device, endpoint: `https://fcm.googleapis.com/${n}` }));
    const rpc = async (fn: string, args?: Record<string, unknown>) => {
      if (fn === 'push_keys') return (config ??= args?.p_public ? { public: args.p_public, private: args.p_private } : null);
      if (fn === 'push_claim') return [{ day_id: 'd1', n: 1, sprint_id: 's', league: 'Liga', devices }];
      done.push(args);
      return null;
    };
    expect(await deliver(rpc, 'https://x.co')).toBe(0);
    const key = await publicKey(rpc, 'https://x.co/avisos');
    expect(await publicKey(rpc, 'https://x.co/avisos')).toBe(key);
    const hits: Record<string, number> = {};
    const post = (async (url: string) => {
      const n = url.split('/').at(-1)!;
      hits[n] = (hits[n] ?? 0) + 1;
      return new Response(null, { status: n === 'baja' ? 404 : n === 'cojo' && hits[n] < 2 ? 500 : 201 });
    }) as unknown as typeof fetch;
    expect(await deliver(rpc, 'https://x.co', post, 1)).toBe(2);
    expect(hits).toEqual({ bien: 1, baja: 1, cojo: 2 });
    expect(done).toEqual([{ p_day: 'd1', p_gone: ['https://fcm.googleapis.com/baja'] }]);
    done.length = 0;
    expect(await deliver(rpc, 'https://x.co', (async () => new Response(null, { status: 500 })) as typeof fetch, 1)).toBe(0);
    expect(done).toEqual([]);
  });
});
