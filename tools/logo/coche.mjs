// El coche simple (public/icons/coche.svg) en PNG, para los sitios que no leen SVG.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/icons/coche.svg', 'utf8').replace('<svg ', '<svg width="100%" height="100%" style="display:block" ');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const px of [48, 96]) {
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({ path: `public/icons/coche-${px}.png`, omitBackground: true });
}
await browser.close();
