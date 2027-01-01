import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const headers: { key: string; value: string }[] = JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers;

it('la política de seguridad deja hablar con el servidor del juego y no deja ejecutar código ajeno', () => {
  const csp = Object.fromEntries(headers.find((h) => h.key === 'Content-Security-Policy')!.value.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
  const url = /'(https:[^']+\.supabase\.co)'/.exec(readFileSync('src/systems/online/client.ts', 'utf8'))![1];
  expect(csp['connect-src']).toContain(url);
  expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
  expect(csp['frame-ancestors']).toEqual(["'none'"]);
});
