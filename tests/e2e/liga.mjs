// Recorrido completo de una liga con el navegador, contra un servidor local con las migraciones reales.
//   VITE_TEST_DRIVER=1 VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_KEY=local npx vite build --outDir /tmp/liga
//   DIST=/tmp/liga POSTGREST=/ruta/postgrest PARTE=carrera node tests/e2e/liga.mjs   (y otra vez con PARTE=gestion y PARTE=abandono)
// PostgREST se descarga de https://github.com/PostgREST/postgrest/releases (un solo archivo).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { startBackend, uid } from './servidor-local.mjs';

const out = 'screenshots/tmp/';
mkdirSync(out, { recursive: true });
const PART = process.env.PARTE ?? 'gestion';
const port = { carrera: 54321, gestion: 54331, abandono: 54341 }[PART];
const db = await startBackend({ port, postgrest: process.env.POSTGREST, people: { 'dacil@example.com': 1, 'nira@example.com': 2, 'yeray@example.com': 3 } });
const server = spawn('python3', ['-I', '-m', 'http.server', String(port + 5), '-d', process.env.DIST], { stdio: 'ignore' });
const base = `http://localhost:${port + 5}/`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const t0 = Date.now();
const ok = (c, label) => {
  if (!c) throw new Error(`FALLO ${label}`);
  console.log(`OK ${label} (${Math.round((Date.now() - t0) / 1000)} s)`);
};
const errors = [];
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const tab = (p, name) => p.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name, exact: true }).click();
async function person(email, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block', ...options });
  // La compilación apunta a un puerto; cada mitad tiene su propio servidor.
  if (port !== 54321) await ctx.route('http://localhost:54321/**', (r) => r.continue({ url: r.request().url().replace(':54321', `:${port}`) }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => void d.accept());
  await page.addInitScript(() => localStorage.getItem('rc:v1:settings') ?? localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', muted: true })));
  await page.goto(`${base}#sala`);
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill('da-igual-aqui');
  await button(page, 'Entrar').click();
  await page.getByRole('heading', { name: 'Los del Norte' }).waitFor();
  return page;
}
let turn = 0;
const reopen = (p, page) => p.goto(`${base}?${++turn}#${page}`);
/** Corre un intento: el piloto automático arranca ya cerca de la meta y el reloj del servidor avanza lo mismo. */
async function race(p, label, { offline = false } = {}) {
  await button(p, label).click();
  await p.waitForURL(/#carrera\//);
  const at = p.url().split('#')[1];
  db.advance('50 seconds');
  const length = Number(db.sql(`select length_m from public.sprints where id = '${at.split('/')[1].split('?')[0]}'`));
  await reopen(p, `${at}&skip=${length - 90}`);
  await p.getByText('Oficial', { exact: true }).waitFor({ timeout: 60000 });
  if (offline) {
    await p.context().setOffline(true);
    await p.getByText(/Resultado oficial pendiente de envío/).waitFor({ timeout: 180000 });
    await p.context().setOffline(false);
  }
  await p.getByText(/Resultado oficial recibido/).waitFor({ timeout: 180000 });
}
const quick = (n, day, car, ms, wear = '{}') => db.as(n, `
  do $$ declare a jsonb; begin
    a := public.league_start((select id from public.league_days where n = ${day}), '${car}');
    perform set_config('t.id', a ->> 'id', false); perform set_config('t.wear', ((a -> 'wear') || '${wear}'::jsonb)::text, false);
  end $$; reset role; update test.shift set by = by + interval '60 seconds'; set role authenticated;
  select public.league_submit(current_setting('t.id')::uuid, ${ms}, 0, array[${Math.round(ms / 3)}, ${Math.round((ms * 2) / 3)}, ${ms}], '{}', current_setting('t.wear')::jsonb);`);

try {
  db.sql(`insert into auth.users (id, raw_user_meta_data) values ('${uid(1)}', '{"display_name":"Dácil"}'), ('${uid(2)}', '{"display_name":"Nira"}'), ('${uid(3)}', '{"display_name":"Yeray"}');
    insert into public.app_admins values ('${uid(1)}');`);
  db.as(1, `select public.create_group('Los del Norte')`);
  db.sql(`insert into public.group_members (group_id, user_id, role) select id, u, 'jugador' from public.private_groups, unnest(array['${uid(2)}', '${uid(3)}']::uuid[]) u`);
  // El recorrido no debe cruzar la medianoche real de Madrid.
  db.sql(`update test.shift set by = (date_trunc('day', now() at time zone 'Europe/Madrid') + interval '10 hours') at time zone 'Europe/Madrid' - now()`);

  const a = await person('dacil@example.com');
  await button(a, 'Crear liga').click();
  await a.getByLabel('Nombre').fill('Liga de Reyes');
  await button(a, '7 días').click();
  if (PART === 'abandono') await button(a, 'Con daños críticos').click();
  await a.screenshot({ path: `${out}liga-nueva.png`, fullPage: true });
  await button(a, 'Crear liga').click();
  await a.getByRole('heading', { name: 'Monta tu garaje' }).waitFor();
  const league = a.url().split('#')[1];
  await button(a, /Toyoda Yariz/).click();
  await button(a, /BMV M3/).click();
  await a.screenshot({ path: `${out}liga-garaje-elegir.png`, fullPage: true });
  await button(a, 'Entrar en la liga').click();
  await button(a, 'Correr intento 1 de 3').waitFor();
  ok(true, 'liga creada y garaje elegido');

  if (PART === 'abandono') {
    // Sale tocado y se tira contra lo primero que encuentra: aquí conduce el teclado, no el piloto automático.
    db.sql(`update public.league_cars set wear = wear || '{"motor":55,"suspension_del":68,"direccion":40,"carroceria":30}'`);
    await reopen(a, league);
    await button(a, 'Correr intento 1 de 3').click();
    await a.waitForURL(/#carrera\//);
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('rc:v1:official'))?.started, null, { timeout: 90000 });
    ok(await a.getByTestId('danos').getByText('68 %').count(), 'la silueta sale con los daños que traía el coche');
    await a.waitForTimeout(5000);
    await a.getByTestId('danos').screenshot({ path: `${out}liga-silueta.png` });
    await a.keyboard.down('ArrowUp');
    await a.keyboard.down('ArrowRight');
    await a.getByText('Abandono', { exact: false }).first().waitFor({ timeout: 90000 });
    await a.screenshot({ path: `${out}liga-abandono.png` });
    await a.keyboard.up('ArrowUp');
    await a.keyboard.up('ArrowRight');
    ok(true, 'el accidente deja el coche parado en el tramo');
    await a.getByText(/Resultado oficial recibido: abandono anotado/).waitFor({ timeout: 60000 });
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

  const b = await person('nira@example.com', { ...devices['Pixel 7'], deviceScaleFactor: 1 });
  await b.getByText('Liga de Reyes').click();
  await button(b, /Peugiot 208/).click();
  await button(b, /Skoba Favia/).click();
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
    await b.waitForFunction(() => JSON.parse(localStorage.getItem('rc:v1:official'))?.started, null, { timeout: 90000 });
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

    await tab(a, 'Taller');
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
    const car = button(a, 'Toyoda Yariz R2 · taller');
    ok(await car.isDisabled(), 'el coche del taller no se puede elegir para correr');

    await tab(a, 'Premios');
    await a.getByTestId('saldo').getByText('525').waitFor();
    await a.waitForTimeout(600);
    await a.screenshot({ path: `${out}liga-premios.png`, fullPage: true });
    await tab(a, 'Garaje');
    await button(a, /BMV M3.*Listo/).click();
    await button(a, /^Motor/).click();
    await a.getByTestId('cifras').getByText('→').first().waitFor();
    await a.waitForTimeout(3500);
    await a.screenshot({ path: `${out}liga-garaje.png`, fullPage: true });
    await button(a, /Motor nivel 1 · 100/).click();
    await a.getByText('425 créditos').waitFor();
    await button(a, 'Comprar · 75').click();
    await a.getByText('350 créditos').waitFor();
    ok(true, 'premios repartidos, mejora y detalle estético comprados');
    for (const v of ['Delante', 'Detrás', 'Lateral', 'Interior']) {
      await button(a, v).click();
      await a.waitForTimeout(2500);
      await a.getByTestId('coche-liga').screenshot({ path: `${out}liga-vista-${v.toLowerCase().replace('á', 'a')}.png` });
    }
    ok(true, 'vistas del coche');

    await a.close();
    db.advance('61 minutes');
    const again = await person('dacil@example.com');
    await reopen(again, league);
    await tab(again, 'Taller');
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
