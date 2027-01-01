// Servidor de pruebas en este equipo: PostgreSQL con las migraciones reales, PostgREST (el mismo servicio que usa
// Supabase) y una imitación de la entrada y de la función «cuentas» con sus mismos pasos. Así se prueba la aplicación entera sin gastar cuota ni tocar datos.
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { chmodSync, cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deliver, publicKey } from '../../supabase/functions/avisos/reparto.ts';

const SECRET = 'solo-para-pruebas-en-este-equipo-0123456789';
const b64 = (x) => Buffer.from(x).toString('base64url');
const jwt = (claims) => {
  const body = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};
export const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export async function startBackend({ port = 54321, postgrest }) {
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
  // En Supabase esto es pg_net: aquí solo apunta la llamada.
  sql(`create schema net; create table net.calls (url text, body jsonb);
       create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language sql security definer as $$ insert into net.calls values (url, body); select 1::bigint $$;
       grant usage on schema net to service_role;`);
  // Reloj que se puede adelantar.
  sql(`create schema test; create table test.shift (by interval not null); insert into test.shift values ('0');
       create or replace function app.clock() returns timestamptz language sql volatile security definer set search_path = '' as $$ select clock_timestamp() + by from test.shift $$;`);
  writeFileSync(join(dir, 'rest.conf'), `db-uri = "postgres://postgres@127.0.0.1:${port + 2}/postgres"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${port + 1}\nserver-host = "127.0.0.1"\n`);
  const rest = spawn(postgrest, [join(dir, 'rest.conf')], { stdio: 'ignore' });

  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
  const session = (id) => {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const user = { id, aud: 'authenticated', role: 'authenticated', email: `${id}@piloto.invalid`, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: jwt({ sub: id, role: 'authenticated', aud: 'authenticated', exp }), token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: `r-${id}`, user };
  };
  // Los mismos pasos que supabase/functions/cuentas/index.ts.
  const passes = new Map();
  const quote = (v) => `'${String(v).replaceAll("'", "''")}'`;
  const server_ = (q) => sql(`set role service_role; ${q}`);
  const cuentas = (body) => {
    const pass = (id) => { const token = randomUUID(); passes.set(token, id); return { token }; };
    if (body.action === 'mirar') {
      const seen = server_(`select public.signup_preview(${quote(body.code)})`);
      if (!seen) throw new Error('invitacion_no_valida');
      return JSON.parse(seen);
    }
    if (body.action === 'entrar') return pass(server_(`select public.recovery_claim(${quote(body.code)})`));
    if (body.code !== undefined && server_(`select public.signup_code_ok(${quote(body.code)})`) !== 't') throw new Error('invitacion_no_valida');
    if (body.code === undefined) server_("select public.open_signup('127.0.0.1')");
    const id = randomUUID();
    sql(`insert into auth.users (id, raw_user_meta_data) values ('${id}', jsonb_build_object('display_name', ${quote(body.name)}))`);
    if (body.code !== undefined) server_(`select public.signup_claim(${quote(body.code)}, '${id}')`);
    return pass(id);
  };
  // La función «avisos» es la de verdad; solo cambia cómo habla con la base de datos.
  const literal = (v) => (v === null ? 'null' : Array.isArray(v) ? `array[${v.map(quote)}]::text[]` : typeof v === 'object' ? `${quote(JSON.stringify(v))}::jsonb` : quote(v));
  const rpc = async (fn, args = {}) => {
    const out = server_(`select to_jsonb(x) from public.${fn}(${Object.entries(args).map(([k, v]) => `${k} => ${literal(v)}`)}) x`);
    return out ? JSON.parse(out) : null;
  };
  const server = createServer((req, res) => {
    const reply = (code, body) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return reply(200, {});
    if (/^\/(auth\/v1\/verify|functions\/v1\/cuentas)/.test(req.url)) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const data = JSON.parse(body);
        try {
          if (req.url.startsWith('/functions')) return reply(200, cuentas(data));
          const id = passes.get(data.token_hash);
          passes.delete(data.token_hash);
          return id ? reply(200, session(id)) : reply(403, { code: 'otp_expired', message: 'Token has expired or is invalid' });
        } catch (e) {
          return reply(400, { error: /ERROR:\s+(\w+)/.exec(e.message)?.[1] ?? e.message });
        }
      });
      return;
    }
    if (req.url === '/functions/v1/avisos') return void publicKey(rpc, `http://127.0.0.1:${port}/functions/v1/avisos`).then((key) => reply(200, { key }), (e) => reply(500, { error: e.message }));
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
    /** Lo que hace la función «avisos» cuando la base de datos la despierta. */
    deliver: (post) => deliver(rpc, 'http://localhost', post, 1),
    advance: (by) => sql(`update test.shift set by = by + interval '${by}'`),
    stop() {
      server.close();
      rest.kill();
      as(`${pgbin}/pg_ctl`, ['-D', `${dir}/db`, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
