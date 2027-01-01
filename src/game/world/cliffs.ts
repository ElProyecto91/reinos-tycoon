import * as THREE from 'three';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import { CLIFFS } from '../stages/rocks';
import { bySector, centre, instanced, type Sector } from './instancing';
import type { Tone } from './billboard';
import { rockGeometry, type Library } from './materials';

type Keep = <T extends { dispose(): void }>(x: T) => T;

/** Textura de cada risco, su claridad media y cuánto color toma del terreno, en el orden de CLIFFS. */
const LOOKS = [
  { tex: 'risco_a', mean: 0.1, local: 0.55 },
  { tex: 'risco_b', mean: 0.1, local: 0.55 },
  { tex: 'risco_c', mean: 0.113, local: 0.55 },
  { tex: 'asfalto_gastado', mean: 0.226, local: 0.2 },
] as const;

/** Roca escaneada que toma el tono del terreno donde está, según el satélite. */
export function rockMaterial(map: THREE.Texture, normalMap: THREE.Texture | null, mean: number, tone: Tone, tint: THREE.Color, local = 0.55): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { satMap: { value: tone.map }, satRect: { value: tone.rect }, mean: { value: mean }, local: { value: local }, dark: { value: tint } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D satMap; uniform vec4 satRect; varying vec3 vSat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 suv = (instanceMatrix[3].xz - satRect.xy) / satRect.zw;
        vSat = textureLod(satMap, vec2(suv.x, 1.0 - suv.y), 2.0).rgb;
        vSat = mix(vec3(dot(vSat, vec3(0.2126, 0.7152, 0.0722))), vSat, 0.7);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float mean; uniform float local; uniform vec3 dark; varying vec3 vSat;')
      .replace('#include <map_fragment>', `vec3 stone = texture2D(map, vMapUv).rgb / mean;
        diffuseColor.rgb *= stone * mix(vec3(0.17, 0.155, 0.14), vSat * 0.85 + 0.02, local) * dark;`);
  };
  mat.customProgramCacheKey = () => 'roca';
  return mat;
}

/** Paredes de roca real en los desmontes, donde las pone el tramo (stages/rocks.ts). */
export function drawCliffs(data: StageData, lib: Library, tone: Tone, tint: THREE.Color, quality: Quality, keep: Keep): Sector[] {
  const low = quality.name === 'bajo';
  const sectors: Sector[] = [];
  LOOKS.forEach(({ tex, mean, local }, v) => {
    const list = data.cliffs.filter((c) => c.v === v);
    if (!list.length) return;
    const { name } = CLIFFS[v];
    const relief = lib.tex[`${name === 'risco_d' ? 'roca' : name}_n`];
    const [fine, coarse] = lib.rocks[name].map((r) => keep(rockGeometry(r)));
    const mat = keep(rockMaterial(lib.tex[tex], relief, mean, tone, tint, local));
    for (const items of bySector(list, 90).values()) {
      const make = (geo: THREE.BufferGeometry) => instanced(items, geo, mat, {
        scale: (c) => [c.scale, c.tall, c.scale], rot: (c) => [c.rot, 0], tint: (c) => c.tint, cast: quality.shadows, receive: quality.shadows,
      });
      const c = centre(items);
      sectors.push({ near: make(low ? coarse : fine), far: low ? undefined : make(coarse), detail: quality.name === 'alto' ? 90 : 35, ...c, r: c.r + 10, reach: 1 });
    }
  });
  return sectors;
}
