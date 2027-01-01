import { clamp, rng, valueNoise } from '../../utils/math';
import type { House, Prop, PropKind } from './scenery';
import { beside, freeSpots, isGeria, steepness, type Stonework } from './stonework';
import type { Terrain } from './terrain';
import { SHOULDER, type Track } from './track';

/**
 * Lo que crece y se cultiva en cada isla, además del arbolado común del tramo.
 * Las matas son solo dibujo: un coche las cruza sin que lo paren. Lo que sí lo pararía
 * (muros, hoyos, dragos) lo pone stonework.ts, y choca.
 */
export interface Flora extends Omit<Stonework, 'dragos'> {
  plants: Prop[];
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

export function buildFlora({ track, terrain, houses, stonework }: { track: Track; terrain: Terrain; houses: House[]; stonework: Stonework }, humid: Float32Array): Flora {
  const { isla } = track.files.meta.fondo;
  const arid = isla === 'lanzarote' || isla === 'fuerteventura';
  const rand = rng(track.seed * 53 + 11);
  const plants: Prop[] = [...stonework.dragos];
  const free = freeSpots(track, houses);
  const at = beside;
  const put = (kind: PropKind, x: number, z: number, s: number, scale: number, gap: number) => {
    if (!free(x, z, gap)) return;
    plants.push({ kind, x, z, y: terrain.surface(x, z) - 0.05, rot: rand() * 6.283, scale, s, variant: Math.floor(rand() * 4) });
  };
  const slope = (x: number, z: number) => steepness(terrain, x, z);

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
      const geria = isGeria(track, p, sgn);
      const cactus = isla === 'lanzarote' && flat && p.zone === 'volcan' && plot < -0.2 && p.y < 420;
      const vines = !bananas && ((isla === 'la-palma' && farm && p.y < 750) || (farm && !arid && plot > 0.24 && p.y < 1000));
      if (bananas) {
        for (let d = 7.5; d < 42; d += 3.1) {
          const [x, z] = at(p, sgn * (edge + d + (rand() - 0.5)));
          if (slope(x, z) < 0.75) put('platanera', x + (rand() - 0.5), z + (rand() - 0.5), p.s, 0.85 + rand() * 0.4, 6);
        }
      } else if (geria) {
        // Las cepas van en sus hoyos, más abajo.
      } else if (cactus) {
        for (let d = 5; d < 48; d += 4.4) {
          const [x, z] = at(p, sgn * (edge + d));
          if (slope(x, z) < 0.45 && rand() < 0.62) put('tunera', x, z + (rand() - 0.5), p.s, 0.55 + rand() * 0.35, 3.5);
        }
      } else if (vines) {
        for (let d = 6; d < 36; d += 2.7) {
          const [x, z] = at(p, sgn * (edge + d));
          if (slope(x, z) < 0.6 && rand() < 0.85) put('vid', x, z, p.s, 0.8 + rand() * 0.4, 3);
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
        put(kind, x, z, p.s, size * (0.6 + rand() * 0.75), bulky ? 2.6 : kind === 'laurel_mata' || kind === 'brezo' ? 2.2 : 0.7);
      }
      // Solitarios que se recuerdan: el pitón seco de la pitera.
      if (rand() < 0.02 && wet < 0.6) put('piton', ...at(p, sgn * (edge + 4 + rand() * 30)), p.s, 0.8 + rand() * 0.45, 3.5);
    }
  }

  for (const p of stonework.pits) put('vid', p.x, p.z, p.s, 0.75 + rand() * 0.35, 5.9);
  return { plants, terraces: stonework.terraces, pits: stonework.pits };
}
