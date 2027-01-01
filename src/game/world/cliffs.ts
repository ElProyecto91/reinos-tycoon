import * as THREE from 'three';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import { SHOULDER } from '../stages/track';
import { bySector, centre, instanced, type Placed, type Sector } from './instancing';
import type { Tone } from './billboard';
import { rockGeometry, type Library, type RockShape } from './materials';

type Keep = <T extends { dispose(): void }>(x: T) => T;

interface Cliff extends Placed {
  rot: number;
  scale: number;
  tall: number;
  tint: number;
}

/** Medidas de cada risco: largo, alto, hasta dónde sobresale su frente, textura, cuánto tiene que subir el talud y cuánto color toma del terreno. */
const MODELS = [
  { name: 'risco_a', length: 19, height: 6.6, front: 2.1, tex: 'risco_a', mean: 0.1, from: 3.4, local: 0.55 },
  { name: 'risco_b', length: 8, height: 4.4, front: 0.75, tex: 'risco_b', mean: 0.1, from: 0, local: 0.55 },
  // Lajas dentadas.
  { name: 'risco_c', length: 10, height: 8.8, front: 0.65, tex: 'risco_c', mean: 0.113, from: 4, local: 0.55 },
  // Colada de basalto en columnas.
  { name: 'risco_d', length: 9, height: 4.6, front: 1.2, tex: 'asfalto_gastado', mean: 0.226, from: 2.8, local: 0.2 },
] as const;
/** Metros de carretera con la misma clase de roca: una ladera no cambia de geología a cada paso. */
const SEAM = 85;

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

/** Paredes de roca real en los desmontes: solo decoran, el choque lo sigue poniendo el terreno. */
export function placeCliffs({ track, terrain, houses }: StageData, shapes: Record<string, RockShape[]>): Cliff[][] {
  const out: Cliff[][] = MODELS.map(() => []);
  const rand = rng(track.seed * 17 + 3);
  // En malpaís y costa seca mandan las columnas; en las medianías, los riscos partidos.
  const geology = (s: number, sgn: number, zone: string) => {
    const roll = rng(Math.floor(s / SEAM) * 31 + track.seed * 7 + sgn)();
    const columns = zone === 'volcan' || zone === 'seco' ? 0.35 : 0.16;
    return roll < columns ? 3 : roll < columns + 0.33 ? 2 : 0;
  };
  for (const sgn of [-1, 1]) {
    let next = 0;
    for (const p of track.samples) {
      if (p.s < next || (sgn > 0 ? p.right : p.left) !== 'pared') continue;
      const edge = p.width / 2 + SHOULDER;
      const ox = -Math.cos(p.h) * sgn;
      const oz = Math.sin(p.h) * sgn;
      const rise = (d: number) => terrain.height(p.x + ox * d, p.z + oz * d) - p.y;
      // Dónde empieza el talud y cuánto sube.
      let foot = 0;
      for (let d = edge; d < edge + 12 && !foot; d += 0.5) if (rise(d) > 1.1) foot = d;
      const top = foot && Math.max(rise(foot + 3), rise(foot + 5));
      if (!foot || top < 2.6) {
        next = p.s + 4;
        continue;
      }
      const seam = geology(p.s, sgn, p.zone);
      const v = top > MODELS[seam].from && rand() < (seam ? 0.9 : 0.7) ? seam : 1;
      const m = MODELS[v];
      const tall = Math.min(1.25, (top / m.height) * (0.8 + rand() * 0.35));
      const scale = Math.max(0.55, tall * (0.75 + rand() * 0.6));
      const rot = Math.atan2(-ox, -oz) + (rand() - 0.5) * 0.5;
      const y = p.y - 0.45 * tall;
      // Se saca del talud hasta que asome la mayor parte del frente, sin pisar nunca el arcén.
      const buried = (at: number) => {
        const { p: v3 } = shapes[m.name][1];
        const [c, s] = [Math.cos(rot) * scale, Math.sin(rot) * scale];
        let under = 0;
        let count = 0;
        for (let i = 0; i < v3.length; i += 57) {
          const h = terrain.height(p.x + ox * at + v3[i] * c + v3[i + 2] * s, p.z + oz * at - v3[i] * s + v3[i + 2] * c);
          count++;
          if (h > y + v3[i + 1] * tall) under++;
        }
        return under / count;
      };
      const nearest = edge + 0.5 + m.front * scale;
      let at = Math.max(foot - 0.3, edge + 0.5) + m.front * scale;
      while (at - 0.4 > nearest && buried(at) > 0.32) at -= 0.4;
      const x = p.x + ox * at;
      const z = p.z + oz * at;
      const other = track.nearest(x, z, 24);
      const clear = !other || other.dist > track.samples[other.index].width / 2 + SHOULDER + 0.4;
      if (clear && !houses.some((h) => Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d) / 2 + m.length * scale * 0.5)) {
        out[v].push({ x, z, y, s: p.s, rot, scale, tall, tint: 0.85 + rand() * 0.25 });
      }
      next = p.s + m.length * scale * (0.72 + rand() * 0.5);
    }
  }
  return out;
}

export function buildCliffs(data: StageData, lib: Library, tone: Tone, tint: THREE.Color, quality: Quality, keep: Keep): Sector[] {
  const low = quality.name === 'bajo';
  const sectors: Sector[] = [];
  placeCliffs(data, lib.rocks).forEach((list, v) => {
    if (!list.length) return;
    const { name, tex, mean, local } = MODELS[v];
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
