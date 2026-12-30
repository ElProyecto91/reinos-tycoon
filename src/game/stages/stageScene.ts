import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import type { Condition } from '../physics/surfaces';
import { ribbon, type RibbonData } from './road';
import type { PropKind } from './scenery';
import { FAR_CELL } from './terrain';
import { SHOULDER } from './track';

export interface StageScene {
  group: THREE.Group;
  sky: THREE.Object3D;
  update(camera: THREE.Vector3): void;
  dispose(): void;
}

const SECTOR = 160;

/** Une primitivas coloreadas en una sola geometría para instanciar. */
function compose(parts: [THREE.BufferGeometry, string][]): THREE.BufferGeometry {
  const list = parts.map(([geo, color]) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(color);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
    return g;
  });
  const merged = mergeGeometries(list)!;
  merged.computeVertexNormals();
  return merged;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (rt: number, rb: number, h: number, seg: number, y = 0) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, y, 0);
const cone = (r: number, h: number, seg: number, y: number) => new THREE.ConeGeometry(r, h, seg).translate(0, y, 0);
const blob = (r: number, x: number, y: number, z: number, sy = 1) => new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).translate(x, y, z);

function propGeometry(kind: PropKind, variant: number): THREE.BufferGeometry {
  switch (kind) {
    case 'pino':
      return compose([
        [cyl(0.16, 0.24, 3, 5, 1.5), '#5a3d28'],
        [cone(1.7, 2.6, 7, 3.2), variant % 2 ? '#24492a' : '#2e5530'],
        [cone(1.35, 2.4, 7, 4.4), variant % 2 ? '#2b5631' : '#386338'],
        [cone(0.9, 2.0, 7, 5.6), '#41703f'],
      ]);
    case 'laurel':
      return compose([
        [cyl(0.18, 0.28, 2.4, 5, 1.2), '#4c3a2a'],
        [blob(1.7, 0, 3.2, 0, 0.9), variant % 2 ? '#1f4a26' : '#2a5a2c'],
        [blob(1.25, 0.9, 2.6, 0.5), '#32662f'],
        [blob(1.15, -0.9, 2.8, -0.4), '#1b3f22'],
      ]);
    case 'palmera':
      return compose([
        [cyl(0.14, 0.24, 5, 6, 2.5), '#7a5c3c'],
        ...Array.from({ length: 6 }, (_, i): [THREE.BufferGeometry, string] => [
          box(0.34, 0.06, 2.4, 0, 0, 1.15).rotateX(0.35).rotateY((i * Math.PI) / 3).translate(0, 5.1, 0), '#3f7a35',
        ]),
      ]);
    case 'arbusto':
      return compose([
        [blob(0.55, 0, 0.35, 0, 0.8), variant % 2 ? '#4c6b2e' : '#6a7a32'],
        [blob(0.4, 0.45, 0.25, 0.2), variant === 3 ? '#b9a13a' : '#57732f'],
      ]);
    case 'roca':
      return compose([
        [new THREE.DodecahedronGeometry(1.2, 0).scale(1.2, 0.85 + variant * 0.12, 1).translate(0, 0.45, 0), variant % 2 ? '#7a5440' : '#66503f'],
        [new THREE.DodecahedronGeometry(0.6, 0).translate(1.1, 0.2, 0.4), '#8a6248'],
      ]);
    case 'casa': {
      const wall = ['#efe9dc', '#e9d3a8', '#d99b7a', '#eeeae2'][variant];
      return compose([
        [box(6, 3.4, 4.6, 0, 1.7, 0), wall],
        [box(6.3, 0.35, 4.9, 0, 3.55, 0), '#8f4a34'],
        [cyl(0.01, 3.4, 1.5, 4, 0).rotateY(Math.PI / 4).scale(1.3, 1, 1).translate(0, 4.45, 0), '#9e4f37'],
        [box(1, 2, 0.1, -1.4, 1, 2.32), '#4a3524'],
        [box(1.1, 0.9, 0.1, 0.9, 2, 2.32), '#27465c'],
        [box(1.1, 0.9, 0.1, 2.3, 2, 2.32), '#27465c'],
        [box(6.02, 0.6, 4.62, 0, 0.3, 0), '#6d645a'],
      ]);
    }
    case 'cueva':
      return compose([
        [new THREE.DodecahedronGeometry(4.4, 0).scale(1.5, 1, 0.9).translate(0, 1.4, -2), '#a06a45'],
        [box(5.2, 3, 0.5, 0, 1.5, 1.7), '#f0ebe0'],
        [box(0.95, 1.9, 0.1, -1.2, 0.95, 1.98), '#2f6b4a'],
        [box(1, 0.8, 0.1, 1.1, 1.7, 1.98), '#2f6b4a'],
      ]);
    case 'persona': {
      const shirt = ['#d8352a', '#2a63c4', '#f0c23c', '#e8e8e8'][variant];
      return compose([
        [box(0.18, 0.75, 0.2, -0.13, 0.38, 0), '#2a2f3a'],
        [box(0.18, 0.75, 0.2, 0.13, 0.38, 0), '#2a2f3a'],
        [box(0.5, 0.65, 0.28, 0, 1.08, 0), shirt],
        [box(0.12, 0.55, 0.14, -0.33, 1.2, 0), shirt],
        [box(0.12, 0.55, 0.14, 0.33, variant % 2 ? 1.55 : 1.2, 0), shirt],
        [blob(0.17, 0, 1.6, 0), '#c98f6b'],
      ]);
    }
    case 'chevron':
      return compose([
        [box(0.08, 1.1, 0.08, 0, 0.55, 0), '#444a50'],
        [box(1.3, 0.75, 0.06, 0, 1.35, 0), '#c51f17'],
        [box(0.55, 0.14, 0.09, 0.02, 0.16, 0).rotateZ(-0.7).translate(0, 1.36, 0), '#ffffff'],
        [box(0.55, 0.14, 0.09, 0.02, -0.16, 0).rotateZ(0.7).translate(0, 1.36, 0), '#ffffff'],
      ]);
    case 'hito':
      return compose([
        [box(0.32, 0.9, 0.16, 0, 0.45, 0), '#f2f2ee'],
        [box(0.34, 0.24, 0.18, 0, 0.86, 0), '#c51f17'],
      ]);
  }
}

function geometryFrom(data: RibbonData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(data.indices, 1));
  g.computeVertexNormals();
  return g;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildStageScene(data: StageData, quality: Quality, condition: Condition): StageScene {
  const { track, terrain, props, barriers } = data;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const wet = condition === 'mojado';
  const sectors: { obj: THREE.Object3D; x: number; z: number; r: number }[] = [];
  const addSector = (obj: THREE.Object3D, x: number, z: number, r: number) => {
    group.add(obj);
    sectors.push({ obj, x, z, r });
  };

  // Terreno
  const ground = keep(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const reach = Math.min(240, quality.drawDistance * 0.55);
  for (const c of terrain.chunks(reach)) {
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c.colors, 3));
    g.setIndex(new THREE.BufferAttribute(c.indices, 1));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, ground);
    mesh.receiveShadow = quality.shadows;
    addSector(mesh, (c.cx + 0.5) * 64, (c.cz + 0.5) * 64, 46 + FAR_CELL);
  }

  // Carretera
  const asphalt = keep(canvasTexture(256, 512, (g) => {
    const rand = rng(7);
    g.fillStyle = wet ? '#26282c' : '#45474a';
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 9000; i++) {
      const v = (wet ? 30 : 55) + rand() * 45;
      g.fillStyle = `rgb(${v},${v},${v + 3})`;
      g.fillRect(rand() * 256, rand() * 512, 2, 2);
    }
    // Rodadas, líneas laterales y discontinua central.
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(50, 0, 34, 512);
    g.fillRect(172, 0, 34, 512);
    g.fillStyle = '#d9d8d0';
    g.fillRect(8, 0, 6, 512);
    g.fillRect(242, 0, 6, 512);
    g.fillStyle = '#c9c6b4';
    g.fillRect(125, 0, 5, 200);
  }));
  asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.anisotropy = quality.name === 'bajo' ? 1 : 4;
  const roadMat = keep(wet
    ? new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.28, metalness: 0.35 })
    : new THREE.MeshLambertMaterial({ map: asphalt }));
  const shoulderMat = keep(new THREE.MeshLambertMaterial({ color: wet ? '#4f4335' : '#8a745a' }));
  const step = 200;
  for (let s = 0; s < track.length; s += step) {
    const mid = track.at(s + step / 2);
    const road = new THREE.Group();
    const a = new THREE.Mesh(keep(geometryFrom(ribbon(track, (h) => -h, (h) => h, 0.02, s, s + step + 3))), roadMat);
    a.receiveShadow = quality.shadows;
    const l = new THREE.Mesh(keep(geometryFrom(ribbon(track, (h) => -(h + SHOULDER), (h) => -h, 0.01, s, s + step + 3))), shoulderMat);
    const r = new THREE.Mesh(keep(geometryFrom(ribbon(track, (h) => h, (h) => h + SHOULDER, 0.01, s, s + step + 3))), shoulderMat);
    road.add(a, l, r);
    addSector(road, mid.x, mid.z, step / 2 + 20);
  }

  // Barreras y decorado instanciado por sectores
  const railGeo = keep(compose([
    [box(0.07, 0.3, 1, 0, 0.66, 0), '#b9c0c6'],
    [box(0.1, 0.07, 1, 0, 0.66, 0), '#8c949b'],
    [box(0.12, 0.75, 0.04, 0, 0.36, -0.42), '#6d747a'],
  ]));
  const wallGeo = keep(compose([
    [box(0.36, 0.62, 1, 0, 0.3, 0), '#8b7a68'],
    [box(0.42, 0.14, 0.96, 0, 0.68, 0), '#a7998a'],
  ]));
  const solid = keep(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const instanced = <T extends { s: number; x: number; y: number; z: number }>(
    list: T[], geo: THREE.BufferGeometry, scale: (t: T) => [number, number, number], rot: (t: T) => [number, number], shadow: boolean,
  ) => {
    const bySector = new Map<number, T[]>();
    for (const item of list) {
      const k = Math.floor(item.s / SECTOR);
      const bucket = bySector.get(k);
      if (bucket) bucket.push(item);
      else bySector.set(k, [item]);
    }
    for (const [k, items] of bySector) {
      const mesh = new THREE.InstancedMesh(geo, solid, items.length);
      items.forEach((t, i) => {
        const [yaw, pitch] = rot(t);
        e.set(pitch, yaw, 0);
        q.setFromEuler(e);
        matrix.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(...scale(t)));
        mesh.setMatrixAt(i, matrix);
      });
      mesh.castShadow = shadow && quality.shadows;
      mesh.computeBoundingSphere();
      const mid = track.at(k * SECTOR + SECTOR / 2);
      addSector(mesh, mid.x, mid.z, SECTOR / 2 + 50);
    }
  };
  instanced(barriers.filter((b) => b.kind === 'guardarrail'), railGeo, (b) => [1, 1, b.len], (b) => [b.rot, b.pitch], false);
  instanced(barriers.filter((b) => b.kind === 'muro'), wallGeo, (b) => [1, 1, b.len], (b) => [b.rot, b.pitch], false);

  const keepProp = rng(99);
  const decorative = new Set<PropKind>(['arbusto', 'roca', 'persona', 'pino', 'laurel']);
  const groups = new Map<string, typeof props>();
  for (const p of props) {
    // La densidad solo recorta decorado sin colisión cercana.
    const far = (track.nearest(p.x, p.z, 25)?.dist ?? 99) > 12;
    if (decorative.has(p.kind) && (far || p.kind === 'arbusto' || p.kind === 'persona') && keepProp() > quality.density) continue;
    const key = `${p.kind}:${p.variant}`;
    const list = groups.get(key);
    if (list) list.push(p);
    else groups.set(key, [p]);
  }
  for (const [key, list] of groups) {
    const [kind, variant] = key.split(':');
    const geo = keep(propGeometry(kind as PropKind, Number(variant)));
    instanced(list, geo, (p) => [p.scale, p.scale, p.scale], (p) => [p.rot, 0], kind !== 'arbusto');
  }

  // Arcos de salida y meta
  const arch = (s: number, label: string, color: string) => {
    const p = track.at(s);
    const g = new THREE.Group();
    const half = p.width / 2 + SHOULDER + 0.5;
    const post = keep(new THREE.BoxGeometry(0.4, 5.2, 0.4));
    const steel = keep(new THREE.MeshLambertMaterial({ color: '#1b1e23' }));
    for (const x of [-half, half]) {
      const m = new THREE.Mesh(post, steel);
      m.position.set(x, 2.6, 0);
      g.add(m);
    }
    const tex = keep(canvasTexture(1024, 160, (c) => {
      c.fillStyle = color;
      c.fillRect(0, 0, 1024, 160);
      c.fillStyle = '#fff';
      c.font = 'italic 800 110px "Barlow Condensed", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, 512, 86);
    }));
    const bannerMat = keep(new THREE.MeshBasicMaterial({ map: tex }));
    for (const [z, rot] of [[-0.21, Math.PI], [0.21, 0]]) {
      const banner = new THREE.Mesh(keep(new THREE.PlaneGeometry(half * 2 + 0.4, 1.3)), bannerMat);
      banner.position.set(0, 4.7, z);
      banner.rotation.y = rot;
      g.add(banner);
    }
    const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(p.width, 0.8)), keep(new THREE.MeshBasicMaterial({ color: '#f2f2f2' })));
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.06;
    g.add(line);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.h;
    group.add(g);
  };
  arch(track.startS, `SALIDA · ${track.def.name.toUpperCase()}`, '#c51f17');
  arch(track.finishS, 'META · RALLY CANARIAS', '#15181d');

  // Horizonte: cielo, mar de nubes, picos lejanos
  const sky = new THREE.Group();
  const skyMat = keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(wet ? '#5c6670' : '#2f6fb8') },
      bottom: { value: new THREE.Color(wet ? '#b4bcc2' : '#cfe0ea') },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader:
      'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y * 2.4, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, h), 1.0); \n#include <colorspace_fragment>\n }',
  }));
  const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(1500, 24, 12)), skyMat);
  dome.renderOrder = -2;
  sky.add(dome);
  const silhouette = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(keep(geo), keep(new THREE.MeshBasicMaterial({ color, fog: false, depthWrite: false })));
    m.position.set(x, y, z);
    m.renderOrder = -1;
    sky.add(m);
  };
  const haze = wet ? '#98a1a9' : '#8fadc6';
  // Teide en el horizonte y Roque Nublo sobre su meseta.
  silhouette(new THREE.ConeGeometry(300, 150, 14), wet ? '#a3abb2' : '#a4bfd4', -1000, 5, -800);
  silhouette(new THREE.CylinderGeometry(6, 17, 62, 5), haze, 720, 38, 900);
  silhouette(new THREE.CylinderGeometry(2, 7, 30, 4), haze, 748, 22, 884);
  silhouette(new THREE.CylinderGeometry(55, 200, 75, 9), haze, 725, -28, 900);
  const rand = rng(track.def.seed + 3);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    silhouette(new THREE.ConeGeometry(170 + rand() * 170, 70 + rand() * 90, 6), haze, Math.cos(a) * 1150, -45, Math.sin(a) * 1150);
  }

  return {
    group,
    sky,
    update(camera) {
      sky.position.set(camera.x, camera.y - 25, camera.z);
      const d = quality.drawDistance;
      for (const s of sectors) s.obj.visible = Math.hypot(s.x - camera.x, s.z - camera.z) - s.r < d;
    },
    dispose() {
      disposables.forEach((x) => x.dispose());
    },
  };
}
