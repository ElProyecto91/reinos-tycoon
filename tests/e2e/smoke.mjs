// Prueba de humo en Chromium real: táctil, teclado, pausa, meta y modo sin conexión.
// Uso: npm run build && npm run e2e   (capturas en screenshots/tmp/)
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium, devices } from 'playwright';

const out = 'screenshots/tmp/';
mkdirSync(out, { recursive: true });
const base = 'http://localhost:4174/';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  if (await fetch(base).then((r) => r.ok).catch(() => false)) break;
  await new Promise((r) => setTimeout(r, 200));
}
const assert = (c, m) => { if (!c) throw new Error('FALLO: ' + m); console.log('OK', m); };

await (async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  for (const [name, dev] of [['movil-horizontal', 'Pixel 7 landscape'], ['movil-vertical', 'Pixel 7']]) {
    const ctx = await browser.newContext({ ...devices[dev] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(base);
    await page.screenshot({ path: out + name + '-inicio.png' });
    await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo' })));
    await page.goto(base + '?m=1#carrera/valleseco-artenara');
    await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 });
    await page.waitForFunction(() => !/^0:00\.000/.test(document.body.innerText.trim()), null, { timeout: 120000 });
    // Acelerar pulsando el botón táctil GAS con un dedo real (CDP).
    const gas = await page.getByRole('button', { name: 'Acelerador' }).boundingBox();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 }] });
    // Con gráficos por software el juego va a cámara lenta: se espera por velocidad, no por reloj.
    const kmh = () => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) > 20;
    await page.waitForFunction(kmh, null, { timeout: 60000 }).catch(() => {});
    const speed = await page.evaluate(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]));
    await page.screenshot({ path: out + name + '-carrera.png' });
    assert(speed > 20, `${name}: el botón táctil acelera (${speed} km/h)`);
    await page.screenshot({ path: out + name + '-carrera.png' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await ctx.close();
  }
  // Escritorio: teclado, pausa, meta y funcionamiento sin conexión.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo' })));
  await page.goto(base + '?k=1#carrera/valleseco-artenara');
  await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 });
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) > 30, null, { timeout: 60000 }).catch(() => {});
  const speed = await page.evaluate(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]));
  assert(speed > 30, `teclado acelera (${speed} km/h)`);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('Escape');
  await page.getByText('Continuar').waitFor();
  const t1 = await page.evaluate(() => document.body.innerText.match(/\d:\d\d\.\d{3}/)[0]);
  await page.waitForTimeout(1500);
  const t2 = await page.evaluate(() => document.body.innerText.match(/\d:\d\d\.\d{3}/)[0]);
  assert(t1 === t2, `la pausa detiene el cronómetro (${t1})`);
  await page.screenshot({ path: out + 'pausa.png' });
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(500);
  const t3 = await page.evaluate(() => document.body.innerText.match(/\d:\d\d\.\d{3}/)[0]);
  assert(t3 === '0:00.000', `R reinicia el tramo (${t3})`);
  await page.goto(base + '?f=1#carrera/las-palmas?demo&skip=2950');
  await page.getByText('Demostración: este tiempo no se guarda.').waitFor({ timeout: 120000 });
  await page.screenshot({ path: out + 'meta.png' });
  assert(true, 'la pantalla de meta aparece');
  // Sin conexión tras instalar el service worker.
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(2500);
  await page.goto(base + '?d=1#mapa');
  await page.getByRole('button', { name: 'Isla de Lanzarote' }).click();
  await page.getByRole('button', { name: /sin conexión/i }).click();
  await page.getByText('Este rally ya se puede correr sin conexión.').waitFor({ timeout: 90000 });
  await ctx.setOffline(true);
  await page.goto(base + '?off=1#carrera/valleseco-artenara').catch(() => {});
  await page.reload();
  await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 });
  assert(true, 'sin conexión se puede cargar y empezar el tramo');
  await page.goto(base + '?off=2#carrera/maguez-arrieta');
  await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 });
  assert(true, 'sin conexión se puede correr un rally guardado');
  assert(errors.length === 0, `sin errores de página ${errors.slice(0, 5).join(' | ')}`);
  await browser.close();
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
server.kill();
process.exit();
