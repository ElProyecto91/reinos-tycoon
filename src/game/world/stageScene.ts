import * as THREE from 'three';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import type { Condition } from '../physics/surfaces';
import { fetchBuffer, stageUrl } from '../stages/files';
import type { StageMeta } from '../stages/types';
import { buildCliffs } from './cliffs';
import { buildAds } from './ads';
import { buildCrowd, loadPeople, type PersonModel } from './crowd';
import { buildGround, buildRoad, groundMaterial } from './ground';
import type { Sector } from './instancing';
import { loadLibrary, type Library } from './materials';
import { atmosphere, buildBackdrop, type Atmosphere, type Backdrop } from './sky';
import type { Hour } from './hours';
import { buildStructures } from './structures';
import { windTime, type Plants } from './billboard';
import { buildVegetation } from './vegetation';

export interface StageAssets {
  satellite: THREE.Texture;
  islandTexture: THREE.Texture;
  isla: Int16Array;
  lejos: Int16Array | null;
  lib: Library;
  /** Se rellenan al saber qué crece en el tramo. */
  plants: Plants;
  people: PersonModel[];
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
  const [satellite, islandTexture, isla, lejos, lib, people] = await Promise.all([
    image(stageUrl(id, 'satelite.jpg')),
    image(stageUrl('islas', `${fondo.isla}.jpg`)),
    fetchBuffer(stageUrl('islas', `${fondo.isla}.bin`)),
    fondo.lejos ? fetchBuffer(stageUrl('islas', `${fondo.lejos}.bin`)) : null,
    loadLibrary(atmosphere(condition, hour).sky.image, quality.name === 'bajo' ? 4 : 8),
    loadPeople(quality),
  ]);
  return { satellite, islandTexture, isla: new Int16Array(isla), lejos: lejos && new Int16Array(lejos), lib, plants: {}, people };
}

export interface StageScene {
  group: THREE.Group;
  backdrop: Backdrop;
  atmosphere: Atmosphere;
  /** `reach`: fracción del alcance normal del decorado. */
  update(camera: THREE.Vector3, time: number, reach?: number): void;
  dispose(): void;
}

export function buildStageScene(data: StageData, assets: StageAssets, quality: Quality, condition: Condition, hour: Hour): StageScene {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [assets.satellite, ...Object.values(assets.lib.tex), ...Object.values(assets.plants).flatMap((p) => [p.colour, p.extra]), ...assets.people.flatMap((p) => [p.near, p.far, p.colour, p.poses])];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const atm = atmosphere(condition, hour);

  const ground = groundMaterial(data, assets.satellite, assets.lib, condition, quality.name !== 'bajo', keep);
  const { satelite: r } = data.track.files.meta;
  const tone = { map: assets.satellite, rect: new THREE.Vector4(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0) };
  const structures = buildStructures(data, assets.lib, quality, atm.night, keep);
  const sectors: Sector[] = [
    ...buildGround(data, ground, quality, keep),
    ...buildRoad(data, assets.lib, quality, condition, keep),
    ...[...structures.sectors, ...buildAds(data.props, quality, keep), ...buildCrowd(data.props, assets.people, quality, keep), ...buildCliffs(data, assets.lib, tone, quality, keep), ...buildVegetation(data.props, assets.lib, assets.plants, tone, quality, keep)].map((s) => ({ ...s, scenery: true })),
  ];
  for (const s of sectors) {
    group.add(s.near);
    if (s.far) group.add(s.far);
  }
  group.add(structures.fixed);
  // Nada del mundo estático se mueve: se ahorra recalcular matrices en cada fotograma.
  group.updateMatrixWorld(true);
  group.matrixWorldAutoUpdate = false;

  const backdrop = buildBackdrop(data.track.files, { isla: assets.isla, lejos: assets.lejos, islaTexture: assets.islandTexture, soil: assets.lib.tex.tierra, sky: assets.lib.tex[atm.sky.image] }, atm, condition);
  const detail = quality.name === 'bajo' ? 75 : quality.name === 'medio' ? 120 : 170;

  return {
    group,
    backdrop,
    atmosphere: atm,
    update(camera, time, reach = 1) {
      windTime.value = time;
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
