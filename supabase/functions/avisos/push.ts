// Avisos push según los estándares (RFC 8291, 8188 y 8292), solo con la criptografía del propio motor: sin servicios de pago ni dependencias.
type Bytes = Uint8Array<ArrayBuffer>;
export interface Keys { public: string; private: JsonWebKey }
export interface Device { endpoint: string; p256dh: string; auth: string }

const utf8 = (s: string): Bytes => new TextEncoder().encode(s);
export const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

/** Par de claves con el que los servicios de los navegadores reconocen a este juego. */
export async function newKeys(): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { public: toB64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), private: await crypto.subtle.exportKey('jwk', pair.privateKey) };
}

async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Cifra el texto para que solo lo pueda leer ese navegador, no el servicio que lo transporta. */
export async function encrypt(text: string, device: Pick<Device, 'p256dh' | 'auth'>, fixed?: { salt: Bytes; pair: CryptoKeyPair }): Promise<Bytes> {
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const pair = fixed?.pair ?? (await crypto.subtle.generateKey(CURVE, true, ['deriveBits']));
  const theirs = fromB64(device.p256dh);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) }, pair.privateKey, 256));
  const secret = await hkdf(shared, fromB64(device.auth), join(utf8('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(secret, salt, utf8('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

/** Firma que acompaña a cada envío: vale para un solo servicio y medio día. */
export async function authorization(endpoint: string, keys: Keys, subject: string, now = Date.now()) {
  const part = (o: unknown) => toB64(utf8(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 43200, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', keys.private, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sign = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(body)));
  return `vapid t=${body}.${toB64(sign)}, k=${keys.public}`;
}

/** Envía a un dispositivo. «adios» es que ese navegador ya no quiere avisos o se ha desinstalado. */
export async function send(device: Device, message: unknown, keys: Keys, subject: string, post: typeof fetch = fetch): Promise<'ok' | 'adios' | 'fallo'> {
  try {
    const res = await post(device.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { Authorization: await authorization(device.endpoint, keys, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' },
      body: await encrypt(JSON.stringify(message), device),
    });
    await res.body?.cancel();
    return res.ok ? 'ok' : res.status === 404 || res.status === 410 ? 'adios' : 'fallo';
  } catch {
    return 'fallo';
  }
}
