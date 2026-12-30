import { DEG, clamp } from '../../utils/math';
import type { NoteFlag, SideType, StageDef, TrackSample, Zone } from './types';

export const SAMPLE_SPACING = 2;
export const SHOULDER = 1.1;
/** Metros de carretera antes de la salida y después de la meta. */
export const RUN_IN = 30;
export const RUN_OUT = 90;

export interface SegmentSpan {
  index: number;
  s0: number;
  s1: number;
  angle: number;
  radius: number;
  grade: number;
  flags: NoteFlag[];
}

export interface TrackQuery {
  index: number;
  s: number;
  /** Distancia lateral con signo al eje (positivo = derecha). */
  offset: number;
  /** Distancia horizontal al eje. */
  dist: number;
}

export class Track {
  readonly samples: TrackSample[] = [];
  readonly spans: SegmentSpan[] = [];
  readonly length: number;
  readonly startS = RUN_IN;
  readonly finishS: number;
  private readonly grid = new Map<number, number[]>();
  private static readonly CELL = 40;

  constructor(readonly def: StageDef) {
    let x = 0;
    let z = 0;
    let y = def.startElevation;
    let h = 0;
    let s = 0;
    let width = 7;
    let grade = 0;
    let left: SideType = 'llano';
    let right: SideType = 'llano';
    let zone: Zone = 'pueblo';
    const raw: Omit<TrackSample, 'i' | 'y'>[] = [];

    const segments = [{ len: RUN_IN }, ...def.segments, { len: RUN_OUT, grade: 0 }];
    segments.forEach((seg, idx) => {
      const g = seg as (typeof def.segments)[number];
      width = g.width ?? width;
      grade = g.grade ?? grade;
      left = g.left ?? left;
      right = g.right ?? right;
      zone = g.zone ?? zone;
      const angle = g.angle ?? 0;
      const radius = g.radius ?? 0;
      const length = angle !== 0 ? Math.abs(angle) * DEG * radius : (g.len ?? 0);
      if (!(length > 0)) throw new Error(`Segmento ${idx} sin longitud en ${def.id}`);
      const k = angle !== 0 ? Math.sign(angle) / radius : 0;
      const steps = Math.max(1, Math.round(length / SAMPLE_SPACING));
      const ds = length / steps;
      this.spans.push({ index: idx, s0: s, s1: s + length, angle, radius, grade, flags: g.flags ?? [] });
      for (let n = 0; n < steps; n++) {
        raw.push({ s, x, z, h, width, k, grade, left, right, zone, noCut: g.flags?.includes('noCortar') ?? false });
        const mid = h - (k * ds) / 2;
        x += Math.sin(mid) * ds;
        z += Math.cos(mid) * ds;
        h -= k * ds;
        s += ds;
      }
    });
    raw.push({ ...raw[raw.length - 1], s, x, z, h, k: 0 });

    // Suavizado de pendiente y anchura para evitar quiebros.
    const win = 10;
    const avg = (i: number, key: 'grade' | 'width') => {
      let sum = 0;
      let n = 0;
      for (let j = i - win; j <= i + win; j++) {
        sum += raw[clamp(j, 0, raw.length - 1)][key];
        n++;
      }
      return sum / n;
    };
    for (let i = 0; i < raw.length; i++) {
      const gradeS = avg(i, 'grade');
      if (i > 0) y += ((raw[i].s - raw[i - 1].s) * gradeS) / 100;
      this.samples.push({ ...raw[i], i, y, grade: gradeS, width: avg(i, 'width') });
    }
    this.length = s;
    this.finishS = s - RUN_OUT;

    for (const p of this.samples) {
      const key = this.key(Math.floor(p.x / Track.CELL), Math.floor(p.z / Track.CELL));
      const list = this.grid.get(key);
      if (list) list.push(p.i);
      else this.grid.set(key, [p.i]);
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

  /** Muestra más cercana en todo el tramo (para generar el terreno). Null si está lejos. */
  nearest(x: number, z: number, maxDist: number): TrackQuery | null {
    const C = Track.CELL;
    const r = Math.ceil(maxDist / C);
    const cx = Math.floor(x / C);
    const cz = Math.floor(z / C);
    let best = -1;
    let bd = maxDist * maxDist;
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cz - r; j <= cz + r; j++) {
        const list = this.grid.get(this.key(i, j));
        if (!list) continue;
        for (const n of list) {
          const p = this.samples[n];
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
      }
    }
    return best < 0 ? null : this.project(best, x, z);
  }

  /** Muestra interpolada en la distancia s. */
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

  bounds() {
    const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const p of this.samples) {
      b.minX = Math.min(b.minX, p.x);
      b.maxX = Math.max(b.maxX, p.x);
      b.minZ = Math.min(b.minZ, p.z);
      b.maxZ = Math.max(b.maxZ, p.z);
      b.minY = Math.min(b.minY, p.y);
      b.maxY = Math.max(b.maxY, p.y);
    }
    return b;
  }
}
