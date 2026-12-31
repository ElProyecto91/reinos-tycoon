// Servidor de pruebas en este equipo: PostgreSQL con las migraciones reales, PostgREST (el mismo servicio que usa
// Supabase) y una entrada mínima con contraseña. Así se prueba la aplicación entera sin gastar cuota ni tocar datos.
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { chmodSync, cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SECRET = 'solo-para-pruebas-en-este-equipo-0123456789';
const b64 = (x) => Buffer.from(x).toString('base64url');
const jwt = (claims) => {
  const body = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};
export const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** `people`: correo → número de persona. Cualquier contraseña vale. */
export async function startBackend({ port = 54321, postgrest, people }) {
  const pgbin = process.env.PGBIN ?? join('/usr/lib/postgresql', readdirSync('/usr/lib/postgresql').at(-1), 'bin');
  const dir = mkdtempSync(join(tmpdir(), 'rally-'));
  const root = process.getuid() === 0;
  if (root) spawnSync('chown', ['postgres', dir]);
  chmodSync(dir, 0o755);
  cpSync('supabase', join(dir, 'supabase'), { recursive: true });
  const as = (cmd, args, options = {}) => (root ? spawnSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { cwd: dir, encoding: 'utf8', ...options }) : spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', ...options }));
  const must = (r) => {
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    return (r.stdout ?? '').trim();
  };
  must(as(`${pgbin}/initdb`, ['-D', `${dir}/db`, '-U', 'postgres', '-A', 'trust']));
  must(as(`${pgbin}/pg_ctl`, ['-D', `${dir}/db`, '-o', `-p ${port + 2} -k ${dir} -c listen_addresses=127.0.0.1`, '-l', `${dir}/pg.log`, '-w', 'start'], { stdio: 'ignore' }));
  const sql = (q) => must(as('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', dir, '-p', String(port + 2), '-U', 'postgres', '-d', 'postgres'], { input: q }));
  for (const f of ['tests/00_auth_local.sql', ...readdirSync('supabase/migrations').sort().map((m) => `migrations/${m}`)]) sql(`\\i supabase/${f}`);
  // Reloj que se puede adelantar.
  sql(`create schema test; create table test.shift (by interval not null); insert into test.shift values ('0');
       create or replace function app.clock() returns timestamptz language sql volatile security definer set search_path = '' as $$ select clock_timestamp() + by from test.shift $$;`);
  writeFileSync(join(dir, 'rest.conf'), `db-uri = "postgres://postgres@127.0.0.1:${port + 2}/postgres"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${port + 1}\nserver-host = "127.0.0.1"\n`);
  const rest = spawn(postgrest, [join(dir, 'rest.conf')], { stdio: 'ignore' });

  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
  const session = (n, email) => {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const user = { id: uid(n), aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: jwt({ sub: uid(n), role: 'authenticated', aud: 'authenticated', exp }), token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: `r-${n}`, user };
  };
  const server = createServer((req, res) => {
    const reply = (code, body) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return reply(200, {});
    if (req.url.startsWith('/auth/v1/token')) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const { email } = JSON.parse(body);
        return people[email] ? reply(200, session(people[email], email)) : reply(400, { message: 'Invalid login credentials' });
      });
      return;
    }
    if (!req.url.startsWith('/rest/v1/')) return reply(404, {});
    const headers = { ...req.headers, host: `127.0.0.1:${port + 1}` };
    if (!/^Bearer ey/.test(headers.authorization ?? '')) delete headers.authorization;
    const up = request({ host: '127.0.0.1', port: port + 1, path: req.url.slice('/rest/v1'.length), method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode, { ...r.headers, ...cors });
      r.pipe(res);
    });
    up.on('error', () => reply(503, { message: 'sin servidor' }));
    req.pipe(up);
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://127.0.0.1:${port + 1}/`).then((r) => r.ok, () => false)) break;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  return {
    sql,
    /** Ejecuta como una persona, con las mismas reglas que desde el navegador. */
    as: (n, q) => sql(`set role authenticated; set request.jwt.claim.sub = '${uid(n)}'; ${q}`),
    advance: (by) => sql(`update test.shift set by = by + interval '${by}'`),
    stop() {
      server.close();
      rest.kill();
      as(`${pgbin}/pg_ctl`, ['-D', `${dir}/db`, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
