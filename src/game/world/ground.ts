import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import { CHUNK, type TerrainGrid } from '../stages/terrain';
import { ribbon, type RibbonData } from '../stages/road';
import { SHOULDER } from '../stages/track';
import type { Condition } from '../physics/surfaces';
import type { Sector } from './instancing';
import type { Library } from './materials';
import { resurfaced, rubber, type Climate, type IslandLook } from './island';
import { MOUNTAIN_GRAIN } from './sky';

type Keep = <T extends { dispose(): void }>(x: T) => T;

/**
 * Suelo: el satélite da el color real de cada ladera; los materiales escaneados,
 * el detalle cercano (tierra, pasto y roca proyectada en tres ejes en los taludes).
 */
export function groundMaterial(data: StageData, satellite: THREE.Texture, biome: THREE.Texture, look: IslandLook, lib: Library, condition: Condition, detailed: boolean, keep: Keep): THREE.Material {
  const rect = data.track.files.meta.satelite;
  const wet = condition === 'mojado';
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
      biomeMap: { value: biome },
      soilTint: { value: new THREE.Color(look.soil) },
      rockTint: { value: new THREE.Color(look.rock) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.0)).xyz; vWN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D satMap, soilMap, soilNormal, grassMap, rockMap, rockNormal; uniform vec4 satRect; uniform float wetness; uniform sampler2D biomeMap; uniform vec3 soilTint, rockTint;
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
        // Humedad y lava de la zona: verdea el monte o lo cubre de picón.
        vec4 biome = texture2D(biomeMap, suv);
        float humid = biome.r, ash = biome.g;
        vec3 sat = calmSat(texture2D(satMap, vec2(suv.x, 1.0 - suv.y)).rgb) * 0.82;
        float dist = length(vW - cameraPosition);
        float near = 1.0 - smoothstep(35.0, 190.0, dist);
        vec3 n = normalize(vWN);
        vec2 turned = mat2(0.8, -0.6, 0.6, 0.8) * vW.xz;
        // Dos escalas giradas entre sí: rompen la repetición a media distancia.
        vec3 soil = mix(texture2D(soilMap, turned / 19.0).rgb, texture2D(soilMap, vW.xz / 3.4).rgb, 0.35 + near * 0.4);
        vec3 grass = mix(texture2D(grassMap, turned / 23.0).rgb, texture2D(grassMap, vW.xz / 3.1).rgb, 0.35 + near * 0.4);
        float patches = texture2D(soilMap, vW.xz / 61.0).r;
        float green = smoothstep(-0.03, 0.035, sat.g - sat.r + (patches - 0.17) * 0.22 + humid * 0.1 - ash * (1.0 - humid) * 0.012);
        // Prado de medianías: el satélite pasa en verano y lo ve pajizo.
        vec3 lush = mix(vec3(1.0), vec3(0.6, 1.12, 0.4), humid * green * 0.9);
        vec3 detail = mix(soil * 1.05, grass * 0.62, green);
        // El tono medio del material se sustituye por el que ve el satélite en ese punto.
        vec3 mean = mix(vec3(0.185, 0.14, 0.085), vec3(0.184, 0.157, 0.074), green);
        // A lo lejos el dibujo del material se repetiría en cuadrícula: se funde con su media.
        detail = mix(detail, mean, smoothstep(160.0, 900.0, dist) * 0.75);
        vec3 tinted = sat * lush * mix(soilTint, vec3(1.0), green * 0.8) * (detail / mean) * mix(1.0, grain(soilMap, vW.xz), smoothstep(60.0, 420.0, dist));
        vec3 ground = mix(tinted, detail * lush * mix(soilTint, vec3(1.0), green * 0.6), near * 0.45 * (1.0 - ash));
        // Picón: arena volcánica negra en manchas, con el óxido de la tierra asomando entre ellas.
        float cinder = ash * (1.0 - green * 0.55) * smoothstep(0.09, 0.2, patches + ash * 0.09);
        ground = mix(ground, vec3(0.022, 0.0188, 0.0172) * (0.45 + 0.85 * gLum(detail) / 0.15), cinder * 0.88);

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
          stone *= rockTint * (1.0 - 0.25 * ash);
          // Verdín en los taludes sombríos.
          stone = mix(stone, grass * lush * 0.5, humid * smoothstep(0.12, 0.22, patches) * 0.55);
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

/**
 * Muchas piezas en una sola orden de dibujo. Cada una se enciende y se apaga por separado: apagada, sus índices
 * apuntan todos al mismo vértice y no pinta nada. Solo se reenvía a la tarjeta lo que cambia.
 */
export function oneDraw(pieces: THREE.BufferGeometry[], material: THREE.Material): { mesh: THREE.Mesh; parts: { visible: boolean }[] } {
  const merged = mergeGeometries(pieces)!;
  const index = merged.index!;
  const all = index.array.slice();
  let start = 0;
  const parts = pieces.map((piece) => {
    const [from, count] = [start, piece.index!.count];
    start += count;
    piece.dispose();
    let on = true;
    return {
      get visible() { return on; },
      set visible(next: boolean) {
        if (next === on) return;
        on = next;
        if (on) index.array.set(all.subarray(from, from + count), from);
        else index.array.fill(0, from, from + count);
        index.addUpdateRange(from, count);
        index.needsUpdate = true;
      },
    };
  });
  return { mesh: new THREE.Mesh(merged, material), parts };
}

export function buildGround(data: StageData, material: THREE.Material, quality: Quality, keep: Keep): { sectors: Sector[]; slabs: THREE.Object3D } {
  const { terrain } = data;
  const g = data.track.files.meta.relieve;
  const sectors: Sector[] = [];
  const near = new Set<string>();
  // Los trozos finos llegan más lejos que el cambio de detalle de las losas, para no dejar huecos.
  const fine = Math.max(2.2 * quality.drawDistance, 1300);
  const TILE = 32;
  const size = TILE * g.cell;
  const mesh = (geometry: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(keep(geometry), material);
    m.receiveShadow = quality.shadows;
    return m;
  };
  // De cuatro en cuatro: la cuarta parte de órdenes de dibujo con los mismos triángulos.
  const blocks = new Map<string, { x: number; z: number; pieces: THREE.BufferGeometry[] }>();
  for (const [cx, cz] of terrain.nearChunks()) {
    near.add(`${cx},${cz}`);
    const [bx, bz] = [Math.floor(cx / 2), Math.floor(cz / 2)];
    const key = `${bx},${bz}`;
    if (!blocks.has(key)) blocks.set(key, { x: (bx + 0.5) * 2 * CHUNK, z: (bz + 0.5) * 2 * CHUNK, pieces: [] });
    blocks.get(key)!.pieces.push(meshFrom(terrain.chunk(cx, cz)));
  }
  for (const { x, z, pieces } of blocks.values()) {
    sectors.push({ near: mesh(mergeGeometries(pieces)!), x, z, r: CHUNK * 1.42, reach: fine / quality.drawDistance });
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
  const slabs: { sector: Sector; geometry: THREE.BufferGeometry }[] = [];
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
      const sector: Sector = {
        near: grid ? mesh(meshFrom(grid)) : new THREE.Group(),
        x: x + size / 2, z: z + size / 2, r: size * 0.71, reach: 60, detail: fine - size * 1.42,
      };
      sectors.push(sector);
      if (coarse) slabs.push({ sector, geometry: meshFrom(coarse) });
    }
  }
  const { mesh: far, parts } = oneDraw(slabs.map((s) => s.geometry), material);
  keep(far.geometry);
  slabs.forEach(({ sector }, i) => { sector.far = parts[i]; });
  // Rodea la cámara por completo: no hay nada que descartar, y se pinta al final porque casi todo queda tapado.
  far.frustumCulled = false;
  far.renderOrder = 1;
  return { sectors, slabs: far };
}

function ribbonGeometry(data: RibbonData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(data.indices, 1));
  g.computeVertexNormals();
  return g;
}

/**
 * Asfalto de montaña: árido real, rodadas, grietas, cordones de betún, parches, trozos
 * recién asfaltados con su junta, goma de las frenadas, marcas viales y borde comido por la grava.
 * El atributo `firme` lleva, a lo largo del tramo: nuevo o viejo, goma, humedad y lava.
 */
function roadMaterial(lib: Library, look: IslandLook, wet: boolean, solidLine: boolean, low: boolean, keep: Keep) {
  const mat = keep(new THREE.MeshStandardMaterial({ map: lib.tex.asfalto, normalMap: lib.tex.asfalto_n, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.86, metalness: 0 }));
  mat.envMapIntensity = wet ? 1.5 : 0.8;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      wornMap: { value: lib.tex.asfalto_gastado },
      gravelMap: { value: lib.tex.grava },
      crackMap: { value: lib.tex.grietas },
      tone: { value: new THREE.Color(look.tarmac.tone) },
      dustTone: { value: new THREE.Color(look.verge) },
      wear: { value: look.tarmac.wear },
      dust: { value: look.tarmac.dust },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 firme; varying vec4 vFirme; varying vec2 vRoad;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRoad = uv; vFirme = firme; vMapUv = uv * vec2(2.4, 4.8); vNormalMapUv = vMapUv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D wornMap, gravelMap, crackMap; uniform vec3 tone, dustTone; uniform float wear, dust; varying vec2 vRoad; varying vec4 vFirme;
        float band(float x, float at, float half_){ float w = fwidth(x) + 0.0004; return 1.0 - smoothstep(half_ - w, half_ + w, abs(x - at)); }
        vec4 dice(vec2 p){ vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 grain = texture2D(map, vMapUv).rgb;
        float worn = texture2D(wornMap, vRoad * vec2(0.9, 1.7)).g;
        float worn2 = texture2D(wornMap, vRoad.yx * vec2(0.23, 0.5) + 0.31).g;
        float macro = worn * 0.6 + worn2 * 0.6;
        float fresh = smoothstep(0.46, 0.54, vFirme.x);
        float age = wear * (1.0 - fresh);
        float rut = max(0.0, 1.0 - abs(vRoad.x - 0.27) * 8.0) + max(0.0, 1.0 - abs(vRoad.x - 0.73) * 8.0);
        vec3 tar = mix(grain * 2.1, vec3(gLumR(grain)) * vec3(2.75, 2.65, 2.5), 0.55) * (0.36 + mix(macro, 0.24, fresh * 0.7) * 2.0);
        tar *= tone * mix(0.92 + age * 0.3, 0.6, fresh);
        tar *= 1.0 - rut * 0.13;
        vec2 metres = vRoad * vec2(6.6, 12.0);

        // Grietas y sellados: dos lecturas a distinto paso para que el dibujo no se repita.
        vec3 crack = texture2D(crackMap, vec2(vRoad.x, metres.y / 13.2)).rgb;
        float tarry = crack.g;
        ${low ? 'float where = smoothstep(0.2, 0.3, worn2);' : `float where = smoothstep(0.19, 0.27, worn2);
        crack = mix(crack, texture2D(crackMap, vec2(1.0 - vRoad.x, metres.y / 17.9 + 0.37)).rgb, where);`}
        float split = crack.r * age * smoothstep(0.12, 0.28, worn2 + worn * 0.25);
        float seal = smoothstep(0.1, 0.55, tarry) * step(0.3, age) * step(0.66, dice(vec2(floor(metres.y / 13.2), 7.0)).x);
        tar *= 0.86 + crack.b * 0.3;

        // Parches: rectángulos de otra mezcla con el cerco de betún.
        vec2 cell = vec2(floor(vRoad.x * 2.0), floor(metres.y / 8.0));
        vec4 h = dice(cell + 0.5);
        vec2 box = abs(vec2(fract(vRoad.x * 2.0) * 3.3, fract(metres.y / 8.0) * 8.0) - vec2(0.95 + h.y * 1.4, 2.6 + h.z * 2.8)) - vec2(0.42 + h.z * 0.38, 0.5 + h.y * 1.7);
        float inside = max(box.x, box.y) + (worn - 0.23) * 0.1;
        float aa = fwidth(metres.y) * 0.7 + 0.012;
        float there = step(h.x, 0.34 * age);
        float patchy = (1.0 - smoothstep(-aa, aa, inside)) * there;
        float rim = (1.0 - smoothstep(0.03, 0.03 + aa, abs(inside))) * there;
        tar = mix(tar, tar * mix(0.5, 1.22, step(0.45, h.w)), patchy);
        split *= 1.0 - patchy;
        // Junta entre el asfalto viejo y el nuevo.
        rim = max(rim, 4.0 * fresh * (1.0 - fresh));
        tar *= 1.0 - 0.72 * split;
        tar = mix(tar, vec3(0.017, 0.017, 0.018), max(seal * 0.85, rim * 0.6));

        // Goma: hilos a lo largo de la rodada donde se frena y se derrapa.
        float streak = texture2D(wornMap, vec2(vRoad.x * 6.0, vRoad.y * 0.22)).g;
        float tread = exp(-pow((vRoad.x - 0.29) * 9.0, 2.0)) + exp(-pow((vRoad.x - 0.71) * 9.0, 2.0));
        float skid = vFirme.y * smoothstep(0.16, 0.34, streak + tread * 0.13 - 0.06);
        tar *= 1.0 - 0.52 * skid;

        // Polvo y picón que el viento deja en los bordes.
        float side = min(vRoad.x, 1.0 - vRoad.x);
        float grit = dust * smoothstep(0.2, 0.0, side + (worn - 0.23) * 1.1 + (worn2 - 0.23) * 0.5) * (1.0 - fresh * 0.5);
        vec3 gravel = texture2D(gravelMap, vRoad * vec2(2.4, 4.8)).rgb;
        tar = mix(tar, dustTone * (0.1 + gLumR(gravel) * 0.8), grit * 0.62);
        float eaten = smoothstep(0.035, 0.0, side + (worn - 0.23) * 0.22 + (grain.r - 0.05) * 0.5 + fresh * 0.02);
        tar = mix(tar, gravel * dustTone * 1.35, eaten);
        // Musgo en las umbrías.
        tar = mix(tar, vec3(0.03, 0.045, 0.014), vFirme.z * (1.0 - fresh) * smoothstep(0.62, 1.0, vFirme.z) * smoothstep(0.1, 0.02, side + (worn2 - 0.23) * 0.5) * 0.6);
        float dash = ${solidLine ? '1.0' : 'step(fract(vRoad.y * 1.0), 0.42)'};
        float lines = max(band(vRoad.x, 0.052, 0.0085), band(vRoad.x, 0.948, 0.0085));
        lines = max(lines, band(vRoad.x, 0.5, 0.0075) * dash);
        lines *= smoothstep(0.1 + age * 0.05, 0.17 + age * 0.06, worn + grain.r * 1.4 - rut * 0.02) * (1.0 - patchy * 0.8) * (1.0 - split * 0.7) * (1.0 - grit * 0.45) * (1.0 - skid * 0.35);
        tar = mix(tar, vec3(0.62, 0.61, 0.57) * (0.72 + grain.r * 4.0), lines * (0.93 - age * 0.12));
        diffuseColor.rgb = tar * ${wet ? '0.42' : '1.0'};`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        wet
          // Lámina de agua en rodadas, hundimientos y orillas; el resto, solo húmedo.
          ? `float pool = smoothstep(0.2, 0.31, macro * 0.75 + rut * 0.075 + (1.0 - crack.b) * 0.07 + smoothstep(0.12, 0.03, side) * 0.05 - 0.035);
             float roughnessFactor = mix(0.42, 0.035, pool);`
          : 'float roughnessFactor = 0.9 - rut * 0.12 - lines * 0.2 - fresh * 0.14 - max(seal, skid * 0.6) * 0.3 + grit * 0.1;',
      )
      .replace('void main() {', 'float gLumR(vec3 c){ return dot(c, vec3(0.3, 0.59, 0.11)); }\nvoid main() {');
    if (wet) shader.fragmentShader = shader.fragmentShader.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * smoothstep(0.04, 0.45, roughnessFactor);');
  };
  mat.customProgramCacheKey = () => `firme${wet}${solidLine}${low}`;
  return mat;
}

export function buildRoad(data: StageData, lib: Library, look: IslandLook, climate: Climate, quality: Quality, condition: Condition, keep: Keep): Sector[] {
  const { track } = data;
  const wet = condition === 'mojado';
  const low = quality.name === 'bajo';
  const dashed = roadMaterial(lib, look, wet, false, low, keep);
  const solid = roadMaterial(lib, look, wet, true, low, keep);
  const shoulder = keep(new THREE.MeshStandardMaterial({
    map: lib.tex.grava, normalMap: lib.tex.grava_n, normalScale: new THREE.Vector2(1.3, 1.3), roughness: wet ? 0.6 : 0.96,
    vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1,
  }));
  shoulder.color.multiplyScalar(wet ? 0.62 : 1.3);

  // Lo que cambia a lo largo del tramo, por muestra.
  const fresh = resurfaced(track, look.tarmac.wear);
  const skid = rubber(track);
  const [verge, moss, cinder, shade] = [new THREE.Color(look.verge), new THREE.Color('#7d8a52'), new THREE.Color('#5d5654'), new THREE.Color()];
  const paint = (geo: THREE.BufferGeometry, s0: number, s1: number, road: boolean) => {
    const out: number[] = [];
    for (const p of track.samples) {
      if (p.s < s0 || p.s > s1) continue;
      const [h, a] = [climate.humid[p.i], climate.lava[p.i]];
      shade.copy(verge).lerp(moss, h * 0.55).lerp(cinder, a * 0.6);
      const v = road ? [fresh[p.i], skid[p.i], h, a] : [shade.r, shade.g, shade.b];
      out.push(...v, ...v);
    }
    geo.setAttribute(road ? 'firme' : 'color', new THREE.Float32BufferAttribute(out, road ? 4 : 3));
    return geo;
  };

  const sectors: Sector[] = [];
  const STEP = 120;
  for (let s = 0; s < track.length; s += STEP) {
    const mid = track.at(s + STEP / 2);
    // Línea continua donde hay curvas cerradas, discontinua en lo demás.
    const curvy = track.corners.some((c) => c.radius < 55 && c.s1 > s && c.s0 < s + STEP);
    const group = new THREE.Group();
    const part = (mat: THREE.Material, ...sides: RibbonData[]) => {
      const painted = sides.map((side) => paint(ribbonGeometry(side), s, s + STEP + 3, mat !== shoulder));
      const m = new THREE.Mesh(keep(painted.length > 1 ? mergeGeometries(painted)! : painted[0]), mat);
      m.receiveShadow = quality.shadows;
      group.add(m);
    };
    part(curvy ? solid : dashed, ribbon(track, (h) => -h, (h) => h, 0.025, 0.025, s, s + STEP + 3));
    part(shoulder,
      ribbon(track, (h) => -(h + SHOULDER + 0.6), (h) => -h, -0.13, 0.022, s, s + STEP + 3, 1.6),
      ribbon(track, (h) => h, (h) => h + SHOULDER + 0.6, 0.022, -0.13, s, s + STEP + 3, 1.6));
    sectors.push({ near: group, x: mid.x, z: mid.z, r: STEP / 2 + 10, reach: 1.6 });
  }
  return sectors;
}
