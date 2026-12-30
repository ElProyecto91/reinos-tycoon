import * as THREE from 'three';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import { CHUNK, type TerrainGrid } from '../stages/terrain';
import { ribbon, type RibbonData } from '../stages/road';
import { SHOULDER } from '../stages/track';
import type { Condition } from '../physics/surfaces';
import type { Sector } from './instancing';
import { gravelTextures, groundDetail, rockDetail, roadTextures, texture } from './textures';

type Keep = <T extends { dispose(): void }>(x: T) => T;

/**
 * Suelo: color real del satélite + grano procedural de tierra y hierba, y roca
 * proyectada en tres ejes donde la pendiente es fuerte.
 */
export function groundMaterial(data: StageData, satellite: THREE.Texture, condition: Condition, anisotropy: number, keep: Keep): THREE.Material {
  const detail = keep(texture(groundDetail(), false, anisotropy));
  const rock = keep(texture(rockDetail(), false, anisotropy));
  const rect = data.track.files.meta.satelite;
  const mat = keep(new THREE.MeshStandardMaterial({ roughness: condition === 'mojado' ? 0.72 : 0.96, metalness: 0 }));
  mat.envMapIntensity = condition === 'mojado' ? 0.55 : 0.3;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      satMap: { value: satellite },
      detailMap: { value: detail },
      rockMap: { value: rock },
      satRect: { value: new THREE.Vector4(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0) },
      wetness: { value: condition === 'mojado' ? 0.62 : 1 },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.0)).xyz; vWN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D satMap, detailMap, rockMap; uniform vec4 satRect; uniform float wetness;
        varying vec3 vW; varying vec3 vWN;`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 suv = (vW.xz - satRect.xy) / satRect.zw;
        vec3 sat = texture2D(satMap, vec2(suv.x, 1.0 - suv.y)).rgb;
        float dist = length(vW - cameraPosition);
        float near = 1.0 - smoothstep(60.0, 260.0, dist);
        float d1 = texture2D(detailMap, vW.xz / 5.3).r;
        float d2 = texture2D(detailMap, vW.zx / 23.0 + 0.37).r;
        float d3 = texture2D(detailMap, vW.xz / 97.0 + 0.11).r;
        vec3 n = normalize(vWN);
        // El satélite (10 m/píxel) se realza y se rompe con variación a varias escalas.
        float lum = dot(sat, vec3(0.299, 0.587, 0.114));
        vec3 base = clamp(mix(vec3(lum), sat, 1.08), 0.0, 1.0) * 1.12;
        float grain = mix(1.0, d1 * 3.6, near * 0.75) * mix(1.0, d2 * 3.4, 0.45) * mix(1.0, d3 * 3.2, 0.3);
        vec3 ground = base * grain;
        float green = smoothstep(-0.01, 0.03, sat.g - sat.r);
        ground = mix(ground, ground * vec3(1.12, 1.0, 0.86), (1.0 - green) * smoothstep(0.2, 0.34, d2) * 0.6);
        vec3 bw = pow(abs(n), vec3(5.0)); bw /= (bw.x + bw.y + bw.z);
        float rk = texture2D(rockMap, vW.zy / 7.0).r * bw.x + texture2D(rockMap, vW.xz / 7.0).r * bw.y + texture2D(rockMap, vW.xy / 7.0).r * bw.z;
        float rk2 = texture2D(rockMap, vW.zy / 31.0 + 0.3).r * bw.x + texture2D(rockMap, vW.xz / 31.0).r * bw.y + texture2D(rockMap, vW.xy / 31.0 + 0.6).r * bw.z;
        vec3 stone = mix(vec3(0.21, 0.15, 0.11), base * 1.15, 0.4) * (rk * 2.6) * (0.5 + rk2 * 2.0);
        float steep = smoothstep(0.2, 0.42, 1.0 - n.y + (d2 - 0.22) * 0.5);
        diffuseColor.rgb = mix(ground, stone, steep) * wetness;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
          float bump = texture2D(detailMap, vW.xz / 3.1).r;
          vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition);
          float db1 = dFdx(bump), db2 = dFdy(bump);
          vec3 r1 = cross(dp2, normal), r2 = cross(normal, dp1);
          float det = dot(dp1, r1);
          vec3 grad = sign(det) * (db1 * r1 + db2 * r2);
          normal = normalize(abs(det) * normal - grad * 0.35 * (1.0 - smoothstep(20.0, 90.0, length(vViewPosition))));
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'ground';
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
  const add = (grid: TerrainGrid, x: number, z: number, r: number, reach: number) => {
    const mesh = new THREE.Mesh(keep(meshFrom(grid)), material);
    mesh.receiveShadow = quality.shadows;
    sectors.push({ near: mesh, x, z, r, reach });
  };
  for (const [cx, cz] of terrain.nearChunks()) {
    near.add(`${cx},${cz}`);
    add(terrain.chunk(cx, cz), (cx + 0.5) * CHUNK, (cz + 0.5) * CHUNK, 57, 2.2);
  }
  // Resto de la ventana a 20 m por celda, sin las celdas que ya cubre el nivel cercano.
  const TILE = 32;
  const size = TILE * g.cell;
  const covered = (x: number, z: number) => near.has(`${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`);
  // La rejilla lejana se alinea con los trozos de 80 m.
  const startX = Math.floor(g.x0 / CHUNK) * CHUNK;
  const startZ = Math.floor(g.z0 / CHUNK) * CHUNK;
  for (let z = startZ; z < g.z0 + (g.rows - 1) * g.cell; z += size) {
    for (let x = startX; x < g.x0 + (g.cols - 1) * g.cell; x += size) {
      const grid = terrain.grid(x, z, g.cell, TILE, TILE, 0, (i, j) => !covered(x + (i + 0.5) * g.cell, z + (j + 0.5) * g.cell), 0.4);
      if (grid) add(grid, x + size / 2, z + size / 2, size * 0.71, 6);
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

export function buildRoad(data: StageData, quality: Quality, condition: Condition, keep: Keep): Sector[] {
  const { track } = data;
  const wet = condition === 'mojado';
  const aniso = quality.name === 'bajo' ? 2 : 16;
  const tex = roadTextures(wet);
  const normal = keep(texture(tex.normal, false, aniso));
  const roughness = keep(texture(tex.roughness, false, aniso));
  const asphalt = (map: HTMLCanvasElement) =>
    keep(new THREE.MeshStandardMaterial({
      map: keep(texture(map, true, aniso)),
      normalMap: normal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: roughness,
      roughness: 1,
      metalness: 0,
      envMapIntensity: wet ? 1.3 : 0.35,
    }));
  const dashed = asphalt(tex.dashed);
  const solid = asphalt(tex.solid);
  const gravel = gravelTextures();
  const gravelMap = keep(texture(gravel.color, true, aniso));
  const gravelNormal = keep(texture(gravel.normal, false, aniso));
  gravelMap.repeat.set(1, 6);
  gravelNormal.repeat.set(1, 6);
  const shoulder = keep(new THREE.MeshStandardMaterial({
    map: gravelMap, normalMap: gravelNormal, roughness: wet ? 0.6 : 1, color: wet ? '#6f675c' : '#cbbfae',
    polygonOffset: true, polygonOffsetFactor: -1,
  }));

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
    part(ribbon(track, (h) => -(h + SHOULDER + 0.5), (h) => -h, -0.11, 0.022, s, s + STEP + 3), shoulder);
    part(ribbon(track, (h) => h, (h) => h + SHOULDER + 0.5, 0.022, -0.11, s, s + STEP + 3), shoulder);
    sectors.push({ near: group, x: mid.x, z: mid.z, r: STEP / 2 + 10, reach: 1.6 });
  }
  return sectors;
}
