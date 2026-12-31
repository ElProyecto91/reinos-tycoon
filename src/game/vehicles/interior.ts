import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from './body/types';

/**
 * Habitáculo y tripulación modelados en Blender (tools/blender/habitaculo.py): una sola malla y un solo material.
 * Cada vértice sabe quién lo mueve, y el giro del volante, de los brazos y de los cascos se hace en la tarjeta gráfica.
 */
interface Meta {
  vertices: number;
  indices: number;
  min: number[];
  max: number[];
  pos: number;
  normal: number;
  uv: number;
  color: number;
  mov: number;
  tris: number;
  volante: { centro: number[]; eje: number[] };
  cuellos: number[][];
  /** Centro (x, y, z), inclinación, ancho y alto de cada pantalla. */
  pantallas: number[][];
}

interface Source {
  meta: Meta;
  geometry: THREE.BufferGeometry;
  map: THREE.Texture;
}

export interface Crew {
  mesh: THREE.Mesh;
  /** Volante (rad), y giro y cabeceo de los dos cascos. */
  pose(wheel: number, yaw: number, nod: number, reading: number): void;
  /** Desde dentro, la cabeza de quien conduce no debe tapar la vista. */
  hideDriver(hidden: boolean): void;
  /** Marcha, km/h, régimen (0-1) y metros recorridos, en las pantallas del salpicadero. */
  dash(gear: number, speed: number, rev: number, metres: number): void;
  dispose(): void;
}

let source: Promise<Source> | undefined;

async function load(): Promise<Source> {
  const base = `${import.meta.env.BASE_URL}coches/interior`;
  const [meta, bin, map] = await Promise.all([
    fetch(`${base}.json`).then((r) => (r.ok ? (r.json() as Promise<Meta>) : Promise.reject(new Error(`interior.json: ${r.status}`)))),
    fetch(`${base}.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`interior.bin: ${r.status}`)))),
    new THREE.TextureLoader().loadAsync(`${base}.webp`),
  ]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const n = meta.vertices;
  const g = new THREE.BufferGeometry();
  // Se guardan cuantizados: la mitad de memoria que en coma flotante.
  g.setAttribute('position', new THREE.BufferAttribute(new Uint16Array(bin, meta.pos, n * 3), 3, true));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, meta.normal, n * 3), 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin, meta.uv, n * 2), 2, true));
  g.setAttribute('tone', new THREE.BufferAttribute(new Uint8Array(bin, meta.color, n * 4), 4, true));
  g.setAttribute('mov', new THREE.BufferAttribute(new Uint8Array(bin, meta.mov, n * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, meta.tris, meta.indices), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 1);
  return { meta, geometry: g, map };
}

/** La malla y la lámina se comparten entre coches; cada uno lleva su material. */
const shared = () => (source ??= load().catch((e: unknown) => {
  source = undefined; // se vuelve a intentar con el siguiente coche
  throw e;
}));

const ROTATE = `
  vec3 spin(vec3 v, vec3 k, float a) { float c = cos(a); return v * c + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - c); }`;

export async function loadCrew(look: Look, gone: () => boolean): Promise<Crew | null> {
  const { meta, geometry, map } = await shared();
  if (gone()) return null;
  const v3 = (a: number[]) => new THREE.Vector3(...a);
  const lo = v3(meta.min);
  const size = v3(meta.max).sub(lo);
  const u = {
    boxMin: { value: lo }, boxSize: { value: size },
    hub: { value: v3(meta.volante.centro) }, axle: { value: v3(meta.volante.eje) },
    neckA: { value: v3(meta.cuellos[0]) }, neckB: { value: v3(meta.cuellos[1]) },
    /** Volante, giro del piloto, cabeceo del piloto y cabeceo del copiloto. */
    act: { value: new THREE.Vector4() }, hide: { value: 0 },
    suit: { value: new THREE.Color(look.suit || '#1d2f57') }, helmet: { value: new THREE.Color(look.helmet || '#e6e6e2') },
  };
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 tone; attribute vec4 mov;
        uniform vec3 boxMin, boxSize, hub, axle, neckA, neckB; uniform vec4 act; uniform float hide;
        varying vec4 vTone; varying float vKind;${ROTATE}`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize(normal);
        objectNormal = spin(objectNormal, axle, act.x * mov.x);
        objectNormal = spin(spin(objectNormal, vec3(1.0, 0.0, 0.0), act.z * mov.y), vec3(0.0, 1.0, 0.0), act.y * mov.y);
        objectNormal = spin(spin(objectNormal, vec3(1.0, 0.0, 0.0), act.w * mov.z), vec3(0.0, 1.0, 0.0), act.y * 0.5 * mov.z);`)
      .replace('#include <begin_vertex>', `vTone = tone; vKind = mov.w * 5.1;
        vec3 transformed = boxMin + position * boxSize;
        transformed = hub + spin(transformed - hub, axle, act.x * mov.x);
        transformed = neckA + spin(spin(transformed - neckA, vec3(1.0, 0.0, 0.0), act.z * mov.y), vec3(0.0, 1.0, 0.0), act.y * mov.y);
        transformed = neckB + spin(spin(transformed - neckB, vec3(1.0, 0.0, 0.0), act.w * mov.z), vec3(0.0, 1.0, 0.0), act.y * 0.5 * mov.z);
        if (hide * mov.y > 0.05) transformed = neckA;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 suit, helmet; varying vec4 vTone; varying float vKind;')
      .replace('#include <map_fragment>', `vec4 texel = texture2D(map, vMapUv);
        float kind = floor(vKind + 0.5);
        float tint = clamp((1.0 - texel.a) / 0.608, 0.0, 1.0) * step(0.5, kind) * step(kind, 2.5);
        diffuseColor.rgb = texel.rgb * vTone.rgb * vTone.rgb * mix(vec3(1.0), kind > 1.5 ? helmet : suit, tint);
        float occluded = vTone.a;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kind == 2.0 ? 0.22 : kind == 3.0 ? 0.34 : kind == 4.0 ? 0.2 : kind == 5.0 ? 0.6 : 0.82;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kind == 3.0 ? 0.85 : 0.0;')
      .replace('#include <emissivemap_fragment>', 'if (kind == 4.0) totalEmissiveRadiance += diffuseColor.rgb * 0.9;')
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= occluded; reflectedLight.indirectSpecular *= occluded * occluded;
        reflectedLight.directSpecular *= smoothstep(0.2, 0.7, occluded); reflectedLight.directDiffuse *= 0.5 + 0.5 * occluded;`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // la caja real está en el sombreador; el coche siempre va en escena
  const screens = new Screens(meta.pantallas);
  mesh.add(screens.mesh);
  return {
    mesh,
    dash: (gear, speed, rev, metres) => screens.show(gear, speed, rev, metres),
    dispose: () => {
      material.dispose();
      screens.dispose();
    },
    pose: (wheel, yaw, nod, reading) => u.act.value.set(wheel, yaw, nod, reading),
    hideDriver: (hidden) => { u.hide.value = hidden ? 1 : 0; },
  };
}

/** Pantalla del piloto (marcha, velocidad, luces de cambio) y cuentametros del copiloto, sobre un solo lienzo. */
class Screens {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private shown = '';

  constructor(places: number[][]) {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 192;
    this.ctx = cv.getContext('2d')!;
    this.map = new THREE.CanvasTexture(cv);
    this.map.colorSpace = THREE.SRGBColorSpace;
    const rows = [[1 / 3, 1], [0, 1 / 3]];
    const parts = places.map(([x, y, z, tilt, w, h], i) => {
      const g = new THREE.PlaneGeometry(w, h).rotateY(Math.PI).rotateX(tilt).translate(x, y, z);
      const uv = g.getAttribute('uv');
      const [a, b] = rows[i];
      for (let k = 0; k < uv.count; k++) uv.setXY(k, i ? uv.getX(k) * 0.5 : uv.getX(k), a + uv.getY(k) * (b - a));
      return g;
    });
    const g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.map, color: '#c8c8c8' }));
    this.show(0, 0, 0, 0);
  }

  show(gear: number, speed: number, rev: number, metres: number) {
    const leds = Math.round(THREE.MathUtils.clamp((rev - 0.35) / 0.6, 0, 1) * 14);
    const key = [gear, Math.round(speed), leds, Math.floor(metres / 10)].join();
    if (key === this.shown) return;
    this.shown = key;
    const g = this.ctx;
    const text = (s: string, x: number, y: number, size: number, color: string) => {
      g.font = `italic 800 ${size}px "Barlow Condensed", sans-serif`;
      g.fillStyle = color;
      g.fillText(s, x, y);
    };
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#04060a';
    g.fillRect(0, 0, 256, 192);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i >= leds ? '#141a20' : i < 7 ? '#27d65a' : i < 11 ? '#f2c21b' : '#ff2a1a';
      g.fillRect(10 + i * 17, 8, 13, 15);
    }
    text(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), 128, 78, 100, '#ffffff');
    text(String(Math.round(speed)), 46, 70, 50, '#ffffff');
    text('KM/H', 46, 104, 19, '#7fbfff');
    text('88°', 210, 56, 32, '#5be27a');
    text('AGUA', 210, 78, 15, '#8c96a0');
    text('4,8 BAR', 210, 108, 24, '#f2c21b');
    text((metres / 1000).toFixed(2).replace('.', ','), 64, 156, 50, '#ff7a22');
    text('KM TRAMO', 64, 183, 14, '#b8571a');
    this.map.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.map.dispose();
  }
}
