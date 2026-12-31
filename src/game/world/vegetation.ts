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
  pino: { photos: ['pino_a'], height: 11.5, tint: '#f3f7e0', light: 0.06, wind: 0.12, reach: 1 },
  laurel: { photos: ['laurel_a', 'laurel_b'], height: 5.2, tint: '#f0f5e2', light: 0.075, wind: 0.1, reach: 1 },
  palmera: { photos: ['palmera'], height: 8.2, tint: '#ffffff', light: 0.11, wind: 0.14, reach: 1 },
  brezo: { photos: ['brezo_a', 'brezo_b'], height: 2.6, tint: '#f4f0dc', light: 0.095, wind: 0.06, reach: 0.8 },
  retama: { photos: ['retama_a', 'arbusto_d'], height: 1.5, tint: '#fff6cf', light: 0.12, wind: 0.05, reach: 0.5, local: 0.3 },
  arbusto: { photos: ['arbusto_a', 'arbusto_b', 'arbusto_c'], height: 1.05, tint: '#f6efd8', light: 0.115, wind: 0.04, reach: 0.45, local: 0.35 },
  hierba: { photos: ['hierba_a', 'hierba_b'], height: 0.62, tint: '#f4f3e2', light: 0.105, wind: 0.05, reach: 0.2, local: 0.45, low: true },
  cardon: { photos: ['cardon_a', 'cardon_b'], height: 1.75, tint: '#ffffff', light: 0.12, wind: 0, reach: 0.7 },
};

export function plantsIn(props: Prop[]): PlantName[] {
  const kinds = new Set(props.map((p) => p.kind));
  return [...kinds].flatMap((k) => SPECIES[k]?.photos ?? []);
}

export function buildVegetation(props: Prop[], lib: Library, photos: Plants, tone: Tone, quality: Quality, keep: Keep): Sector[] {
  const low = quality.name === 'bajo';
  const high = quality.name === 'alto';
  // Peñascos escaneados, en dos niveles de detalle.
  const rocks = (['pena_a', 'pena_b'] as const).map((name) => ({
    geometries: lib.rocks[name].map((r) => keep(rockGeometry(r))),
    material: keep(rockMaterial(lib.tex[name], low ? null : lib.tex[`${name}_n`], 0.105, tone, false)),
  }));

  const sectors: Sector[] = [];
  const keepRand = rng(99);
  const groups = new Map<PropKind, Prop[]>();
  for (const p of props) {
    if (!SPECIES[p.kind] && p.kind !== 'roca') continue;
    // La calidad solo recorta la hierba: el resto son dos triángulos por planta.
    if (p.kind === 'hierba' && keepRand() > quality.density) continue;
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
  const models = new Map<PlantName, PlantModel>();

  for (const [kind, list] of groups) {
    const def = SPECIES[kind];
    for (const items of bySector(list, kind === 'hierba' ? 40 : 110).values()) {
      const c = centre(items);
      const near = new THREE.Group();
      let far: THREE.Group | undefined;
      let detail: number | undefined;
      if (kind === 'roca') {
        rocks.forEach(({ geometries: [fine, coarse], material }, v) => {
          const subset = items.filter((p) => p.variant % 2 === v);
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
          let m = models.get(name);
          if (!m) models.set(name, (m = plantModel(photos[name]!, def, tone, quality.antialias, keep)));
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
