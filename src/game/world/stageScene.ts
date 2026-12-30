import * as THREE from 'three';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import type { Condition } from '../physics/surfaces';
import { fetchBuffer, stageUrl } from '../stages/files';
import { buildGround, buildRoad, groundMaterial } from './ground';
import type { Sector } from './instancing';
import { atmosphere, buildBackdrop, type Atmosphere, type Backdrop } from './sky';
import { buildStructures } from './structures';
import { buildVegetation, detailDistance, windTime } from './vegetation';

export interface StageAssets {
  satellite: THREE.Texture;
  islandTexture: THREE.Texture;
  isla: Int16Array;
  tenerife: Int16Array;
}

/** Imágenes y relieve lejano: solo hacen falta para dibujar. */
export async function loadStageAssets(id: string): Promise<StageAssets> {
  const loader = new THREE.TextureLoader();
  const image = async (file: string) => {
    const t = await loader.loadAsync(stageUrl(id, file));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const [satellite, islandTexture, isla, tenerife] = await Promise.all([
    image('satelite.jpg'),
    image('isla.jpg'),
    fetchBuffer(stageUrl(id, 'isla.bin')),
    fetchBuffer(stageUrl(id, 'tenerife.bin')),
  ]);
  return { satellite, islandTexture, isla: new Int16Array(isla), tenerife: new Int16Array(tenerife) };
}

export interface StageScene {
  group: THREE.Group;
  backdrop: Backdrop;
  atmosphere: Atmosphere;
  update(camera: THREE.Vector3, time: number): void;
  dispose(): void;
}

export function buildStageScene(data: StageData, assets: StageAssets, quality: Quality, condition: Condition): StageScene {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [assets.satellite];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const atm = atmosphere(condition);

  const ground = groundMaterial(data, assets.satellite, condition, quality.name === 'bajo' ? 2 : 8, keep);
  const structures = buildStructures(data, quality, keep);
  const sectors: Sector[] = [
    ...buildGround(data, ground, quality, keep),
    ...buildRoad(data, quality, condition, keep),
    ...structures.sectors,
    ...buildVegetation(data.props, quality, keep),
  ];
  for (const s of sectors) {
    group.add(s.near);
    if (s.far) group.add(s.far);
  }
  group.add(structures.fixed);
  // Nada del mundo estático se mueve: se ahorra recalcular matrices en cada fotograma.
  group.updateMatrixWorld(true);
  group.matrixWorldAutoUpdate = false;

  const backdrop = buildBackdrop(data.track.files, { isla: assets.isla, tenerife: assets.tenerife, islaTexture: assets.islandTexture }, atm, condition);
  const detail = detailDistance(quality);

  return {
    group,
    backdrop,
    atmosphere: atm,
    update(camera, time) {
      windTime.value = time;
      const d = quality.drawDistance;
      for (const s of sectors) {
        const dist = Math.hypot(s.x - camera.x, s.z - camera.z) - s.r;
        const visible = dist < d * s.reach;
        s.near.visible = visible && (!s.far || dist < detail);
        if (s.far) s.far.visible = visible && dist >= detail;
      }
    },
    dispose() {
      disposables.forEach((x) => x.dispose());
      backdrop.dispose();
    },
  };
}
