import { clamp, rng, valueNoise } from '../../utils/math';
import type { Barrier, House, Prop, PropKind } from './scenery';
import type { Terrain } from './terrain';
import { SHOULDER, type Track } from './track';
import type { TrackSample } from './types';

/**
 * Lo que crece y se cultiva en cada isla, además del arbolado común del tramo.
 * Es solo dibujo: no está en la física, así que tiempos y fantasmas no cambian.
 * Por eso lo que tiene tronco o piedra queda siempre lejos de la calzada.
 */
export interface Flora {
  plants: Prop[];
  /** Bancales: muros de piedra seca que siguen la ladera. */
  terraces: Barrier[];
  /** Hoyos de La Geria: picón negro, una cepa y su medio corro de piedra. */
  pits: Prop[];
}

type Mix = [kind: PropKind, weight: number, scale?: number][];

/** Matas de ladera según la isla y lo húmedo que sea el sitio. */
function slopeMix(isla: string, humid: number, y: number): Mix {
  if (isla === 'fuerteventura') return [['aulaga', 5.5], ['tabaiba', 1, 0.7], ['tunera', 0.35], ['hierba', 4.5], ['pitera', 0.4]];
  if (isla === 'lanzarote') return [['aulaga', 5], ['tunera', 0.7], ['tabaiba', 1.4, 0.75], ['hierba', 3], ['pitera', 0.25]];
  if (humid > 0.7) {
    return isla === 'la-palma' || isla === 'el-hierro'
      ? [['helecho', 5], ['laurel_mata', 2.4], ['brezo', 2], ['tunera', 0.5], ['arbusto', 2], ['hierba', 3]]
      : [['helecho', 3.2], ['laurel_mata', 2], ['brezo', 2.6], ['pitera', 0.35], ['tunera', 0.6], ['arbusto', 2.5], ['hierba', 4]];
  }
  if (humid > 0.26) {
    if (y > 950) return isla === 'tenerife' ? [['retama', 4], ['tajinaste', 0.12], ['arbusto', 2], ['hierba', 3]] : [['retama', 5], ['arbusto', 2.5], ['helecho', humid > 0.45 ? 1.2 : 0], ['hierba', 4]];
    return [['tunera', 1.3], ['pitera', 0.6], ['tabaiba', 1.6], ['arbusto', 2.6], ['retama', 1.4], ['hierba', 4]];
  }
  if (y > 900) return isla === 'tenerife' ? [['retama', 4], ['tabaiba', 1.5], ['tajinaste', 0.12], ['hierba', 3]] : [['retama', 3.5], ['tabaiba', 2], ['pitera', 0.4], ['hierba', 4]];
  if (isla === 'tenerife') return [['tabaiba', 5], ['cardon', 0.7], ['tunera', 1], ['aulaga', 1.6], ['pitera', 0.35], ['hierba', 2.4]];
  if (isla === 'la-palma') return [['tabaiba', 3], ['tunera', 1.2], ['aulaga', 0.6], ['arbusto', 1.5], ['hierba', 2.5]];
  if (isla === 'la-gomera') return [['tabaiba', 4.6], ['cardon', 0.9], ['tunera', 1.6], ['pitera', 0.9], ['aulaga', 0.8], ['hierba', 3.2]];
  if (isla === 'el-hierro') return [['tabaiba', 3.8], ['tunera', 0.9], ['aulaga', 1.2], ['arbusto', 1.2], ['hierba', 2.2]];
  return [['tabaiba', 4.4], ['cardon', 1.1], ['tunera', 0.9], ['aulaga', 1.5], ['pitera', 0.45], ['hierba', 3.4]];
}

function pick(mix: Mix, roll: number): Mix[number] {
  let left = roll * mix.reduce((a, m) => a + m[1], 0);
  for (const m of mix) if ((left -= m[1]) <= 0) return m;
  return mix[0];
}

export function buildFlora(track: Track, terrain: Terrain, houses: House[], humid: Float32Array): Flora {
  const { isla } = track.files.meta.fondo;
  const arid = isla === 'lanzarote' || isla === 'fuerteventura';
  const rand = rng(track.seed * 53 + 11);
  const plants: Prop[] = [];
  const pits: Prop[] = [];
  const terraces: Barrier[] = [];
  const taken = new Set<string>();
  for (const h of houses) {
    const r = Math.ceil((Math.max(h.w, h.d) / 2 + 1) / 4);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) taken.add(`${Math.floor(h.x / 4) + i},${Math.floor(h.z / 4) + j}`);
  }
  const at = (p: TrackSample, lateral: number): [number, number] => [p.x - Math.cos(p.h) * lateral, p.z + Math.sin(p.h) * lateral];
  /** `gap`: metros libres desde el borde del arcén, contando cualquier otra parte del tramo que pase cerca. */
  const free = (x: number, z: number, gap: number) => {
    if (taken.has(`${Math.floor(x / 4)},${Math.floor(z / 4)}`)) return false;
    const near = track.nearest(x, z, 40);
    return !near || near.dist > track.samples[near.index].width / 2 + SHOULDER + gap;
  };
  const put = (list: Prop[], kind: PropKind, x: number, z: number, s: number, scale: number, gap: number) => {
    if (!free(x, z, gap)) return;
    list.push({ kind, x, z, y: terrain.surface(x, z) - 0.05, rot: rand() * 6.283, scale, s, variant: Math.floor(rand() * 4) });
  };
  const slope = (x: number, z: number) => Math.hypot(terrain.surface(x + 2, z) - terrain.surface(x - 2, z), terrain.surface(x, z + 2) - terrain.surface(x, z - 2)) / 4;

  const list = track.samples;
  for (let i = 0; i < list.length; i += 3) {
    const p = list[i];
    const edge = p.width / 2 + SHOULDER;
    const wet = humid[i];
    for (const sgn of [-1, 1]) {
      const side = sgn > 0 ? p.right : p.left;
      // Fincas a trechos: plataneras en la costa húmeda, viña o tuneras donde toca.
      const plot = valueNoise(p.s / 95, sgn * 3.7, track.seed + 5);
      const flat = side === 'llano' || side === 'barranco';
      const farm = flat && (p.zone === 'huerta' || p.zone === 'pueblo' || p.zone === 'volcan') && plot > 0.02;
      const bananas = farm && p.y < 400 && (isla === 'la-palma' ? p.zone !== 'volcan' : !arid && wet > 0.5);
      const geria = isla === 'lanzarote' && flat && p.zone === 'volcan' && plot > 0.16;
      const cactus = isla === 'lanzarote' && flat && p.zone === 'volcan' && plot < -0.2 && p.y < 420;
      const vines = !bananas && ((isla === 'la-palma' && farm && p.y < 750) || (farm && !arid && plot > 0.24 && p.y < 1000));
      if (bananas) {
        for (let d = 7.5; d < 42; d += 3.1) {
          const [x, z] = at(p, sgn * (edge + d + (rand() - 0.5)));
          if (slope(x, z) < 0.75) put(plants, 'platanera', x + (rand() - 0.5), z + (rand() - 0.5), p.s, 0.85 + rand() * 0.4, 6);
        }
      } else if (geria) {
        if (i % 6 === 0) {
          for (let d = 9 + (i % 12 ? 3 : 0); d < 62; d += 6.2) {
            const [x, z] = at(p, sgn * (edge + d));
            if (slope(x, z) > 0.32 || !free(x, z, 6)) continue;
            pits.push({ kind: 'vid', x, z, y: terrain.surface(x, z), rot: 0, scale: 0.9 + rand() * 0.2, s: p.s, variant: 0 });
            put(plants, 'vid', x, z, p.s, 0.75 + rand() * 0.35, 6);
          }
        }
      } else if (cactus) {
        for (let d = 5; d < 48; d += 4.4) {
          const [x, z] = at(p, sgn * (edge + d));
          if (slope(x, z) < 0.45 && rand() < 0.62) put(plants, 'tunera', x, z + (rand() - 0.5), p.s, 0.55 + rand() * 0.35, 3.5);
        }
      } else if (vines) {
        for (let d = 6; d < 36; d += 2.7) {
          const [x, z] = at(p, sgn * (edge + d));
          if (slope(x, z) < 0.6 && rand() < 0.85) put(plants, 'vid', x, z, p.s, 0.8 + rand() * 0.4, 3);
        }
      }
      // Ladera: tupida junto a la cuneta y más abierta al alejarse.
      const cover = arid ? 9 : wet > 0.7 ? 26 : wet > 0.26 ? 20 : 17;
      for (let n = 0; n < cover; n++) {
        const d = 1.3 + rand() ** 1.7 * 62;
        if (d > 5 && (bananas || geria || cactus || vines) && d < 44) continue;
        const [bx, bz] = at(p, sgn * (edge + d));
        const x = bx + (rand() - 0.5) * 6;
        const z = bz + (rand() - 0.5) * 6;
        // Corros: hay manchas de monte y calvas, como en una ladera de verdad.
        if (valueNoise(x / 13, z / 13, track.seed + 9) < -0.28 + (terrain.dem.vegetation(x, z) ? -0.2 : 0.08)) continue;
        const [kind, , size = 1] = pick(slopeMix(isla, clamp(wet + valueNoise(x / 40, z / 40, 3) * 0.18, 0, 1), p.y), rand());
        const bulky = kind === 'tunera' || kind === 'pitera' || kind === 'cardon' || kind === 'tajinaste';
        put(plants, kind, x, z, p.s, size * (0.6 + rand() * 0.75), bulky ? 2.6 : kind === 'laurel_mata' || kind === 'brezo' ? 2.2 : 0.7);
      }
      // Solitarios que se recuerdan: el pitón seco de la pitera y algún drago junto a las casas.
      if (rand() < 0.02 && wet < 0.6) put(plants, 'piton', ...at(p, sgn * (edge + 4 + rand() * 30)), p.s, 0.8 + rand() * 0.45, 3.5);
      const dragons = { 'la-palma': 0.035, tenerife: 0.02, 'gran-canaria': 0.006, 'la-gomera': 0.012, 'el-hierro': 0.01 }[isla] ?? 0;
      if (rand() < dragons && p.y < 700 && (p.zone === 'pueblo' || p.zone === 'huerta')) put(plants, 'drago', ...at(p, sgn * (edge + 12 + rand() * 22)), p.s, 0.8 + rand() * 0.5, 10);
    }
  }

  // Bancales: tres o cuatro muros seguidos ladera arriba o abajo, en las medianías cultivadas.
  if (!arid) {
    for (const sgn of [-1, 1]) {
      for (const d of [10.5, 17, 24, 32, 41]) {
        for (let i = 0; i + 2 < list.length; i += 2) {
          const p = list[i];
          if (p.zone !== 'huerta' && p.zone !== 'pueblo' && p.zone !== 'laurisilva') continue;
          if (valueNoise(p.s / 70, sgn * 2.3 + 9 + Math.floor(d / 14), track.seed + 31) < 0.06) continue;
          const wave = valueNoise(p.s / 45, d, track.seed + 2) * 2.4;
          const [ax, az] = at(p, sgn * (p.width / 2 + SHOULDER + d + wave));
          const q = list[i + 2];
          const [bx, bz] = at(q, sgn * (q.width / 2 + SHOULDER + d + valueNoise(q.s / 45, d, track.seed + 2) * 2.4));
          const len = Math.hypot(bx - ax, bz - az);
          const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
          if (len < 1.5 || len > 7 || !free(x, z, 9.5)) continue;
          const k = slope(x, z);
          if (k < 0.14 || k > 0.95) continue;
          const [ya, yb] = [terrain.surface(ax, az), terrain.surface(bx, bz)];
          terraces.push({ kind: 'muro', x, z, y: (ya + yb) / 2 - 0.12, rot: Math.atan2(bx - ax, bz - az), pitch: -Math.atan2(yb - ya, len), len: len + 0.15, s: p.s });
        }
      }
    }
  }
  return { plants, terraces, pits };
}
