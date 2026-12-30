import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { Prop, PropKind } from '../stages/scenery';
import { bySector, centre, instanced, type Sector } from './instancing';
import { bark, grassSprite, impostorSprite, leafSprite, needleSprite, rockDetail, texture } from './textures';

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

/** Plano con textura; las normales apuntan hacia fuera del árbol para una luz suave. */
function card(w: number, h: number, x: number, y: number, z: number, yaw: number, pitch: number, centreY: number, shade: number, roll = 0) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateZ(roll);
  g.rotateX(pitch);
  g.rotateY(yaw);
  g.translate(x, y, z);
  const pos = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const color = new Float32Array(pos.count * 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.set(pos.getX(i), (pos.getY(i) - centreY) * 0.8 + 0.55, pos.getZ(i)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    color.set([shade, shade, shade], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

interface Plant {
  trunk?: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

function pine(seed: number, cards: number): Plant {
  const r = rng(seed);
  const height = 8.5;
  const trunk = new THREE.CylinderGeometry(0.07, 0.24, height * 0.92, 6, 1).translate(0, height * 0.46, 0);
  const list: THREE.BufferGeometry[] = [];
  // Pino canario: copa estrecha e irregular, en pisos.
  for (let i = 0; i < cards; i++) {
    const t = i / cards;
    const y = 2.4 + t * (height - 2.4) + (r() - 0.5) * 0.5;
    const spread = (1 - t) ** 0.7 * 2.1 + 0.35;
    const yaw = i * 2.4 + r() * 0.6;
    const size = 1.5 + spread * 0.75;
    list.push(card(size, size * 0.72, Math.sin(yaw) * spread * 0.55, y, Math.cos(yaw) * spread * 0.55, yaw, -0.9 + r() * 0.5, y - 0.4, 0.66 + t * 0.34));
  }
  list.push(card(1.3, 1.6, 0, height, 0, r() * 3, 0, height - 0.6, 1), card(1.3, 1.6, 0, height, 0, r() * 3 + 1.6, 0, height - 0.6, 1));
  return { trunk, leaves: mergeGeometries(list)! };
}

function broadleaf(seed: number, cards: number, trunkH: number, radius: number, size: number): Plant {
  const r = rng(seed);
  const trunk = new THREE.CylinderGeometry(0.1, 0.22, trunkH + 0.6, 6, 1).translate(0, (trunkH + 0.6) / 2, 0);
  const list: THREE.BufferGeometry[] = [];
  const cy = trunkH + radius * 0.75;
  for (let i = 0; i < cards; i++) {
    const a = i * 2.39996;
    const v = 1 - (2 * (i + 0.5)) / cards;
    const ring = Math.sqrt(1 - v * v);
    const d = 0.55 + r() * 0.45;
    const x = Math.cos(a) * ring * radius * d;
    const z = Math.sin(a) * ring * radius * d;
    const y = cy + v * radius * 0.78 * d;
    list.push(card(size, size, x, y, z, Math.atan2(x, z), -v * 0.9, cy, 0.62 + (v + 1) * 0.2, r() * 6));
  }
  return { trunk, leaves: mergeGeometries(list)! };
}

function shrub(seed: number, cards: number, radius: number): Plant {
  const r = rng(seed);
  const list: THREE.BufferGeometry[] = [];
  for (let i = 0; i < cards; i++) {
    const a = (i / cards) * Math.PI * 2 + r();
    const d = r() * radius * 0.5;
    const size = radius * (1.3 + r() * 0.6);
    list.push(card(size, size * 0.85, Math.sin(a) * d, size * 0.33 + r() * radius * 0.3, Math.cos(a) * d, a, -0.25 - r() * 0.4, 0.1, 0.72 + r() * 0.28));
  }
  return { leaves: mergeGeometries(list)! };
}

function crossed(w: number, h: number, planes: number, lift = 0): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (let i = 0; i < planes; i++) list.push(card(w, h, 0, h / 2 + lift, 0, (i * Math.PI) / planes, 0, h * 0.35, 0.95));
  return mergeGeometries(list)!;
}

const DETAIL = 150;

export function buildVegetation(props: Prop[], quality: Quality, keep: <T extends { dispose(): void }>(x: T) => T): Sector[] {
  const low = quality.name === 'bajo';
  const barkTex = keep(texture(bark()));
  barkTex.repeat.set(2, 4);
  const trunkMat = keep(new THREE.MeshLambertMaterial({ map: barkTex }));
  const leafMat = (map: THREE.Texture, bend: number, cut = 0.42) => {
    const m = keep(new THREE.MeshLambertMaterial({ map: keep(map), alphaTest: cut, side: THREE.DoubleSide, vertexColors: true }));
    m.alphaToCoverage = quality.antialias;
    sway(m, bend);
    return m;
  };
  const needles = leafMat(needleSprite(), 0.006, 0.35);
  const laurel = leafMat(leafSprite(256, 131, 106, 42, 24, 9), 0.008);
  const heath = leafMat(leafSprite(256, 137, 90, 30, 28, 5.5), 0.01);
  const broom = leafMat(leafSprite(256, 139, 74, 28, 30, 4.5, 'hsl(47 92% 52%)'), 0.012);
  const scrub = leafMat(leafSprite(256, 141, 70, 30, 30, 7), 0.01);
  const grass = leafMat(grassSprite(), 0.08, 0.3);
  const farPine = leafMat(impostorSprite('pino'), 0.002, 0.45);
  const farLeaf = leafMat(impostorSprite('copa'), 0.002, 0.45);
  const rockTex = keep(texture(rockDetail(256)));
  const rockMat = keep(new THREE.MeshStandardMaterial({ map: rockTex, color: '#b39a86', roughness: 0.95, flatShading: true }));
  const palmTrunk = keep(new THREE.MeshLambertMaterial({ color: '#7d6244' }));
  const palmLeaf = keep(new THREE.MeshLambertMaterial({ color: '#4d7a33', side: THREE.DoubleSide }));

  const plants: Partial<Record<PropKind, { plants: Plant[]; leaf: THREE.Material; far?: [THREE.BufferGeometry, THREE.Material] }>> = {
    pino: { plants: [1, 2].map((v) => pine(v, low ? 18 : 34)), leaf: needles, far: [crossed(4.6, 9.4, 2), farPine] },
    laurel: { plants: [3, 4].map((v) => broadleaf(v, low ? 16 : 30, 1.6, 2.3, 1.9)), leaf: laurel, far: [crossed(5.6, 6, 2, 0.4), farLeaf] },
    brezo: { plants: [5, 6].map((v) => broadleaf(v, low ? 12 : 22, 0.5, 1.3, 1.3)), leaf: heath, far: [crossed(3, 3.2, 2), farLeaf] },
    retama: { plants: [shrub(7, low ? 6 : 10, 1.15), shrub(8, low ? 6 : 10, 0.9)], leaf: broom },
    arbusto: { plants: [shrub(9, low ? 5 : 9, 0.8), shrub(10, low ? 5 : 9, 0.65)], leaf: scrub },
    hierba: { plants: [{ leaves: crossed(1.1, 0.55, 3, -0.04) }], leaf: grass },
  };
  for (const def of Object.values(plants)) {
    for (const p of def.plants) {
      keep(p.leaves);
      if (p.trunk) keep(p.trunk);
    }
    if (def.far) keep(def.far[0]);
  }

  // Roca irregular.
  const rockGeo = keep(new THREE.IcosahedronGeometry(1, 2));
  {
    const pos = rockGeo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const k = 1 + 0.28 * Math.sin(x * 3.1 + z * 1.7) * Math.cos(y * 2.6 + x) + 0.14 * Math.sin((x + y - z) * 6.2);
      pos.setXYZ(i, x * k * 1.25, y * k * 0.72 + 0.25, z * k);
    }
    rockGeo.computeVertexNormals();
  }
  const palmStem = keep(new THREE.CylinderGeometry(0.13, 0.25, 5.4, 7).translate(0, 2.7, 0));
  const fronds = keep(mergeGeometries(
    Array.from({ length: 11 }, (_, i) => {
      const g = new THREE.PlaneGeometry(0.55, 2.9, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 1.45);
      const pos = g.getAttribute('position');
      for (let k = 0; k < pos.count; k++) {
        const t = pos.getZ(k) / 2.9;
        pos.setXYZ(k, pos.getX(k) * (1 - t * 0.85), 5.45 + Math.sin(t * 2.6) * 0.75 - t * t * 0.9, pos.getZ(k));
      }
      g.rotateY((i / 11) * Math.PI * 2);
      g.computeVertexNormals();
      return g;
    }),
  )!);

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
    const size = kind === 'hierba' ? 60 : 130;
    for (const items of bySector(list, size).values()) {
      const c = centre(items);
      const def = plants[kind];
      const near = new THREE.Group();
      let far: THREE.Group | undefined;
      if (kind === 'roca') near.add(instanced(items, rockGeo, rockMat, { ...opts, cast: true, receive: true }));
      else if (kind === 'palmera') near.add(instanced(items, palmStem, palmTrunk, { ...opts, cast: true }), instanced(items, fronds, palmLeaf, { ...opts, cast: true }));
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
      const reach = kind === 'hierba' ? 0.2 : def && !def.far ? 0.4 : 1;
      sectors.push({ near, far, ...c, reach });
    }
  }
  return sectors;
}

/** Distancia a la que un árbol pasa de detallado a silueta. */
export const detailDistance = (quality: Quality) => (quality.name === 'bajo' ? DETAIL * 0.45 : quality.name === 'medio' ? DETAIL * 0.7 : DETAIL);
