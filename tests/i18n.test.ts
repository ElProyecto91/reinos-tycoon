import { afterEach, describe, expect, it } from 'vitest';
import { CARS, DRIVES } from '../src/data/cars';
import { FIGURES } from '../src/data/cars/figures';
import { UPGRADES } from '../src/data/cars/upgrades';
import { CERTEZA, RALLIES, SPRINTS, STAGES } from '../src/data/stages';
import { CAMERA_NAMES } from '../src/game/cameras/chaseCamera';
import { NAMES, TARGETS } from '../src/game/controls/binds';
import { PHRASES } from '../src/game/copiloto/phrases';
import { DAMAGE_OPTIONS, PART_EFFECTS, PART_NAMES, RETIRE_OPTIONS, RETIRE_TEXTS, STAGE_NAMES } from '../src/game/vehicles/damage';
import { HOURS } from '../src/game/world/hours';
import { decimal, setLanguage, tr } from '../src/i18n';
import en from '../src/i18n/en';
import { FLAG_LABELS } from '../src/systems/anti-cheat/validate';
import { TEXTS } from '../src/systems/online/errors';
import { ACHIEVEMENTS } from '../src/systems/progress/achievements';
import { keysInCode, tablesInPages } from './i18nKeys';

const holes = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();

describe('Inglés', () => {
  afterEach(() => setLanguage('es'));

  it('no falta ningún texto de pantalla', () => {
    const data = [
      ...Object.values(DRIVES), ...CARS.flatMap((c) => [c.category, c.description]), ...FIGURES.flatMap((f) => [f.name, f.unit]), ...UPGRADES.flatMap((u) => [u.name, u.text]),
      ...Object.values(CERTEZA), ...RALLIES.map((r) => r.date), ...STAGES.map((s) => s.description), ...Object.values(CAMERA_NAMES), ...PHRASES.filter((p) => !/^\d+$/.test(p)),
      ...[...DAMAGE_OPTIONS, ...RETIRE_OPTIONS, ...HOURS].map(([, text]) => text), ...Object.values(PART_EFFECTS), ...Object.values(PART_NAMES), ...Object.values(RETIRE_TEXTS), ...Object.values(STAGE_NAMES),
      ...Object.values(FLAG_LABELS), ...TARGETS.map(([, text]) => text), ...Object.values(NAMES).filter((n) => /^(Espacio|Intro|Mayús|Ctrl|Alt)/.test(n)), ...Object.values(TEXTS), ...ACHIEVEMENTS.flatMap((a) => [a.name, a.text, ...(a.reward ? [a.reward.name] : [])]), 'seco', 'mojado', 'en juego', 'finalizada', 'cancelada', ...tablesInPages(),
    ];
    const all = new Set([...keysInCode(), ...data]);
    expect([...all].filter((k) => !en[k])).toEqual([]);
    // Y no sobra nada: lo que ya no se usa se quita del diccionario.
    expect(Object.keys(en).filter((k) => !all.has(k))).toEqual([]);
  });

  it('cada traducción conserva los mismos valores', () => {
    expect(Object.entries(en).filter(([es, text]) => holes(es) !== holes(text)).map(([es]) => es)).toEqual([]);
  });

  it('cambia de idioma, coloca los valores y vuelve al español', async () => {
    const days = 3;
    expect(tr`Liga de ${days} días: un tramo corto cada día, tres intentos y gana el mejor tiempo.`).toMatch(/^Liga de 3 días/);
    expect([decimal(1.25, 2), SPRINTS[0].name.includes(',')]).toEqual(['1,25', true]);
    await setLanguage('en');
    expect(tr`Liga de ${days} días: un tramo corto cada día, tres intentos y gana el mejor tiempo.`).toBe('A 3-day league: one short stage a day, three attempts and the best time wins.');
    expect(tr('Izquierda 3 larga y')).toBe('Left 3 long into');
    expect([decimal(1.25, 2), SPRINTS[0].name.includes(',')]).toEqual(['1.25', false]);
    expect(tr`Carrera sin traducir ${false}${0}`).toBe('Carrera sin traducir 0');
  });
});
