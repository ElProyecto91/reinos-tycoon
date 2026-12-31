import * as THREE from 'three';
import { rng } from '../../utils/math';
import type { GridRect, StageFiles } from '../stages/types';
import type { Condition } from '../physics/surfaces';

export interface Atmosphere {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  skyIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
}

/** Luz de una mañana de rally (seco) o de un día de alisios cerrado (mojado). */
export function atmosphere(condition: Condition): Atmosphere {
  const wet = condition === 'mojado';
  // Sol bajo-medio del este-sureste (x = este, z = sur).
  const sunDir = new THREE.Vector3(0.66, 0.6, 0.45).normalize();
  return wet
    ? { sunDir, sunColor: new THREE.Color('#d8dde2'), sunIntensity: 0.7, skyIntensity: 1.25, fogColor: new THREE.Color('#8e979d'), fogDensity: 0.0009, exposure: 1.15 }
    : { sunDir, sunColor: new THREE.Color('#ffe2bd'), sunIntensity: 5.6, skyIntensity: 0.72, fogColor: new THREE.Color('#a3b8cc'), fogDensity: 0.00019, exposure: 1.32 };
}

/** Dónde está el sol en cada fotografía (fracción horizontal) para alinearlo con la luz. */
const SUN_U = { seco: 0.6016, mojado: 0.4639 };

/** Cielo fotográfico: panorama equirectangular desde el cenit hasta justo bajo el horizonte. */
function skyDome(atm: Atmosphere, condition: Condition, image: THREE.Texture): THREE.Mesh {
  const wet = condition === 'mojado';
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      image: { value: image },
      yaw: { value: SUN_U[condition] - Math.atan2(atm.sunDir.z, atm.sunDir.x) / (Math.PI * 2) },
      horizon: { value: atm.fogColor },
      gain: { value: wet ? 0.85 : 1.15 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D image; uniform float yaw, gain; uniform vec3 horizon; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        // La imagen cubre 1088 de las 2048 filas del panorama completo.
        float v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265 * 2048.0 / 1088.0;
        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + yaw, 1.0 - min(v, 0.995));
        vec3 col = textureGrad(image, uv, dFdx(vec2(0.0, uv.y)), dFdy(vec2(0.0, uv.y))).rgb;
        // Recupera parte del rango que comprime la fotografía en las zonas brillantes.
        float l = dot(col, vec3(0.3, 0.59, 0.11));
        col *= gain * (1.0 + 1.6 * l * l);
        col = mix(horizon, col, smoothstep(-0.03, 0.11, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
  const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: condition === 'mojado' ? '#33352f' : '#5b4d36' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2;
  scene.add(skyDome(atm, condition, image), ground);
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

  const sky = skyDome(atm, condition, far.sky);
  keep(sky.geometry);
  keep(sky.material as THREE.Material);
  scene.add(sky);
  scene.fog = new THREE.FogExp2(atm.fogColor, atm.fogDensity); // la misma calima que el tramo: si no, se nota la costura
  const sun = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity * 0.8);
  sun.position.copy(atm.sunDir);
  scene.add(sun, new THREE.HemisphereLight('#bcd4f0', '#6a5a44', atm.skyIntensity * 1.3));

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
    keep(new THREE.PlaneGeometry(400_000, 400_000)),
    keep(new THREE.MeshPhongMaterial({ color: wet ? '#3d4a55' : '#24567f', shininess: 60, specular: '#8fa8bb' })),
  );
  sea.rotation.x = -Math.PI / 2;
  scene.add(sea);

  if (meta.lejos && far.lejos && !wet) {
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
      keep(new THREE.MeshBasicMaterial({ color: wet ? '#b9c0c7' : '#f2f4f7', map: cloudTex, alphaMap: fadeTex, transparent: true, opacity, depthWrite: false })),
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
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
