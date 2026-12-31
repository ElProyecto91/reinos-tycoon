// Recorrido completo contra un proyecto Supabase real: dos cuentas, sala, campeonato y carrera oficial.
// Necesita una compilación con VITE_TEST_DRIVER=1 (conduce el piloto automático) y un código de dueño.
//   VITE_TEST_DRIVER=1 npx vite build --outDir /tmp/prueba && DIST=/tmp/prueba CODIGO=... node tests/e2e/online.mjs
// Crea cuentas @example.com que hay que borrar después desde Supabase.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium, devices } from 'playwright';

const out = 'screenshots/tmp/';
mkdirSync(out, { recursive: true });
const tag = Date.now().toString(36);
const base = 'http://localhost:4190/';
const server = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4190', '--strictPort', '--outDir', process.env.DIST], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost' } } : {};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...proxy });
const t0 = Date.now();
const ok = (c, label) => {
  if (!c) throw new Error(`FALLO ${label}`);
  console.log(`OK ${label} (${Math.round((Date.now() - t0) / 1000)} s)`);
};
const errors = [];
async function person(options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, serviceWorkers: 'block', ...options });
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => void d.accept());
  await page.addInitScript(() => localStorage.getItem('rc:v1:settings') ?? localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', muted: true })));
  return page;
}
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
async function join(p, url, name, email, password) {
  await p.goto(url);
  await p.getByLabel('Nombre de piloto').fill(name);
  await p.getByLabel('Correo').fill(email);
  await p.getByLabel('Contraseña').fill(password);
  await button(p, 'Crear cuenta y entrar').click();
}

try {
  const a = await person({ viewport: { width: 640, height: 480 } });
  await join(a, `${base}#invitacion/${process.env.CODIGO}`, 'Prueba Admin', `admin-${tag}@example.com`, `clave-admin-${tag}`);
  await a.getByLabel('Nombre de la sala').fill('Sala de prueba');
  await button(a, 'Crear sala').click();
  await a.getByRole('heading', { name: 'Sala de prueba' }).waitFor();
  ok(true, 'alta con código de dueño y sala creada');

  await button(a, 'Pilotos').click();
  await button(a, 'Crear enlace').click();
  const link = await a.getByLabel('Enlace').inputValue();
  await a.screenshot({ path: `${out}sala-pilotos.png` });
  await button(a, 'Campeonatos').click();
  await button(a, 'Crear campeonato').click();
  await a.getByLabel('Nombre').fill('Copa de prueba');
  await a.getByLabel('Tramo', { exact: true }).selectOption('las-palmas');
  await button(a, 'Añadir').click();
  await button(a, '2').click();
  await a.screenshot({ path: `${out}nuevo-campeonato.png`, fullPage: true });
  await button(a, 'Guardar borrador').click();
  await button(a, 'Publicar').click();
  await a.getByText('Campeonato en juego').waitFor();
  const champ = a.url().split('#')[1];
  ok(true, 'campeonato creado y publicado');

  const again = await person();
  await join(again, `${base}#invitacion/${process.env.CODIGO}`, 'Colado', `colado-${tag}@example.com`, 'clave-colado-1');
  await again.getByRole('alert').getByText(/no vale/).waitFor();
  ok(true, 'el código de dueño no se puede reutilizar');

  const b = await person({ ...devices['Pixel 7 landscape'], viewport: { width: 640, height: 300 }, deviceScaleFactor: 1 });
  await join(b, link, 'Prueba Piloto', `piloto-${tag}@example.com`, `clave-piloto-${tag}`);
  await b.getByText('Copa de prueba').click();
  await button(b, 'Inscribirme').click();
  await button(b, 'Correr intento oficial').click();
  await b.getByText('Oficial', { exact: true }).waitFor({ timeout: 60000 });
  await b.waitForFunction(() => JSON.parse(localStorage.getItem('rc:v1:official'))?.started, null, { timeout: 60000 });
  await b.reload();
  await b.getByText(/ya tomó la salida/).waitFor();
  ok(true, 'recargar en carrera no permite repetir el intento');

  const spent = await b.evaluate(() => JSON.parse(localStorage.getItem('rc:v1:official')).attemptId);
  await b.goto(`${base}?2#${champ}`);
  await b.getByText(/queda 1 intento/).waitFor();
  await button(b, 'Correr intento oficial').click();
  await b.waitForFunction((id) => {
    const o = JSON.parse(localStorage.getItem('rc:v1:official'));
    return o?.started && o.attemptId !== id;
  }, spent, { timeout: 60000 });
  await b.context().setOffline(true);
  await b.getByText(/Resultado oficial pendiente de envío/).waitFor({ timeout: 900000 });
  await b.screenshot({ path: `${out}oficial-sin-red.png` });
  ok(true, 'termina el tramo sin conexión y queda pendiente');
  await b.context().setOffline(false);
  await b.getByText(/Resultado oficial recibido/).waitFor({ timeout: 40000 });
  console.log('   ', await b.getByText(/Resultado oficial recibido/).textContent());
  ok(true, 'al volver la red se envía solo');
  await button(b, 'Ver campeonato').click();
  await b.getByText('25 puntos').waitFor();
  await b.getByText('Has gastado todos tus intentos en este tramo.').waitFor();
  await b.getByText('El coche está listo para salir.').waitFor();
  ok(true, 'el parque de asistencia muestra el estado del coche');
  // El piloto automático no rompe el coche: se simula la lectura de uno tocado para ver el taller.
  const entries = '**/rest/v1/championship_entries*';
  await b.route(entries, async (route) => {
    const res = await route.fetch();
    const list = await res.json();
    await route.fulfill({ response: res, json: Array.isArray(list) ? list.map((e) => ({ ...e, wear: { ...e.wear, motor: 62, direccion: 18, suspension_del: 35 } })) : list });
  });
  await b.goto(`${base}?6#${champ}`);
  await button(b, /Reparar · 13/).waitFor();
  await b.getByRole('heading', { name: 'Parque de asistencia' }).scrollIntoViewIfNeeded();
  await b.screenshot({ path: `${out}asistencia.png` });
  await b.unroute(entries);
  await button(b, /Reparar · 13/).click();
  await b.getByText('El coche está listo para salir.').waitFor();
  ok(true, 'reparar en el taller habla con el servidor');
  await b.getByLabel('Mensaje').fill('¡Agüita la curva del faro!');
  await button(b, 'Enviar').click();

  // El administrador corre contra el fantasma de quien ya terminó.
  await a.goto(`${base}?2#${champ}`);
  await a.getByText('¡Agüita la curva del faro!').waitFor();
  ok(true, 'el comentario llega a la otra cuenta');
  await button(a, 'Inscribirme').click();
  const ghosts = a.getByLabel('Fantasma en pista');
  await ghosts.waitFor();
  await ghosts.selectOption({ index: 1 });
  await button(a, 'Correr intento oficial').click();
  await a.getByText('vs Prueba Piloto').waitFor({ timeout: 90000 });
  await a.screenshot({ path: `${out}fantasma.png` });
  ok(true, 'se corre contra el fantasma de otro piloto');
  await a.getByText(/Resultado oficial recibido/).waitFor({ timeout: 900000 });
  await a.screenshot({ path: `${out}oficial.png` });
  await button(a, 'Ver campeonato').click();
  await a.getByRole('heading', { name: 'Sector a sector' }).waitFor();
  await a.waitForTimeout(1500);
  await a.screenshot({ path: `${out}campeonato.png`, fullPage: true });
  ok(true, 'comparación de sectores entre dos pilotos');
  await button(a, 'Ver repetición').first().click();
  await a.getByRole('button', { name: 'Helicóptero' }).waitFor({ timeout: 90000 });
  await a.waitForTimeout(4000);
  await a.screenshot({ path: `${out}repeticion-ajena.png` });
  ok(true, 'se ve la repetición de otro piloto');

  await a.goto(`${base}?3#${champ}`);
  await a.getByRole('heading', { name: 'Incidencias' }).waitFor();
  await a.screenshot({ path: `${out}campeonato-admin.png`, fullPage: true });
  await button(a, 'Devolver intento').last().click();
  await b.goto(`${base}?4#${champ}`);
  await b.getByText(/queda 1 intento/).waitFor();
  ok(true, 'el administrador devuelve un intento cortado');
  await button(a, 'Finalizar campeonato').click();
  await a.getByText('Campeonato finalizado').waitFor();
  ok(true, 'campeonato finalizado');
  await button(a, 'Ver podio').click();
  await a.getByText('1.º').waitFor();
  await a.waitForTimeout(9000);
  await a.screenshot({ path: `${out}podio.png` });
  await a.goto(`${base}?6#sala`);
  await button(a, 'Estadísticas').click();
  await a.getByRole('heading', { name: 'Palmarés' }).waitFor();
  await a.getByRole('heading', { name: 'Duelo' }).waitFor();
  await a.getByText('Podios', { exact: true }).waitFor();
  await a.waitForTimeout(1500);
  await a.screenshot({ path: `${out}estadisticas.png`, fullPage: true });
  ok(true, 'podio, estadísticas, duelo y palmarés');

  await a.goto(`${base}?5#sala`);
  await button(a, 'Pilotos').click();
  await button(a, 'Contraseña nueva').click();
  const recovery = await a.getByLabel('Enlace').inputValue();
  const c = await person();
  await c.goto(recovery);
  await c.getByLabel('Contraseña nueva').fill(`otra-clave-${tag}`);
  await button(c, 'Guardar y entrar').click();
  await c.getByText('Copa de prueba').waitFor();
  ok(true, 'enlace de contraseña nueva');
  ok(errors.length === 0, `sin errores de página ${errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  console.error(e.message);
  let i = 0;
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) {
    await p.screenshot({ path: `${out}fallo-${i++}.png` }).catch(() => {});
    console.error(p.url().replace(/(invitacion|recuperar)\/\w+/, '$1/…'), '|', (await p.evaluate(() => document.body.innerText).catch(() => '')).replace(/\n+/g, ' / ').slice(0, 400));
  }
  process.exitCode = 1;
}
await browser.close();
server.kill();
process.exit();
