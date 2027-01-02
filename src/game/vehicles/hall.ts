import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { Quality } from '../engine/quality';
import type { Box } from './orbit';
import { floorSign, hangingSign } from './workshopSigns';

/** Nave de asistencia hecha con tools/blender/taller.py: la luz ya viene calculada en sus láminas. */
interface Index {
  /** Luz que representa el blanco de las láminas. */
  luz: number;
  mallas: Record<string, { desde: [number, number, number]; lado: number; vertices: [number, number, number]; caras: [number, number, number] }>;
}

/** Por dónde puede moverse la cámara: dentro de la nave y sin meterse en los muebles. */
export const ROOM: Box = { min: [-5.9, 0.16, -5.5], max: [5.1, 3.3, 6.7] };
/** Paredes, para que el reflejo del suelo caiga donde toca. */
const WALLS: Box = { min: [-7.4, 0, -7], max: [11.6, 5, 7.2] };
/** Punto desde el que se fotografió el entorno. */
const SEEN = new THREE.Vector3(0, 0.8, 0);
const BRIGHT = 24;
const ROW = 16;

const url = (file: string) => `${import.meta.env.BASE_URL}taller/${file}`;

async function get(file: string): Promise<Response> {
  const r = await fetch(url(file));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r;
}

function geometry(bin: Uint8Array, m: Index['mallas'][string]): THREE.BufferGeometry {
  const [at, size, count] = m.vertices;
  const raw = new Uint8Array(count * ROW);
  MeshoptDecoder.decodeVertexBuffer(raw, count, ROW, bin.subarray(at, at + size));
  const words = new Uint16Array(raw.buffer);
  const pos = new Uint16Array(count * 4);
  const uv = new Uint16Array(count * 2);
  for (let i = 0; i < count; i++) {
    pos.set(words.subarray(i * 8, i * 8 + 3), i * 4);
    uv.set(words.subarray(i * 8 + 4, i * 8 + 6), i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  const list = new Uint8Array(m.caras[2] * 4);
  MeshoptDecoder.decodeIndexBuffer(list, m.caras[2], 4, bin.subarray(m.caras[0], m.caras[0] + m.caras[1]));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(list.buffer), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 0.9);
  return g;
}

/** Esfera del reloj de la pared, en hora: la caja va horneada en la nave y la esfera se dibuja cada minuto. */
function wallClock() {
  const face = document.createElement('canvas');
  face.width = face.height = 256;
  const c = face.getContext('2d')!;
  const map = new THREE.CanvasTexture(face);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const geometry = new THREE.CircleGeometry(0.226, 40);
  const material = new THREE.MeshBasicMaterial({ map, color: '#b9b6ae' });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(1, 2.995, -6.885);
  let shown = -1;
  const hand = (turn: number, length: number, width: number, color: string) => {
    c.save();
    c.rotate(turn * Math.PI * 2);
    c.fillStyle = color;
    c.fillRect(-width / 2, -length, width, length + 16);
    c.restore();
  };
  mesh.onBeforeRender = () => {
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    if (minute === shown) return;
    shown = minute;
    c.setTransform(1, 0, 0, 1, 128, 128);
    c.fillStyle = '#eceae2';
    c.fillRect(-128, -128, 256, 256);
    for (let i = 0; i < 60; i++) {
      c.save();
      c.rotate((i / 60) * Math.PI * 2);
      c.fillStyle = '#1a1b1d';
      c.fillRect(i % 5 ? -1 : -3.5, -116, i % 5 ? 2 : 7, i % 5 ? 8 : 20);
      c.restore();
    }
    hand(minute / 720, 62, 9, '#1a1b1d');
    hand((minute % 60) / 60, 94, 6, '#1a1b1d');
    c.fillStyle = '#c8201a';
    c.beginPath();
    c.arc(0, 0, 9, 0, 7);
    c.fill();
    map.needsUpdate = true;
  };
  return { mesh, dispose: () => { geometry.dispose(); material.dispose(); map.dispose(); } };
}

export interface Hall {
  group: THREE.Group;
  /** Lo que refleja el coche. */
  environment: THREE.Texture;
  /** Dibuja el reflejo del suelo. `hide`: lo que está pegado a él y no debe verse por debajo. */
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, hide: THREE.Object3D[]): void;
  dispose(): void;
}

/** Suelo de resina: a la luz horneada se le suma lo que refleja, más cuanto más de refilón se mira. */
function floorMaterial(map: THREE.Texture, light: number, around: THREE.Texture, mirror: THREE.Texture | null, view: THREE.Matrix4) {
  const m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(light) });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      around: { value: around }, mirror: { value: mirror }, mirrorView: { value: view }, seen: { value: SEEN },
      wallMin: { value: new THREE.Vector3(...WALLS.min) }, wallMax: { value: new THREE.Vector3(...WALLS.max) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot; varying vec4 vMirror; uniform mat4 mirrorView;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSpot = (modelMatrix * vec4(transformed, 1.0)).xyz; vMirror = mirrorView * vec4(vSpot, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSpot; varying vec4 vMirror;
        uniform sampler2D around; uniform vec3 seen; uniform vec3 wallMin; uniform vec3 wallMax;
        ${mirror ? 'uniform sampler2D mirror;' : ''}
        float speck(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
        float cloudy(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + vec2(1.0)), f.x), f.y);
        }`)
      .replace('#include <opaque_fragment>', `
        vec3 ray = normalize(vSpot - cameraPosition);
        float glance = pow(1.0 - clamp(-ray.y, 0.0, 1.0), 5.0);
        // Gastada a trozos: ni brilla igual en todas partes ni refleja como un espejo.
        float worn = cloudy(vSpot.xz * 1.7) * 0.6 + cloudy(vSpot.xz * 7.0) * 0.4;
        float polish = mix(0.5, 1.1, worn) * smoothstep(0.02, 0.3, max(outgoingLight.r, 0.12));
        ${mirror ? `vec2 wave = (vec2(cloudy(vSpot.xz * 42.0), cloudy(vSpot.zx * 42.0 + 7.0)) - 0.5) * 0.008;
        vec2 on = vMirror.xy / vMirror.w + wave;
        float soft = 1.1 + 1.6 * worn;
        vec3 image = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          vec2 off = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * 0.007 * (1.0 + worn);
          image += textureLod(mirror, on + off, soft).rgb * 0.25;
        }` : `vec3 up = vec3(ray.x, -ray.y, ray.z);
        vec3 far = max((wallMin - vSpot) / up, (wallMax - vSpot) / up);
        vec3 to = vSpot + up * min(min(far.x, far.y), far.z) - seen;
        vec2 on = vec2(atan(to.z, to.x) * 0.15915494 + 0.5, asin(normalize(to).y) * 0.31830989 + 0.5);
        vec3 image = textureLod(around, on, 2.6).rgb;
        image = image * image * ${BRIGHT.toFixed(1)};`}
        outgoingLight += min(image, vec3(6.0)) * (0.045 + 0.75 * glance) * polish;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `suelo${!!mirror}`;
  return m;
}

/** Cielo de la nave para los materiales: la foto del entorno, pasada a luz. */
function lightFrom(renderer: THREE.WebGLRenderer, around: THREE.Texture): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(5, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { around: { value: around } },
    vertexShader: 'varying vec3 vTo; void main() { vTo = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vTo; uniform sampler2D around;
      void main() { vec3 d = normalize(vTo); vec3 c = textureLod(around, vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(d.y) * 0.31830989 + 0.5), 0.0).rgb; gl_FragColor = vec4(c * c * ${BRIGHT.toFixed(1)}, 1.0); }`,
  }));
  scene.add(ball);
  const rt = pmrem.fromScene(scene, 0, 0.1, 20);
  ball.geometry.dispose();
  ball.material.dispose();
  pmrem.dispose();
  return rt;
}

export async function loadHall(renderer: THREE.WebGLRenderer, quality: Quality): Promise<Hall> {
  const fine = quality.name === 'alto';
  const loader = new THREE.TextureLoader();
  const image = async (file: string, srgb: boolean) => {
    const t = await loader.loadAsync(url(file));
    t.flipY = !srgb;
    t.anisotropy = fine ? 8 : 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const where = fine ? 'hd/' : '';
  const names = ['suelo', 'sala', 'utillaje'];
  const [index, bin, around, ...maps] = await Promise.all([
    get('nave.json').then((r) => r.json() as Promise<Index>), get('nave.bin').then(async (r) => new Uint8Array(await r.arrayBuffer())),
    image('entorno.webp', false), ...names.map((n) => image(`${where}${n}.webp`, true)), MeshoptDecoder.ready.then(() => null!),
  ]);
  around.wrapS = THREE.RepeatWrapping;
  const group = new THREE.Group();
  const dial = wallClock();
  const sign = hangingSign();
  const paint = floorSign();
  group.add(dial.mesh, sign.mesh, paint.mesh);
  const trash: { dispose(): void }[] = [around, ...maps.slice(0, 3), dial, sign, paint];
  const light = lightFrom(renderer, around);
  trash.push(light);

  // El espejo se dibuja a menos resolución: la resina lo emborrona igual.
  const size = quality.name === 'bajo' ? 0 : fine ? 768 : 384;
  const mirror = size ? new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 0 }) : null;
  if (mirror) trash.push(mirror);
  const view = new THREE.Matrix4();
  const below = new THREE.PerspectiveCamera();
  let floor: THREE.Mesh | undefined;
  names.forEach((name, i) => {
    const m = index.mallas[name];
    const material = name === 'suelo' ? floorMaterial(maps[i], index.luz, around, mirror?.texture ?? null, view)
      : new THREE.MeshBasicMaterial({ map: maps[i], color: new THREE.Color().setScalar(index.luz), side: name === 'sala' ? THREE.DoubleSide : THREE.FrontSide });
    const mesh = new THREE.Mesh(geometry(bin, m), material);
    mesh.scale.setScalar(m.lado);
    mesh.position.set(...m.desde);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (name === 'suelo') floor = mesh;
    trash.push(mesh.geometry, material);
    group.add(mesh);
  });

  return {
    group, environment: light.texture,
    reflect(r, scene, camera, hide) {
      if (!mirror) return;
      const shown = [floor!, ...hide].filter((o) => o.visible);
      for (const o of shown) o.visible = false;
      // La misma cámara, desde debajo del suelo.
      const at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
      const to = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
      for (const v of [at, to, up]) v.y *= -1;
      below.position.copy(at);
      below.up.copy(up);
      below.lookAt(at.add(to));
      below.updateMatrixWorld();
      below.projectionMatrix.copy(camera.projectionMatrix);
      below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      view.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse);
      const auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(mirror);
      r.clear();
      r.render(scene, below);
      r.setRenderTarget(null);
      r.shadowMap.autoUpdate = auto;
      for (const o of shown) o.visible = true;
    },
    dispose: () => trash.forEach((t) => t.dispose()),
  };
}
