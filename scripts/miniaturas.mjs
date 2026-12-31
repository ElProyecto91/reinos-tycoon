// Fotos de cada coche para elegirlo de un vistazo (public/coches/mini/*.webp), hechas con el modelo del juego.
// Hay que repetirlas al cambiar una carrocería:
//   npx vite --port 5199 & node scripts/miniaturas.mjs [id…]
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const out = 'public/coches/mini';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 480 } });
page.on('pageerror', (e) => console.error(e.message));
await page.goto('http://localhost:5199/tools/visor/');
await page.waitForFunction(() => window.listo);
const ids = process.argv.length > 2 ? process.argv.slice(2) : await page.evaluate(() => window.coches);
for (const id of ids) {
  const data = await page.evaluate(async (coche) => {
    await window.ver({ coche, recorte: true, giro: 38, alto: 1.45, lejos: 9.4, fov: 13.5, mira: [0, 0.68, 0] });
    // A la mitad de tamaño: así los bordes quedan suaves.
    const small = Object.assign(document.createElement('canvas'), { width: 480, height: 240 });
    const ctx = small.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(document.querySelector('canvas'), 0, 0, 480, 240);
    return small.toDataURL('image/webp', 0.86);
  }, id);
  const image = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(`${out}/${id}.webp`, image);
  console.log(id, `${(image.length / 1024).toFixed(0)} KB`);
}
await browser.close();
