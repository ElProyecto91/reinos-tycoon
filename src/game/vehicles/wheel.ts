import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BodyDef } from './body/types';
import { WHEEL_RADIUS as R } from './vehicleSim';

/** Radio de la llanta donde asienta el neumático. */
const RIM = 0.228;

/** Perfil del neumático: talón, flanco con hombro redondeado y banda de rodadura. */
const PROFILE: [number, number][] = [
  [RIM - 0.006, -0.1], [RIM + 0.006, -0.113], [RIM + 0.03, -0.12], [R - 0.045, -0.121], [R - 0.022, -0.116], [R - 0.008, -0.105], [R - 0.002, -0.09],
  [R, -0.045], [R, 0.045],
  [R - 0.002, 0.09], [R - 0.008, 0.105], [R - 0.022, 0.116], [R - 0.045, 0.121], [RIM + 0.03, 0.12], [RIM + 0.006, 0.113], [RIM - 0.006, 0.1],
];

let rubber: { map: THREE.Texture; relief: THREE.Texture } | undefined;
let brakes: THREE.Texture | undefined;

/** Goma: dibujo de tierra-asfalto con tacos y ranuras, y flancos rotulados. Se comparte entre todos los coches. */
function rubberMaps() {
  if (rubber) return rubber;
  const W = 2048;
  const H = 256;
  const color = document.createElement('canvas');
  const relief = document.createElement('canvas');
  color.width = relief.width = W;
  color.height = relief.height = H;
  const c = color.getContext('2d')!;
  const r = relief.getContext('2d')!;
  c.fillStyle = '#26272a';
  r.fillStyle = '#808080';
  c.fillRect(0, 0, W, H);
  r.fillRect(0, 0, W, H);
  // La coordenada v recorre el perfil punto a punto: de aquí salen las franjas de cada zona.
  const at = (i: number) => (i / (PROFILE.length - 1)) * H;
  const groove = (path: Path2D, w: number) => {
    c.strokeStyle = '#08090a';
    r.strokeStyle = '#101010';
    c.lineWidth = r.lineWidth = w;
    c.stroke(path);
    r.stroke(path);
  };
  const [a, b] = [at(4.6), at(10.4)];
  // Banda algo más clara y gastada que el flanco.
  c.fillStyle = '#323335';
  c.fillRect(0, a, W, b - a);
  const long = new Path2D();
  for (const k of [0.36, 0.5, 0.64]) {
    long.moveTo(0, a + (b - a) * k);
    long.lineTo(W, a + (b - a) * k);
  }
  groove(long, 6);
  const cross = new Path2D();
  const n = 64;
  for (let i = 0; i < n; i++) {
    const x = (i / n) * W;
    cross.moveTo(x, a);
    cross.quadraticCurveTo(x + 10, a + (b - a) * 0.25, x + 26, a + (b - a) * 0.36);
    cross.moveTo(x + 16 + 26, a + (b - a) * 0.64);
    cross.quadraticCurveTo(x + 26, b - (b - a) * 0.25, x + 16, b);
  }
  groove(cross, 6);
  const sipes = new Path2D();
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * W;
    sipes.moveTo(x, a + (b - a) * 0.36);
    sipes.lineTo(x + 14, a + (b - a) * 0.5);
    sipes.lineTo(x, a + (b - a) * 0.64);
  }
  groove(sipes, 2.5);
  // Flancos: aros de moldeo y marca (inventada) en relieve, legible desde fuera.
  for (const [i0, i1, flip] of [[1.4, 4.2, true], [10.8, 13.6, false]] as const) {
    const [y0, y1] = [at(i0), at(i1)];
    r.fillStyle = '#a0a0a0';
    c.fillStyle = '#303134';
    for (const y of [y0 + 2, y1 - 3]) {
      r.fillRect(0, y, W, 2);
      c.fillRect(0, y, W, 2);
    }
    for (let k = 0; k < 4; k++) {
      const words: [string, string, number][] = [['ALISIO', '#d4d2cb', 40], ['RALLY  R18', '#6d6d6e', 24]];
      words.forEach(([word, ink, size], j) => {
        for (const [g, fill] of [[c, ink], [r, '#e8e8e8']] as const) {
          g.save();
          g.translate(((k + 0.12 + j * 0.44) / 4) * W, (y0 + y1) / 2);
          g.scale(flip ? 1 : -1, flip ? -1 : 1);
          g.scale(1.15, 0.9);
          g.font = `italic 800 ${size}px "Barlow Condensed", sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = fill;
          g.fillText(word, 0, 1);
          g.restore();
        }
      });
    }
  }
  const make = (cv: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.flipY = false;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  rubber = { map: make(color, true), relief: make(relief, false) };
  return rubber;
}

/** Disco flotante: acero rayado por la pastilla, taladros y campana. */
function brakeMap() {
  if (brakes) return brakes;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#5b5754';
  g.fillRect(0, 0, 256, 256);
  for (let r = 66; r < 127; r += 1.5) {
    const k = 150 + ((r * 37) % 23) * 3;
    g.strokeStyle = `rgb(${k},${k - 5},${k - 9})`;
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = '#141414';
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const r = 78 + (i % 4) * 12;
    g.beginPath();
    g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 2.6, 0, Math.PI * 2);
    g.fill();
  }
  brakes = new THREE.CanvasTexture(cv);
  brakes.colorSpace = THREE.SRGBColorSpace;
  brakes.anisotropy = 4;
  return brakes;
}

/** Radio con nervio: ancho, hundimiento y canto cambian del buje a la garganta de la llanta. */
function spoke(angle: number, lean: number, w0: number, w1: number, dish: number): THREE.BufferGeometry {
  const N = 7;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = 0.036 + t * (RIM - 0.044);
    const w = (w0 + (w1 - w0) * t) * (1 + 0.35 * (2 * t - 1) ** 4);
    const x = 0.088 - dish * Math.cos((t * Math.PI) / 2) ** 1.3 - 0.004 * t;
    const a = angle + lean * t;
    const c = [Math.cos(a), Math.sin(a)];
    // Sección en trapecio: cara estrecha delante, base ancha detrás.
    for (const [side, depth] of [[-1, -0.03], [-0.86, -0.004], [-0.5, 0], [0.5, 0], [0.86, -0.004], [1, -0.03]]) {
      pos.push(x + depth, c[0] * r - c[1] * side * w, c[1] * r + c[0] * side * w);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < 5; j++) idx.push(i * 6 + j, i * 6 + j + 1, i * 6 + j + 7, i * 6 + j, i * 6 + j + 7, i * 6 + j + 6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  g.dispose();
  return flat;
}

function lathe(points: [number, number][], segments: number) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments).rotateZ(-Math.PI / 2);
  g.deleteAttribute('uv');
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

/** Oscurece lo hundido: en la llanta la luz solo entra por la cara de fuera. */
function shade(g: THREE.BufferGeometry, from: number, to: number) {
  const p = g.getAttribute('position');
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) out.fill(0.28 + 0.72 * THREE.MathUtils.smoothstep(p.getX(i), from, to), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

/** Cuánto sobresale el buje según el hundimiento de los radios. */
const HUB: Record<BodyDef['spokes'], number> = { cinco: 0.04, seis: 0.044, ocho: 0.034, diez: 0.036, doce: 0.05, estrella: 0.042, minilite: 0.064, bbs: 0.05 };

function rimGeometry(kind: BodyDef['spokes']) {
  const pieces: THREE.BufferGeometry[] = [];
  // Labio, garganta y buje, torneados.
  pieces.push(lathe([[RIM - 0.026, 0.05], [RIM - 0.02, 0.082], [RIM - 0.012, 0.094], [RIM - 0.002, 0.1], [RIM + 0.004, 0.106], [RIM + 0.003, 0.111], [RIM - 0.006, 0.112], [RIM - 0.014, 0.106], [RIM - 0.03, 0.02], [RIM - 0.034, -0.09]].reverse() as [number, number][], 48));
  const hub = HUB[kind];
  pieces.push(lathe([[0.062, 0.02], [0.064, hub + 0.008], [0.058, hub + 0.014], [0.034, hub + 0.012], [0.03, hub + 0.004], [0.0001, hub + 0.004]], 24));
  const turn = Math.PI * 2;
  const even = (n: number, w0: number, w1: number, dish: number) => { for (let i = 0; i < n; i++) pieces.push(spoke((i / n) * turn, 0, w0, w1, dish)); };
  if (kind === 'cinco') even(5, 0.03, 0.024, 0.045);
  else if (kind === 'seis') even(6, 0.021, 0.03, 0.04);
  else if (kind === 'ocho') even(8, 0.0145, 0.013, 0.05);
  else if (kind === 'doce') even(12, 0.0085, 0.0095, 0.034);
  // Radios cortos y anchos que se abren hacia la llanta, casi sin hundir.
  else if (kind === 'minilite') even(8, 0.013, 0.031, 0.018);
  else if (kind === 'diez') for (let i = 0; i < 5; i++) for (const k of [-1, 1]) pieces.push(spoke((i / 5) * turn + k * 0.13, k * 0.06, 0.012, 0.0105, 0.046));
  // Cinco brazos que se parten en dos.
  else if (kind === 'estrella') for (let i = 0; i < 5; i++) for (const k of [-1, 1]) pieces.push(spoke((i / 5) * turn + k * 0.02, k * 0.27, 0.014, 0.011, 0.042));
  else for (let i = 0; i < 15; i++) for (const k of [-1, 1]) pieces.push(spoke((i / 15) * turn, k * 0.42, 0.0055, 0.0055, 0.04));
  const g = mergeGeometries(pieces)!;
  pieces.forEach((p) => p.dispose());
  shade(g, -0.02, 0.075);
  return g;
}

/** Pinza de cuatro pistones que abraza el disco por detrás. */
function caliperGeometry() {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.187, -0.42, 0.42, false);
  s.absarc(0, 0, 0.105, 0.36, -0.36, true);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.062, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 10 });
  // Abierta hacia atrás del coche, con la cara plana mirando afuera.
  return g.translate(0, 0, -0.031).rotateY(Math.PI / 2);
}

type Std = (color: THREE.ColorRepresentation, opts?: THREE.MeshPhysicalMaterialParameters) => THREE.MeshPhysicalMaterial;

export interface Wheels {
  wheels: THREE.Group[];
  /** Goma y llanta, para ensuciarlas. */
  rubber: THREE.MeshPhysicalMaterial;
  rim: THREE.MeshPhysicalMaterial;
  steel: THREE.MeshPhysicalMaterial;
}

/** Cuatro ruedas completas. Cada grupo gira con la rueda; la pinza deshace el giro y se queda en su sitio. */
export function createWheels(spokes: BodyDef['spokes'], colour: string, ghost: boolean, std: Std, track: <T extends { dispose(): void }>(x: T) => T, calipers = '#a3140f'): Wheels {
  const maps = ghost ? null : rubberMaps();
  const tyreGeo = track(new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 48).rotateZ(-Math.PI / 2));
  const rimGeo = track(rimGeometry(spokes));
  const disc = track(new THREE.CylinderGeometry(0.178, 0.178, 0.026, 36).rotateZ(Math.PI / 2));
  const nuts = track(mergeGeometries(Array.from({ length: 5 }, (_, k) => new THREE.CylinderGeometry(0.0085, 0.0095, 0.02, 6).rotateZ(Math.PI / 2).translate(0, Math.cos(k * 1.2566) * 0.046, Math.sin(k * 1.2566) * 0.046)))!);
  const cap = track(new THREE.CylinderGeometry(0.02, 0.024, 0.016, 18).rotateZ(Math.PI / 2));
  const clamp = track(caliperGeometry());
  const tyre = std('#ffffff', maps ? { map: maps.map, bumpMap: maps.relief, bumpScale: 3, roughness: 0.86, metalness: 0 } : { color: '#1c1d1f', roughness: 0.88, metalness: 0 });
  const rim = std(colour, { roughness: 0.28, metalness: 0.5, clearcoat: 0.8, clearcoatRoughness: 0.1, vertexColors: true, side: THREE.DoubleSide });
  const steel = std('#ffffff', { map: ghost ? null : brakeMap(), roughness: 0.34, metalness: 0.9 });
  const bolt = std('#b4bac0', { roughness: 0.25, metalness: 0.95 });
  const black = std('#131417', { roughness: 0.5, metalness: 0.3 });
  const red = std(calipers, { roughness: 0.35, metalness: 0.2, clearcoat: 0.6 });
  const face = HUB[spokes] + 0.014;

  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const wheel = new THREE.Group();
    wheel.rotation.order = 'YXZ';
    const hub = new THREE.Group();
    hub.rotation.y = i % 2 ? Math.PI : 0; // izquierda = +X
    wheel.add(hub);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = hub) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = !ghost && g === tyreGeo;
      parent.add(mesh);
      return mesh;
    };
    part(tyreGeo, tyre);
    part(rimGeo, rim);
    if (!ghost) {
      part(disc, steel, -0.012);
      part(cap, black, face + 0.004);
      part(nuts, bolt, face + 0.004);
      const still = new THREE.Group();
      wheel.add(still);
      const c = part(clamp, red, 0, 0, 0, still);
      c.position.x = i % 2 ? 0.012 : -0.012;
      if (i > 1) c.rotation.x = Math.PI; // delante va por detrás del eje; detrás, por delante
      wheel.updateMatrix = function (this: THREE.Group) {
        still.rotation.x = -this.rotation.x;
        THREE.Object3D.prototype.updateMatrix.call(this);
      };
    }
    wheels.push(wheel);
  }
  return { wheels, rubber: tyre, rim, steel };
}
