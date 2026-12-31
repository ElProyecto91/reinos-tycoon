import { rng } from '../../utils/math';
import type { Terrain } from './terrain';
import { SHOULDER, type Track } from './track';
import type { TrackSample } from './types';

export type PropKind =
  | 'pino' | 'laurel' | 'brezo' | 'palmera' | 'cardon' | 'arbusto' | 'retama' | 'hierba' | 'roca' | 'persona' | 'chevron' | 'hito' | 'poste';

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

export interface House {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rot: number;
  s: number;
  variant: number;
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
      // Guardarraíl o pretil donde hay caída; muretes a ratos en los pueblos.
      let kind: Barrier['kind'] | null = null;
      if (type === 'barranco') kind = a.zone !== 'pueblo' && a.zone !== 'laurisilva' && a.zone !== 'pinar' ? (Math.floor(a.s / 220) % 3 ? 'guardarrail' : 'muro') : 'guardarrail';
      else if (a.zone === 'pueblo' && a.s > track.startS + 40 && Math.floor(a.s / 36) % 2 === 0) kind = 'muro';
      if (!kind) continue;
      const off = (p: TrackSample) => {
        const d = sgn * (p.width / 2 + SHOULDER + 0.5);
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

/** Edificios reales (huella y orientación de OpenStreetMap/Overture). */
export function buildHouses(track: Track, terrain: Terrain): House[] {
  const out: House[] = [];
  // Los datos acaban en la salida y en la meta, pero la cámara mira desde más atrás: ahí también hay calle.
  const ends = [[track.samples[0], -1], [track.samples[track.samples.length - 1], 1]] as const;
  const beyond = (x: number, z: number) => ends.some(([p, side]) => {
    const along = ((x - p.x) * Math.sin(p.h) + (z - p.z) * Math.cos(p.h)) * side;
    const across = Math.abs((x - p.x) * Math.cos(p.h) - (z - p.z) * Math.sin(p.h));
    return along > -1 && along < 45 && across < p.width / 2 + SHOULDER + 0.9;
  });
  track.files.meta.edificios.forEach(([x, z, w0, d0, rot, h], i) => {
    const q = track.nearest(x, z, 420);
    if (!q) return;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    // Los datos vienen de otra fuente que la carretera suavizada: ningún muro puede invadirla.
    // Se comprueba todo el contorno; si no cabe, la casa se encoge un poco antes de descartarla.
    const fits = (k: number) => {
      const n = Math.max(1, Math.ceil((Math.max(w0, d0) * k) / 3));
      for (let e = -n; e <= n; e++) {
        for (const [a, b] of [[e / n, 1], [e / n, -1], [1, e / n], [-1, e / n]]) {
          const px = x + (a * c * w0 * k + b * s * d0 * k) / 2;
          const pz = z + (-a * s * w0 * k + b * c * d0 * k) / 2;
          if (beyond(px, pz)) return false;
          const p = track.nearest(px, pz, 24);
          if (p && p.dist < track.samples[p.index].width / 2 + SHOULDER + 0.9) return false;
        }
      }
      return true;
    };
    const home = track.nearest(x, z, 24);
    if (home && home.dist < track.samples[home.index].width / 2 + SHOULDER + 2.5) return;
    const near = q.dist < Math.hypot(w0, d0) / 2 + 60;
    const k = near ? [1, 0.82, 0.66].find(fits) : 1;
    if (!k) return;
    const w = w0 * k;
    const d = d0 * k;
    let y = Infinity;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      y = Math.min(y, terrain.height(x + (a * c * w) / 2 + (b * s * d) / 2, z - (a * s * w) / 2 + (b * c * d) / 2));
    }
    out.push({ x, y, z, w, d, h: Math.max(2.8, h), rot, s: track.samples[q.index].s, variant: (i * 7 + Math.round(x)) & 7 });
  });
  return out;
}

/** Colocación determinista del decorado. La física usa la misma lista que el dibujo. */
export function buildProps(track: Track, terrain: Terrain, houses: House[]): Prop[] {
  const out: Prop[] = [];
  const rand = rng(track.seed * 31 + 5);
  const dem = terrain.dem;
  const palmera = track.files.meta.fondo.isla === 'la-palma';
  const taken = new Set<string>();
  for (const h of houses) {
    const r = Math.ceil(Math.max(h.w, h.d) / 8);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) taken.add(`${Math.floor(h.x / 4) + i},${Math.floor(h.z / 4) + j}`);
  }
  const put = (kind: PropKind, x: number, z: number, s: number, rot: number, scale: number, clearance: number, variant = Math.floor(rand() * 4)) => {
    const near = track.nearest(x, z, 40);
    if (near && near.dist < track.samples[near.index].width / 2 + clearance) return;
    if (kind !== 'hierba' && kind !== 'chevron' && kind !== 'hito' && taken.has(`${Math.floor(x / 4)},${Math.floor(z / 4)}`)) return;
    let y = terrain.height(x, z);
    // En un talud, el peñasco se asienta en su apoyo más bajo: si no, queda flotando.
    if (kind === 'roca') {
      const around = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => terrain.height(x + a * scale, z + b * scale));
      const lowest = Math.min(...around);
      // En una pared no se sostendría: ahí la roca la pone el propio talud.
      if (Math.max(...around) - lowest > 1.3 * scale) return;
      y = Math.min(y - 0.12 * scale, lowest);
    }
    out.push({ kind, x, z, y: y - 0.05, rot, scale, s, variant });
  };
  const place = (kind: PropKind, p: TrackSample, lateral: number, rot: number, scale: number, clearance: number, jitter = 2.5) =>
    put(kind, p.x - Math.cos(p.h) * lateral + (rand() - 0.5) * jitter, p.z + Math.sin(p.h) * lateral + (rand() - 0.5) * jitter, p.s, rot, scale, clearance);

  for (let i = 0; i < track.samples.length; i += 3) {
    const p = track.samples[i];
    const edge = p.width / 2 + SHOULDER;
    const zone = p.zone;
    for (const sgn of [-1, 1]) {
      // Hierba y matas de cuneta.
      for (let n = 0; n < (dem.vegetation(p.x, p.z) >= 2 ? 42 : 28); n++) place('hierba', p, sgn * (edge + 0.55 + rand() ** 1.8 * 17), rand() * 6.3, 0.55 + rand() * 0.95, 0.35, 5);
      // Vegetación repartida según lo que ve el satélite en cada punto.
      for (let n = 0; n < 9; n++) {
        const lateral = sgn * (edge + 3.5 + rand() ** 1.5 * 85);
        const x = p.x - Math.cos(p.h) * lateral + (rand() - 0.5) * 5;
        const z = p.z + Math.sin(p.h) * lateral + (rand() - 0.5) * 5;
        const veg = dem.vegetation(x, z);
        const roll = rand();
        const yaw = rand() * Math.PI * 2;
        const scale = 0.7 + rand() * 0.75;
        let kind: PropKind | null = null;
        if (zone === 'seco' || zone === 'volcan') {
          // Piso basal: cardones, tabaibas y palmeras donde el satélite ve verde.
          const dry = zone === 'volcan' ? 0.45 : 1;
          if (zone === 'volcan' && palmera && veg && p.y > 380 && roll < 0.3) kind = 'pino';
          else if (veg >= 2 && roll < 0.13 * dry) kind = 'palmera';
          else if (veg === 1 && roll < 0.02) kind = 'palmera';
          else if (roll < 0.24 * dry) kind = 'cardon';
          else if (roll < 0.6 * dry) kind = rand() < 0.7 ? 'arbusto' : 'retama';
          else if (roll > 0.94) kind = 'roca';
        } else if (veg === 3) {
          if (roll < 0.62) kind = zone === 'laurisilva' || zone === 'pueblo' || zone === 'huerta' ? (rand() < 0.7 ? 'laurel' : 'brezo') : 'pino';
          else if (roll < 0.82) kind = 'arbusto';
        } else if (veg === 2) {
          if (roll < 0.1) kind = zone === 'cumbre' ? 'pino' : 'laurel';
          else if (roll < 0.26) kind = 'brezo';
          else if (roll < 0.5) kind = 'arbusto';
        } else if (veg === 1) {
          if (roll < 0.36) kind = zone === 'cumbre' || zone === 'roca' ? (rand() < 0.45 ? 'retama' : 'arbusto') : 'brezo';
          else if (roll < 0.41) kind = 'pino';
        } else {
          if (roll < 0.14) kind = rand() < 0.5 ? 'retama' : 'arbusto';
          else if (roll < 0.19) kind = 'roca';
        }
        if ((zone === 'pueblo' || zone === 'huerta') && roll < 0.02 && p.y < 700) kind = 'palmera';
        if (kind) put(kind, x, z, p.s, yaw, scale, kind === 'pino' || kind === 'laurel' || kind === 'palmera' ? 4.2 : 2);
      }
      const type = sgn > 0 ? p.right : p.left;
      if (type === 'pared' && rand() < 0.4) place('roca', p, sgn * (edge + 3 + rand() * 7), rand() * 6.3, 0.35 + rand() ** 2 * 1.6, 2.4);
    }
    // Postes de luz en un lado, cada ~42 m, cerca de zonas habitadas.
    if (i % 21 === 0 && (zone === 'pueblo' || zone === 'laurisilva')) place('poste', p, -(edge + 2.6), p.h, 1, 1.8, 0.2);
  }

  // Público: salida, meta y horquillas.
  const crowd = (s: number, count: number, sgn: number, spread = 22) => {
    const p = track.at(s);
    for (let n = 0; n < count; n++) {
      const q = track.at(s + (rand() - 0.5) * spread);
      place('persona', q, sgn * (q.width / 2 + SHOULDER + 1.7 + rand() * 3), p.h + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2), 0.92 + rand() * 0.16, 2.2, 0.8);
    }
  };
  crowd(track.startS + 8, 30, 1);
  crowd(track.startS + 8, 30, -1);
  crowd(track.finishS + 25, 30, 1);
  crowd(track.finishS + 25, 30, -1);

  // Flechas en el exterior de los giros cerrados; público en algunas horquillas.
  let hairpin = 0;
  for (const c of track.corners) {
    if (c.radius > 32 || Math.abs(c.angle) < 65) continue;
    const sgn = Math.sign(c.angle);
    for (const f of [0.3, 0.55, 0.8]) {
      const p = track.at(c.s0 + (c.s1 - c.s0) * f);
      place('chevron', p, -sgn * (p.width / 2 + SHOULDER + 1), p.h + (sgn > 0 ? 0 : Math.PI), 1, 1.2, 0);
    }
    if (Math.abs(c.angle) >= 120 && hairpin++ % 2 === 0) crowd((c.s0 + c.s1) / 2, 22, -sgn, 16);
  }
  for (let s = track.startS + 1000; s < track.finishS; s += 1000) {
    const p = track.at(s);
    place('hito', p, p.width / 2 + SHOULDER + 0.6, p.h, 1, 0.8, 0);
  }
  return out;
}
