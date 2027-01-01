import { describe, expect, it } from 'vitest';
import { flareGeometry, loft, PLATE, shellGeometry } from '../src/game/vehicles/body/loft';
import { BODIES } from '../src/game/vehicles/body/models';
import { mouthGeometry } from '../src/game/vehicles/body/mouth';
import { WHEEL_RADIUS } from '../src/game/vehicles/vehicleSim';

const count = (g: ReturnType<typeof shellGeometry>) => g.getAttribute('position').count / 3;

describe.each(Object.entries(BODIES))('carrocería %s', (_, def) => {
  const l = loft(def.shape);

  it('es una malla sana, y en calidad baja pesa como mucho lo de antes de modelar los costados', () => {
    const fine = shellGeometry(l);
    const light = shellGeometry(l, false);
    for (const g of [fine, light, flareGeometry(l, WHEEL_RADIUS)]) for (const name of ['position', 'normal', 'uv']) expect(g.getAttribute(name).array.every(Number.isFinite)).toBe(true);
    expect(count(fine)).toBeLessThan(23000);
    expect(count(light)).toBeLessThan(10600);
  });

  it('tiene costados propios: sus líneas van ordenadas y ninguna se sale de la chapa', () => {
    expect(def.shape.press?.length).toBeGreaterThan(2);
    for (let z = l.z0 + 0.1; z < l.z1 - 0.1; z += 0.1) {
      const ys = [l.bottom(z), ...l.ribs(z), l.belt(z)];
      for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
      for (const y of ys) expect(Math.abs(l.skin(z, y) - l.half(z))).toBeLessThan(0.12);
    }
  });

  it('la matrícula y las bocas quedan delante de la chapa que las rodea', () => {
    const y = PLATE.y(def.shape);
    expect(l.face(0, y, 'rear')).toBeLessThan(l.z0 + 0.1);
    const at = l.face(0, 0.3);
    expect(at).toBeGreaterThan(l.z1 - 0.1);
    expect(at).toBeLessThan(l.z1 + 0.15);
    const g = mouthGeometry(l, [{ pts: [[-0.4, 0.2], [0.4, 0.2], [0.45, 0.42], [-0.45, 0.42]], kind: 'panal', step: 0.05 }]);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) expect(p.getZ(i)).toBeLessThan(l.face(p.getX(i), p.getY(i)) + 0.004);
  });
});

it('no hay dos carrocerías con el mismo perfil de costado', () => {
  const prints = Object.values(BODIES).map((d) => {
    const l = loft(d.shape);
    return Array.from({ length: 30 }, (_, i) => l.skin(-1 + (i % 6) * 0.4, 0.28 + Math.floor(i / 6) * 0.13) - l.half(-1 + (i % 6) * 0.4));
  });
  for (let a = 0; a < prints.length; a++) for (let b = a + 1; b < prints.length; b++) {
    const gap = Math.sqrt(prints[a].reduce((s, v, i) => s + (v - prints[b][i]) ** 2, 0) / 30);
    expect(gap, `${Object.keys(BODIES)[a]} y ${Object.keys(BODIES)[b]}`).toBeGreaterThan(0.0035);
  }
});
