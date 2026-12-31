import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { Prop, PropKind } from '../stages/scenery';
import { bySector, centre, instanced, type Sector } from './instancing';
import type { Library } from './materials';
import { palmFrond } from './textures';

export const windTime = { value: 0 };

/** Vaivén suave de las hojas, proporcional a la altura del vértice. */
function sway(material: THREE.Material, amount: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float windTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.53;
          float bend = max(position.y, 0.0) * ${amount.toFixed(4)};
          transformed.x += sin(windTime * 1.7 + phase + position.y) * bend;
          transformed.z += cos(windTime * 1.3 + phase * 1.6 + position.x) * bend;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => `sway${amount}`;
}

/** Hoja: misma luz por ambas caras y algo de translucidez, para que el contraluz no salga negro. */
const LEAF_LIGHT: [string, string][] = [
  ['#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'],
  ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3( 0.2, 0.21, 0.13 );'],
];
function leafLight(mat: THREE.Material) {
  const previous = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, gl) => {
    previous.call(mat, shader, gl);
    for (const [a, b] of LEAF_LIGHT) shader.fragmentShader = shader.fragmentShader.replace(a, b);
  };
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => `${key}hoja`;
}

/** Celda de un atlas: origen y tamaño en coordenadas UV. */
interface Cell { u: number; v: number; w: number; h: number }
const cell = (cols: number, rows: number, i: number, j: number): Cell => ({ u: i / cols, v: 1 - (j + 1) / rows, w: 1 / cols, h: 1 / rows });
const PINE = [cell(2, 1, 0, 0), cell(2, 1, 1, 0)];
const BUSH = [0, 1, 2, 3].map((i) => cell(4, 2, i, 0));
const GRASS = [0, 1, 2, 3].map((i) => cell(4, 2, i, 1));

/** Tira de `segments` tramos que nace en `base` y sigue `dir`, con caída opcional. */
function strip(c: Cell, base: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, len: number, width: number, droop: number, segments: number, crown: THREE.Vector3, shade: number) {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    for (const e of [-0.5, 0.5]) {
      p.copy(base).addScaledVector(dir, len * t).addScaledVector(side, e * width);
      p.y -= droop * len * t * t;
      pos.push(p.x, p.y, p.z);
      uv.push(c.u + (e + 0.5) * c.w, c.v + t * c.h);
      // Normales hacia fuera de la copa: luz suave de volumen en vez de planos sueltos.
      n.copy(p).sub(crown).normalize();
      n.y = n.y * 0.7 + 0.45;
      n.normalize();
      nor.push(n.x, n.y, n.z);
      const k = shade * (0.62 + 0.38 * t);
      col.push(k, k, k);
    }
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

interface Plant {
  trunk?: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

const UP = new THREE.Vector3(0, 1, 0);

function trunk(height: number, r0: number, r1: number, lean: number, seed: number) {
  const g = new THREE.CylinderGeometry(r1, r0, height, 8, 5).translate(0, height / 2 - 0.4, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / height;
    pos.setX(i, pos.getX(i) + Math.sin(t * 3 + seed) * lean * t);
    pos.setZ(i, pos.getZ(i) + Math.cos(t * 2.4 + seed) * lean * t);
  }
  g.computeVertexNormals();
  return g;
}

/** Pino canario: fuste largo, ramas escaneadas en pisos y guía superior. */
function pine(seed: number, branches: number, height: number, spread: number, bare: number): Plant {
  const r = rng(seed);
  const list: THREE.BufferGeometry[] = [];
  const crown = new THREE.Vector3(0, height * 0.5, 0);
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i < branches; i++) {
    const t = i / (branches - 1);
    const y = height * (bare + (0.95 - bare) * t);
    const len = (Math.sin(Math.min(1, (1 - t) * 1.35 + 0.12) * Math.PI * 0.5) * spread + 0.5) * (0.78 + r() * 0.44);
    const yaw = i * 2.39996 + r() * 0.7;
    const rise = -0.12 + t * 0.75 + (r() - 0.5) * 0.3;
    dir.set(Math.sin(yaw), rise, Math.cos(yaw)).normalize();
    side.crossVectors(dir, UP).normalize();
    // Alternar el giro de la rama evita que se vea de canto.
    side.applyAxisAngle(dir, (i % 2 ? 1 : -1) * (0.35 + r() * 0.75));
    list.push(strip(PINE[i % 2], new THREE.Vector3(0, y, 0), dir, side, len, len * 0.86, 0.12 + (1 - t) * 0.16, 3, crown, 0.62 + t * 0.38));
  }
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3 + r();
    list.push(strip(PINE[k % 2], new THREE.Vector3(0, height * 0.8, 0), UP, new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), height * 0.27, height * 0.16, 0, 2, crown, 1));
  }
  return { trunk: trunk(height * 0.96, 0.028 * height, 0.05, 0.14, seed), leaves: mergeGeometries(list)! };
}

/** Frondosa de monteverde: copa redonda hecha con matas escaneadas. */
function broadleaf(seed: number, clumps: number, trunkH: number, radius: number): Plant {
  const r = rng(seed);
  const list: THREE.BufferGeometry[] = [];
  const crown = new THREE.Vector3(0, trunkH + radius * 0.55, 0);
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i < clumps; i++) {
    const v = 1 - (1.55 * (i + 0.5)) / clumps;
    const yaw = i * 2.39996 + r() * 0.5;
    const ring = Math.sqrt(Math.max(0, 1 - v * v));
    dir.set(Math.sin(yaw) * ring, v * 0.85 + 0.12, Math.cos(yaw) * ring).normalize();
    side.crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize().applyAxisAngle(dir, r() * 3);
    const len = radius * (1 + r() * 0.35);
    list.push(strip(BUSH[i % 4], crown.clone().addScaledVector(dir, radius * 0.08), dir, side, len, len * 1.12, 0.05, 2, crown, 0.7 + Math.max(0, v) * 0.3));
  }
  return { trunk: trunk(trunkH + radius * 0.7, 0.16, 0.07, 0.25, seed), leaves: mergeGeometries(list)! };
}

/** Mata: varias vistas de una planta escaneada cruzadas por el pie. */
function tuft(cells: Cell[], planes: number, size: number, seed: number, tilt: number): THREE.BufferGeometry {
  const r = rng(seed);
  const crown = new THREE.Vector3(0, -size * 0.25, 0);
  const list = Array.from({ length: planes }, (_, i) => {
    const a = (i * Math.PI) / planes + r() * 0.4;
    const dir = new THREE.Vector3((r() - 0.5) * tilt, 1, (r() - 0.5) * tilt).normalize();
    const k = size * (0.85 + r() * 0.3);
    return strip(cells[(i + seed) % cells.length], new THREE.Vector3((r() - 0.5) * size * 0.25, -0.06, (r() - 0.5) * size * 0.25), dir, new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), k, k, 0, 1, crown, 1.05);
  });
  return mergeGeometries(list)!;
}

/** Cardón: candelabro de tallos con aristas que arrancan del mismo pie. */
function cactus(seed: number, stems: number, segments: number): THREE.BufferGeometry {
  const r = rng(seed);
  return mergeGeometries(Array.from({ length: stems }, (_, i) => {
    const out = Math.sqrt((i + 0.3) / stems);
    const yaw = i * 2.39996 + r() * 0.4;
    const h = (1.75 - out * 0.7) * (0.75 + r() * 0.4);
    const g = new THREE.CylinderGeometry(0.055, 0.075, h, 5, segments, segments < 4).toNonIndexed();
    const pos = g.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const t = Math.max(0, pos.getY(k) / h + 0.5);
      // Sale tumbado y se endereza hacia arriba.
      const reach = out * 0.95 * Math.sqrt(t);
      pos.setXYZ(k, pos.getX(k) + Math.sin(yaw) * reach, t * h, pos.getZ(k) + Math.cos(yaw) * reach);
      const v = 0.45 + t * 0.6;
      col.set([v * (t > 0.92 ? 1.35 : 1), v, v * 0.92], k * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }))!;
}

/** Rodal de pasto: varias matas repartidas en unos dos metros. */
function patch(k: number, count: number): THREE.BufferGeometry {
  const r = rng(40 + k);
  return mergeGeometries(Array.from({ length: count }, (_, i) => {
    const a = i * 2.39996;
    const d = Math.sqrt((i + 0.4) / count) * 1.35;
    // La mata baja y tupida abunda; las altas asoman de vez en cuando.
    const cells = i % 3 === 0 ? [GRASS[k % 3], GRASS[3]] : [GRASS[3]];
    return tuft(cells, 2, (i % 3 === 0 ? 0.72 : 0.62) * (0.7 + r() * 0.6), 11 + k + i, 0.3).translate(Math.cos(a) * d, -0.03, Math.sin(a) * d);
  }))!;
}

/** Silueta lejana: el propio árbol cercano fotografiado en una textura. */
function impostor(gl: THREE.WebGLRenderer, plant: Plant, leaf: THREE.MeshLambertMaterial, wood: THREE.MeshLambertMaterial, smooth: boolean, keep: Keep) {
  const scene = new THREE.Scene();
  scene.background = null;
  scene.add(new THREE.HemisphereLight('#ffffff', '#55534a', 2.5));
  const sun = new THREE.DirectionalLight('#ffffff', 0.9);
  sun.position.set(0.4, 1, 0.8);
  scene.add(sun);
  // Sin instancias: los mismos mapas, sin el sombreador de viento.
  const plain = new THREE.MeshLambertMaterial({ map: leaf.map, alphaMap: leaf.alphaMap, alphaTest: 0.3, side: THREE.DoubleSide, vertexColors: true });
  scene.add(new THREE.Mesh(plant.leaves, plain));
  if (plant.trunk) scene.add(new THREE.Mesh(plant.trunk, wood));
  const box = new THREE.Box3().setFromObject(scene);
  const half = Math.max(-box.min.x, box.max.x) * 1.02;
  const camera = new THREE.OrthographicCamera(-half, half, box.max.y, 0, 0.1, 60);
  camera.position.z = 30;
  const rt = keep(new THREE.WebGLRenderTarget(256, 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType }));
  const previous = gl.getRenderTarget();
  const colour = gl.getClearColor(new THREE.Color());
  const alpha = gl.getClearAlpha();
  gl.setRenderTarget(rt);
  // El fondo lleva el tono de la hoja para que los bordes no salgan oscuros.
  gl.setClearColor('#3c4227', 0);
  gl.clear();
  gl.render(scene, camera);
  gl.setRenderTarget(previous);
  gl.setClearColor(colour, alpha);
  plain.dispose();
  const crown = new THREE.Vector3(0, box.max.y * 0.4, 0);
  const full: Cell = { u: 0, v: 0, w: 1, h: 1 };
  const geo = keep(mergeGeometries([0, 1].map((i) =>
    strip(full, new THREE.Vector3(), UP, new THREE.Vector3(i ? 0 : 1, 0, i ? 1 : 0), box.max.y, half * 2, 0, 1, crown, 1.25)))!);
  const mat = keep(new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.32, side: THREE.DoubleSide, vertexColors: true }));
  mat.color.setScalar(1.7);
  mat.alphaToCoverage = smooth;
  leafLight(mat);
  return [geo, mat] as [THREE.BufferGeometry, THREE.Material];
}

type Keep = <T extends { dispose(): void }>(x: T) => T;

const DETAIL = 170;

export function buildVegetation(props: Prop[], lib: Library, quality: Quality, gl: THREE.WebGLRenderer, keep: Keep): Sector[] {
  const low = quality.name === 'bajo';
  const high = quality.name === 'alto';
  const barkTex = keep(lib.tex.corteza.clone());
  barkTex.repeat.set(2, 5);
  const trunkMat = keep(new THREE.MeshLambertMaterial({ map: barkTex, color: '#d8cfc6' }));
  const leafMat = (atlas: 'ramas' | 'matas', tint: string, gain: number, bend: number, cut: number) => {
    const m = keep(new THREE.MeshLambertMaterial({ map: lib.tex[`${atlas}_c`], alphaMap: lib.tex[`${atlas}_a`], alphaTest: cut, side: THREE.DoubleSide, vertexColors: true, color: tint }));
    m.color.multiplyScalar(gain);
    m.alphaToCoverage = quality.antialias;
    sway(m, bend);
    leafLight(m);
    return m;
  };
  const needles = leafMat('ramas', '#f4ffd6', 1.7, 0.005, 0.4);
  const laurel = leafMat('matas', '#c4e6a0', 1.05, 0.008, 0.33);
  const heath = leafMat('matas', '#e6dcb0', 1.0, 0.012, 0.33);
  const broom = leafMat('matas', '#fff0a0', 1.35, 0.014, 0.33);
  const grass = leafMat('matas', '#ffeab0', 2.1, 0.07, 0.3);

  const cactusMat = keep(new THREE.MeshLambertMaterial({ color: '#7d9160', vertexColors: true }));

  const plants: Partial<Record<PropKind, { plants: Plant[]; leaf: THREE.MeshLambertMaterial; far?: [THREE.BufferGeometry, THREE.Material] }>> = {
    pino: { plants: [pine(1, low ? 20 : high ? 46 : 34, 11, 2.5, 0.24), pine(2, low ? 18 : high ? 40 : 30, 9, 2.7, 0.16)], leaf: needles },
    laurel: { plants: [broadleaf(3, low ? 16 : 34, 1.5, 2.5), broadleaf(4, low ? 14 : 30, 1.9, 2.1)], leaf: laurel },
    brezo: { plants: [{ leaves: tuft(BUSH, low ? 3 : 6, 2.7, 5, 0.7) }, { leaves: tuft(BUSH, low ? 3 : 6, 2.2, 6, 0.8) }], leaf: heath },
    retama: { plants: [{ leaves: tuft(BUSH, low ? 3 : 5, 1.5, 7, 0.9) }], leaf: broom },
    arbusto: { plants: [{ leaves: tuft(BUSH, low ? 3 : 5, 1.15, 9, 1) }, { leaves: tuft(BUSH, low ? 2 : 4, 0.85, 10, 1) }], leaf: heath },
    cardon: { plants: (high ? [cactus(5, 17, 4), cactus(6, 12, 4)] : [cactus(5, low ? 9 : 13, 2), cactus(6, low ? 7 : 10, 2)]).map((leaves) => ({ leaves })), leaf: cactusMat },
    hierba: { plants: [0, 1, 2, 3].map((k) => ({ leaves: patch(k, low ? 4 : 9) })), leaf: grass },
  };
  for (const def of Object.values(plants)) {
    for (const p of def.plants) {
      keep(p.leaves);
      if (p.trunk) keep(p.trunk);
    }
  }
  for (const kind of ['pino', 'laurel'] as const) plants[kind]!.far = impostor(gl, plants[kind]!.plants[0], plants[kind]!.leaf, trunkMat, quality.antialias, keep);

  // Rocas escaneadas, en dos niveles de detalle.
  const rockGeos = lib.rocks.map((r) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(r.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(r.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(r.u.map((v, i) => (i % 2 ? 1 - v : v)), 2));
    g.setIndex(r.i);
    return keep(g);
  });
  const rockMat = keep(new THREE.MeshStandardMaterial({ map: lib.tex.pedrusco, normalMap: low ? null : lib.tex.pedrusco_n, color: '#8d8580', roughness: 0.94 }));
  // Palmera canaria: estípite grueso, piña de hojas cortadas y corona de hojas arqueadas.
  const palmStem = keep(mergeGeometries([
    new THREE.CylinderGeometry(0.24, 0.33, 5.2, 10, 5).translate(0, 2.4, 0),
    new THREE.SphereGeometry(0.46, 10, 7).scale(1, 0.95, 1).translate(0, 5.05, 0),
  ])!);
  const frondTex = keep(palmFrond());
  frondTex.anisotropy = 4;
  const palmLeaf = keep(new THREE.MeshLambertMaterial({ map: frondTex, alphaTest: 0.3, side: THREE.DoubleSide, vertexColors: true }));
  palmLeaf.alphaToCoverage = quality.antialias;
  leafLight(palmLeaf);
  const count = low ? 26 : 46;
  const fronds = keep(mergeGeometries(Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    const yaw = i * 2.39996;
    const lift = 1.35 - t * 1.75; // de casi vertical a colgando
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(lift), Math.sin(lift), Math.cos(yaw) * Math.cos(lift));
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    return strip({ u: 0, v: 0, w: 1, h: 1 }, new THREE.Vector3(0, 5.35 - t * 0.35, 0), dir, side, 3.1 - t * 0.5, 1.15, 0.5 - t * 0.12, low ? 3 : 6, new THREE.Vector3(0, 4.4, 0), 1.25 - t * 0.35);
  }))!);

  const sectors: Sector[] = [];
  const keepRand = rng(99);
  const density = quality.density;
  const groups = new Map<PropKind, Prop[]>();
  for (const p of props) {
    if (!plants[p.kind] && p.kind !== 'roca' && p.kind !== 'palmera') continue;
    // La calidad solo recorta hierba y matorral, nunca los obstáculos.
    if ((p.kind === 'hierba' || p.kind === 'arbusto' || p.kind === 'retama') && keepRand() > density) continue;
    const list = groups.get(p.kind);
    if (list) list.push(p);
    else groups.set(p.kind, [p]);
  }

  const scale = (p: Prop): [number, number, number] => [p.scale, p.scale * (0.88 + (p.variant % 4) * 0.08), p.scale];
  const opts = { scale, rot: (p: Prop): [number, number] => [p.rot, 0], tint: (p: Prop) => 0.82 + (p.variant % 4) * 0.09 };

  for (const [kind, list] of groups) {
    const size = kind === 'hierba' ? 40 : 110;
    for (const items of bySector(list, size).values()) {
      const c = centre(items);
      const def = plants[kind];
      const near = new THREE.Group();
      let far: THREE.Group | undefined;
      let detail: number | undefined;
      if (kind === 'roca') {
        for (const v of [0, 1]) {
          const subset = items.filter((p) => p.variant % 2 === v);
          if (!subset.length) continue;
          const [fine, coarse] = [rockGeos[v * 2], rockGeos[v * 2 + 1]];
          const rocks = (geo: THREE.BufferGeometry, cast: boolean) => instanced(subset, geo, rockMat, { ...opts, cast, receive: quality.shadows });
          near.add(rocks(low ? coarse : fine, quality.shadows));
          if (low) continue;
          far ??= new THREE.Group();
          far.add(rocks(coarse, quality.shadows));
          detail = high ? 60 : 15;
        }
      }
      else if (kind === 'palmera') near.add(instanced(items, palmStem, trunkMat, { ...opts, cast: true }), instanced(items, fronds, palmLeaf, { ...opts, cast: true }));
      else if (def) {
        for (let v = 0; v < def.plants.length; v++) {
          const subset = items.filter((p) => p.variant % def.plants.length === v);
          if (!subset.length) continue;
          const plant = def.plants[v];
          const cast = quality.shadows && kind !== 'hierba';
          near.add(instanced(subset, plant.leaves, def.leaf, { ...opts, cast, receive: kind === 'hierba' }));
          if (plant.trunk) near.add(instanced(subset, plant.trunk, trunkMat, { ...opts, cast }));
        }
        if (def.far) {
          far = new THREE.Group();
          far.add(instanced(items, def.far[0], def.far[1], opts));
        }
      }
      const reach = kind === 'hierba' ? 0.16 : def && !def.far ? (kind === 'brezo' ? 0.7 : kind === 'cardon' ? 0.55 : 0.38) : 1;
      sectors.push({ near, far, detail, ...c, reach });
    }
  }
  return sectors;
}

/** Distancia a la que un árbol pasa de detallado a silueta. */
export const detailDistance = (quality: Quality) => (quality.name === 'bajo' ? DETAIL * 0.45 : quality.name === 'medio' ? DETAIL * 0.7 : DETAIL);
