/**
 * Saca la chapa de cada coche para que sombras.py hornee en Blender su oclusión ambiental.
 * Uso: npx rolldown tools/blender/coches.ts --platform node --file /tmp/coches.mjs && node /tmp/coches.mjs salida.json
 */
import { writeFileSync } from 'node:fs';
import { flareGeometry, loft, shellGeometry } from '../../src/game/vehicles/body/loft';
import { BODIES } from '../../src/game/vehicles/body/models';
import { WHEEL_RADIUS } from '../../src/game/vehicles/vehicleSim';

const out = Object.fromEntries(Object.entries(BODIES).map(([name, def]) => {
  const l = loft(def.shape);
  const mesh = (g: ReturnType<typeof shellGeometry>) => ({
    p: Array.from(g.getAttribute('position').array, (v) => +v.toFixed(4)),
    u: Array.from(g.getAttribute('uv').array, (v) => +v.toFixed(5)),
  });
  return [name, {
    shell: mesh(shellGeometry(l)), flares: mesh(flareGeometry(l, WHEEL_RADIUS)),
    wheel: WHEEL_RADIUS, wb: def.shape.wheelbase / 2, half: l.half(def.shape.wheelbase / 2), arch: def.shape.arch.r,
    wing: def.wing, screen: def.screen, back: def.back, roof: l.top(def.screen[1] - 0.35), floor: l.bottom(0), belt: l.belt(def.screen[1] - 0.3), cabin: l.half(0), rail: l.rail(def.screen[1] - 0.3),
  }];
}));
writeFileSync(process.argv[2], JSON.stringify(out));
for (const [n, c] of Object.entries(out)) console.log(n, c.shell.p.length / 9, c.flares.p.length / 9, 'parabrisas', c.screen, 'luneta', c.back, 'techo', c.roof.toFixed(2), 'suelo', c.floor.toFixed(2), 'cintura', c.belt.toFixed(2), 'medio ancho', c.cabin.toFixed(2), c.rail.toFixed(2));
