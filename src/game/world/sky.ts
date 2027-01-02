import * as THREE from 'three';
import { rng, valueNoise } from '../../utils/math';
import type { GridRect, StageFiles } from '../stages/types';
import type { Condition } from '../physics/surfaces';
import type { Hour } from './hours';
import { islandLook } from './island';

export type SkyImage = 'cielo_seco' | 'cielo_cumulos' | 'cielo_alisios' | 'cielo_calima' | 'cielo_mojado' | 'cielo_tarde' | 'cielo_amanecer' | 'cielo_noche';

export interface Atmosphere {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  /** Intensidad de los reflejos y de la luz que llega del cielo. */
  skyIntensity: number;
  ambient: number;
  ambientColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
  /** Bruma que tapa el cielo (0 a 1) y que va y viene a lo largo del tramo. */
  mist: number;
  /** Fotografía del cielo, dónde está en ella el astro (fracción horizontal) y cuánto se aclara o tiñe. */
  sky: { image: SkyImage; sunU: number; gain: number; tint: THREE.Color };
  cloud: THREE.Color;
  night: boolean;
}

/** Densidad de la niebla en un punto del tramo: bancos de unos cientos de metros, nunca clara del todo ni ciega. */
export const fogAt = (atm: Atmosphere, s: number) => atm.fogDensity * (atm.mist ? 1 + 0.35 * valueNoise(s / 260, 4.5, 91) : 1);

/** Luz de cada hora con el cielo despejado (seco) o cerrado por los alisios (mojado). */
export function atmosphere(condition: Condition, hour: Hour = 'dia', isla = 'gran-canaria'): Atmosphere {
  return { mist: 0, ...light(condition, hour, isla) };
}

function light(condition: Condition, hour: Hour, isla: string): Omit<Atmosphere, 'mist'> & { mist?: number } {
  const look = islandLook(isla);
  const wet = condition === 'mojado';
  const c = (hex: string) => new THREE.Color(hex);
  // x = este, z = sur.
  const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
  const cloudy = { image: 'cielo_mojado', sunU: 0.4639 } as const;
  if (hour === 'tarde') {
    const sunDir = dir(-0.86, 0.27, 0.34);
    return wet
      ? { sunDir, sunColor: c('#e0b9a0'), sunIntensity: 0.4, skyIntensity: 0.9, ambient: 0.5, ambientColor: c('#b7b3c6'), fogColor: c('#5f5c69'), fogDensity: 0.0011, exposure: 1.2, sky: { ...cloudy, gain: 0.42, tint: c('#e8d6e6') }, cloud: c('#77737f'), night: false }
      : { sunDir, sunColor: c('#ff9d52'), sunIntensity: 4.6, skyIntensity: 0.75, ambient: 0.5, ambientColor: c('#c3bdcb'), fogColor: c('#a08a92'), fogDensity: 0.00026, exposure: 1.3, sky: { image: 'cielo_tarde', sunU: 0.62, gain: 0.95, tint: c('#ffffff') }, cloud: c('#e2b9ad'), night: false };
  }
  if (hour === 'amanecer') {
    // Recién salido del mar, al este: luz rosada y rasante con el aire aún húmedo.
    const sunDir = dir(0.93, 0.21, 0.3);
    return wet
      ? { sunDir, sunColor: c('#d9c3c4'), sunIntensity: 0.4, skyIntensity: 0.95, ambient: 0.6, ambientColor: c('#aeb8cf'), fogColor: c('#6b7180'), fogDensity: 0.0014, exposure: 1.2, sky: { ...cloudy, gain: 0.5, tint: c('#dfe2f2') }, cloud: c('#8a8d9b'), night: false }
      : { sunDir, sunColor: c('#ffb37c'), sunIntensity: 3.9, skyIntensity: 0.85, ambient: 0.55, ambientColor: c('#b4bfda'), fogColor: c('#a9a3ae'), fogDensity: 0.00042, exposure: 1.28, sky: { image: 'cielo_amanecer', sunU: 0.61, gain: 0.95, tint: c('#ffffff') }, cloud: c('#e6cfcb'), night: false };
  }
  if (hour === 'nublado') {
    // Panza de burro: luz sin sombras marcadas y colores apagados.
    const sunDir = dir(0.5, 0.75, 0.42);
    const dark = wet ? 0.86 : 1;
    return { sunDir, sunColor: c('#dfe1e2'), sunIntensity: 0.75 * dark, skyIntensity: 1.2 * dark, ambient: 1.15 * dark, ambientColor: c('#c7cfd8'), fogColor: c(wet ? '#7f878e' : '#969ea5'), fogDensity: wet ? 0.0013 : 0.00055, exposure: 1.16, sky: { ...cloudy, gain: 0.84 * dark, tint: c('#ffffff') }, cloud: c('#b4bbc2'), night: false };
  }
  if (hour === 'niebla') {
    const sunDir = dir(0.6, 0.7, 0.4);
    return { sunDir, sunColor: c('#e3e4e2'), sunIntensity: 0.3, skyIntensity: 1.15, ambient: 1.35, ambientColor: c('#cbd1d4'), fogColor: c(wet ? '#8b9396' : '#a3aaac'), fogDensity: wet ? 0.0155 : 0.014, mist: 0.96, exposure: 1.12, sky: { ...cloudy, gain: 0.85, tint: c('#ffffff') }, cloud: c('#a9b0b3'), night: false };
  }
  if (hour === 'noche') {
    const sunDir = dir(0.5, 0.62, 0.6);
    return wet
      ? { sunDir, sunColor: c('#9fb4d2'), sunIntensity: 0.3, skyIntensity: 0.9, ambient: 0.3, ambientColor: c('#8ea2c4'), fogColor: c('#0c1016'), fogDensity: 0.003, exposure: 1.35, sky: { ...cloudy, gain: 0.11, tint: c('#8fa4c8') }, cloud: c('#10141a'), night: true }
      : { sunDir, sunColor: c('#a9c1ea'), sunIntensity: 0.85, skyIntensity: 1.1, ambient: 0.26, ambientColor: c('#7f9ac8'), fogColor: c('#101a2a'), fogDensity: 0.0003, exposure: 1.35, sky: { image: 'cielo_noche', sunU: 0.5985, gain: 0.15, tint: c('#ffffff') }, cloud: c('#2a3446'), night: true };
  }
  // Sol bajo-medio del este-sureste.
  const sunDir = dir(0.66, 0.6, 0.45);
  return wet
    ? { sunDir, sunColor: c('#d8dde2'), sunIntensity: 0.7, skyIntensity: 1.25, ambient: 1.25, ambientColor: c('#c9d3dd'), fogColor: c('#8e979d'), fogDensity: 0.0009, exposure: 1.15, sky: { ...cloudy, gain: 0.85, tint: c('#ffffff') }, cloud: c('#b9c0c7'), night: false }
    : {
      sunDir, sunColor: c(look.sun), sunIntensity: look.sunIntensity, skyIntensity: 0.72, ambient: 0.72, ambientColor: c('#cfd9e4'), fogColor: c(look.haze), fogDensity: look.hazeDensity, exposure: 1.32,
      sky: { image: look.sky.image, sunU: look.sky.sunU, gain: look.sky.gain, tint: c(look.sky.tint) }, cloud: c('#f2f4f7'), night: false,
    };
}

/** Cielo fotográfico: panorama equirectangular desde el cenit hasta justo bajo el horizonte. */
function skyDome(atm: Atmosphere, image: THREE.Texture): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      image: { value: image },
      yaw: { value: atm.sky.sunU - Math.atan2(atm.sunDir.z, atm.sunDir.x) / (Math.PI * 2) },
      horizon: { value: atm.fogColor },
      mist: { value: atm.mist },
      gain: { value: atm.sky.tint.clone().multiplyScalar(atm.sky.gain) },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D image; uniform float yaw, mist; uniform vec3 horizon, gain; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        // La imagen cubre 1088 de las 2048 filas del panorama completo.
        float v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265 * 2048.0 / 1088.0;
        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + yaw, 1.0 - min(v, 0.995));
        vec3 col = textureGrad(image, uv, dFdx(vec2(0.0, uv.y)), dFdy(vec2(0.0, uv.y))).rgb;
        // Recupera parte del rango que comprime la fotografía en las zonas brillantes.
        float l = dot(col, vec3(0.3, 0.59, 0.11));
        col *= gain * (1.0 + 1.6 * l * l);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // La bruma va al final, como en el resto de materiales: antes del tono, el horizonte no casaba con el mar.
        gl_FragColor.rgb = mix(linearToOutputTexel(vec4(horizon, 1.0)).rgb, gl_FragColor.rgb, smoothstep(-0.03, 0.11, d.y) * (1.0 - mist));
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Mapa de entorno (reflejos del coche y asfalto mojado) generado a partir del cielo físico. */
export function environmentMap(renderer: THREE.WebGLRenderer, atm: Atmosphere, condition: Condition, image: THREE.Texture): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: atm.night ? '#030303' : condition === 'mojado' ? '#33352f' : '#5b4d36' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2;
  scene.add(skyDome(atm, image), ground);
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 2000);
  pmrem.dispose();
  return rt.texture;
}

/**
 * El satélite no distingue matas ni peñas: de lejos cada ladera sería una mancha lisa.
 * Este grano, sacado de la tierra escaneada a dos escalas, devuelve el moteado del monte.
 */
export const MOUNTAIN_GRAIN = /* glsl */ `
  float grain(sampler2D m, vec2 p){
    float a = texture2D(m, p / 83.0).g;
    float b = texture2D(m, mat2(0.8, -0.6, 0.6, 0.8) * p / 310.0).g;
    return clamp(0.25 + (a * 0.6 + b * 0.4) * 5.4, 0.45, 1.75);
  }
  vec3 calmSat(vec3 c){ return mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.76); }`;

export interface Backdrop {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(view: THREE.PerspectiveCamera): void;
  setFog(density: number): void;
  dispose(): void;
}

/** `hole`: zona que ya dibuja el tramo en detalle; ahí la malla gruesa usa la cota más baja de su entorno para no asomar por encima. */
function reliefMesh(grid: GridRect, heights: Int16Array, sink: number, hole?: { x0: number; z0: number; x1: number; z1: number }) {
  const geo = new THREE.PlaneGeometry(1, 1, grid.cols - 1, grid.rows - 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const lowest = (i: number, j: number) => {
    let m = Infinity;
    for (let b = Math.max(0, j - 1); b <= Math.min(grid.rows - 1, j + 1); b++)
      for (let a = Math.max(0, i - 1); a <= Math.min(grid.cols - 1, i + 1); a++) m = Math.min(m, heights[b * grid.cols + a] / 10);
    return m;
  };
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      const k = j * grid.cols + i;
      const h = heights[k] / 10;
      const u = i / (grid.cols - 1);
      const v = j / (grid.rows - 1);
      const x = grid.x0 + u * (grid.x1 - grid.x0);
      const z = grid.z0 + v * (grid.z1 - grid.z0);
      const covered = hole && x > hole.x0 + 250 && x < hole.x1 - 250 && z > hole.z0 + 250 && z < hole.z1 - 250;
      pos.setXYZ(k, x, h <= 0.5 ? -40 : covered ? Math.max(-30, lowest(i, j) - sink) : h - sink, z);
      uv.setXY(k, u, 1 - v);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * El mar, en anillos cada vez mayores alrededor de la cámara. Con un cuadrado de dos triángulos de
 * 400 km, a pocos metros sobre el agua la profundidad perdía precisión y medio mar tapaba la carretera.
 */
function seaRings() {
  const SIDES = 32;
  const radii = [60, 240, 900, 3500, 14_000, 55_000, 220_000];
  const pos = [0, 0, 0];
  const index: number[] = [];
  radii.forEach((r, ring) => {
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      const at = (n: number, k: number) => 1 + n * SIDES + (k % SIDES);
      if (!ring) index.push(0, at(0, i), at(0, i + 1));
      else index.push(at(ring - 1, i), at(ring, i), at(ring, i + 1), at(ring - 1, i), at(ring, i + 1), at(ring - 1, i + 1));
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(index);
  return geo;
}

/**
 * Fondo lejano en una pasada propia: cielo con nubes, el resto de la isla con
 * imagen real, el océano, el mar de nubes de los alisios y, si se ve, la isla vecina (Tenerife con el Teide).
 */
export function buildBackdrop(
  files: StageFiles,
  far: { isla: Int16Array; lejos: Int16Array | null; islaTexture: THREE.Texture; soil: THREE.Texture; sky: THREE.Texture },
  atm: Atmosphere,
  condition: Condition,
): Backdrop {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(66, 1, 20, 260_000);
  const disposables: { dispose(): void }[] = [far.islaTexture];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const wet = condition === 'mojado';

  const sky = skyDome(atm, far.sky);
  keep(sky.geometry);
  keep(sky.material as THREE.Material);
  scene.add(sky);
  scene.fog = new THREE.FogExp2(atm.fogColor, atm.fogDensity); // la misma calima que el tramo: si no, se nota la costura
  const sun = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity * 0.8);
  sun.position.copy(atm.sunDir);
  scene.add(sun, new THREE.HemisphereLight(atm.night ? atm.ambientColor : '#bcd4f0', '#6a5a44', atm.ambient * 1.3));

  const { meta } = files;
  const land = keep(new THREE.MeshLambertMaterial({ map: far.islaTexture }));
  land.onBeforeCompile = (shader) => {
    shader.uniforms.soilMap = { value: far.soil };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvXZ = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D soilMap; varying vec2 vXZ;${MOUNTAIN_GRAIN}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = calmSat(diffuseColor.rgb) * grain(soilMap, vXZ);');
  };
  const island = new THREE.Mesh(keep(reliefMesh(meta.isla, far.isla, 6, meta.satelite)), land);
  scene.add(island);

  const sea = new THREE.Mesh(
    keep(seaRings()),
    keep(new THREE.MeshPhongMaterial({ color: wet ? '#3d4a55' : '#24567f', shininess: 60, specular: '#8fa8bb' })),
  );
  scene.add(sea);

  if (meta.lejos && far.lejos && !wet && !atm.mist) {
    // La isla vecina está a ~100 km: se atenúa a mano para que siga siendo visible sobre la calima.
    const mat = keep(new THREE.MeshLambertMaterial({ color: '#5b5a55', fog: false }));
    mat.color.lerp(atm.fogColor, 0.55);
    mat.emissive.copy(atm.fogColor).multiplyScalar(0.22);
    scene.add(new THREE.Mesh(keep(reliefMesh(meta.lejos, far.lejos, 0)), mat));
  }

  // Mar de nubes al norte, por debajo del tramo; solo en los tramos de altura.
  const lowest = Math.min(...meta.road.map((p) => p[2]));
  const rand = rng(77);
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = cloudCanvas.height = 256;
  const g = cloudCanvas.getContext('2d')!;
  for (let i = 0; i < 460; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 6 + rand() * 22;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.34)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  const cloudTex = keep(new THREE.CanvasTexture(cloudCanvas));
  cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
  cloudTex.repeat.set(9, 5);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  const fade = document.createElement('canvas');
  fade.width = 128;
  fade.height = 128;
  const f = fade.getContext('2d')!;
  const gr = f.createRadialGradient(64, 64, 10, 64, 64, 63);
  gr.addColorStop(0.55, '#fff');
  gr.addColorStop(1, '#000');
  f.fillStyle = gr;
  f.fillRect(0, 0, 128, 128);
  const fadeTex = keep(new THREE.CanvasTexture(fade));
  const clouds: THREE.Mesh[] = [];
  const level = lowest - 190;
  for (const [dy, opacity] of lowest > 780 ? [[0, 0.95], [45, 0.6]] : []) {
    const m = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(52_000, 26_000)),
      keep(new THREE.MeshBasicMaterial({ color: atm.cloud, map: cloudTex, alphaMap: fadeTex, transparent: true, opacity, depthWrite: false })),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(2000, level + dy, -17_500);
    clouds.push(m);
    scene.add(m);
  }

  return {
    scene,
    camera,
    update(view) {
      camera.fov = view.fov;
      camera.aspect = view.aspect;
      camera.zoom = view.zoom;
      camera.updateProjectionMatrix();
      camera.position.copy(view.position);
      camera.quaternion.copy(view.quaternion);
      sky.position.copy(camera.position);
      sea.position.set(camera.position.x, 0, camera.position.z);
    },
    setFog(density) {
      (scene.fog as THREE.FogExp2).density = density;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
