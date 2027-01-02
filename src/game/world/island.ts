import * as THREE from 'three';
import { clamp, valueNoise } from '../../utils/math';
import type { StageMeta, Zone } from '../stages/types';
import type { Track } from '../stages/track';

/**
 * Lo que distingue a cada isla a primera vista: piedra, tierra, casas, asfalto y luz.
 * Nada de esto toca el choque ni el trazado: solo cambia cómo se ve.
 */
export interface IslandLook {
  /** Encalado de las casas (se reparte entre ellas) y de cada cuántas lleva tejado de teja. */
  walls: string[];
  tiled: number;
  /** Tinte de puertas, ventanas y balcones. */
  joinery: string;
  /** Mampostería de pretiles y bancales. */
  masonry: string;
  /** Roca de taludes y riscos. */
  rock: string;
  /** Tierra desnuda en las zonas secas. */
  soil: string;
  /** Cuneta de grava. */
  verge: string;
  /** Asfalto: tono, cuánto está gastado y agrietado (0-1) y polvo que se mete por los bordes. */
  tarmac: { tone: string; wear: number; dust: number };
  /** Cielo de día seco y dónde está el sol en él. */
  sky: { image: 'cielo_seco' | 'cielo_cumulos' | 'cielo_alisios' | 'cielo_calima'; sunU: number; gain: number; tint: string };
  /** Calima o bruma y luz del sol, de día y en seco. */
  haze: string;
  hazeDensity: number;
  sun: string;
  sunIntensity: number;
}

const LOOKS: Record<StageMeta['fondo']['isla'], IslandLook> = {
  // Basalto pardo, pasto dorado, casas blancas y ocres con teja.
  'gran-canaria': {
    walls: ['#f4efe2', '#efd9ac', '#f7f5ee', '#dcb98a', '#f1e4c8', '#c9a27c', '#f3ede0', '#d8937a'],
    tiled: 2, joinery: '#ffffff', masonry: '#e6d2bd', rock: '#efdccb', soil: '#fbead2', verge: '#f0e2cc',
    tarmac: { tone: '#faf4ea', wear: 0.85, dust: 0.45 },
    sky: { image: 'cielo_cumulos', sunU: 0.5928, gain: 1.05, tint: '#fbfdff' },
    haze: '#a6b9cf', hazeDensity: 0.00017, sun: '#ffe0b8', sunIntensity: 5.7,
  },
  // Toba clara al sur, verde al norte y fachadas de colores.
  tenerife: {
    walls: ['#f6e7b5', '#e9a27f', '#f5f0e2', '#e8c14f', '#b9d3d6', '#d98c72', '#f3ddc0', '#a9c4a0'],
    tiled: 2, joinery: '#ffffff', masonry: '#f1e2c6', rock: '#f2dcbc', soil: '#f7e6c6', verge: '#f7ecd6',
    tarmac: { tone: '#f4f4f2', wear: 0.55, dust: 0.35 },
    sky: { image: 'cielo_seco', sunU: 0.6016, gain: 1.15, tint: '#ffffff' },
    haze: '#a3b8cc', hazeDensity: 0.00021, sun: '#ffe5c4', sunIntensity: 5.5,
  },
  // Tierra negra, todo húmedo y casas de colores vivos con teja.
  'la-palma': {
    walls: ['#e7b04a', '#f4efe2', '#c96f52', '#7fae9b', '#efd9ac', '#d9885f', '#f5f0e2', '#6f9bb0'],
    tiled: 1, joinery: '#d8b896', masonry: '#b9b2ab', rock: '#b3aca6', soil: '#c2b3a3', verge: '#a39b92',
    tarmac: { tone: '#d9dde0', wear: 0.7, dust: 0.12 },
    sky: { image: 'cielo_alisios', sunU: 0.6152, gain: 1.3, tint: '#f6faf6' },
    haze: '#93abc0', hazeDensity: 0.00028, sun: '#fff0d8', sunIntensity: 4.7,
  },
  // Lava, cal y viento: casas blancas de azotea con la madera verde y calima en el horizonte.
  lanzarote: {
    walls: ['#d6d3cb', '#d2cec4', '#d9d6ce', '#cfcabe', '#d5d2c9', '#d3cfc6', '#d8d5cd', '#ccc7bb'],
    tiled: 0, joinery: '#4d9a63', masonry: '#8d8581', rock: '#b79f90', soil: '#d3ab8e', verge: '#85766e',
    tarmac: { tone: '#c9c6c4', wear: 0.3, dust: 0.75 },
    sky: { image: 'cielo_calima', sunU: 0.6006, gain: 1.2, tint: '#fff6e8' },
    haze: '#c6bfb2', hazeDensity: 0.00034, sun: '#ffeccd', sunIntensity: 5.7,
  },
  // La isla más vieja: lomas redondas y peladas de tierra rubia y rojiza, casas blancas de azotea.
  fuerteventura: {
    walls: ['#ded8ca', '#d8cfbc', '#e0dace', '#d9c39c', '#dcd6c9', '#d2c4a8', '#dfd9cd', '#cfae86'],
    tiled: 5, joinery: '#6b4a2f', masonry: '#cda883', rock: '#dcb593', soil: '#f0c79c', verge: '#dfbd96',
    tarmac: { tone: '#e4dcd2', wear: 0.4, dust: 0.85 },
    sky: { image: 'cielo_calima', sunU: 0.6006, gain: 1.25, tint: '#fffaf0' },
    haze: '#cbbfa9', hazeDensity: 0.00026, sun: '#ffe9c6', sunIntensity: 5.9,
  },
  // Bancales y palmeras abajo, laurisilva con niebla arriba; casas claras de teja.
  'la-gomera': {
    walls: ['#f1ead9', '#ecd3a2', '#f4f1e8', '#d99b74', '#e6d8b8', '#c7d2bd', '#f3ede0', '#dfb77f'],
    tiled: 1, joinery: '#5f7f58', masonry: '#b99f8a', rock: '#cfae98', soil: '#dcb99a', verge: '#c4ab93',
    tarmac: { tone: '#e6e4e0', wear: 0.6, dust: 0.2 },
    sky: { image: 'cielo_alisios', sunU: 0.6152, gain: 1.3, tint: '#f8fbf7' },
    haze: '#9cb0c0', hazeDensity: 0.00027, sun: '#fff0d6', sunIntensity: 4.9,
  },
  // Lava joven y picón oscuro, muros de piedra seca y casas blancas con teja.
  'el-hierro': {
    walls: ['#eeeade', '#f3f0e7', '#e6ddc8', '#efe9db', '#e8c88f', '#f1ede2', '#dcd5c5', '#cfa883'],
    tiled: 2, joinery: '#7a5636', masonry: '#8f847d', rock: '#a89a92', soil: '#b89a86', verge: '#8f8078',
    tarmac: { tone: '#dedcda', wear: 0.5, dust: 0.3 },
    sky: { image: 'cielo_cumulos', sunU: 0.5928, gain: 1.08, tint: '#f8fbff' },
    haze: '#9db0c2', hazeDensity: 0.00023, sun: '#ffecd0', sunIntensity: 5.2,
  },
};

export const islandLook = (isla: string): IslandLook => LOOKS[isla as keyof typeof LOOKS] ?? LOOKS['gran-canaria'];

const HUMID: Record<Exclude<Zone, 'pueblo'>, number> = { laurisilva: 1, huerta: 0.78, pinar: 0.55, cumbre: 0.3, roca: 0.22, seco: 0, volcan: 0 };

/** Humedad (0-1) y lava (0-1) a lo largo del tramo; los pueblos heredan la de sus alrededores. */
export class Climate {
  readonly humid: Float32Array;
  readonly lava: Float32Array;
  readonly meanHumid: number;
  readonly meanLava: number;

  constructor(track: Track) {
    const list = track.samples;
    const n = list.length;
    const { isla } = track.files.meta.fondo;
    const raw = list.map((p) => (p.zone === 'pueblo' ? -1 : HUMID[p.zone]));
    const known = raw.filter((v) => v >= 0);
    const fallback = known.length ? known.reduce((a, b) => a + b) / known.length : 0.15;
    // Pueblos: el valor conocido más cercano por cada lado.
    const fill = (from: number, step: number) => {
      const out = new Float32Array(n);
      let last = fallback;
      for (let i = from; i >= 0 && i < n; i += step) out[i] = last = raw[i] >= 0 ? raw[i] : last;
      return out;
    };
    const [a, b] = [fill(0, 1), fill(n - 1, -1)];
    const smooth = (get: (i: number) => number) => {
      const out = new Float32Array(n);
      const R = 60;
      const near = (i: number) => get(clamp(i, 0, n - 1));
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += near(i);
      for (let i = 0; i < n; i++) {
        out[i] = clamp(sum / (2 * R + 1), 0, 1);
        sum += near(i + R + 1) - near(i - R);
      }
      return out;
    };
    const wild = (i: number) => (list[i].zone === 'volcan' ? 1 : ({ 'la-palma': 0.42, lanzarote: 0.55, 'el-hierro': 0.4 }[isla] ?? 0));
    this.humid = smooth((i) => (raw[i] >= 0 ? raw[i] : Math.max(a[i], b[i])));
    this.lava = smooth(wild);
    const mean = (v: Float32Array) => v.reduce((x, y) => x + y, 0) / n;
    this.meanHumid = mean(this.humid);
    this.meanLava = mean(this.lava);
  }

  /** Mapa sobre la foto aérea: R humedad, G lava. A lo lejos tiende a la media del tramo. */
  map(track: Track): THREE.DataTexture {
    const r = track.files.meta.satelite;
    const N = 96;
    const data = new Uint8Array(N * N * 4);
    const step = Math.max(1, Math.floor(track.samples.length / 260));
    const pts = track.samples.filter((_, i) => i % step === 0);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = r.x0 + ((i + 0.5) / N) * (r.x1 - r.x0);
        const z = r.z0 + ((j + 0.5) / N) * (r.z1 - r.z0);
        let wet = 0;
        let ash = 0;
        let sum = 0;
        for (const p of pts) {
          const w = 1 / (((p.x - x) ** 2 + (p.z - z) ** 2) / 40_000 + 0.04) ** 2;
          sum += w;
          wet += this.humid[p.i] * w;
          ash += this.lava[p.i] * w;
        }
        const back = 0.0004;
        const k = (j * N + i) * 4;
        data[k] = Math.round((255 * (wet + this.meanHumid * back)) / (sum + back));
        data[k + 1] = Math.round((255 * (ash + this.meanLava * back)) / (sum + back));
        data[k + 3] = 255;
      }
    }
    const t = new THREE.DataTexture(data, N, N);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }
}

/** Trozos de asfalto de distinta edad: 1 recién echado, 0 viejo. Cambian de golpe, con su junta. */
export function resurfaced(track: Track, wear: number): Float32Array {
  const out = new Float32Array(track.samples.length);
  let at = 0;
  let fresh = false;
  track.samples.forEach((p, i) => {
    if (p.s >= at) {
      const roll = valueNoise(p.s / 7 + 3.1, 0.5, track.seed + 77) * 0.5 + 0.5;
      fresh = !fresh && roll > wear * 0.75;
      at = p.s + (fresh ? 90 + roll * 260 : 200 + roll * 520);
    }
    out[i] = fresh ? 1 : 0;
  });
  return out;
}

/** Goma en el asfalto: frenadas antes de cada curva cerrada y derrapes dentro. */
export function rubber(track: Track): Float32Array {
  const out = new Float32Array(track.samples.length);
  for (const c of track.corners) {
    if (c.radius > 60) continue;
    const force = clamp((62 - c.radius) / 40, 0, 1);
    track.samples.forEach((p, i) => {
      if (p.s < c.s0 - 42 || p.s > c.s1 + 12) return;
      const v = p.s < c.s0 ? clamp((p.s - c.s0 + 42) / 24, 0, 1) : p.s > c.s1 ? 1 - (p.s - c.s1) / 12 : 0.8;
      out[i] = Math.max(out[i], v * force);
    });
  }
  return out;
}
