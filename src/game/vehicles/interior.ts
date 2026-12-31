import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from './body/types';

/**
 * Habitáculo y tripulación modelados en Blender (tools/blender/habitaculo.py): una sola malla y un solo material.
 * Cada vértice sabe quién lo mueve, y el giro del volante, de los brazos y de los cascos se hace en la tarjeta gráfica.
 */
/** Segundos en los que pasa algo que se oye o cambia el plano. */
export interface Moments { portazo: number; cabina: number; casco: number; cierre: number; notas: number; hoja: number }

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
  hueso: number;
  peso: number;
  /** Fotogramas de la subida al coche (tools/blender/subida.py): giro y posición de cada hueso. */
  subida: { cada: number; huesos: number; fotogramas: number; datos: number; momentos: Moments };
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
  film: Int16Array;
}

export interface Crew {
  mesh: THREE.Mesh;
  /** Volante (rad), y giro y cabeceo de los dos cascos. */
  pose(wheel: number, yaw: number, nod: number, reading: number): void;
  /**
   * Coloca a la tripulación en un segundo de la subida al coche, y devuelve cuánto está abierta la puerta (rad).
   * Con `null` vuelve a la postura de conducir. `light`: luz de techo.
   */
  board(t: number | null, light?: number): number;
  /** Eje de la puerta de este coche, para que su panel interior gire con la chapa. */
  readonly hinge: THREE.Vector3;
  readonly moments: Moments;
  readonly boardTime: number;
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
  const who = new THREE.BufferAttribute(new Uint8Array(bin, meta.hueso, n * 4), 4);
  g.setAttribute('hueso', who);
  g.setAttribute('peso', new THREE.BufferAttribute(new Uint8Array(bin, meta.peso, n * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, meta.tris, meta.indices), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 1);
  const { subida: film } = meta;
  return { meta, geometry: g, map, film: new Int16Array(bin, film.datos, film.huesos * film.fotogramas * 7) };
}

/** La malla y la lámina se comparten entre coches; cada uno lleva su material. */
const shared = () => (source ??= load().catch((e: unknown) => {
  source = undefined; // se vuelve a intentar con el siguiente coche
  throw e;
}));

const ONE = new THREE.Vector3(1, 1, 1);
const ROTATE = `
  vec3 spin(vec3 v, vec3 k, float a) { float c = cos(a); return v * c + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - c); }`;

/** Mientras suben, cada vértice sigue a sus huesos; al conducir, este código no se ejecuta. */
const SKIN_HEAD = `
  attribute vec4 hueso, peso; uniform highp sampler2D bones; uniform float aboard; uniform vec3 boxMin, boxSize;
  mat4 boneAt(float b) { int y = int(b + 0.5); vec4 a = texelFetch(bones, ivec2(0, y), 0), c = texelFetch(bones, ivec2(1, y), 0), d = texelFetch(bones, ivec2(2, y), 0);
    return mat4(a.x, c.x, d.x, 0.0, a.y, c.y, d.y, 0.0, a.z, c.z, d.z, 0.0, a.w, c.w, d.w, 1.0); }
  mat4 carried() { mat4 m = boneAt(hueso.x) * peso.x; if (peso.y > 0.0) m += boneAt(hueso.y) * peso.y; if (peso.z > 0.0) m += boneAt(hueso.z) * peso.z; if (peso.w > 0.0) m += boneAt(hueso.w) * peso.w; return m; }`;

export async function loadCrew(look: Look, gone: () => boolean): Promise<Crew | null> {
  const { meta, geometry, map, film } = await shared();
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
  const { huesos, fotogramas, cada, momentos } = meta.subida;
  const poses = new THREE.DataTexture(new Float32Array(huesos * 12), 3, huesos, THREE.RGBAFormat, THREE.FloatType);
  const bones = { bones: { value: poses }, aboard: { value: 0 }, dome: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, bones);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 tone; attribute vec4 mov;
        uniform vec3 hub, axle, neckA, neckB; uniform vec4 act; uniform float hide;
        varying vec4 vTone; varying float vKind;${SKIN_HEAD}${ROTATE}`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize(normal);
        objectNormal = spin(objectNormal, axle, act.x * mov.x);
        objectNormal = spin(spin(objectNormal, vec3(1.0, 0.0, 0.0), act.z * mov.y), vec3(0.0, 1.0, 0.0), act.y * mov.y);
        objectNormal = spin(spin(objectNormal, vec3(1.0, 0.0, 0.0), act.w * mov.z), vec3(0.0, 1.0, 0.0), act.y * 0.5 * mov.z);
        bool lifted = aboard > 0.5 && peso.x > 0.0;
        mat4 carry = mat4(1.0);
        if (lifted) { carry = carried(); objectNormal = mat3(carry) * normalize(normal); }`)
      .replace('#include <begin_vertex>', `vTone = tone; vKind = mov.w * 5.1;
        vec3 transformed = boxMin + position * boxSize;
        transformed = hub + spin(transformed - hub, axle, act.x * mov.x);
        transformed = neckA + spin(spin(transformed - neckA, vec3(1.0, 0.0, 0.0), act.z * mov.y), vec3(0.0, 1.0, 0.0), act.y * mov.y);
        transformed = neckB + spin(spin(transformed - neckB, vec3(1.0, 0.0, 0.0), act.w * mov.z), vec3(0.0, 1.0, 0.0), act.y * 0.5 * mov.z);
        if (hide * mov.y > 0.05) transformed = neckA;
        if (lifted) transformed = (carry * vec4(boxMin + position * boxSize, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 suit, helmet; uniform float dome; varying vec4 vTone; varying float vKind;')
      .replace('#include <map_fragment>', `vec4 texel = texture2D(map, vMapUv);
        float kind = floor(vKind + 0.5);
        float tint = clamp((1.0 - texel.a) / 0.608, 0.0, 1.0) * step(0.5, kind) * step(kind, 2.5);
        diffuseColor.rgb = texel.rgb * vTone.rgb * vTone.rgb * mix(vec3(1.0), kind > 1.5 ? helmet : suit, tint);
        float occluded = vTone.a;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kind == 2.0 ? 0.22 : kind == 3.0 ? 0.34 : kind == 4.0 ? 0.2 : kind == 5.0 ? 0.6 : 0.82;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kind == 3.0 ? 0.85 : 0.0;')
      .replace('#include <emissivemap_fragment>', `if (kind == 4.0) totalEmissiveRadiance += diffuseColor.rgb * 0.9;
        // Luz de techo encendida mientras suben, más viva en lo que mira hacia arriba.
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.86, 0.66) * dome * occluded * (0.55 + 0.45 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= occluded; reflectedLight.indirectSpecular *= occluded * occluded;
        reflectedLight.directSpecular *= smoothstep(0.2, 0.7, occluded); reflectedLight.directDiffuse *= 0.5 + 0.5 * occluded;`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // la caja real está en el sombreador; el coche siempre va en escena
  // Fuera del coche también dan sombra, con la misma postura.
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bones, { boxMin: u.boxMin, boxSize: u.boxSize });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${SKIN_HEAD}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = boxMin + position * boxSize; if (peso.x > 0.0) transformed = (carried() * vec4(transformed, 1.0)).xyz;');
  };
  mesh.customDepthMaterial = depth;
  const [q0, q1, move, m4] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Matrix4()];
  const hinge = new THREE.Vector3();
  const arm = new THREE.Vector3();
  const board: Crew['board'] = (t, light = 0) => {
    bones.dome.value = t === null ? 0 : light;
    bones.aboard.value = t === null ? 0 : 1;
    mesh.castShadow = t !== null;
    if (t === null) return 0;
    const f = THREE.MathUtils.clamp(t / cada, 0, fotogramas - 1);
    const a = Math.min(fotogramas - 2, Math.floor(f));
    const k = f - a;
    const out = poses.image.data as Float32Array;
    let door = 0;
    for (let b = 0; b < huesos; b++) {
      const i = (b * fotogramas + a) * 7;
      const seen = film[i + 3] || film[i] || film[i + 1] || film[i + 2];
      if (!seen) { out.fill(0, b * 12, b * 12 + 12); continue; }
      q0.set(film[i], film[i + 1], film[i + 2], film[i + 3]).normalize();
      q0.slerp(q1.set(film[i + 7], film[i + 8], film[i + 9], film[i + 10]).normalize(), k);
      // Las posiciones vienen en cuartos de metro.
      const at = (n: number) => ((film[i + n] * (1 - k) + film[i + 7 + n] * k) / 32767) * 4;
      move.set(at(4), at(5), at(6));
      if (b === huesos - 2 && hinge.lengthSq()) {
        arm.copy(hinge);
        // En un coche más ancho que el habitáculo, el panel se arrima a la chapa en cuanto se abre.
        arm.x -= Math.max(0, hinge.x - 0.76) * Math.min(1, Math.abs(q0.y) * 6);
        move.copy(hinge).sub(arm.applyQuaternion(q0));
      }
      const e = m4.compose(move, q0, ONE).elements;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[b * 12 + r * 4 + c] = e[c * 4 + r];
      if (b === huesos - 2) door = 2 * Math.asin(Math.abs(q0.y));
    }
    poses.needsUpdate = true;
    return door;
  };
  const screens = new Screens(meta.pantallas);
  mesh.add(screens.mesh);
  return {
    mesh,
    board,
    hinge,
    moments: momentos,
    boardTime: (fotogramas - 1) * cada,
    dash: (gear, speed, rev, metres) => screens.show(gear, speed, rev, metres),
    dispose: () => {
      material.dispose();
      depth.dispose();
      poses.dispose();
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
