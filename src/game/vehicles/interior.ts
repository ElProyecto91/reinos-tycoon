import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from './body/types';
import { grainTexture, outsideShadow, SUNLIT, type CabinKind, type CabinLight } from './cabin';

/**
 * Habitáculos y tripulación modelados en Blender (tools/blender/habitaculo.py): una sola malla y un solo material.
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
  /** Tramos del índice [desde, cuántos]: común, moderno, de serie y clásico; y otra vez, en sus piezas finas. */
  capas: [number, number][];
  /** Centro (x, y, z), inclinación, ancho, alto y clase (0 relojes, 1 cuentametros) de cada pantalla, por habitáculo. */
  pantallas: number[][][];
}

interface Source {
  meta: Meta;
  /** Una geometría por habitáculo: comparten vértices y cambia el índice. */
  geometry: THREE.BufferGeometry[];
  /** Índices que no son piezas finas: lo que se dibuja desde fuera. */
  plain: number[];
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
  /** Asientos vacíos: nadie se queda dentro mientras el coche está en el taller. */
  empty(): void;
  /** Ajuste a la anchura y altura de cada techo, y dónde queda. */
  fit(wide: number, tall: number, z: number): void;
  /** Marcha, km/h, vueltas, corte y metros recorridos, en los relojes del salpicadero. */
  dash(gear: number, speed: number, rpm: number, redline: number, metres: number): void;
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
  const all = new Uint16Array(bin, meta.tris, meta.indices);
  const plain: number[] = [];
  const geometry = [1, 2, 3].map((k) => {
    const cut = [0, k, 4, 4 + k].map((i) => all.subarray(meta.capas[i][0], meta.capas[i][0] + meta.capas[i][1]));
    const index = new Uint16Array(cut.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of cut) { index.set(c, at); at += c.length; }
    plain.push(cut[0].length + cut[1].length);
    const v = new THREE.BufferGeometry();
    for (const name of Object.keys(g.attributes)) v.setAttribute(name, g.getAttribute(name));
    v.setIndex(new THREE.BufferAttribute(index, 1));
    v.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 1);
    return v;
  });
  const { subida: film } = meta;
  return { meta, geometry, plain, map, film: new Int16Array(bin, film.datos, film.huesos * film.fotogramas * 7) };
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

/** Rugosidad, metal, capa de grano, repeticiones por metro y relieve de cada material (los tipos de habitaculo.py). */
const FINISH = [
  [0.76, 0, 0, 20, 0.55], [0.86, 0, 1, 36, 0.4], [0.2, 0, -1, 1, 0], [0.32, 0.9, 0, 24, 0.12], [0.3, 0, -1, 1, 0], [0.6, 0, -1, 1, 0], [0.98, 0, 2, 17, 0.8],
  [0.54, 0, 3, 13, 0.85], [0.3, 0, 4, 10, 0.25], [0.88, 0, 0, 34, 1], [0.4, 0, 0, 18, 0.1], [0.72, 0, 5, 26, 0.6], [0.04, 1, -1, 1, 0],
];
const glsl = (n: number) => FINISH.map((f) => f[n].toFixed(3)).join();

export async function loadCrew(look: Look, kind: CabinKind, light: CabinLight, gone: () => boolean): Promise<Crew | null> {
  const { meta, geometry: cabins, plain, map, film } = await shared();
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
    fitBy: { value: new THREE.Vector3(1, 1, 1) }, fitAt: { value: new THREE.Vector3() }, grain: { value: grainTexture() },
    suit: { value: new THREE.Color(look.suit || '#1d2f57') }, helmet: { value: new THREE.Color(look.helmet || '#e6e6e2') },
  };
  const { huesos, fotogramas, cada, momentos } = meta.subida;
  const poses = new THREE.DataTexture(new Float32Array(huesos * 12), 3, huesos, THREE.RGBAFormat, THREE.FloatType);
  const bones = { bones: { value: poses }, aboard: { value: 0 }, dome: { value: 0 }, ajar: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, bones, light.uniforms);
    shader.vertexShader = outsideShadow(shader.vertexShader)
      .replace('#include <common>', `#include <common>
        attribute vec4 tone; attribute vec4 mov;
        uniform vec3 hub, axle, neckA, neckB; uniform vec4 act; uniform float hide;
        uniform vec3 fitBy, fitAt; uniform float doorEnd, ajar; varying float vDoor;
        varying vec4 vTone; varying float vKind; varying vec3 vCabin, vRest, vRestN;${SKIN_HEAD}${ROTATE}`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize(normal);
        objectNormal = spin(objectNormal, axle, act.x * mov.x);
        objectNormal = spin(spin(objectNormal, vec3(1.0, 0.0, 0.0), act.z * mov.y), vec3(0.0, 1.0, 0.0), act.y * mov.y);
        objectNormal = spin(spin(objectNormal, vec3(1.0, 0.0, 0.0), act.w * mov.z), vec3(0.0, 1.0, 0.0), act.y * 0.5 * mov.z);
        bool lifted = aboard > 0.5 && peso.x > 0.0;
        mat4 carry = mat4(1.0);
        if (lifted) { carry = carried(); objectNormal = mat3(carry) * normalize(normal); }`)
      .replace('#include <begin_vertex>', `vTone = tone; vKind = mov.w * 12.75; vRest = boxMin + position * boxSize; vRestN = normal;
        vec3 transformed = boxMin + position * boxSize;
        transformed = hub + spin(transformed - hub, axle, act.x * mov.x);
        transformed = neckA + spin(spin(transformed - neckA, vec3(1.0, 0.0, 0.0), act.z * mov.y), vec3(0.0, 1.0, 0.0), act.y * mov.y);
        transformed = neckB + spin(spin(transformed - neckB, vec3(1.0, 0.0, 0.0), act.w * mov.z), vec3(0.0, 1.0, 0.0), act.y * 0.5 * mov.z);
        if (hide * mov.y > 0.05) transformed = neckA;
        if (hide > 1.5 && peso.x > 0.0 && abs(hueso.x - ${huesos - 2}.0) > 0.5) transformed = neckA - vec3(0.0, 0.6, 0.0);
        if (lifted) transformed = (carry * vec4(boxMin + position * boxSize, 1.0)).xyz;
        vDoor = lifted && ajar > 0.5 && abs(hueso.x - ${huesos - 2}.0) < 0.5 ? fitAt.z + vRest.z - doorEnd : 1.0;
        vCabin = fitAt + transformed * fitBy;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 suit, helmet; uniform float dome, aboard; uniform highp sampler2DArray grain;
        varying vec4 vTone; varying float vKind, vDoor; varying vec3 vRest, vRestN;${SUNLIT}
        const float ROUGH[13] = float[13](${glsl(0)}); const float METAL[13] = float[13](${glsl(1)}); const float LAYER[13] = float[13](${glsl(2)});
        const float TILES[13] = float[13](${glsl(3)}); const float DEPTH[13] = float[13](${glsl(4)});`)
      .replace('#include <map_fragment>', `if (vDoor < 0.0) discard;
        vec4 texel = texture2D(map, vMapUv);
        int kind = int(vKind + 0.5);
        float tint = clamp((1.0 - texel.a) / 0.608, 0.0, 1.0) * float(kind == 1 || kind == 2);
        diffuseColor.rgb = texel.rgb * vTone.rgb * vTone.rgb * mix(vec3(1.0), kind == 2 ? helmet : suit, tint);
        float occluded = vTone.a * vTone.a;
        // La luz está calculada para la postura de conducir: mientras se mueven, se suaviza.
        if (aboard > 0.5) occluded = 0.3 + 0.7 * occluded;
        // Grano del material, proyectado según hacia dónde mira cada cara.
        vec3 face = abs(vRestN);
        vec2 grainUv = (face.x > face.y && face.x > face.z ? vRest.zy : face.y > face.z ? vRest.xz : vRest.xy) * TILES[kind];
        vec4 fibre = LAYER[kind] < 0.0 ? vec4(0.5) : texture(grain, vec3(grainUv, LAYER[kind]));
        if (kind != 4) diffuseColor.rgb *= fibre.b * 2.0 * (0.8 + 0.4 * texture(grain, vec3(grainUv * 0.11, 2.0)).b);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(ROUGH[kind] + fibre.a - 0.5, 0.03, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = METAL[kind];')
      .replace('#include <normal_fragment_maps>', `vec3 qa = dFdx(-vViewPosition), qb = dFdy(-vViewPosition);
        vec2 sa = dFdx(grainUv), sb = dFdy(grainUv);
        vec3 pa = cross(normal, qa), pb = cross(qb, normal), along = pb * sa.x + pa * sb.x, over = pb * sa.y + pa * sb.y;
        float reach = max(dot(along, along), dot(over, over));
        vec2 bump = (fibre.xy * 2.0 - 1.0) * DEPTH[kind];
        if (reach > 0.0) normal = normalize(normal + (along * bump.x + over * bump.y) * inversesqrt(reach));`)
      .replace('#include <emissivemap_fragment>', `if (kind == 4) totalEmissiveRadiance += diffuseColor.rgb * 0.9;
        // Luz de techo encendida mientras suben, más viva en lo que mira hacia arriba.
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.86, 0.66) * dome * (0.3 + 0.7 * occluded) * (0.55 + 0.45 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));`)
      .replace('#include <aomap_fragment>', `float beam = aboard > 0.5 ? 1.0 : cabinSun();
        // Pelusa del flocado y del ante: se aclara de refilón.
        if (kind == 6) reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0) * reflectedLight.indirectDiffuse * 5.0;
        reflectedLight.directDiffuse *= beam * (0.6 + 0.4 * occluded); reflectedLight.directSpecular *= beam;
        reflectedLight.indirectDiffuse *= 0.24 + 2.4 * occluded;
        reflectedLight.indirectSpecular *= mix(occluded, 0.35 + 0.65 * occluded, metalnessFactor);`);
  };
  // Cada coche dibuja su parte del índice; las piezas finas, solo con la cámara dentro o mientras suben.
  const geometry = new THREE.BufferGeometry().copy(cabins[kind]);
  geometry.attributes = cabins[kind].attributes;
  geometry.index = cabins[kind].index;
  const near = (on: boolean) => geometry.setDrawRange(0, on ? Infinity : plain[kind]);
  near(false);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.onBeforeRender = light.aim;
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
    near(t !== null);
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
    bones.ajar.value = door > 0.01 ? 1 : 0;
    return door;
  };
  const screens = new Screens(meta.pantallas[kind], kind);
  mesh.add(screens.mesh);
  return {
    mesh,
    board,
    hinge,
    moments: momentos,
    boardTime: (fotogramas - 1) * cada,
    dash: (gear, speed, rpm, redline, metres) => screens.show(gear, speed, rpm, redline, metres),
    fit: (wide, tall, z) => {
      mesh.scale.copy(u.fitBy.value.set(wide, tall, 1));
      mesh.position.copy(u.fitAt.value.set(0, 0, z));
    },
    dispose: () => {
      // Los vértices son de todos los coches: solo se suelta lo propio.
      material.dispose();
      depth.dispose();
      poses.dispose();
      screens.dispose();
    },
    pose: (wheel, yaw, nod, reading) => u.act.value.set(wheel, yaw, nod, reading),
    empty: () => { u.hide.value = 2; },
    hideDriver: (hidden) => { if (u.hide.value < 2) u.hide.value = hidden ? 1 : 0; if (!bones.aboard.value) near(hidden); },
  };
}

/** Relojes del piloto (pantalla o esferas, según el coche) y cuentametros del copiloto, sobre un solo lienzo. */
class Screens {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private face?: HTMLCanvasElement;
  private shown = '';
  private last = 0;

  constructor(places: number[][], private readonly kind: CabinKind) {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 320;
    this.ctx = cv.getContext('2d')!;
    this.map = new THREE.CanvasTexture(cv);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 4;
    const parts = places.map(([x, y, z, tilt, w, h, trip]) => {
      const g = new THREE.PlaneGeometry(w, h).rotateY(Math.PI).rotateX(tilt).translate(x, y, z);
      const uv = g.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setXY(k, trip ? uv.getX(k) * 0.625 : uv.getX(k), trip ? uv.getY(k) * 0.4 : 0.4 + uv.getY(k) * 0.6);
      return g;
    });
    const g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    // Las esferas se leen con la luz del día; la pantalla brilla por sí misma.
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.map, color: kind ? '#a8a8a8' : '#c8c8c8' }));
    this.show(0, 0, 0, 7500, 0);
  }

  show(gear: number, speed: number, rpm: number, redline: number, metres: number) {
    const now = performance.now();
    if (this.shown && now - this.last < 40) return; // 25 veces por segundo bastan
    const rev = rpm / redline;
    const key = [gear, Math.round(speed), Math.round(rev * 100), Math.floor(metres / 10)].join();
    if (key === this.shown) return;
    this.shown = key;
    this.last = now;
    const g = this.ctx;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#04060a';
    g.fillRect(0, 0, 512, 320);
    const label = gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear);
    if (this.kind) this.dials(label, speed, rpm, redline);
    else this.digital(label, speed, rev);
    // Cuentametros: metros de tramo, en ámbar.
    g.fillStyle = '#120b05';
    g.fillRect(0, 192, 320, 128);
    this.text((metres / 1000).toFixed(2).replace('.', ','), 150, 248, 98, '#ff7a22');
    this.text('KM', 286, 268, 32, '#b8571a');
    this.text('TRAMO', 160, 307, 21, '#b8571a');
    this.map.needsUpdate = true;
  }

  private text(s: string, x: number, y: number, size: number, color: string, g = this.ctx) {
    g.font = `italic 800 ${size}px "Barlow Condensed", sans-serif`;
    g.fillStyle = color;
    g.fillText(s, x, y);
  }

  private digital(gear: string, speed: number, rev: number) {
    const g = this.ctx;
    const lit = THREE.MathUtils.clamp((rev - 0.3) / 0.68, 0, 1) * 24;
    for (let i = 0; i < 24; i++) {
      g.fillStyle = i >= lit ? '#151b22' : i < 12 ? '#27d65a' : i < 19 ? '#f2c21b' : '#ff2a1a';
      g.fillRect(12 + i * 20.5, 10, 16, 14 + i * 0.7);
    }
    g.fillStyle = rev > 0.95 ? '#5c120c' : '#10151b';
    g.fillRect(196, 42, 120, 142);
    this.text(gear, 254, 116, 158, '#ffffff');
    this.text(String(Math.round(speed)), 98, 92, 88, '#ffffff');
    this.text('KM/H', 98, 146, 30, '#7fbfff');
    g.fillStyle = '#26303a';
    for (const y of [86, 132]) g.fillRect(334, y, 166, 2);
    for (const [name, value, y, c] of [['AGUA', '88°', 64, '#5be27a'], ['ACEITE', '4,8', 110, '#f2c21b'], ['TURBO', (Math.max(0, rev - 0.3) * 2.1).toFixed(1).replace('.', ','), 156, '#ffffff']] as const) {
      g.textAlign = 'left';
      this.text(name, 336, y, 25, '#8c96a0');
      g.textAlign = 'right';
      this.text(value, 498, y, 38, c);
    }
    g.textAlign = 'center';
  }

  /** Cuentavueltas y velocímetro de aguja. El fondo se dibuja una vez. */
  private dials(gear: string, speed: number, rpm: number, redline: number) {
    const g = this.ctx;
    const old = this.kind === 2;
    const top = Math.ceil(redline / 1000) + 1;
    const R = 86;
    const turn = (t: number) => -2.2 + 4.4 * THREE.MathUtils.clamp(t, 0, 1.02);
    const spot = (x: number, a: number, r: number): [number, number] => [x + Math.sin(a) * r, 96 - Math.cos(a) * r];
    if (!this.face) {
      this.face = document.createElement('canvas');
      this.face.width = 512;
      this.face.height = 192;
      const f = this.face.getContext('2d')!;
      f.textAlign = 'center';
      f.textBaseline = 'middle';
      f.fillStyle = '#0b0b0c';
      f.fillRect(0, 0, 512, 192);
      const ink = old ? '#efe9d8' : '#f2f4f6';
      const dial = (x: number, count: number, step: number, each: number, red: number, name: string) => {
        f.fillStyle = old ? '#121211' : '#0e1114';
        f.beginPath();
        f.arc(x, 96, 91, 0, 7);
        f.fill();
        const n = count * each;
        for (let i = 0; i <= n; i++) {
          const a = turn(i / n), big = i % each === 0;
          f.strokeStyle = i / n >= red ? '#ff3a24' : ink;
          f.lineWidth = big ? 5 : 2.2;
          f.beginPath();
          f.moveTo(...spot(x, a, R));
          f.lineTo(...spot(x, a, big ? R - 17 : R - 9));
          f.stroke();
          if (big && (count < 10 || (i / each) % 2 === 0)) this.text(String((i / each) * step), ...spot(x, a, R - 31), count > 9 ? 19 : 25, i / n >= red ? '#ff5a40' : ink, f);
        }
        if (red < 1) {
          f.strokeStyle = '#ff3a24';
          f.lineWidth = 5;
          f.beginPath();
          f.arc(x, 96, R + 1, turn(red) - Math.PI / 2, turn(1) - Math.PI / 2);
          f.stroke();
        }
        this.text(name, x, 152, 16, '#9aa0a6', f);
      };
      dial(128, top, 1, 4, redline / 1000 / top, 'RPM ×1000');
      dial(345, 11, 20, 2, 1, 'KM/H');
      // Testigos: aceite, batería, freno y luces.
      ['#3a0d08', '#3a0d08', '#40300a', '#0d3a18'].forEach((c, i) => {
        f.fillStyle = c;
        f.beginPath();
        f.arc(478, 36 + i * 40, 11, 0, 7);
        f.fill();
      });
    }
    g.drawImage(this.face, 0, 0);
    if (!old) {
      g.fillStyle = '#1c0906';
      g.fillRect(108, 108, 40, 32);
      this.text(gear, 127, 125, 32, '#ff5a30');
    }
    const needle = (x: number, t: number) => {
      const a = turn(t);
      g.strokeStyle = old ? '#ffb01f' : '#ff4a1c';
      g.lineWidth = 5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(...spot(x, a, -16));
      g.lineTo(...spot(x, a, 72));
      g.stroke();
      g.fillStyle = '#2a2c30';
      g.beginPath();
      g.arc(x, 96, 13, 0, 7);
      g.fill();
    };
    needle(128, rpm / 1000 / top);
    needle(345, speed / 220);
    if (rpm > redline * 0.93) {
      g.fillStyle = '#ff3018';
      g.beginPath();
      g.arc(478, 36, 11, 0, 7);
      g.fill();
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.map.dispose();
  }
}
