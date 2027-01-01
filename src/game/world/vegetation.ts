import * as THREE from 'three';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { Prop, PropKind } from '../stages/scenery';
import { plantModel, type PlantModel, type PlantName, type Plants, type Tone } from './billboard';
import { rockMaterial } from './cliffs';
import { bySector, centre, instanced, type Sector } from './instancing';
import { rockGeometry, type Library } from './materials';

type Keep = <T extends { dispose(): void }>(x: T) => T;

interface Species {
  photos: PlantName[];
  /** Altura en metros con escala 1. */
  height: number;
  tint: string;
  light: number;
  wind: number;
  reach: number;
  /** Cuánto toma del color que ve el satélite en ese punto. */
  local?: number;
  /** Matas bajas: se iluminan como el suelo que las rodea. */
  low?: boolean;
}

const SPECIES: Partial<Record<PropKind, Species>> = {
  pino: { photos: ['pino', 'pino_alto'], height: 13, tint: '#f1f6e6', light: 0.07, wind: 0.12, reach: 1 },
  laurel: { photos: ['laurel'], height: 5.8, tint: '#f0f5e2', light: 0.055, wind: 0.08, reach: 1 },
  arbol: { photos: ['laurel_b'], height: 5.2, tint: '#f0f5e2', light: 0.075, wind: 0.1, reach: 1 },
  laurel_mata: { photos: ['laurel'], height: 2.3, tint: '#eef6de', light: 0.062, wind: 0.05, reach: 0.6 },
  palmera: { photos: ['palmera'], height: 8.2, tint: '#ffffff', light: 0.11, wind: 0.14, reach: 1 },
  brezo: { photos: ['brezo_a', 'brezo_b'], height: 2.6, tint: '#c4e2a8', light: 0.095, wind: 0.06, reach: 0.8 },
  retama: { photos: ['retama_a', 'arbusto_d'], height: 1.5, tint: '#fff6cf', light: 0.12, wind: 0.05, reach: 0.5, local: 0.3 },
  arbusto: { photos: ['arbusto_a', 'arbusto_b', 'arbusto_c'], height: 1.05, tint: '#ebf2cd', light: 0.115, wind: 0.04, reach: 0.45, local: 0.35 },
  hierba: { photos: ['hierba_a', 'hierba_b'], height: 0.62, tint: '#f4f3e2', light: 0.105, wind: 0.05, reach: 0.2, local: 0.45, low: true },
  cardon: { photos: ['cardon_a', 'cardon_b'], height: 1.75, tint: '#ffffff', light: 0.12, wind: 0, reach: 0.7 },
  tabaiba: { photos: ['tabaiba'], height: 1.15, tint: '#fdffee', light: 0.135, wind: 0.02, reach: 0.5 },
  tunera: { photos: ['tunera'], height: 1.7, tint: '#ffffff', light: 0.115, wind: 0, reach: 0.6 },
  platanera: { photos: ['platanera'], height: 3.7, tint: '#f6ffe4', light: 0.125, wind: 0.16, reach: 0.7 },
  drago: { photos: ['drago'], height: 6, tint: '#ffffff', light: 0.085, wind: 0.04, reach: 1 },
  aulaga: { photos: ['aulaga'], height: 0.62, tint: '#fffbe6', light: 0.16, wind: 0.03, reach: 0.4 },
  tajinaste: { photos: ['tajinaste'], height: 1.9, tint: '#ffffff', light: 0.12, wind: 0.03, reach: 0.6 },
  pitera: { photos: ['pitera'], height: 1.35, tint: '#ffffff', light: 0.13, wind: 0, reach: 0.5 },
  piton: { photos: ['pitera_flor'], height: 5.6, tint: '#ffffff', light: 0.14, wind: 0.05, reach: 0.8 },
  helecho: { photos: ['helecho'], height: 0.8, tint: '#f8ffe8', light: 0.085, wind: 0.05, reach: 0.35 },
  vid: { photos: ['vid'], height: 0.8, tint: '#ffffff', light: 0.12, wind: 0.04, reach: 0.5 },
};

/** Cambia lo que no crece en una isla por lo que sí: las posiciones, y por tanto los choques, son las mismas. */
export function native(props: Prop[], isla: string, humidAt: (s: number) => number): Prop[] {
  const swap = (p: Prop): PropKind => {
    const odd = p.variant % 2 === 1;
    if (p.kind === 'laurel') return humidAt(p.s) > 0.45 ? 'laurel' : 'arbol';
    if (isla === 'lanzarote' || isla === 'fuerteventura') {
      if (p.kind === 'cardon') return odd ? 'tunera' : 'aulaga';
      if (p.kind === 'brezo' || p.kind === 'retama' || p.kind === 'arbusto') return p.variant ? 'aulaga' : 'tabaiba';
    }
    if ((isla === 'la-palma' || isla === 'el-hierro') && p.kind === 'cardon') return odd ? 'tabaiba' : 'tunera';
    if (p.kind === 'arbusto' && odd && humidAt(p.s) < 0.2) return 'tabaiba';
    if (p.kind === 'brezo' && humidAt(p.s) < 0.2) return 'tabaiba';
    return p.kind;
  };
  return props.filter((p) => SPECIES[p.kind] || p.kind === 'roca').map((p) => ({ ...p, kind: swap(p) }));
}

const THIN = new Set<PropKind>(['hierba', 'helecho', 'aulaga', 'tabaiba', 'laurel_mata']);

export function plantsIn(props: Prop[]): PlantName[] {
  const kinds = new Set(props.map((p) => p.kind));
  return [...kinds].flatMap((k) => SPECIES[k]?.photos ?? []);
}

export function buildVegetation(props: Prop[], lib: Library, photos: Plants, tone: Tone, rock: THREE.Color, quality: Quality, keep: Keep): Sector[] {
  const low = quality.name === 'bajo';
  const high = quality.name === 'alto';
  // Peñascos escaneados, en dos niveles de detalle. En «bajo» solo dos clases: cada una es un dibujo más por zona.
  const rocks = (low ? (['pena_a', 'pena_c'] as const) : (['pena_a', 'pena_b', 'pena_c', 'pena_d'] as const)).map((name) => ({
    geometries: lib.rocks[name].map((r) => keep(rockGeometry(r))),
    material: keep(rockMaterial(lib.tex[name], low ? null : lib.tex[`${name}_n`], 0.115, tone, rock)),
  }));

  const sectors: Sector[] = [];
  const keepRand = rng(99);
  const groups = new Map<PropKind, Prop[]>();
  for (const p of props) {
    if (!SPECIES[p.kind] && p.kind !== 'roca') continue;
    // La calidad recorta la hierba y las matas bajas; árboles y cultivos se quedan.
    if (THIN.has(p.kind) && keepRand() > quality.density) continue;
    const list = groups.get(p.kind);
    if (list) list.push(p);
    else groups.set(p.kind, [p]);
  }

  const height = (p: Prop) => p.scale * (0.86 + (p.variant % 4) * 0.09);
  const opts = {
    scale: (p: Prop): [number, number, number] => [p.scale, height(p), p.scale],
    rot: (p: Prop): [number, number] => [p.rot, 0],
    tint: (p: Prop) => 0.82 + (p.variant % 4) * 0.09,
  };
  const models = new Map<string, PlantModel>();

  for (const [kind, list] of groups) {
    const def = SPECIES[kind];
    for (const items of bySector(list, kind === 'hierba' ? 40 : 110).values()) {
      const c = centre(items);
      const near = new THREE.Group();
      let far: THREE.Group | undefined;
      let detail: number | undefined;
      if (kind === 'roca') {
        rocks.forEach(({ geometries: [fine, coarse], material }, v) => {
          const subset = items.filter((p) => p.variant % rocks.length === v);
          if (!subset.length) return;
          const mesh = (geo: THREE.BufferGeometry) => instanced(subset, geo, material, { ...opts, cast: quality.shadows, receive: quality.shadows });
          near.add(mesh(low ? coarse : fine));
          if (low) return;
          far ??= new THREE.Group();
          far.add(mesh(coarse));
          detail = high ? 60 : 15;
        });
      } else if (def) {
        def.photos.forEach((name, i) => {
          // El giro reparte las especies sin depender de la escala ni de la variante.
          const subset = items.filter((p) => Math.floor(Math.abs(p.rot) * 97) % def.photos.length === i);
          if (!subset.length) return;
          const key = `${kind}:${name}`;
          let m = models.get(key);
          if (!m) models.set(key, (m = plantModel(photos[name]!, def, tone, quality.antialias, keep)));
          const { fit } = m;
          const mesh = instanced(subset, m.geometry, m.material, { ...opts, scale: (p) => [p.scale * fit, height(p) * fit, p.scale * fit], cast: quality.shadows && !def.low });
          mesh.customDepthMaterial = m.shadow;
          near.add(mesh);
        });
      }
      sectors.push({ near, far, detail, ...c, reach: def?.reach ?? 1 });
    }
  }
  return sectors;
}
