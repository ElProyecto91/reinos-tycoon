import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { buildPaceNotes, Copilot } from '../src/game/copiloto/pacenotes';
import { buildBarriers, buildHouses, buildProps } from '../src/game/stages/scenery';
import { CHUNK, NEAR_CELL, Terrain } from '../src/game/stages/terrain';
import { SHOULDER, Track } from '../src/game/stages/track';
import { readStage } from './stage-files';


describe.each(STAGES)('geometría de $name', (def) => {
  const track = new Track(def.seed, readStage(def.id));
  const terrain = new Terrain(track);

  it('tiene una longitud jugable y distancias crecientes', () => {
    expect(Math.round(track.finishS - track.startS)).toBe(def.lengthM);
    for (let i = 1; i < track.samples.length; i++) expect(track.samples[i].s).toBeGreaterThan(track.samples[i - 1].s);
  });

  it('no se cruza ni se pisa consigo mismo', () => {
    const l = track.samples;
    // Entre dos ramas de una horquilla caben las dos calzadas con sus arcenes.
    let gap = Infinity;
    for (let i = 0; i < l.length; i += 2)
      for (let j = i + 40; j < l.length; j += 2) gap = Math.min(gap, Math.hypot(l[i].x - l[j].x, l[i].z - l[j].z) - (l[i].width + l[j].width) / 2 - SHOULDER * 2);
    expect(gap).toBeGreaterThan(1);
  });

  it('tiene pendientes razonables', () => {
    for (const p of track.samples) expect(Math.abs(p.grade)).toBeLessThanOrEqual(14.5);
  });

  it('ninguna curva es más cerrada que la propia calzada', () => {
    expect(1 / Math.max(...track.samples.map((p) => Math.abs(p.k)))).toBeGreaterThan(7);
  });

  it('la carretera va pegada al terreno real, sin trincheras ni terraplenes gigantes', () => {
    const off = track.samples.map((p) => Math.abs(terrain.dem.height(p.x, p.z) - p.y));
    // El modelo de elevación tiene 30 m por celda: en un acantilado se equivoca unos metros.
    expect(Math.max(...off)).toBeLessThan(36);
    expect(off.filter((d) => d > 10).length / off.length).toBeLessThan(0.05);
  });

  it('el terreno nunca sobresale por encima del asfalto', () => {
    // Altura tal como la dibuja la malla (dos triángulos por celda).
    const meshHeight = (x: number, z: number) => {
      const i = Math.floor(x / NEAR_CELL);
      const j = Math.floor(z / NEAR_CELL);
      const fx = x / NEAR_CELL - i;
      const fz = z / NEAR_CELL - j;
      const h = (a: number, b: number) => terrain.height(a * NEAR_CELL, b * NEAR_CELL);
      return fx + fz <= 1
        ? h(i, j) + (h(i + 1, j) - h(i, j)) * fx + (h(i, j + 1) - h(i, j)) * fz
        : h(i + 1, j + 1) + (h(i, j + 1) - h(i + 1, j + 1)) * (1 - fx) + (h(i + 1, j) - h(i + 1, j + 1)) * (1 - fz);
    };
    let worst = -Infinity;
    for (let n = 0; n < track.samples.length; n += 7) {
      const p = track.samples[n];
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        const d = k * (p.width / 2 + SHOULDER);
        worst = Math.max(worst, meshHeight(p.x - Math.cos(p.h) * d, p.z + Math.sin(p.h) * d) - p.y);
      }
    }
    expect(worst).toBeLessThan(0.03);
    expect(CHUNK % NEAR_CELL).toBe(0);
    expect(CHUNK % track.files.meta.relieve.cell).toBe(0);
  });

  it('las barreras quedan fuera de la carretera', () => {
    for (const b of buildBarriers(track)) {
      const q = track.nearest(b.x, b.z, 40)!;
      expect(q.dist).toBeGreaterThanOrEqual(track.samples[q.index].width / 2);
    }
  });

  it('no hay casas, árboles ni rocas sobre la calzada', () => {
    const houses = buildHouses(track, terrain);
    // Cada punto de la calzada, visto desde los ejes de cada casa cercana.
    const cells = new Map<string, typeof houses>();
    for (const h of houses) {
      const r = Math.hypot(h.w, h.d) / 2 + 6;
      for (let i = Math.floor((h.x - r) / 40); i <= Math.floor((h.x + r) / 40); i++)
        for (let j = Math.floor((h.z - r) / 40); j <= Math.floor((h.z + r) / 40); j++) cells.set(`${i},${j}`, [...(cells.get(`${i},${j}`) ?? []), h]);
    }
    let inside = 0;
    for (const p of track.samples)
      for (const k of [-0.5, 0, 0.5]) {
        const x = p.x - Math.cos(p.h) * p.width * k;
        const z = p.z + Math.sin(p.h) * p.width * k;
        for (const h of cells.get(`${Math.floor(x / 40)},${Math.floor(z / 40)}`) ?? []) {
          const dx = x - h.x;
          const dz = z - h.z;
          const a = dx * Math.cos(h.rot) - dz * Math.sin(h.rot);
          const b = dx * Math.sin(h.rot) + dz * Math.cos(h.rot);
          if (Math.abs(a) < h.w / 2 + 0.3 && Math.abs(b) < h.d / 2 + 0.3) inside++;
        }
      }
    expect(inside).toBe(0);
    for (const p of buildProps(track, terrain, houses)) {
      if (!['pino', 'laurel', 'palmera', 'poste', 'roca'].includes(p.kind)) continue;
      const q = track.nearest(p.x, p.z, 30);
      if (q) expect(q.dist).toBeGreaterThan(track.samples[q.index].width / 2 + 0.5);
    }
  });

  it('genera notas de copiloto ordenadas, de salida a meta', () => {
    const notes = buildPaceNotes(track);
    expect(notes[0].text).toBe('Salida');
    expect(notes.at(-1)!.text).toBe('Meta');
    expect(notes.every((n, i) => i === 0 || n.s >= notes[i - 1].s)).toBe(true);
    // Cada curva cerrada de la carretera tiene su aviso.
    for (const c of track.corners.filter((x) => x.radius < 32 && x.s0 >= track.startS && x.s0 < track.finishS)) expect(notes.find((n) => n.s === c.s0)?.warnings).toContain('no cortar');
    expect(notes.length).toBeGreaterThan(def.lengthM / 1000);
  });

  it('el copiloto canta cada nota una vez y antes de llegar', () => {
    const notes = buildPaceNotes(track);
    const copilot = new Copilot(notes);
    const called: number[] = [];
    for (let s = 0; s <= track.length; s += 0.3) {
      const n = copilot.update(s, 30);
      if (n) {
        called.push(notes.indexOf(n));
        expect(n.s - s).toBeGreaterThan(-12);
      }
    }
    expect(new Set(called).size).toBe(called.length);
    expect(called.length).toBe(notes.length);
  });

  it('el signo del giro coincide con la nota', () => {
    for (const n of buildPaceNotes(track)) {
      if (n.icon !== 'derecha' && n.icon !== 'izquierda') continue;
      const c = track.corners.find((c) => c.s0 === n.s)!;
      expect(Math.sign(c.angle)).toBe(n.icon === 'derecha' ? 1 : -1);
    }
  });
});
