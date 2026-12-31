import * as THREE from 'three';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import { CHUNK, type TerrainGrid } from '../stages/terrain';
import { ribbon, type RibbonData } from '../stages/road';
import { SHOULDER } from '../stages/track';
import type { Condition } from '../physics/surfaces';
import type { Sector } from './instancing';
import type { Library } from './materials';
import { MOUNTAIN_GRAIN } from './sky';

type Keep = <T extends { dispose(): void }>(x: T) => T;

/**
 * Suelo: el satélite da el color real de cada ladera; los materiales escaneados,
 * el detalle cercano (tierra, pasto y roca proyectada en tres ejes en los taludes).
 */
export function groundMaterial(data: StageData, satellite: THREE.Texture, lib: Library, condition: Condition, detailed: boolean, keep: Keep): THREE.Material {
  const rect = data.track.files.meta.satelite;
  const wet = condition === 'mojado';
  // Lapilli y lava: manda el tono oscuro del satélite, no la tierra escaneada.
  const { zones } = data.track.files.meta;
  const ash = zones.split('v').length - 1 > zones.length * 0.3;
  const mat = keep(new THREE.MeshStandardMaterial({ roughness: wet ? 0.7 : 0.97, metalness: 0 }));
  mat.envMapIntensity = wet ? 0.8 : 0.75;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      satMap: { value: satellite },
      soilMap: { value: lib.tex.tierra },
      soilNormal: { value: lib.tex.tierra_n },
      grassMap: { value: lib.tex.hierba },
      rockMap: { value: lib.tex.roca },
      rockNormal: { value: lib.tex.roca_n },
      satRect: { value: new THREE.Vector4(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0) },
      wetness: { value: wet ? 0.58 : 1 },
      ash: { value: ash ? 1 : 0 },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.0)).xyz; vWN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D satMap, soilMap, soilNormal, grassMap, rockMap, rockNormal; uniform vec4 satRect; uniform float wetness, ash;
        varying vec3 vW; varying vec3 vWN;
        ${MOUNTAIN_GRAIN}
        float gLum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        vec3 tri(sampler2D m, vec3 p, vec3 dX, vec3 dY, float size, vec3 w){
          p /= size; dX /= size; dY /= size;
          vec3 c = vec3(0.0);
          if (w.x > 0.02) c += textureGrad(m, p.zy, dX.zy, dY.zy).rgb * w.x;
          if (w.y > 0.02) c += textureGrad(m, p.xz, dX.xz, dY.xz).rgb * w.y;
          if (w.z > 0.02) c += textureGrad(m, p.xy, dX.xy, dY.xy).rgb * w.z;
          return c;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 suv = (vW.xz - satRect.xy) / satRect.zw;
        vec3 sat = calmSat(texture2D(satMap, vec2(suv.x, 1.0 - suv.y)).rgb) * 0.82;
        float dist = length(vW - cameraPosition);
        float near = 1.0 - smoothstep(35.0, 190.0, dist);
        vec3 n = normalize(vWN);
        vec2 turned = mat2(0.8, -0.6, 0.6, 0.8) * vW.xz;
        // Dos escalas giradas entre sí: rompen la repetición a media distancia.
        vec3 soil = mix(texture2D(soilMap, turned / 19.0).rgb, texture2D(soilMap, vW.xz / 3.4).rgb, 0.35 + near * 0.4);
        vec3 grass = mix(texture2D(grassMap, turned / 23.0).rgb, texture2D(grassMap, vW.xz / 3.1).rgb, 0.35 + near * 0.4);
        float patches = texture2D(soilMap, vW.xz / 61.0).r;
        float green = smoothstep(-0.03, 0.035, sat.g - sat.r + (patches - 0.17) * 0.22);
        vec3 detail = mix(soil * 1.05, grass * 0.62, green);
        // El tono medio del material se sustituye por el que ve el satélite en ese punto.
        vec3 mean = mix(vec3(0.185, 0.14, 0.085), vec3(0.184, 0.157, 0.074), green);
        // A lo lejos el dibujo del material se repetiría en cuadrícula: se funde con su media.
        detail = mix(detail, mean, smoothstep(160.0, 900.0, dist) * 0.75);
        vec3 tinted = sat * (detail / mean) * mix(1.0, grain(soilMap, vW.xz), smoothstep(60.0, 420.0, dist));
        vec3 ground = mix(tinted, detail, near * 0.45 * (1.0 - ash));
        ground *= mix(vec3(1.0), vec3(0.62, 0.56, 0.53), ash * (1.0 - green * 0.6));

        vec3 bw = pow(abs(n), vec3(6.0)); bw /= (bw.x + bw.y + bw.z);
        vec3 dX = dFdx(vW), dY = dFdy(vW);
        float steep = smoothstep(0.16, 0.36, 1.0 - n.y + (patches - 0.16) * 0.55);
        vec3 stone = vec3(0.0);
        // Roca proyectada en tres ejes: son seis lecturas, así que solo donde hay talud.
        if (steep > 0.004) {
          stone = tri(rockMap, vW, dX, dY, 6.5, bw);
          stone *= 0.45 + 3.4 * gLum(tri(rockMap, vW + 11.0, dX, dY, 37.0, bw));
          // Basalto y toba: menos naranja y más oscuro que la muestra original.
          stone = mix(vec3(gLum(stone)), stone, 0.5) * vec3(0.92, 0.86, 0.82);
          stone = mix(stone, stone * sat / max(gLum(sat), 0.02), 0.25);
          stone *= 1.0 - 0.3 * ash;
        }
        diffuseColor.rgb = mix(ground, stone, steep) * wetness;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `${detailed ? '' : 'if (false)'} {
          float fade = 1.0 - smoothstep(30.0, 140.0, dist);
          vec3 sn = texture2D(soilNormal, vW.xz / 3.4).xyz * 2.0 - 1.0;
          vec3 rx = texture2D(rockNormal, vW.zy / 6.5).xyz * 2.0 - 1.0;
          vec3 rz = texture2D(rockNormal, vW.xy / 6.5).xyz * 2.0 - 1.0;
          vec3 flatN = vec3(sn.x, 0.0, sn.y) * 1.1;
          vec3 wallN = (vec3(0.0, rx.y, rx.x) * bw.x + vec3(rz.x, rz.y, 0.0) * bw.z) * 1.25;
          vec3 worldN = normalize(n + mix(flatN, wallN, steep) * fade);
          normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `suelo${detailed}`;
  return mat;
}

function meshFrom(grid: TerrainGrid): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(grid.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(grid.normals, 3));
  g.setIndex(new THREE.BufferAttribute(grid.indices, 1));
  return g;
}

export function buildGround(data: StageData, material: THREE.Material, quality: Quality, keep: Keep): Sector[] {
  const { terrain } = data;
  const g = data.track.files.meta.relieve;
  const sectors: Sector[] = [];
  const near = new Set<string>();
  // Los trozos finos llegan más lejos que el cambio de detalle de las losas, para no dejar huecos.
  const fine = Math.max(2.2 * quality.drawDistance, 1300);
  const TILE = 32;
  const size = TILE * g.cell;
  const mesh = (grid: TerrainGrid) => {
    const m = new THREE.Mesh(keep(meshFrom(grid)), material);
    m.receiveShadow = quality.shadows;
    return m;
  };
  for (const [cx, cz] of terrain.nearChunks()) {
    near.add(`${cx},${cz}`);
    sectors.push({ near: mesh(terrain.chunk(cx, cz)), x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK, r: 57, reach: fine / quality.drawDistance });
  }
  // Resto de la ventana a 20 m por celda, sin las celdas que ya cubre el nivel cercano.
  const covered = (x: number, z: number) => near.has(`${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`);
  // Fuera de los datos la cota se repetiría en forma de repisas; y el mar lo pone el fondo.
  const land = (x: number, z: number) => {
    const h = g.cell / 2;
    if (x - h < g.x0 + g.cell || z - h < g.z0 + g.cell || x + h > g.x0 + (g.cols - 2) * g.cell || z + h > g.z0 + (g.rows - 2) * g.cell) return false;
    return [[-h, -h], [h, -h], [-h, h], [h, h]].some(([a, b]) => terrain.dem.height(x + a, z + b) > 0.6);
  };
  // La rejilla lejana se alinea con los trozos de 80 m.
  const startX = Math.floor(g.x0 / CHUNK) * CHUNK;
  const startZ = Math.floor(g.z0 / CHUNK) * CHUNK;
  for (let z = startZ; z < g.z0 + (g.rows - 1) * g.cell; z += size) {
    for (let x = startX; x < g.x0 + (g.cols - 1) * g.cell; x += size) {
      const grid = terrain.grid(x, z, g.cell, TILE, TILE, 0, (i, j) => {
        const [cx, cz] = [x + (i + 0.5) * g.cell, z + (j + 0.5) * g.cell];
        return !covered(cx, cz) && land(cx, cz);
      }, 0.4);
      // De lejos, la misma losa con celdas de 80 m y sin agujeros: el valle entero se ve siempre.
      const step = g.cell * 4;
      const coarse = terrain.grid(x, z, step, TILE / 4, TILE / 4, 0, (i, j) => land(x + (i + 0.5) * step, z + (j + 0.5) * step), 5);
      if (!grid && !coarse) continue;
      sectors.push({
        near: grid ? mesh(grid) : new THREE.Group(), far: coarse ? mesh(coarse) : undefined,
        x: x + size / 2, z: z + size / 2, r: size * 0.71, reach: 60, detail: fine - size * 1.42,
      });
    }
  }
  return sectors;
}

function ribbonGeometry(data: RibbonData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(data.indices, 1));
  g.computeVertexNormals();
  return g;
}

/** Asfalto de montaña: árido real, desgaste a gran escala, rodadas, marcas viales y borde comido por la grava. */
function roadMaterial(lib: Library, wet: boolean, solidLine: boolean, keep: Keep) {
  const mat = keep(new THREE.MeshStandardMaterial({ map: lib.tex.asfalto, normalMap: lib.tex.asfalto_n, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.86, metalness: 0 }));
  mat.envMapIntensity = wet ? 1.25 : 0.8;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wornMap = { value: lib.tex.asfalto_gastado };
    shader.uniforms.gravelMap = { value: lib.tex.grava };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoad;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRoad = uv; vMapUv = uv * vec2(2.4, 4.8); vNormalMapUv = vMapUv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D wornMap, gravelMap; varying vec2 vRoad;
        float band(float x, float at, float half_){ float w = fwidth(x) + 0.0004; return 1.0 - smoothstep(half_ - w, half_ + w, abs(x - at)); }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 grain = texture2D(map, vMapUv).rgb;
        float worn = texture2D(wornMap, vRoad * vec2(0.9, 1.7)).g;
        float worn2 = texture2D(wornMap, vRoad.yx * vec2(0.23, 0.5) + 0.31).g;
        float macro = worn * 0.6 + worn2 * 0.6;
        float rut = max(0.0, 1.0 - abs(vRoad.x - 0.27) * 8.0) + max(0.0, 1.0 - abs(vRoad.x - 0.73) * 8.0);
        vec3 tar = mix(grain * 2.1, vec3(gLumR(grain)) * vec3(2.75, 2.65, 2.5), 0.55) * (0.36 + macro * 2.0);
        tar *= 1.0 - rut * 0.13;
        float side = min(vRoad.x, 1.0 - vRoad.x);
        float eaten = smoothstep(0.035, 0.0, side + (worn - 0.23) * 0.22 + (grain.r - 0.05) * 0.5);
        tar = mix(tar, texture2D(gravelMap, vRoad * vec2(2.4, 4.8)).rgb * 1.35, eaten);
        float dash = ${solidLine ? '1.0' : 'step(fract(vRoad.y * 1.0), 0.42)'};
        float lines = max(band(vRoad.x, 0.052, 0.0085), band(vRoad.x, 0.948, 0.0085));
        lines = max(lines, band(vRoad.x, 0.5, 0.0075) * dash);
        lines *= smoothstep(0.12, 0.2, worn + grain.r * 1.4 - rut * 0.02);
        tar = mix(tar, vec3(0.62, 0.61, 0.57) * (0.72 + grain.r * 4.0), lines * 0.88);
        diffuseColor.rgb = tar * ${wet ? '0.5' : '1.0'};`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        wet
          ? 'float roughnessFactor = mix(0.62, 0.05, smoothstep(0.2, 0.3, macro * 0.9 + rut * 0.07 - 0.02));'
          : 'float roughnessFactor = 0.9 - rut * 0.12 - lines * 0.2;',
      )
      .replace('void main() {', 'float gLumR(vec3 c){ return dot(c, vec3(0.3, 0.59, 0.11)); }\nvoid main() {');
    if (wet) shader.fragmentShader = shader.fragmentShader.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * smoothstep(0.05, 0.5, roughnessFactor);');
  };
  mat.customProgramCacheKey = () => `firme${wet}${solidLine}`;
  return mat;
}

export function buildRoad(data: StageData, lib: Library, quality: Quality, condition: Condition, keep: Keep): Sector[] {
  const { track } = data;
  const wet = condition === 'mojado';
  const dashed = roadMaterial(lib, wet, false, keep);
  const solid = roadMaterial(lib, wet, true, keep);
  const shoulder = keep(new THREE.MeshStandardMaterial({
    map: lib.tex.grava, normalMap: lib.tex.grava_n, normalScale: new THREE.Vector2(1.3, 1.3), roughness: wet ? 0.6 : 0.96,
    color: wet ? '#8a8378' : '#e8ddcc', polygonOffset: true, polygonOffsetFactor: -1,
  }));
  if (!wet) shoulder.color.multiplyScalar(1.5);

  const sectors: Sector[] = [];
  const STEP = 120;
  for (let s = 0; s < track.length; s += STEP) {
    const mid = track.at(s + STEP / 2);
    // Línea continua donde hay curvas cerradas, discontinua en lo demás.
    const curvy = track.corners.some((c) => c.radius < 55 && c.s1 > s && c.s0 < s + STEP);
    const group = new THREE.Group();
    const part = (geo: RibbonData, mat: THREE.Material) => {
      const m = new THREE.Mesh(keep(ribbonGeometry(geo)), mat);
      m.receiveShadow = quality.shadows;
      group.add(m);
    };
    part(ribbon(track, (h) => -h, (h) => h, 0.025, 0.025, s, s + STEP + 3), curvy ? solid : dashed);
    part(ribbon(track, (h) => -(h + SHOULDER + 0.6), (h) => -h, -0.13, 0.022, s, s + STEP + 3, 1.6), shoulder);
    part(ribbon(track, (h) => h, (h) => h + SHOULDER + 0.6, 0.022, -0.13, s, s + STEP + 3, 1.6), shoulder);
    sectors.push({ near: group, x: mid.x, z: mid.z, r: STEP / 2 + 10, reach: 1.6 });
  }
  return sectors;
}
