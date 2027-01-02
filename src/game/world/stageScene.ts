import * as THREE from 'three';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import type { Condition } from '../physics/surfaces';
import { fetchBuffer, stageUrl } from '../stages/files';
import { SAMPLE_SPACING } from '../stages/track';
import type { StageMeta } from '../stages/types';
import { drawCliffs } from './cliffs';
import { buildAds, loadSponsor } from './ads';
import { buildCrowd, loadPeople, performers, type Cast } from './crowd';
import { buildGround, buildRoad, groundMaterial } from './ground';
import type { Sector } from './instancing';
import { loadLibrary, type Library } from './materials';
import { atmosphere, buildBackdrop, type Atmosphere, type Backdrop } from './sky';
import type { Hour } from './hours';
import { buildStructures } from './structures';
import { windTime, type Plants } from './billboard';
import { buildVegetation, native } from './vegetation';
import { Furniture } from './furniture';
import { buildFlora, type Flora } from '../stages/flora';
import { Climate, islandLook, type IslandLook } from './island';
import { insideCliff } from '../stages/rocks';
import type { Prop } from '../stages/scenery';

export interface StageAssets {
  satellite: THREE.Texture;
  islandTexture: THREE.Texture;
  isla: Int16Array;
  lejos: Int16Array | null;
  lib: Library;
  /** Se rellenan al saber qué crece en el tramo. */
  plants: Plants;
  people: Cast;
  sponsor: HTMLImageElement;
}

/** Imágenes y relieve lejano: solo hacen falta para dibujar. */
export async function loadStageAssets(id: string, fondo: StageMeta['fondo'], condition: Condition, hour: Hour, quality: Quality): Promise<StageAssets> {
  const loader = new THREE.TextureLoader();
  const image = async (url: string) => {
    const t = await loader.loadAsync(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const [satellite, islandTexture, isla, lejos, lib, people, sponsor] = await Promise.all([
    image(stageUrl(id, 'satelite.jpg')),
    image(stageUrl('islas', `${fondo.isla}.jpg`)),
    fetchBuffer(stageUrl('islas', `${fondo.isla}.bin`)),
    fondo.lejos ? fetchBuffer(stageUrl('islas', `${fondo.lejos}.bin`)) : null,
    loadLibrary(atmosphere(condition, hour, fondo.isla).sky.image, quality.name === 'bajo' ? 4 : 8),
    loadPeople(quality),
    loadSponsor(),
  ]);
  return { satellite, islandTexture, isla: new Int16Array(isla), lejos: lejos && new Int16Array(lejos), lib, plants: {}, people, sponsor };
}

/** Lo propio de la isla para un tramo ya generado. */
export interface Scenery {
  look: IslandLook;
  climate: Climate;
  flora: Flora;
  /** Todo lo que se dibuja como planta o peñasco. */
  plants: Prop[];
}

export function dressStage(data: StageData): Scenery {
  const { isla } = data.track.files.meta.fondo;
  const climate = new Climate(data.track);
  const flora = buildFlora(data, climate.humid);
  const last = climate.humid.length - 1;
  const plants = [...native(data.props, isla, (s) => climate.humid[Math.min(last, Math.round(s / SAMPLE_SPACING))]), ...flora.plants];
  return { look: islandLook(isla), climate, flora, plants };
}

export interface StageScene {
  group: THREE.Group;
  backdrop: Backdrop;
  atmosphere: Atmosphere;
  /** Señales y pancartas que se pueden derribar. */
  furniture: Furniture;
  /** `reach`: fracción del alcance normal del decorado. */
  update(view: THREE.Camera, time: number, reach?: number): void;
  dispose(): void;
}

export function buildStageScene(data: StageData, scenery: Scenery, assets: StageAssets, quality: Quality, condition: Condition, hour: Hour): StageScene {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [assets.satellite, ...Object.values(assets.lib.tex), ...Object.values(assets.plants).flatMap((p) => [p.colour, p.extra]), assets.people];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const { look, climate, flora } = scenery;
  const atm = atmosphere(condition, hour, data.track.files.meta.fondo.isla);
  const biome = keep(climate.map(data.track));
  const rock = new THREE.Color(look.rock);

  const ground = groundMaterial(data, assets.satellite, biome, look, assets.lib, condition, quality.name !== 'bajo', keep);
  const { satelite: r } = data.track.files.meta;
  const tone = { map: assets.satellite, rect: new THREE.Vector4(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0) };
  const land = buildGround(data, ground, quality, keep);
  group.add(land.slabs);
  const furniture = new Furniture(data.terrain);
  const sectors: Sector[] = [
    ...land.sectors,
    ...buildRoad(data, assets.lib, look, climate, quality, condition, keep),
    ...[...buildStructures(data, assets.lib, look, flora, quality, atm.night, furniture, keep), ...buildAds(data.props, assets.sponsor, quality, furniture, keep), ...drawCliffs(data, assets.lib, tone, rock, quality, keep), ...buildVegetation(scenery.plants, assets.lib, assets.plants, tone, rock, quality, keep)].map((s) => ({ ...s, scenery: true })),
  ];
  for (const s of sectors) {
    group.add(s.near);
    if (s.far instanceof THREE.Object3D) group.add(s.far);
  }
  // Con los pies en el suelo que se dibuja, que en los taludes no coincide con el terreno exacto.
  const audience = performers(data.props, assets.people.people.length).filter((p) => !insideCliff(data.cliffs, p.x, p.z)).map((p) => ({ ...p, y: data.terrain.surface(p.x, p.z) - 0.02 }));
  const crowd = keep(buildCrowd(audience, assets.people, quality));
  group.add(crowd.group);
  // Nada del mundo estático se mueve: se ahorra recalcular matrices en cada fotograma.
  group.updateMatrixWorld(true);
  group.matrixWorldAutoUpdate = false;

  const backdrop = buildBackdrop(data.track.files, { isla: assets.isla, lejos: assets.lejos, islaTexture: assets.islandTexture, soil: assets.lib.tex.tierra, sky: assets.lib.tex[atm.sky.image] }, atm, condition);
  const detail = quality.name === 'bajo' ? 75 : quality.name === 'medio' ? 120 : 170;

  return {
    group,
    backdrop,
    atmosphere: atm,
    furniture,
    update(view, time, reach = 1) {
      windTime.value = time;
      crowd.update(view, reach);
      const camera = view.position;
      const d = quality.drawDistance;
      for (const s of sectors) {
        const dist = Math.hypot(s.x - camera.x, s.z - camera.z) - s.r;
        // Margen del 4 % para el que ya se ve: en el límite no aparece y desaparece.
        const shown = s.near.visible || !!s.far?.visible;
        const visible = dist < d * s.reach * (s.scenery ? reach : 1) * (shown ? 1.04 : 1);
        const close = dist < (s.detail ?? detail * reach) * (s.far && s.near.visible ? 1.06 : 1);
        s.near.visible = visible && (!s.far || close);
        if (s.far) s.far.visible = visible && !close;
      }
    },
    dispose() {
      disposables.forEach((x) => x.dispose());
      backdrop.dispose();
    },
  };
}
