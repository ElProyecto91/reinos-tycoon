// Recorrido completo de una liga con el navegador, contra un servidor local con las migraciones reales.
//   VITE_TEST_DRIVER=1 VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_KEY=local npx vite build --outDir /tmp/liga
//   DIST=/tmp/liga POSTGREST=/ruta/postgrest PARTE=carrera node tests/e2e/liga.mjs   (y otra vez con PARTE=enlace, PARTE=gestion, PARTE=abandono, PARTE=admin, PARTE=avisos, PARTE=revision y PARTE=idioma)
// PostgREST se descarga de https://github.com/PostgREST/postgrest/releases (un solo archivo).
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { startBackend, uid } from './servidor-local.mjs';

const out = 'screenshots/tmp/';
mkdirSync(out, { recursive: true });
const PART = process.env.PARTE ?? 'gestion';
const port = { carrera: 54321, gestion: 54331, abandono: 54341, enlace: 54351, admin: 54361, avisos: 54371, idioma: 54381, revision: 54391 }[PART];
const db = await startBackend({ port, postgrest: process.env.POSTGREST });
const server = spawn('python3', ['-I', '-m', 'http.server', String(port + 5), '-d', process.env.DIST], { stdio: 'ignore' });
const base = `http://localhost:${port + 5}/`;
// Los avisos necesitan el Chromium completo: la versión reducida los da siempre por bloqueados.
const browser = await chromium.launch({ ...(PART === 'avisos' && { channel: 'chromium' }), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// Sin tarjeta gráfica y con pocos núcleos todo tarda varias veces más: ESPERA alarga los límites, no rebaja lo que se exige.
const SLOW = Number(process.env.ESPERA) || 1;
const t0 = Date.now();
const ok = (c, label) => {
  if (!c) throw new Error(`FALLO ${label}`);
  console.log(`OK ${label} (${Math.round((Date.now() - t0) / 1000)} s)`);
};
const errors = [];
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
/** Elegir garaje: se mira el coche y se añade. */
const choose = async (p, name) => { await button(p, name).first().click(); await button(p, 'Elegir este coche').click(); };
const tab = (p, name) => p.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name, exact: true }).click();
async function visitor(options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block', ...options });
  // La compilación apunta a un puerto; cada mitad tiene su propio servidor.
  if (port !== 54321) await ctx.route('http://localhost:54321/**', (r) => r.continue({ url: r.request().url().replace(':54321', `:${port}`) }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000 * SLOW);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => void d.accept());
  await page.addInitScript(() => localStorage.getItem('rc:v1:settings') ?? localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', muted: true, boarding: false })));
  return page;
}
/** Entra con el enlace personal de alguien que ya tiene cuenta. */
async function person(n, options) {
  const page = await visitor(options);
  await page.goto(`${base}#entrar/${db.as(n, 'select public.entry_link()')}`);
  await button(page, 'Entrar en este dispositivo').click();
  await button(page, 'Crear liga').waitFor();
  return page;
}
async function until(test, seconds) {
  for (let i = 0; i < seconds * 2 * SLOW; i++) {
    if (test()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('no ha llegado a tiempo');
}
let turn = 0;
const reopen = (p, page) => p.goto(`${base}?${++turn}#${page}`);
/** Corre un intento: el piloto automático arranca ya cerca de la meta y el reloj del servidor avanza lo mismo. */
async function race(p, label, { offline = false } = {}) {
  await button(p, label).click();
  await p.waitForURL(/#carrera\//);
  const at = p.url().split('#')[1];
  const length = Number(db.sql(`select length_m from public.sprints where id = '${at.split('/')[1].split('?')[0]}'`));
  await reopen(p, `${at}&skip=${length - 90}`);
  await p.getByText('Oficial', { exact: true }).waitFor({ timeout: 60000 * SLOW });
  // El servidor apunta la salida real; desde ahí pasa el tiempo que se ha saltado el piloto automático.
  await until(() => db.sql("select count(*) from public.league_attempts where status = 'en_curso' and went_at is not null") === '1', 60);
  db.advance('48 seconds');
  if (offline) {
    await p.context().setOffline(true);
    await p.getByText(/Resultado oficial pendiente de envío/).waitFor({ timeout: 180000 * SLOW });
    await p.context().setOffline(false);
  }
  await p.getByText(/Resultado oficial recibido/).waitFor({ timeout: 180000 * SLOW });
}
const quick = (n, day, car, ms, wear = '{}') => db.as(n, `
  do $$ declare a jsonb; begin
    a := public.league_start((select id from public.league_days where n = ${day}), '${car}');
    perform public.league_go((a ->> 'id')::uuid);
    perform set_config('t.id', a ->> 'id', false); perform set_config('t.wear', ((a -> 'wear') || '${wear}'::jsonb)::text, false);
  end $$; reset role; update test.shift set by = by + interval '60 seconds'; set role authenticated;
  select public.league_submit(current_setting('t.id')::uuid, ${ms}, 0, array[${Math.round(ms / 3)}, ${Math.round((ms * 2) / 3)}, ${ms}], '{}', current_setting('t.wear')::jsonb);`);

try {
  // El recorrido no debe cruzar la medianoche real de Madrid.
  db.sql(`update test.shift set by = (date_trunc('day', now() at time zone 'Europe/Madrid') + interval '10 hours') at time zone 'Europe/Madrid' - now()`);
  if (PART === 'enlace') {
    const host = await visitor({ ...devices['Pixel 7'], deviceScaleFactor: 2 });
    await host.goto(base);
    await button(host, /^Ligas/).click();
    await host.getByRole('heading', { name: 'Crea la tuya' }).waitFor();
    await host.waitForTimeout(700);
    await host.screenshot({ path: `${out}enlace-1-puerta.png` });
    await button(host, 'Crear liga').click();
    await host.getByLabel('Tu nombre de piloto').fill('Dácil');
    await host.getByLabel('Nombre de la liga').fill('Los del Norte');
    await button(host, '7 días').click();
    await button(host, 'Hoy').click();
    await button(host, 'Con daños críticos').click();
    await host.waitForTimeout(700);
    await host.screenshot({ path: `${out}enlace-2-crear.png`, fullPage: true });
    ok(!(await host.locator('input[type=email], input[type=password]').count()), 'no se pide correo ni contraseña');
    await button(host, 'Crear liga').click();
    await host.getByRole('heading', { name: 'Invita a tu gente' }).waitFor();
    const link = await host.getByLabel('Enlace').inputValue();
    ok(/#invitacion\/[0-9a-f]{64}$/.test(link), 'liga creada y enlace a la vista en el mismo paso');
    const wa = await host.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
    ok(decodeURIComponent(wa).endsWith(link) && wa.startsWith('https://wa.me/?text='), 'el botón de WhatsApp lleva el enlace');
    await host.waitForTimeout(700);
    await host.screenshot({ path: `${out}enlace-3-invitar.png` });
    const league = host.url().split('#')[1];
    await reopen(host, league);
    await host.getByRole('heading', { name: 'Invita a tu gente' }).waitFor();
    ok((await host.getByLabel('Enlace').inputValue()) === link, 'al volver a la liga sigue siendo el mismo enlace');
    await choose(host, /Toyoda Yariz/);
    await choose(host, /BMV M3/);
    await host.getByText(/Con tracción trasera/).waitFor();
    await host.waitForFunction(() => getComputedStyle(document.querySelector('[data-testid=coche-liga]')).opacity === '1');
    await host.waitForTimeout(1500);
    await host.evaluate(() => document.querySelector('[role=group][aria-label=Coches]').scrollIntoView());
    await host.screenshot({ path: `${out}enlace-6-garaje.png` });
    await button(host, 'Entrar en la liga').click();
    await button(host, 'Correr intento 1 de 3').waitFor();
    await host.getByText(/todos corren sin ayudas/).waitFor();
    ok(!(await host.getByText('Ayudas a la conducción').count()), 'en la liga no se eligen ayudas');
    await button(host, 'Correr intento 1 de 3').scrollIntoViewIfNeeded();
    await host.waitForTimeout(500);
    await host.screenshot({ path: `${out}enlace-7-sin-ayudas.png` });

    const guest = await visitor({ ...devices['Pixel 7'], deviceScaleFactor: 2 });
    await guest.goto(link);
    await guest.getByRole('heading', { name: 'Los del Norte' }).waitFor();
    await guest.getByText('Dácil te invita').waitFor();
    await guest.getByLabel('Tu nombre de piloto').fill('Nira');
    await guest.waitForTimeout(700);
    await guest.screenshot({ path: `${out}enlace-4-invitada.png` });
    await button(guest, 'Entrar').click();
    await guest.getByRole('heading', { name: 'Monta tu garaje' }).waitFor();
    ok(guest.url().endsWith(league), 'con el enlace y un nombre se llega a la liga');
    await choose(guest, /Peugiot 208/);
    await choose(guest, /Skoba Favia/);
    await button(guest, 'Entrar en la liga').click();
    await button(guest, 'Correr intento 1 de 3').waitFor();
    ok(!(await button(guest, 'Invitar').count()), 'invita solo quien administra');
    await reopen(host, league);
    await button(host, 'Invitar').waitFor();
    ok(!(await host.getByRole('heading', { name: 'Invita a tu gente' }).count()), 'cuando ya hay alguien, el enlace se pliega en un botón');

    await reopen(guest, 'sala');
    await button(guest, 'Mi cuenta').click();
    await button(guest, 'Crear mi enlace').click();
    const mine = await guest.getByLabel('Enlace').inputValue();
    await guest.waitForTimeout(500);
    await guest.screenshot({ path: `${out}enlace-5-cuenta.png` });
    const other = await visitor();
    await other.goto(`${base}#sala`);
    await other.getByLabel('Pega aquí el enlace').fill(`mira: ${mine}`);
    await button(other, 'Abrir').click();
    await button(other, 'Entrar en este dispositivo').click();
    await other.getByText('Hola, Nira').waitFor();
    await button(other, /Los del Norte/).click();
    await button(other, 'Correr intento 1 de 3').waitFor();
    ok(true, 'el enlace personal lleva la cuenta y el garaje a otro dispositivo');
    const thief = await visitor();
    await thief.goto(mine);
    await button(thief, 'Entrar en este dispositivo').click();
    await thief.getByRole('alert').getByText(/ya se usó/).waitFor();
    ok(true, 'y no vale dos veces');

    await reopen(host, 'sala');
    await button(host, 'Pilotos').click();
    await button(host, 'Ha perdido el acceso').click();
    const rescue = await host.getByLabel('Enlace').inputValue();
    await button(host, 'Revocar').click();
    await host.getByText(/de 50 usos/).waitFor({ state: 'detached' });
    await button(host, 'Charla').click();
    await host.getByText(/para que Nira vuelva a entrar/).waitFor();
    await thief.goto(rescue);
    await button(thief, 'Entrar en este dispositivo').click();
    await thief.getByText('Hola, Nira').waitFor();
    ok(true, 'quien administra puede devolver el acceso, y queda anunciado');
    const late = await visitor();
    await late.goto(link);
    await late.getByRole('alert').getByText(/no vale/).waitFor();
    ok(true, 'una invitación revocada ya no sirve');
    await reopen(host, league);
    await button(host, 'Invitar').click();
    await host.getByLabel('Enlace').waitFor();
    ok((await host.getByLabel('Enlace').inputValue()) !== link, 'y la liga da un enlace nuevo');
    await reopen(guest, league);
    await tab(guest, 'Calendario');
    ok(!(await button(guest, 'Eliminar la liga').count()), 'a quien no creó la liga no se le ofrece eliminarla');
    await tab(host, 'Calendario');
    await button(host, 'Eliminar la liga').scrollIntoViewIfNeeded();
    await host.waitForTimeout(500);
    await host.screenshot({ path: `${out}enlace-8-eliminar.png` });
    await button(host, 'Eliminar la liga').click();
    await host.waitForURL(/#sala$/);
    await host.getByText('Hola, Dácil').waitFor();
    ok(db.sql('select count(*) from public.leagues').trim() === '0', 'quien la creó la elimina y desaparece para todos');
    await reopen(guest, 'sala');
    await guest.getByText('Hola, Nira').waitFor();
    await guest.getByText(/Todavía no estás en ninguna liga/).waitFor();
    const wide = await host.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    ok(!wide, 'en el móvil nada se sale de la pantalla');
    throw 'fin';
  }
  if (PART === 'avisos') {
    db.sql(`insert into auth.users (id, raw_user_meta_data) values ('${uid(1)}', '{"display_name":"Dácil"}'), ('${uid(2)}', '{"display_name":"Nira"}'); insert into public.app_admins values ('${uid(1)}')`);
    const group = db.as(1, `select public.create_group('Amigos')`);
    const league = db.as(1, `select public.create_league('${group}', 'Los del Norte', 5, '${db.sql(`select (app.clock() at time zone 'Europe/Madrid')::date`)}', '{"garage":1}')`);
    const invite = db.as(1, `select public.create_invitation('${group}', 5, 24)`);
    db.as(2, `select public.redeem_invitation('${invite}')`);
    for (const n of [1, 2]) db.as(n, `select public.join_league('${league}', '{peugiot-208-r4}')`);
    const a = await visitor({ ...devices['Pixel 7'], deviceScaleFactor: 2, serviceWorkers: 'allow' });
    const ctx = a.context();
    await ctx.grantPermissions(['notifications'], { origin: base.slice(0, -1) });
    // Sin pantalla, Chromium no tiene servicio de avisos detrás: se imita la suscripción, con claves de verdad.
    await ctx.addInitScript(() => {
      const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      let sub = null;
      PushManager.prototype.getSubscription = async () => sub;
      PushManager.prototype.subscribe = async (o) => {
        if (!o.userVisibleOnly || String(o.applicationServerKey).length !== 87) throw new Error('clave mal');
        const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        const keys = { p256dh: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: b64(crypto.getRandomValues(new Uint8Array(16))) };
        return (sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/prueba', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/prueba', keys }), unsubscribe: async () => { sub = null; return true; } });
      };
    });
    await a.goto(`${base}#entrar/${db.as(1, 'select public.entry_link()')}`);
    await button(a, 'Entrar en este dispositivo').click();
    await button(a, 'Crear liga').waitFor();
    await a.evaluate(() => navigator.serviceWorker.ready);
    await reopen(a, `liga/${league}`);
    await button(a, 'Avisarme').scrollIntoViewIfNeeded();
    await a.waitForTimeout(600);
    await a.screenshot({ path: `${out}avisos-1-pedir.png` });
    await button(a, 'Avisarme').click();
    await button(a, 'Quitar avisos').waitFor();
    ok(db.sql('select count(*) from app.push_devices') === '1', 'el dispositivo queda apuntado con su permiso');
    await a.screenshot({ path: `${out}avisos-2-puesto.png` });
    for (const ms of [55000, 55100, 55200]) quick(1, 1, 'peugiot-208-r4', ms);
    for (const ms of [56000, 56100]) quick(2, 1, 'peugiot-208-r4', ms);
    ok(db.sql('select count(*) from net.calls') === '0', 'con un intento por correr no hay aviso');
    quick(2, 1, 'peugiot-208-r4', 56200);
    ok(db.sql('select count(*) from net.calls') === '1', 'el último intento de la liga despierta a la función');
    const sent = [];
    const total = await db.deliver(async (url, init) => { sent.push([url, init.headers['Content-Encoding'], init.body.length]); return new Response(null, { status: 201 }); });
    ok(total === 1 && sent[0][0].endsWith('/prueba') && sent[0][1] === 'aes128gcm', `sale cifrado hacia ese dispositivo (${sent[0][2]} bytes)`);
    ok((await db.deliver(async () => { throw new Error('repetido'); })) === 0, 'y no se envía dos veces');
    // Llega al navegador: el service worker real lo enseña y, al tocarlo, lleva a la repetición.
    const day = db.sql(`select id from public.league_days where n = 1`);
    const { message } = await import('../../supabase/functions/avisos/reparto.ts');
    const cdp = await ctx.newCDPSession(a);
    const found = new Promise((r) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations[0] && r(e.registrations[0].registrationId)));
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: base.slice(0, -1), registrationId: await found, data: JSON.stringify(message({ day_id: day, n: 1, league: 'Los del Norte' })) });
    const [worker] = ctx.serviceWorkers();
    const seen = () => worker.evaluate(async () => (await self.registration.getNotifications()).map((n) => ({ title: n.title, body: n.body, url: n.data.url })));
    for (let i = 0; i < 20 && !(await seen()).length; i++) await a.waitForTimeout(250);
    const [shown] = await seen();
    ok(shown?.title === 'Los del Norte: habéis corrido todos', `se ve «${shown?.title}. ${shown?.body}»`);
    await worker.evaluate(async () => { const [notification] = await self.registration.getNotifications(); self.dispatchEvent(new self.NotificationEvent('notificationclick', { notification })); });
    await a.waitForURL(new RegExp(`#jornada/${day}`));
    ok(true, 'al tocarlo se abre la repetición de esa jornada');
    await reopen(a, `liga/${league}`);
    await button(a, 'Avisarme').click();
    await button(a, 'Quitar avisos').click();
    await button(a, 'Avisarme').waitFor();
    ok(db.sql('select count(*) from app.push_devices') === '0', 'se pueden quitar');
    throw 'fin';
  }
  if (PART === 'admin') {
    db.sql(`insert into app.founder_codes values (app.hash('codigo-de-prueba-uno'), now() + interval '30 days'), (app.hash('codigo-de-prueba-dos'), now() + interval '30 days')`);
    const boss = await visitor({ ...devices['Pixel 7'], deviceScaleFactor: 2 });
    await boss.goto(`${base}#invitacion/codigo-de-prueba-uno`);
    await boss.getByLabel('Tu nombre de piloto').fill('Dácil');
    await button(boss, 'Entrar').click();
    await boss.waitForURL(/#admin$/);
    await boss.getByTestId('ahora').getByText('Dácil').waitFor();
    ok(true, 'el enlace de dueño lleva al panel');

    const player = await visitor();
    let pass = '';
    player.on('request', (r) => { if (r.url().includes('/rpc/ping')) pass = r.headers().authorization; });
    await player.goto(`${base}#nueva-liga`);
    await player.getByLabel('Tu nombre de piloto').fill('Nira');
    await player.getByLabel('Nombre de la liga').fill('Los del Norte');
    await button(player, 'Crear liga').click();
    await player.getByRole('heading', { name: 'Invita a tu gente' }).waitFor();
    await reopen(player, 'admin');
    await player.getByText(/solo para quien lleva el juego\. Si es/).waitFor();
    const direct = await fetch(`http://127.0.0.1:${port}/rest/v1/rpc/admin_overview`, { method: 'POST', headers: { authorization: pass, 'content-type': 'application/json' }, body: '{}' });
    const answer = { status: direct.status, body: await direct.text() };
    ok(answer.status === 403 && /sin_permiso/.test(answer.body), 'quien juega no ve el panel ni pidiéndolo directamente al servidor');
    await reopen(player, '');
    await button(player, /^Ligas/).waitFor();
    ok(!(await button(player, /^Administración/).count()), 'ni le sale en el menú');

    await reopen(player, 'carrera/la-salemera');
    await until(() => db.sql(`select count(*) from app.play_days d join public.profiles p on p.id = d.user_id where p.display_name = 'Nira' and d.runs = 1`) === '1', 100);
    ok(true, 'la salida de una carrera por libre queda contada');
    await boss.getByTestId('ahora').getByText(/^Corriendo La Salemera/).waitFor({ timeout: 40000 * SLOW });
    ok(true, 'y el panel lo enseña solo, sin recargar');
    await boss.waitForTimeout(500);
    await boss.screenshot({ path: `${out}admin-1-ahora.png`, fullPage: true });
    await player.context().close();
    await button(boss, 'Salas y ligas').click();
    await boss.getByText('Los del Norte (en juego)').waitFor();
    await boss.screenshot({ path: `${out}admin-2-salas.png`, fullPage: true });
    db.advance('4 minutes');
    await reopen(boss, 'admin');
    await boss.getByText(/^Última vez: hace [45] min/).waitFor();
    ok(!(await boss.getByTestId('ahora').getByText('Nira').count()), 'al irse deja de salir conectado');
    ok(!(await boss.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'en el móvil nada se sale de la pantalla');
    await reopen(boss, '');
    await button(boss, /^Administración/).waitFor();
    await boss.waitForTimeout(3000);
    await boss.screenshot({ path: `${out}admin-3-portada.png` });

    const second = await visitor();
    await second.goto(`${base}#nueva-liga`);
    await second.getByLabel('Tu nombre de piloto').fill('Yeray');
    await second.getByLabel('Nombre de la liga').fill('Los del Sur');
    await button(second, 'Crear liga').click();
    await second.getByRole('heading', { name: 'Invita a tu gente' }).waitFor();
    await reopen(second, 'invitacion/codigo-de-prueba-dos');
    await button(second, 'Entrar como Yeray').click();
    await second.getByTestId('ahora').getByText('Yeray').waitFor();
    await second.waitForTimeout(900);
    await second.screenshot({ path: `${out}admin-4-escritorio.png`, fullPage: true });
    ok(true, 'el enlace de dueño también vale para una cuenta que ya existía');
    throw 'fin';
  }
  db.sql(`insert into auth.users (id, raw_user_meta_data) values ('${uid(1)}', '{"display_name":"Dácil"}'), ('${uid(2)}', '{"display_name":"Nira"}'), ('${uid(3)}', '{"display_name":"Yeray"}');
    insert into public.app_admins values ('${uid(1)}');`);
  db.as(1, `select public.create_group('Los del Norte')`);
  db.sql(`insert into public.group_members (group_id, user_id, role) select id, u, 'jugador' from public.private_groups, unnest(array['${uid(2)}', '${uid(3)}']::uuid[]) u`);

  if (PART === 'revision') {
    // Un tiempo dudoso no puntúa; aprobarlo con la jornada ya cerrada rehace puestos y créditos, y se ve en pantalla.
    const today = db.sql(`select (app.clock() at time zone 'Europe/Madrid')::date`);
    const league = db.as(1, `select public.create_league((select id from public.private_groups), 'Juego limpio', 7, '${today}', '{"garage":1}')`);
    for (const n of [1, 2, 3]) db.as(n, `select public.join_league('${league}', '{peugiot-208-r4}')`);
    quick(2, 1, 'peugiot-208-r4', 30000);
    quick(2, 1, 'peugiot-208-r4', 57000);
    quick(3, 1, 'peugiot-208-r4', 55000);
    const a = await person(1, { ...devices['Pixel 7'], deviceScaleFactor: 2 });
    await reopen(a, `liga/${league}`);
    const table = a.getByTestId('clasificacion-dia');
    await table.getByText('· otro tiempo en revisión').waitFor();
    ok((await table.locator('tr').count()) === 2 && /55[.,]000/.test(await table.locator('tr').first().innerText()), 'el tiempo dudoso no lidera la clasificación');
    await a.screenshot({ path: `${out}revision-1-hoy.png`, fullPage: true });
    db.advance('1 day');
    await reopen(a, `liga/${league}`);
    await a.getByText('Hay tiempos en revisión que no puntúan hasta que decidas:').waitFor();
    await button(a, 'Jornada 1 (1)').click();
    await button(a, 'Dar por válido').waitFor();
    ok((await button(a, 'Devolver intento').count()) === 0, 'con la jornada cerrada no se ofrece devolver el intento');
    await a.waitForTimeout(600);
    await a.screenshot({ path: `${out}revision-2-cerrada.png`, fullPage: true });
    await button(a, 'Dar por válido').click();
    await until(async () => true, 1);
    await a.getByText('Hay tiempos en revisión que no puntúan hasta que decidas:').waitFor({ state: 'detached' });
    ok(db.sql(`select string_agg(p.display_name || ' ' || e.pos, ',' order by e.pos) from public.league_entries e join public.profiles p on p.id = e.user_id where e.day_id = (select id from public.league_days where n = 1) and e.pos is not null`).startsWith(db.sql(`select display_name from public.profiles where id = '${uid(2)}'`)), 'aprobado, sube al primer puesto');
    const c = await person(3);
    await reopen(c, `liga/${league}`);
    await tab(c, 'Premios');
    await c.getByText('Jornada 1: ajuste tras revisar un tiempo').waitFor();
    await c.waitForTimeout(500);
    await c.screenshot({ path: `${out}revision-3-ajuste.png` });
    ok(db.as(3, `select public.league_state('${league}') ->> 'credits'`) === '350', 'y a quien baja se le ajusta el saldo a la vista');
    // Con la pantalla abierta y sin novedades solo se pregunta si hay algo nuevo.
    await tab(c, 'Hoy');
    await c.waitForRequest(/league_mark/, { timeout: 30000 * SLOW });
    await c.waitForTimeout(5000);
    const asked = [];
    c.on('request', (r) => { if (r.method() === 'POST') asked.push(r.url().split('/').pop()); });
    await c.waitForTimeout(45000);
    ok(asked.filter((u) => u === 'league_mark').length >= 2 && asked.every((u) => u === 'league_mark' || u === 'ping'), `sin novedades no se descarga nada más (${asked.join(', ')})`);
    quick(2, 2, 'peugiot-208-r4', 56000);
    await c.getByTestId('clasificacion-dia').getByText('56.000').or(c.getByTestId('clasificacion-dia').getByText('56,000')).first().waitFor({ timeout: 30000 * SLOW });
    ok(true, 'y un tiempo nuevo aparece solo');
    ok(errors.length === 0, `sin errores de consola ${errors.join(' | ')}`);
    throw 'fin';
  }
  if (PART === 'idioma') {
    // Todas las pantallas en inglés: ni un texto en español ni nada que se salga, en móvil y en escritorio.
    const today = db.sql(`select (app.clock() at time zone 'Europe/Madrid')::date`);
    const league = db.as(1, `select public.create_league((select id from public.private_groups), 'Kings League', 7, '${today}', '{"garage":2,"retire":"critico"}')`);
    for (const n of [1, 2, 3]) db.as(n, `select public.join_league('${league}', '{skoba-favia-r2,bmv-m3-e30}')`);
    quick(1, 1, 'skoba-favia-r2', 51240, '{"motor":44,"suspension_del":81,"direccion":28}');
    for (const ms of [52980, 53410]) quick(1, 1, 'skoba-favia-r2', ms);
    for (const ms of [51890, 52110, 54020]) quick(3, 1, 'skoba-favia-r2', ms, '{"neumaticos":22}');
    db.sql(`update public.league_attempts set status = 'revision', flags = '{pausas}' where total_ms = 54020`);
    const champ = db.as(1, `insert into public.championships (group_id, name, points, damage) values ((select id from public.private_groups), 'Winter Cup', '{25,18,15}', 'reales') returning id`).split('\n')[0];
    db.as(1, `insert into public.championship_stages (championship_id, position, stage_id, condition, hour, max_attempts, opens_at, closes_at) values ('${champ}', 1, 'la-salemera', 'mojado', 'noche', 3, now() - interval '1 hour', now() + interval '5 days'); select public.publish_championship('${champ}')`);
    db.as(1, `insert into public.championship_entries (championship_id, car_id) values ('${champ}', 'skoba-favia-r2')`);
    const stages = [...JSON.parse(readFileSync('src/data/stages/tramos.json')).map((s) => s.name), 'Gran Canaria', 'La Palma', 'La Gomera', 'El Hierro', 'La Palma Isla Bonita', 'La Laguna', 'Los del Norte', 'Islas Canarias', 'Tierras de El Hierro', 'Isla de Lanzarote', 'Norte de Tenerife', 'Villa de Adeje', 'Ciudad de La Laguna', 'Ciudad de Telde', 'Isla de El Hierro', 'Pájara', 'Cardón', 'Dácil', 'Parc fermé', 'Español'];
    const names = [...stages, ...stages.flatMap((s) => s.split(' – '))].sort((x, y) => y.length - x.length);
    const spanish = /[áéíóúñ]|\b(el|la|los|las|de|del|con|sin|por|para|que|una|un|tus?|en|ya|hay|está|es|y|se|no se|tramos?|coches?|jornadas?|ligas?)\b|[¿¡]/i;
    const bad = [];
    for (const [view, options] of [['movil', { ...devices['Pixel 7'], deviceScaleFactor: 1 }], ['escritorio', {}]]) {
      const p = await visitor(options);
      const check = async (label) => {
        await p.waitForTimeout(900);
        const { texts, wide } = await p.evaluate(() => {
          const texts = [];
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) if (walk.currentNode.data.trim() && !walk.currentNode.parentElement.closest('[lang=es], script, style')) texts.push(walk.currentNode.data.trim());
          for (const e of document.querySelectorAll('[aria-label], [title], [placeholder]')) for (const a of ['aria-label', 'title', 'placeholder']) if (e.getAttribute(a)) texts.push(e.getAttribute(a));
          const over = [...document.querySelectorAll('button, h1, h2, a, label, p')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.overflow-x-auto'); });
          return { texts, wide: document.documentElement.scrollWidth > innerWidth || over.map((e) => e.textContent.slice(0, 40)).join(' / ') };
        });
        for (const text of new Set(texts)) if (spanish.test(names.reduce((s, n) => s.replaceAll(n, '·'), text))) bad.push(`${view} ${label}: ${text.slice(0, 120)}`);
        if (wide) bad.push(`${view} ${label}: se sale de la pantalla ${wide === true ? '' : wide}`);
        await p.screenshot({ path: `${out}en-${view}-${label}.png`, fullPage: true });
      };
      await p.goto(`${base}#ajustes`);
      await button(p, 'English').click();
      await p.getByRole('heading', { name: 'Settings' }).waitFor();
      await reopen(p, '');
      await button(p, /^Leagues/).waitFor();
      await p.waitForTimeout(2500);
      await check('portada');
      for (const page of ['mapa', 'garaje', 'preparacion/valleseco-artenara', 'clasificacion', 'logros', 'ajustes', 'botones', 'sala']) { await reopen(p, page); await p.waitForTimeout(1200); await check(page.split('/')[0]); }
      await p.goto(`${base}?i#entrar/${db.as(1, 'select public.entry_link()')}`);
      await button(p, 'Sign in on this device').waitFor();
      await check('entrar');
      await button(p, 'Sign in on this device').click();
      await button(p, 'Create league').waitFor();
      for (const name of ['Leagues', 'Championships', 'Chat', 'Statistics', 'Drivers', 'My account']) { await button(p, name).click(); await check(`sala-${name}`); }
      await reopen(p, `liga/${league}`);
      await p.getByTestId('clasificacion-dia').waitFor();
      for (const name of ['Today', 'Overall', 'Garage', 'Workshop', 'Prizes', 'Calendar']) { await p.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true }).click(); await p.waitForTimeout(1500); await check(`liga-${name}`); }
      await reopen(p, `campeonato/${champ}`);
      await p.getByText('Winter Cup').waitFor();
      await p.getByText('without aids').waitFor();
      if (await p.getByText('Driving aids').count()) bad.push(`${view}: el campeonato deja elegir ayudas`);
      await check('campeonato');
      await reopen(p, 'nuevo-campeonato');
      await button(p, 'Add').click();
      await check('nuevo-campeonato');
      await reopen(p, 'nueva-liga');
      await button(p, 'Change more rules').click();
      await check('nueva-liga');
      const guest = db.as(1, `select public.create_invitation((select id from public.private_groups), 5, 24)`);
      await reopen(p, `invitacion/${guest}`);
      await button(p, /^Join as/).waitFor();
      await check('invitacion');
    }
    if (bad.length) throw new Error(`FALLO en inglés:\n${bad.join('\n')}`);
    ok(true, 'ninguna pantalla deja textos en español ni se sale por los lados');
    const p = await visitor({ ...devices['Pixel 7 landscape'], deviceScaleFactor: 1 });
    await p.goto(`${base}#ajustes`);
    await button(p, 'English').click();
    await p.getByRole('heading', { name: 'Settings' }).waitFor();
    const { lengthM } = JSON.parse(readFileSync('src/data/stages/tramos.json')).find((s) => s.id === 'la-salemera');
    await reopen(p, `carrera/la-salemera?skip=${lengthM - 330}`);
    await p.waitForFunction(() => document.querySelector('[data-testid=copiloto]')?.textContent.length > 3, null, { timeout: 120000 * SLOW });
    await p.waitForTimeout(6000);
    const note = await p.getByTestId('copiloto').textContent();
    ok(/Left|Right|Hairpin|Crest|Finish/.test(note), `el copiloto canta en inglés: ${note}`);
    await p.screenshot({ path: `${out}en-carrera.png`, timeout: 90000 * SLOW });
    await p.getByText('Driving', { exact: true }).waitFor({ timeout: 240000 * SLOW });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${out}en-resultado.png`, timeout: 90000 * SLOW });
    throw 'fin';
  }

  const a = await person(1);
  await button(a, 'Crear liga').click();
  await a.getByLabel('Nombre de la liga').fill('Liga de Reyes');
  await button(a, '7 días').click();
  await button(a, 'Hoy').click();
  if (PART === 'abandono') await button(a, 'Con daños críticos').click();
  await a.screenshot({ path: `${out}liga-nueva.png`, fullPage: true });
  await button(a, 'Crear liga').click();
  await a.getByRole('heading', { name: 'Monta tu garaje' }).waitFor();
  const league = a.url().split('#')[1];
  await choose(a, /Toyoda Yariz/);
  await choose(a, /BMV M3/);
  await a.screenshot({ path: `${out}liga-garaje-elegir.png`, fullPage: true });
  await button(a, 'Entrar en la liga').click();
  await button(a, 'Correr intento 1 de 3').waitFor();
  ok(true, 'liga creada y garaje elegido');

  if (PART === 'abandono') {
    // Sale tocado y se tira contra lo primero que encuentra: aquí conduce el teclado, no el piloto automático.
    // El sorteo puede dar un llano sin nada contra lo que chocar, así que se fija un tramo con riscos desde la salida.
    db.sql(`update public.league_days set sprint_id = 'santa-cruz-de-la-palma.150' where n = 1`);
    db.sql(`update public.league_cars set wear = wear || '{"motor":55,"suspension_del":68,"direccion":40,"carroceria":30}'`);
    await reopen(a, league);
    await button(a, 'Correr intento 1 de 3').click();
    await a.waitForURL(/#carrera\//);
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('rc:v1:official'))?.started, null, { timeout: 90000 * SLOW });
    ok(await a.getByTestId('danos').getByText('68 %').count(), 'la silueta sale con los daños que traía el coche');
    await a.waitForTimeout(5000);
    // Con recorte: pedir la captura del elemento espera a que esté quieto, y con gráficos por software no llega.
    await a.screenshot({ path: `${out}liga-silueta.png`, clip: await a.getByTestId('danos').boundingBox() });
    await a.keyboard.down('ArrowUp');
    await a.keyboard.down('ArrowRight');
    await a.getByText('Abandono', { exact: false }).first().waitFor({ timeout: 90000 * SLOW });
    ok(await a.getByText('La grúa viene en camino…').first().isVisible(), 'y avisa de que la grúa viene en camino');
    await a.screenshot({ path: `${out}liga-abandono.png` });
    await a.keyboard.up('ArrowUp');
    await a.keyboard.up('ArrowRight');
    ok(true, 'el accidente deja el coche parado en el tramo');
    await a.getByText(/Resultado oficial recibido: abandono anotado/).waitFor({ timeout: 60000 * SLOW });
    await a.screenshot({ path: `${out}liga-abandono-resumen.png` });
    await button(a, 'Volver a la liga').click();
    await a.getByTestId('intentos').getByText(/Abandono · /).waitFor();
    await button(a, 'Correr intento 2 de 3').waitFor();
    ok(db.sql(`select status || ' ' || (total_ms is null) from public.league_attempts`).trim() === 'abandono true', 'gasta el intento, sin tiempo, y se puede volver a salir');
    db.sql(`delete from public.league_attempts; update public.league_cars set wear = wear || '{"motor":80}'`);
    await reopen(a, league);
    await a.getByText('Con ese daño este coche no puede tomar la salida.').waitFor();
    await a.waitForTimeout(800);
    await a.screenshot({ path: `${out}liga-no-apto.png`, fullPage: true });
    ok(await button(a, 'Correr intento 1 de 3').isDisabled(), 'con daño crítico hay que pasar por el taller');
    throw 'fin';
  }

  const b = await person(2, { ...devices['Pixel 7'], deviceScaleFactor: 1 });
  await b.getByText('Liga de Reyes').click();
  await choose(b, /Peugiot 208/);
  await choose(b, /Skoba Favia/);
  await button(b, 'Entrar en la liga').click();
  await button(b, 'Correr intento 1 de 3').waitFor();
  db.as(3, `select public.join_league((select id from public.leagues), '{skoba-favia-r2,peugiot-208-r4}')`);

  if (PART === 'carrera') {
    await race(b, 'Correr intento 1 de 3');
    await b.screenshot({ path: `${out}liga-meta.png` });
    await button(b, 'Volver a la liga').click();
    await b.getByTestId('intentos').getByText(/\d:\d\d/).first().waitFor();
    ok(true, 'primer intento corrido en el navegador y registrado');

    await button(b, 'Correr intento 2 de 3').click();
    await b.waitForURL(/#carrera\//);
    await b.waitForFunction(() => JSON.parse(localStorage.getItem('rc:v1:official'))?.started, null, { timeout: 90000 * SLOW });
    await b.reload();
    await b.getByText(/ya tomó la salida/).waitFor();
    await reopen(b, league);
    await button(b, 'Darlo por perdido').click();
    await b.getByText('No terminado').waitFor();
    ok(true, 'recargar en carrera gasta el intento y se puede seguir');

    await race(b, 'Correr intento 3 de 3', { offline: true });
    await button(b, 'Volver a la liga').click();
    await b.getByText(/Has completado tus tres intentos/).waitFor();
    ok(!(await button(b, /Correr intento/).count()), 'el tercero termina sin red, se envía al volver y no hay cuarto');

    const day = db.sql(`select id from public.league_days where n = 1`).trim();
    await until(() => db.sql(`select count(*) from public.league_replays`).trim() === '1', 30);
    ok(true, 'la mejor de sus vueltas queda guardada para la repetición de todos');
    for (const ms of [51890, 52110, 54020]) quick(3, 1, 'skoba-favia-r2', ms);
    db.sql(`insert into public.league_replays (attempt_id, data, look) select x.id, r.data, r.look from public.league_replays r,
      (select id from public.league_attempts where car_id = 'skoba-favia-r2' order by total_ms limit 1) x`);
    await reopen(a, `jornada/${day}`);
    await a.getByText(/se abre cuando gastes tus tres intentos/).waitFor();
    ok(true, 'quien aún no ha gastado los suyos no puede verla');
    await reopen(b, league);
    // Cada tiempo se vuelve a correr en este navegador con los mandos grabados.
    const checks = b.getByTestId('comprobacion');
    const row = (name) => checks.locator('li', { hasText: name });
    await button(checks, 'Comprobar').click();
    await row('Nira').getByText('Repetido: sale el mismo tiempo').waitFor({ timeout: 90000 * SLOW });
    await row('Yeray').getByText('Sin grabación de los mandos').waitFor();
    ok(true, 'al repetir la carrera del navegador sale el mismo tiempo; quien no mandó sus mandos sale señalado');
    db.sql(`update public.league_replays set tape = (select tape from public.league_replays where tape is not null) where tape is null`);
    await button(checks, 'Repetir').click();
    await row('Yeray').getByText(/Al repetirlo (salen|no llega)/).waitFor({ timeout: 90000 * SLOW });
    await checks.scrollIntoViewIfNeeded();
    await b.screenshot({ path: `${out}liga-comprobacion.png` });
    ok(true, 'un tiempo inventado con los mandos de otro no cuadra');
    await button(b, 'Ver a todos a la vez').click();
    const board = b.getByRole('list', { name: 'Seguir a' });
    await board.getByRole('button').nth(1).waitFor({ timeout: 90000 * SLOW });
    ok((await board.getByRole('button').count()) === 2 && (await board.getByRole('button', { pressed: true }).textContent()).includes('Nira'), 'salen los dos a la vez y empieza siguiendo a quien la mira');
    await board.getByText('Sin repetición: Dácil').waitFor();
    await board.getByRole('button', { pressed: false }).dispatchEvent('click');
    await b.waitForFunction(() => document.querySelector('ol [aria-pressed=true]')?.textContent.includes('Yeray'));
    await button(b, 'Helicóptero').dispatchEvent('click');
    await b.waitForTimeout(3000);
    await b.screenshot({ path: `${out}liga-todos.png`, timeout: 90000 * SLOW });
    ok(true, 'tocar un nombre lleva la cámara a su coche');
  } else {
    for (const ms of [54210, 53050, 55500]) quick(2, 1, 'peugiot-208-r4', ms, '{"frenos_del":35}');
    quick(1, 1, 'toyoda-yariz-r2', 51240, '{"motor":44,"suspension_del":81,"direccion":28,"radiador":57,"carroceria":63}');
    quick(1, 1, 'toyoda-yariz-r2', 52980);
    quick(1, 1, 'toyoda-yariz-r2', 53410, '{"motor":99}');
    for (const ms of [51890, 52110, 54020]) quick(3, 1, 'skoba-favia-r2', ms, '{"neumaticos":22}');
    await reopen(a, league);
    await a.getByText('Hace falta el sí de todo el mundo').waitFor();
    await a.getByTestId('clasificacion-dia').getByText('Nira').waitFor();
    await a.waitForTimeout(800);
    await a.screenshot({ path: `${out}liga-hoy.png`, fullPage: true });

    await tab(a, 'Taller de Maxi');
    await a.getByRole('heading', { name: 'Qué reparar' }).waitFor();
    await button(a, 'Reparar · 60 min').waitFor();
    await a.waitForTimeout(3500);
    await a.screenshot({ path: `${out}liga-taller.png`, fullPage: true });
    ok(!(await a.getByText('99 %').count()), 'el taller enseña solo los daños de la mejor vuelta');
    await button(a, 'Reparar · 60 min').click();
    await a.getByTestId('reparacion').waitFor();
    await a.waitForTimeout(5000);
    await a.screenshot({ path: `${out}liga-reparando.png`, fullPage: true });
    ok(/59:|1:00:00/.test(await a.getByTestId('reparacion').textContent()), 'la reparación cuenta atrás');

    await tab(b, 'Hoy');
    await button(b, 'Sí, siguiente').click();
    await b.getByText('1 de 3').waitFor();
    db.as(3, `select public.league_vote((select id from public.league_days where n = 1), false)`);
    await reopen(a, league);
    await button(a, 'Sí, siguiente').click();
    await a.getByText('2 de 3').first().waitFor();
    ok(await a.getByText(/Jornada 1 de 7/).count(), 'con un no, la jornada sigue abierta');
    await a.getByRole('heading', { name: /Adelantar/ }).scrollIntoViewIfNeeded();
    await a.screenshot({ path: `${out}liga-voto.png` });
    db.as(3, `select public.league_vote((select id from public.league_days where n = 1), true)`);
    await reopen(a, league);
    await a.getByText(/Jornada 2 de 7/).waitFor();
    ok(true, 'unanimidad: se abre la jornada 2');
    await a.getByTestId('objetivos').getByText('Más cerca', { exact: true }).waitFor();
    await a.getByText('1/3', { exact: true }).waitFor();
    await a.getByTestId('objetivos').screenshot({ path: `${out}liga-objetivos.png` });
    ok(true, 'objetivos del día y avance hacia la próxima pieza a la vista');
    db.sql(`update public.leagues set config = config || '{"vote":"mayoria"}'`);
    await reopen(a, league);
    await a.getByText(/Basta con el sí de más de la mitad/).waitFor();
    await a.getByRole('heading', { name: /Adelantar/ }).getByText('0 de 2').waitFor();
    db.sql(`update public.leagues set config = config || '{"vote":"todos"}'`);
    await reopen(a, league);
    ok(true, 'con mayoría, la votación explica la otra regla');
    const car = button(a, 'Toyoda Yariz R2 · taller');
    ok(await car.isDisabled(), 'el coche del taller no se puede elegir para correr');

    await tab(a, 'Premios');
    // 500 por ganar, 25 por las tres vueltas y 20 por cada objetivo personal conseguido.
    const won = Number(db.as(1, `select (public.league_state((select id from public.leagues)) ->> 'credits')`));
    ok([525, 545, 565].includes(won) && won - 525 === Number(db.sql(`select coalesce(sum(amount), 0) from public.league_credits c join public.profiles p on p.id = c.user_id where kind = 'objetivo' and c.user_id = (select created_by from public.leagues)`)), `premio, participación y objetivos suman ${won}`);
    await a.getByTestId('saldo').getByText(String(won), { exact: true }).waitFor();
    await a.getByText('Del 11.º en adelante').waitFor();
    await a.waitForTimeout(600);
    await a.screenshot({ path: `${out}liga-premios.png`, fullPage: true });
    await tab(a, 'Garaje');
    await button(a, /BMV M3.*Listo/).click();
    await button(a, /^Motor/).click();
    await a.getByTestId('cifras').getByText('→').first().waitFor();
    await a.waitForTimeout(3500);
    await a.screenshot({ path: `${out}liga-garaje.png`, fullPage: true });
    await button(a, /Motor nivel 1 · 100/).click();
    await a.getByText(`${won - 100} créditos`).waitFor();
    await button(a, 'Comprar · 75').click();
    await a.getByText(`${won - 175} créditos`).waitFor();
    ok(true, 'premios repartidos, mejora y detalle estético comprados');
    for (const v of ['Delante', 'Detrás', 'Lateral', 'Interior']) {
      await button(a, v).click();
      await a.waitForTimeout(2500);
      await a.getByTestId('coche-liga').screenshot({ path: `${out}liga-vista-${v.toLowerCase().replace('á', 'a')}.png` });
    }
    ok(true, 'vistas del coche');

    await a.close();
    db.advance('61 minutes');
    const again = await person(1);
    await reopen(again, league);
    await tab(again, 'Taller de Maxi');
    await again.getByText('Este coche está como nuevo.').waitFor();
    ok(true, 'la reparación terminó con el juego cerrado');
    await tab(again, 'Calendario');
    await again.getByText('Final · jornada 1').waitFor();
    await again.waitForTimeout(600);
    await again.screenshot({ path: `${out}liga-calendario.png`, fullPage: true });
    await tab(again, 'General');
    await again.getByText('Clasificación general').waitFor();

    await reopen(b, league);
    await b.waitForTimeout(1200);
    await b.screenshot({ path: `${out}liga-movil.png`, fullPage: true });
    await tab(b, 'Garaje');
    await b.waitForTimeout(3500);
    await b.screenshot({ path: `${out}liga-movil-garaje.png`, fullPage: true });
    const wide = await b.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    ok(!wide, 'en el móvil nada se sale de la pantalla');
    await tab(b, 'Hoy');
    await b.context().route('**/rest/v1/**', (r) => r.abort());
    await b.waitForTimeout(500);
    await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await b.getByRole('alert').getByText(/No hay conexión/).first().waitFor();
    await b.context().unroute('**/rest/v1/**');
    await b.getByRole('button', { name: 'Reintentar' }).first().click();
    await b.getByRole('alert').first().waitFor({ state: 'detached' });
    ok(true, 'si el servidor cae se avisa y al volver se recupera');
  }
  ok(errors.length === 0, `sin errores de consola ${errors.join(' | ')}`);
} catch (e) {
  if (e === 'fin') ok(errors.length === 0, `sin errores de consola ${errors.join(' | ')}`);
  else {
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${out}liga-fallo-${PART}-${i}.png` }).catch(() => {});
  console.error(e.message, errors);
  process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.kill();
  db.stop();
}
