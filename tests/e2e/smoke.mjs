// Prueba de humo en Chromium real: táctil, teclado, pausa, meta y modo sin conexión.
// Uso: npm run build && npm run e2e   (capturas en screenshots/tmp/)
// Para ir más rápido, en varios procesos: PARTE=movil, PARTE=escritorio, PARTE=subida, PARTE=mandos y PARTE=version npm run e2e
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize } from 'node:path';
import { chromium, devices } from 'playwright';

const out = 'screenshots/tmp/';
mkdirSync(out, { recursive: true });
// Sin tarjeta gráfica y con pocos núcleos todo tarda varias veces más: ESPERA alarga los límites, no rebaja lo que se exige.
const SLOW = Number(process.env.ESPERA) || 1;
const part = process.env.PARTE;
const port = { movil: '4175', subida: '4176', version: '4177', mandos: '4178' }[part] ?? '4174';
const base = `http://localhost:${port}/`;
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', wasm: 'application/wasm' };
/** Las mismas cabeceras que en la web publicada: si la política de seguridad bloqueara algo del juego, se vería aquí. */
const HEADERS = Object.fromEntries(JSON.parse(await readFile('vercel.json', 'utf8')).headers[0].headers.map((h) => [h.key, h.value]));
/** Al subirlo, el servidor ofrece una versión nueva del juego. */
let release = 0;
let lookups = 0;
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, base).pathname));
  let file = await readFile(join('dist', path === '/' ? 'index.html' : path)).catch(() => null);
  if (path === '/sw.js') {
    lookups++;
    file = `${file}\n// ${release}`;
  }
  res.writeHead(file ? 200 : 404, { ...HEADERS, 'content-type': TYPES[path.split('.').pop()] ?? (path === '/' ? 'text/html' : 'application/octet-stream') }).end(file);
}).listen(Number(port));
/** Mira cada fotograma justo antes de que se pinte, mientras cambia el tamaño de la pantalla, y cuenta los vacíos. */
async function blankFrames(page) {
  await page.evaluate(() => {
    const tiny = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true });
    const tick = document.body.appendChild(document.createElement('div'));
    tick.style.cssText = 'position:fixed;height:1px;width:1px;opacity:0';
    window.__seen = [];
    new ResizeObserver(() => {
      const game = document.querySelector('canvas');
      tiny.clearRect(0, 0, 8, 8);
      tiny.drawImage(game, 0, 0, 8, 8);
      window.__seen.push(tiny.getImageData(0, 0, 8, 8).data.reduce((a, v, i) => a + (i % 4 < 3 ? v : 0), 0));
    }).observe(tick);
    let n = 0;
    const loop = () => { tick.style.width = `${1 + (n++ % 2)}px`; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  const { width, height } = page.viewportSize();
  for (const less of [30, 0]) {
    await page.setViewportSize({ width, height: height - less });
    await page.evaluate(() => { window.__from = window.__seen.length; });
    await page.waitForFunction(() => window.__seen.length > window.__from + 4, null, { timeout: 30000 * SLOW });
  }
  const seen = await page.evaluate(() => window.__seen);
  // Un fotograma vacío antes del primero dibujado no cuenta: el lienzo aún no se ha pintado tras empezar a mirar.
  return seen.slice(1).filter((v) => v === 0).length;
}
const assert = (c, m) => { if (!c) throw new Error('FALLO: ' + m); console.log('OK', m); };

let browser;
await (async () => {
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = browser.newContext.bind(browser);
  browser.newContext = async (o) => { const c = await open(o); c.setDefaultTimeout(30000 * SLOW); return c; };
  const errors = [];
  if (part === 'version') {
    // Una aplicación instalada que nunca se cierra: al volver a ella tiene que encontrar la versión nueva.
    const page = await (await browser.newContext({ viewport: { width: 800, height: 450 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const back = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const mark = () => page.evaluate(() => { window.__same = true; });
    const same = () => page.evaluate(() => !!window.__same);
    const renewed = () => page.waitForFunction(() => !window.__same && navigator.serviceWorker.controller, null, { timeout: 120000 * SLOW });
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', muted: true, boarding: false })));
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 120000 * SLOW });
    await mark();
    await back();
    await page.waitForTimeout(3000);
    assert(await same(), 'volver al juego sin versión nueva no recarga nada');
    release++;
    await back();
    await renewed();
    assert(true, 'volver al juego con versión nueva la instala y recarga solo');
    await page.evaluate(() => { location.hash = 'carrera/valleseco-artenara'; });
    await page.getByTestId('reloj').waitFor({ timeout: 120000 * SLOW });
    await mark();
    release++;
    const before = lookups;
    await back();
    await page.waitForTimeout(6000);
    assert((await same()) && lookups === before, 'en carrera ni la busca ni recarga');
    await page.evaluate(() => { location.hash = 'inicio'; });
    await renewed();
    assert(true, 'al salir de la carrera la busca, la instala y recarga');
    await page.waitForTimeout(1000);
    await page.evaluate(() => { location.hash = 'ajustes'; });
    await page.locator('input').first().focus();
    await mark();
    release++;
    await back();
    await page.waitForTimeout(4000);
    assert(await same(), 'mientras se escribe tampoco recarga');
    assert(errors.length === 0, `sin errores de página ${errors.slice(0, 5).join(' | ')}`);
    return browser.close();
  }
  if (part === 'subida') {
    // La primera salida de la sesión enseña a la tripulación subiendo; se puede saltar y no se repite.
    const page = await (await browser.newContext({ viewport: { width: 800, height: 450 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => (m.type() === 'error' || /Sonido no disponible|hilo principal/.test(m.text())) && errors.push(m.text()));
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', muted: true })));
    await page.goto(base + '?s=1#carrera/valleseco-artenara');
    const skip = page.getByRole('button', { name: /Saltar/ });
    await skip.waitFor({ timeout: 120000 * SLOW });
    assert(!(await page.getByTestId('reloj').count()), 'mientras suben no hay cronómetro ni cuenta atrás');
    await page.getByTestId('reloj').waitFor({ timeout: 180000 * SLOW });
    assert(!(await skip.count()), 'la subida termina sola y empieza la cuenta atrás');
    await page.evaluate(() => { location.hash = 'inicio'; });
    await page.waitForTimeout(500);
    await page.evaluate(() => { location.hash = 'carrera/valleseco-artenara'; });
    await page.getByTestId('reloj').waitFor({ timeout: 120000 * SLOW });
    assert(!(await skip.count()), 'en la segunda salida ya no se repite');
    await page.goto(base + '?s=2#carrera/valleseco-artenara');
    await skip.click({ timeout: 120000 * SLOW, force: true });
    await page.getByTestId('reloj').waitFor({ timeout: 60000 * SLOW });
    assert(true, 'se puede saltar');
    assert(errors.length === 0, `sin errores de página ${errors.slice(0, 5).join(' | ')}`);
    return browser.close();
  }
  if (part === 'mandos') {
    // Un volante de mentira con los pedales en reposo en un extremo, como los de verdad.
    const page = await (await browser.newContext({ viewport: { width: 1000, height: 700 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.__pad = { id: 'Volante de prueba (Vendor: 046d)', mapping: '', connected: true, axes: [0, 1, 1], buttons: Array.from({ length: 12 }, () => ({ pressed: false, value: 0 })) };
      navigator.getGamepads = () => [window.__pad];
    });
    const axes = (...a) => page.evaluate((v) => { window.__pad.axes = v; }, a);
    const box = (name) => page.getByRole('button', { name, exact: true });
    const meter = (name) => page.getByRole('meter', { name, exact: true }).getAttribute('aria-valuenow').then(Number);
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', muted: true, boarding: false })));
    await page.goto(base + '?m=1#ajustes');
    await page.getByRole('button', { name: 'Teclas, mando y volante' }).click();
    for (const [name, pose] of [['Girar a la derecha: Mando', [0.9, 1, 1]], ['Acelerar: Mando', [0, -0.9, 1]], ['Frenar: Mando', [0, 1, -0.9]]]) {
      await axes(0, 1, 1);
      await box(name).click();
      await page.waitForTimeout(200);
      await axes(...pose);
      await page.waitForFunction((n) => document.querySelector(`[aria-label="${n}"]`).getAttribute('aria-pressed') === 'false', name);
    }
    await axes(-0.5, 0, 1);
    await page.waitForTimeout(300);
    const seen = [await meter('Volante'), await meter('Gas'), await meter('Freno')];
    assert(Math.abs(seen[0] + 0.5) < 0.03 && Math.abs(seen[1] - 0.5) < 0.03 && seen[2] === 0, `el volante y sus pedales se asignan moviéndolos (${seen.join(' · ')})`);
    await box('Freno de mano: Teclado').click();
    await page.keyboard.press('KeyH');
    await box('Acelerar: Teclado').click();
    await page.keyboard.press('KeyI');
    assert((await box('Acelerar: Teclado').textContent()) === 'I', 'y las teclas, pulsándolas');
    await page.screenshot({ path: out + 'mandos.png' });
    await axes(0, 1, 1);
    await page.goto(base + '?m=2#carrera/valleseco-artenara');
    const speed = () => page.evaluate(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1] ?? 0));
    await page.getByTestId('copiloto').waitFor({ timeout: 120000 * SLOW });
    await axes(0, -1, 1);
    await page.waitForFunction(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) > 25, null, { timeout: 90000 * SLOW });
    const fast = await speed();
    await axes(0, 1, -1);
    await page.waitForFunction((v) => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) < v - 12, fast, { timeout: 60000 * SLOW });
    assert(true, `en carrera se acelera y se frena con los pedales asignados (${fast} km/h)`);
    await axes(0, 1, 1);
    await page.keyboard.down('KeyI');
    await page.waitForFunction(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) > 25, null, { timeout: 90000 * SLOW });
    assert(true, 'y con la tecla nueva');
    await page.setViewportSize({ width: 640, height: 360 });
    await page.waitForTimeout(600);
    const clear = await page.evaluate(() => {
      const notes = [...document.querySelectorAll('[data-testid=copiloto] > div')].filter((d) => d.offsetWidth);
      const clock = [...document.querySelectorAll('.race-title')].find((d) => /^\d:\d\d\.\d{3}$/.test(d.textContent));
      return { n: notes.length, gap: clock.getBoundingClientRect().left - Math.max(...notes.map((d) => d.getBoundingClientRect().right)) };
    });
    assert(clear.n <= 2 && clear.gap > 8, `en una pantalla de 640×360 las notas no chocan con el reloj (${clear.n} notas, ${Math.round(clear.gap)} px libres)`);
    await page.screenshot({ path: out + 'notas-pequena.png' });
    assert(errors.length === 0, `sin errores de página ${errors.slice(0, 5).join(' | ')}`);
    return browser.close();
  }
  if (part !== 'escritorio') for (const [name, dev] of [['movil-horizontal', 'Pixel 7 landscape'], ['movil-vertical', 'Pixel 7']]) {
    const ctx = await browser.newContext({ ...devices[dev] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => (m.type() === 'error' || /Sonido no disponible|hilo principal/.test(m.text())) && errors.push(m.text()));
    await page.goto(base);
    await page.screenshot({ path: out + name + '-inicio.png' });
    await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', boarding: false })));
    await page.goto(base + '?m=1#carrera/valleseco-artenara');
    await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 * SLOW });
    await page.waitForFunction(() => !/^0:00\.000/.test(document.body.innerText.trim()), null, { timeout: 120000 * SLOW });
    // Acelerar pulsando el botón táctil GAS con un dedo real (CDP).
    const gas = await page.getByRole('button', { name: 'Acelerador' }).boundingBox();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 }] });
    // Con gráficos por software el juego va a cámara lenta: se espera por velocidad, no por reloj.
    const kmh = () => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) > 20;
    await page.waitForFunction(kmh, null, { timeout: 60000 * SLOW }).catch(() => {});
    const speed = await page.evaluate(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]));
    await page.screenshot({ path: out + name + '-carrera.png' });
    assert(speed > 20, `${name}: el botón táctil acelera (${speed} km/h)`);
    await page.screenshot({ path: out + name + '-carrera.png' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // Los botones se colocan arrastrando, y en la carrera salen donde se dejaron.
    await page.goto(base + '?b=1#botones');
    const brake = page.getByRole('button', { name: 'Freno', exact: true });
    const from = await brake.boundingBox();
    const [bx, by] = [from.x + from.width / 2, from.y + from.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bx, y: by }] });
    for (const k of [0.5, 1]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bx - 30 * k, y: by - 60 * k }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.screenshot({ path: out + name + '-botones.png' });
    await page.goto(base + '?m=2#carrera/valleseco-artenara');
    await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 * SLOW });
    const to = await brake.boundingBox();
    assert(Math.abs(to.x - from.x + 30) < 2 && Math.abs(to.y - from.y + 60) < 2, `${name}: el freno sale donde se dejó (${Math.round(to.x - from.x)}, ${Math.round(to.y - from.y)})`);
    assert(await blankFrames(page) === 0, `${name}: cambiar el tamaño de la pantalla no deja ningún fotograma en negro`);
    // Mandos deslizantes: volante y gas con recorrido, a la vez.
    await page.evaluate(() => {
      const k = 'rc:v1:settings';
      localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), touchMode: 'deslizar', touchLayout: { h: {}, v: {} } }));
    });
    await page.goto(base + '?d=1#carrera/valleseco-artenara');
    await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 * SLOW });
    const wheel = page.getByRole('button', { name: 'Volante' });
    const pedal = page.getByRole('button', { name: 'Acelerador' });
    const [w, p] = [await wheel.boundingBox(), await pedal.boundingBox()];
    const fingers = (x, y) => [{ id: 1, x: w.x + w.width / 2 + x, y: w.y + w.height / 2 }, { id: 2, x: p.x + p.width / 2, y: p.y + p.height * y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0, 0.9) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(-w.width * 0.16, 0.5) });
    const level = (b) => b.evaluate((el) => Number(el.style.getPropertyValue('--v')));
    const [turn, gasLevel] = [await level(wheel), await level(pedal)];
    await page.screenshot({ path: out + name + '-deslizar.png' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert(Math.abs(turn + 0.5) < 0.1 && gasLevel > 0.5 && gasLevel < 0.95, `${name}: volante y gas a medio recorrido (${turn.toFixed(2)}, ${gasLevel.toFixed(2)})`);
    assert((await level(wheel)) === 0 && (await level(pedal)) === 0, `${name}: al levantar los dedos se sueltan`);
    await ctx.close();
  }
  if (part === 'movil') {
    assert(errors.length === 0, `sin errores de página ${errors.slice(0, 5).join(' | ')}`);
    return browser.close();
  }
  // Escritorio: teclado, pausa, meta y funcionamiento sin conexión.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => localStorage.setItem('rc:v1:settings', JSON.stringify({ quality: 'bajo', boarding: false })));
  await page.goto(base + '?k=1#carrera/valleseco-artenara');
  await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 * SLOW });
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => Number(document.body.innerText.match(/(\d+)\s*\n?\s*km\/h/i)?.[1]) > 30, null, { timeout: 60000 * SLOW }).catch(() => {});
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
  await page.getByText('Demostración: este tiempo no se guarda.').waitFor({ timeout: 120000 * SLOW });
  await page.screenshot({ path: out + 'meta.png' });
  assert(true, 'la pantalla de meta aparece');
  assert(await page.evaluate(() => getComputedStyle(document.querySelector('.wipe')).visibility) === 'hidden', 'el barrido entre pantallas no se queda puesto');
  await page.getByRole('button', { name: 'Ver repetición' }).click();
  const at = () => page.getByLabel('Momento de la carrera').inputValue().then(Number);
  await page.waitForFunction(() => Number(document.querySelector('input[type=range]')?.value) > 2, null, { timeout: 60000 * SLOW });
  await page.getByRole('button', { name: 'Detener' }).click();
  await page.waitForTimeout(300);
  const stop = await at();
  await page.waitForTimeout(1200);
  assert((await at()) === stop, `la repetición avanza y se detiene (${stop} s)`);
  const bar = await page.getByLabel('Momento de la carrera').boundingBox();
  await page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.waitForFunction((t) => Number(document.querySelector('input[type=range]').value) > t + 30, stop, { timeout: 10000 * SLOW }).catch(() => {});
  const middle = await at();
  assert(middle > stop + 30, `la repetición salta al momento elegido (${middle} s)`);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction((t) => Number(document.querySelector('input[type=range]').value) > t, middle, { timeout: 10000 * SLOW }).catch(() => {});
  assert((await at()) > middle, 'las flechas mueven la barra de la repetición');
  for (const camera of ['Lateral', 'Helicóptero', 'Coche', 'Televisión']) {
    await page.getByRole('button', { name: camera }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}repeticion-${camera}.png` });
  }
  await page.getByRole('button', { name: 'Volver a los resultados' }).click();
  await page.getByText('Demostración: este tiempo no se guarda.').waitFor();
  assert(true, 'de la repetición se vuelve a los resultados');
  await page.goto(base + '?g=1#garaje');
  await page.getByLabel('Copiloto').fill('Nira Medina');
  await page.getByLabel('Matrícula').fill('tf 1234 ab');
  await page.reload();
  assert((await page.getByLabel('Copiloto').inputValue()) === 'Nira Medina' && (await page.getByLabel('Matrícula').inputValue()) === 'TF 1234 AB', 'la tripulación y la matrícula se guardan');
  await page.getByRole('button', { name: 'BMV M3 E30', exact: false }).first().click();
  await page.getByRole('button', { name: '☆ Favorito' }).click();
  await page.goto(base + '?h=1#inicio');
  await page.getByText('Tu favorito').waitFor();
  assert((await page.getByTestId('coche-portada').getAttribute('data-coche')) === 'bmv-m3-e30', 'la portada enseña el coche favorito');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}portada-favorito.png` });
  await page.goto(base + '?l=1#logros');
  assert((await page.locator('main li, ul li').count()) >= 16 && !(await page.getByText('Conseguido el').count()), 'la demostración no da logros');
  // Sin conexión tras instalar el service worker.
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(2500);
  await page.goto(base + '?d=1#mapa');
  await page.getByRole('button', { name: 'Isla de Lanzarote' }).click();
  await page.getByRole('button', { name: /sin conexión/i }).click();
  await page.getByText('Este rally ya se puede correr sin conexión.').waitFor({ timeout: 90000 * SLOW });
  await ctx.setOffline(true);
  await page.goto(base + '?off=1#carrera/valleseco-artenara').catch(() => {});
  await page.reload();
  await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 * SLOW });
  assert(true, 'sin conexión se puede cargar y empezar el tramo');
  await page.goto(base + '?off=2#carrera/maguez-arrieta');
  await page.waitForSelector('[data-testid=copiloto]', { timeout: 120000 * SLOW });
  assert(true, 'sin conexión se puede correr un rally guardado');
  assert(errors.length === 0, `sin errores de página ${errors.slice(0, 5).join(' | ')}`);
  await browser.close();
})().catch(async (e) => {
  console.error(e.message);
  process.exitCode = 1;
  // Qué había en pantalla: sin esto, un fallo que no se repite no se puede explicar.
  for (const [i, page] of (browser?.contexts().flatMap((c) => c.pages()) ?? []).entries()) {
    console.error(page.url(), '\n', await page.evaluate(() => document.body.innerText.slice(0, 600)).catch((x) => x.message));
    await page.screenshot({ path: `${out}fallo-${i}.png`, timeout: 10000 }).catch(() => {});
  }
});
server.close();
process.exit();
