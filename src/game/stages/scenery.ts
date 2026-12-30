import { rng } from '../../utils/math';
import type { Terrain } from './terrain';
import { SHOULDER, type Track } from './track';
import type { TrackSample } from './types';

export type PropKind =
  | 'pino' | 'laurel' | 'palmera' | 'arbusto' | 'roca' | 'casa' | 'cueva' | 'persona' | 'chevron' | 'hito';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  /** Distancia en el tramo, para agrupar y ocultar por lejanía. */
  s: number;
  variant: number;
}

export interface Barrier {
  kind: 'guardarrail' | 'muro';
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Cabeceo para seguir la pendiente. */
  pitch: number;
  len: number;
  s: number;
}

const BARRIER_STEP = 2; // muestras

export function buildBarriers(track: Track): Barrier[] {
  const out: Barrier[] = [];
  const list = track.samples;
  for (const sgn of [-1, 1]) {
    for (let i = 0; i + BARRIER_STEP < list.length; i += BARRIER_STEP) {
      const a = list[i];
      const b = list[i + BARRIER_STEP];
      const type = sgn > 0 ? a.right : a.left;
      let kind: Barrier['kind'] | null = null;
      if (type === 'barranco') kind = a.zone === 'roca' || a.zone === 'cumbre' ? 'muro' : 'guardarrail';
      else if (type === 'pared' && (a.zone === 'roca' || a.zone === 'cumbre')) kind = 'muro';
      else if (a.zone === 'pueblo' && a.s > track.startS + 40 && Math.floor(a.s / 40) % 2 === 0) kind = 'muro';
      if (!kind) continue;
      const off = (p: TrackSample) => {
        const d = sgn * (p.width / 2 + SHOULDER + 0.45);
        return [p.x - Math.cos(p.h) * d, p.z + Math.sin(p.h) * d] as const;
      };
      const [ax, az] = off(a);
      const [bx, bz] = off(b);
      const x = (ax + bx) / 2;
      const z = (az + bz) / 2;
      const len = Math.hypot(bx - ax, bz - az);
      const near = track.nearest(x, z, 30);
      if (!near || near.dist < a.width / 2 + SHOULDER) continue;
      out.push({
        kind, x, z, y: (a.y + b.y) / 2 - 0.1,
        rot: Math.atan2(bx - ax, bz - az), pitch: -Math.atan2(b.y - a.y, len), len: len + 0.15, s: a.s,
      });
    }
  }
  return out;
}

/** Colocación determinista del decorado. La física usa la misma lista que el dibujo. */
export function buildProps(track: Track, terrain: Terrain): Prop[] {
  const out: Prop[] = [];
  const rand = rng(track.def.seed * 31 + 5);
  const place = (kind: PropKind, p: TrackSample, lateral: number, rot: number, scale: number, clearance: number) => {
    const x = p.x - Math.cos(p.h) * lateral + (rand() - 0.5) * 1.5;
    const z = p.z + Math.sin(p.h) * lateral + (rand() - 0.5) * 1.5;
    const near = track.nearest(x, z, 40);
    if (near && near.dist < track.samples[near.index].width / 2 + clearance) return;
    out.push({ kind, x, z, y: terrain.height(x, z), rot, scale, s: p.s, variant: Math.floor(rand() * 4) });
  };

  for (let i = 0; i < track.samples.length; i += 3) {
    const p = track.samples[i];
    const edge = p.width / 2 + SHOULDER;
    for (const sgn of [-1, 1]) {
      const type = sgn > 0 ? p.right : p.left;
      const yaw = rand() * Math.PI * 2;
      const scale = 0.75 + rand() * 0.65;
      const far = sgn * (edge + 4 + rand() * 38);
      const nearOff = sgn * (edge + 2.2 + rand() * 4);
      const roll = rand();
      switch (p.zone) {
        case 'pueblo':
          if (roll < 0.5 && rand() < 0.4) place('arbusto', p, sgn * (edge + 6 + rand() * 30), yaw, scale, 3);
          if (rand() < 0.22) place('laurel', p, sgn * (edge + 24 + rand() * 40), yaw, scale, 14);
          if (roll < 0.16) place('casa', p, sgn * (edge + 8 + rand() * 9), p.h + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2), 0.85 + rand() * 0.35, 8);
          else if (roll < 0.3) place('palmera', p, sgn * (edge + 4 + rand() * 10), yaw, scale, 4);
          else if (roll < 0.6) place('arbusto', p, far, yaw, scale, 3);
          else if (roll < 0.75) place('laurel', p, sgn * (edge + 16 + rand() * 30), yaw, scale, 10);
          break;
        case 'laurisilva':
          for (let n = 0; n < 2; n++) place('laurel', p, sgn * (edge + 6 + rand() * 40), yaw + n, 0.7 + rand() * 0.8, 6);
          if (roll < 0.7) place('arbusto', p, nearOff, yaw, scale, 2.6);
          break;
        case 'pinar':
          for (let n = 0; n < 2; n++) if (rand() < 0.75) place('pino', p, sgn * (edge + 5.5 + rand() * 45), yaw + n, 0.7 + rand() * 0.8, 6);
          if (roll < 0.3) place('arbusto', p, nearOff, yaw, scale * 0.8, 2.6);
          else if (roll < 0.4) place('roca', p, far, yaw, scale, 5);
          break;
        case 'roca':
          if (roll < 0.4) place('roca', p, type === 'barranco' ? far : sgn * (edge + 6 + rand() * 12), yaw, scale * 1.4, 6);
          else if (roll < 0.62) place('arbusto', p, far, yaw, scale, 3);
          else if (roll < 0.68) place('pino', p, far, yaw, scale, 7);
          break;
        case 'cumbre':
          if (roll < 0.25) place('roca', p, sgn * (edge + 7 + rand() * 25), yaw, scale * 1.6, 7);
          else if (roll < 0.5) place('arbusto', p, far, yaw, scale, 3);
          else if (roll < 0.6) place('pino', p, far, yaw, scale, 8);
          if (rand() < 0.5) place('arbusto', p, nearOff + sgn * rand() * 14, yaw, scale * 0.9, 2.6);
          if (rand() < 0.15) place('pino', p, sgn * (edge + 14 + rand() * 40), yaw, scale, 10);
          // Artenara: casas cueva y caserío antes de la meta.
          if (type !== 'barranco' && p.s > track.finishS - 520 && rand() < 0.3)
            place('cueva', p, sgn * (edge + 9 + rand() * 4), p.h + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2), 1 + rand() * 0.3, 7);
          else if (p.s > track.finishS - 130 && rand() < 0.4)
            place('casa', p, sgn * (edge + 9 + rand() * 12), p.h + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2), 0.8 + rand() * 0.3, 8);
          break;
      }
    }
  }

  // Público: salida, meta y horquillas.
  const crowd = (s: number, count: number, sgn: number) => {
    const p = track.at(s);
    for (let n = 0; n < count; n++) {
      const q = track.at(s + (rand() - 0.5) * 22);
      place('persona', q, sgn * (q.width / 2 + SHOULDER + 1.6 + rand() * 2.8), p.h + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2), 0.9 + rand() * 0.2, 2.2);
    }
  };
  crowd(track.startS + 8, 26, 1);
  crowd(track.startS + 8, 26, -1);
  crowd(track.finishS + 25, 30, 1);
  crowd(track.finishS + 25, 30, -1);

  // Flechas de curva en el exterior de los giros cerrados y público en horquillas.
  for (const span of track.spans) {
    const sgn = Math.sign(span.angle);
    if (!sgn) continue;
    const mid = (span.s0 + span.s1) / 2;
    if (span.radius <= 32 && Math.abs(span.angle) >= 70) {
      for (const f of [0.3, 0.55, 0.8]) {
        const p = track.at(span.s0 + (span.s1 - span.s0) * f);
        place('chevron', p, -sgn * (p.width / 2 + SHOULDER + 0.9), p.h + (sgn > 0 ? 0 : Math.PI), 1, 1.2);
      }
      if (span.radius <= 20) crowd(mid, 18, -sgn);
    }
  }
  for (let s = track.startS + 500; s < track.finishS; s += 500) {
    const p = track.at(s);
    place('hito', p, p.width / 2 + SHOULDER + 0.7, p.h, 1, 0.8);
  }
  return out;
}
