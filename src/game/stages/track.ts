import { clamp, valueNoise } from '../../utils/math';
import { Dem } from './dem';
import type { SideType, StageFiles, TrackSample, Zone } from './types';

export const SAMPLE_SPACING = 2;
export const SHOULDER = 0.9;
/** Del eje de la carretera a cada poste de los arcos de salida y meta (m). */
export const archHalf = (p: { width: number }) => p.width / 2 + SHOULDER + 0.7;

export interface Corner {
  /** Distancia donde empieza y termina el giro. */
  s0: number;
  s1: number;
  /** Ángulo total en grados; positivo = derecha. */
  angle: number;
  /** Radio mínimo en metros. */
  radius: number;
  /** Se cierra o se abre hacia el final. */
  shape: 'cierra' | 'abre' | null;
}

export interface TrackQuery {
  index: number;
  s: number;
  /** Distancia lateral con signo al eje (positivo = derecha). */
  offset: number;
  /** Distancia horizontal al eje. */
  dist: number;
}

const ZONES: Record<string, Zone> = { u: 'pueblo', l: 'laurisilva', p: 'pinar', r: 'roca', c: 'cumbre', h: 'huerta', s: 'seco', v: 'volcan' };
const WIDTHS: Record<Zone, number> = { pueblo: 6.8, laurisilva: 6.4, pinar: 6.4, roca: 6.2, cumbre: 6.6, huerta: 6.3, seco: 6.5, volcan: 6.7 };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Track {
  readonly samples: TrackSample[] = [];
  readonly corners: Corner[] = [];
  readonly length: number;
  readonly startS: number;
  readonly finishS: number;
  readonly sector: number;
  private readonly grid = new Map<number, number[]>();
  static readonly CELL = 40;

  constructor(
    readonly seed: number,
    readonly files: StageFiles,
  ) {
    const { meta } = files;
    const road = meta.road;
    const n = road.length;
    const dem = new Dem(files);

    // Distancias y rumbos.
    const s = new Float64Array(n);
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(road[i][0] - road[i - 1][0], road[i][1] - road[i - 1][1]);
    const head = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = road[Math.max(0, i - 1)];
      const b = road[Math.min(n - 1, i + 1)];
      head[i] = Math.atan2(b[0] - a[0], b[1] - a[1]);
    }
    // Curvatura: giro medio en ±6 m (positiva = derecha, es decir, rumbo decreciente).
    const curv = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 3);
      const b = Math.min(n - 1, i + 3);
      curv[i] = -wrap(head[b] - head[a]) / Math.max(1, s[b] - s[a]);
    }

    const side = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const [x, z, y] = road[i];
      const rx = -Math.cos(head[i]);
      const rz = Math.sin(head[i]);
      for (const [k, sign] of [[0, -1], [1, 1]]) {
        side[i * 2 + k] = dem.height(x + rx * sign * 22, z + rz * sign * 22) - y;
      }
    }
    const sideType = (i: number, k: number): SideType => {
      let sum = 0;
      for (let j = i - 8; j <= i + 8; j++) sum += side[clamp(j, 0, n - 1) * 2 + k];
      const d = sum / 17;
      return d > 3.5 ? 'pared' : d < -3.5 ? 'barranco' : 'llano';
    };

    for (let i = 0; i < n; i++) {
      const [x, z, y] = road[i];
      const zone = ZONES[meta.zones[i]] ?? 'cumbre';
      let width = 0;
      for (let j = i - 12; j <= i + 12; j++) width += WIDTHS[ZONES[meta.zones[clamp(j, 0, n - 1)]] ?? 'cumbre'];
      width = width / 25 + valueNoise(s[i] / 90, 0.5, seed) * 0.25;
      // Las curvas cerradas de montaña se ensanchan un poco.
      width += clamp(Math.abs(curv[i]) * 30 - 0.4, 0, 1.4);
      const a = road[Math.max(0, i - 4)];
      const b = road[Math.min(n - 1, i + 4)];
      const run = s[Math.min(n - 1, i + 4)] - s[Math.max(0, i - 4)];
      this.samples.push({
        i, s: s[i], x, y, z, h: head[i], k: curv[i], width,
        grade: ((b[2] - a[2]) / Math.max(1, run)) * 100,
        left: sideType(i, 0), right: sideType(i, 1), zone, noCut: false,
      });
    }
    this.length = s[n - 1];
    this.startS = meta.runIn;
    this.finishS = meta.runIn + meta.length;
    this.sector = meta.sector ?? 1000;
    this.findCorners();

    for (const p of this.samples) {
      const key = this.key(Math.floor(p.x / Track.CELL), Math.floor(p.z / Track.CELL));
      const list = this.grid.get(key);
      if (list) list.push(p.i);
      else this.grid.set(key, [p.i]);
    }
  }

  private findCorners() {
    const l = this.samples;
    const TURN = 1 / 130;
    let i = 0;
    while (i < l.length) {
      const sign = Math.sign(l[i].k);
      if (Math.abs(l[i].k) < TURN) {
        i++;
        continue;
      }
      let end = i;
      let gap = 0;
      // Une microcortes de menos de 8 m dentro de la misma curva.
      for (let j = i + 1; j < l.length && gap <= 4; j++) {
        if (Math.sign(l[j].k) === sign && Math.abs(l[j].k) >= TURN) {
          end = j;
          gap = 0;
        } else if (Math.sign(l[j].k) === -sign && Math.abs(l[j].k) >= TURN) break;
        else gap++;
      }
      let angle = 0;
      let peak = 0;
      let first = 0;
      let second = 0;
      for (let j = i; j <= end; j++) {
        angle += l[j].k * SAMPLE_SPACING;
        const k = Math.abs(l[j].k);
        peak = Math.max(peak, k);
        if (j < (i + end) / 2) first = Math.max(first, k);
        else second = Math.max(second, k);
      }
      const degrees = (angle * 180) / Math.PI;
      if (Math.abs(degrees) >= 16) {
        const long = end - i >= 14;
        const radius = 1 / peak;
        this.corners.push({
          s0: l[i].s, s1: l[end].s, angle: degrees, radius,
          shape: long && second > first * 1.6 ? 'cierra' : long && first > second * 1.7 ? 'abre' : null,
        });
        if (radius < 45) for (let j = i; j <= end; j++) l[j].noCut = true;
      }
      i = end + 1;
    }
  }

  private key(cx: number, cz: number) {
    return (cx + 4096) * 8192 + (cz + 4096);
  }

  private project(i: number, x: number, z: number): TrackQuery {
    const p = this.samples[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const fx = Math.sin(p.h);
    const fz = Math.cos(p.h);
    const along = clamp(dx * fx + dz * fz, -SAMPLE_SPACING, SAMPLE_SPACING);
    return { index: i, s: p.s + along, offset: -dx * fz + dz * fx, dist: Math.hypot(dx, dz) };
  }

  /**
   * Posición respecto al tramo buscando solo cerca del último índice conocido.
   * Así no se puede "saltar" a otra parte del recorrido atajando por el monte.
   */
  queryNear(x: number, z: number, hint: number, window = 16): TrackQuery {
    let best = hint;
    let bd = Infinity;
    const from = Math.max(0, hint - window);
    const to = Math.min(this.samples.length - 1, hint + window);
    for (let i = from; i <= to; i++) {
      const p = this.samples[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return this.project(best, x, z);
  }

  /** Recorre los índices de las muestras a menos de `maxDist` metros (por celdas). */
  forEachNear(x: number, z: number, maxDist: number, fn: (i: number) => void) {
    const C = Track.CELL;
    const x1 = Math.floor((x + maxDist) / C);
    const z1 = Math.floor((z + maxDist) / C);
    for (let i = Math.floor((x - maxDist) / C); i <= x1; i++) {
      for (let j = Math.floor((z - maxDist) / C); j <= z1; j++) {
        const list = this.grid.get(this.key(i, j));
        if (list) for (const n of list) fn(n);
      }
    }
  }

  /** Muestra más cercana en todo el tramo. Null si está lejos. */
  nearest(x: number, z: number, maxDist: number): TrackQuery | null {
    let best = -1;
    let bd = maxDist * maxDist;
    this.forEachNear(x, z, maxDist, (n) => {
      const p = this.samples[n];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = n;
      }
    });
    return best < 0 ? null : this.project(best, x, z);
  }

  /** Muestra en la distancia s. */
  at(s: number): TrackSample {
    const list = this.samples;
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (list[mid].s <= s) lo = mid;
      else hi = mid - 1;
    }
    return list[lo];
  }
}
