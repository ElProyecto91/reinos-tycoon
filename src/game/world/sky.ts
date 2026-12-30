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
  const sunDir = new THREE.Vector3(0.74, 0.44, 0.46).normalize();
  return wet
    ? { sunDir, sunColor: new THREE.Color('#d8dde2'), sunIntensity: 0.7, skyIntensity: 1.25, fogColor: new THREE.Color('#8e979d'), fogDensity: 0.0017, exposure: 1.15 }
    : { sunDir, sunColor: new THREE.Color('#ffd9a8'), sunIntensity: 4.6, skyIntensity: 0.62, fogColor: new THREE.Color('#aab7c2'), fogDensity: 0.00042, exposure: 1.12 };
}

const CLOUD_GLSL = /* glsl */ `
  float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 5; k++){ s += a*noise(p); p = p*2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
`;

function skyDome(atm: Atmosphere, condition: Condition): THREE.Mesh {
  const wet = condition === 'mojado';
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sunDir: { value: atm.sunDir },
      zenith: { value: new THREE.Color(wet ? '#59636e' : '#3f6b9e') },
      horizon: { value: atm.fogColor },
      haze: { value: new THREE.Color(wet ? '#aab3bb' : '#dfe3e4') },
      disc: { value: wet ? 0 : 1 },
      cover: { value: wet ? 0.28 : 0.46 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `
      uniform vec3 sunDir, zenith, horizon, haze; uniform float cover, disc; varying vec3 vDir;
      ${CLOUD_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(haze, zenith, pow(min(h*1.5, 1.0), 0.55));
        col = mix(horizon, col, smoothstep(-0.02, 0.09, d.y));
        float sun = max(dot(d, sunDir), 0.0);
        col += vec3(1.0,0.82,0.55) * (pow(sun, 6.0)*0.16 + pow(sun, 70.0)*0.35);
        col += vec3(14.0,12.0,9.0) * smoothstep(0.99955, 0.9998, sun) * disc;
        // Nubes altas en una capa plana proyectada.
        vec2 uv = d.xz / (d.y + 0.11);
        float c = fbm(uv*1.15 + 3.0) * 0.72 + fbm(uv*4.1) * 0.28;
        float a = smoothstep(cover, cover + 0.24, c) * smoothstep(0.015, 0.16, d.y);
        vec3 lit = mix(vec3(0.42,0.45,0.5), vec3(1.25,1.14,1.0), smoothstep(cover, cover+0.3, fbm(uv*1.15 + 3.0 + sunDir.xz*0.12)*0.72 + 0.14));
        if (cover < 0.4) lit = vec3(0.56,0.59,0.63) * (0.75 + 0.5*fbm(uv*2.0));
        col = mix(col, lit, a * 0.92);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 18), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Mapa de entorno (reflejos del coche y asfalto mojado) generado a partir del cielo físico. */
export function environmentMap(renderer: THREE.WebGLRenderer, atm: Atmosphere, condition: Condition): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: condition === 'mojado' ? '#33352f' : '#5b4d36' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2;
  // Sin disco solar: esa luz ya la pone el sol direccional y desbordaría el mapa.
  const dome = skyDome(atm, condition);
  (dome.material as THREE.ShaderMaterial).uniforms.disc.value = 0;
  scene.add(dome, ground);
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 2000);
  pmrem.dispose();
  return rt.texture;
}

export interface Backdrop {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(view: THREE.PerspectiveCamera): void;
  dispose(): void;
}

function reliefMesh(grid: GridRect, heights: Int16Array, sink: number) {
  const geo = new THREE.PlaneGeometry(1, 1, grid.cols - 1, grid.rows - 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      const k = j * grid.cols + i;
      const h = heights[k] / 10;
      const u = i / (grid.cols - 1);
      const v = j / (grid.rows - 1);
      pos.setXYZ(k, grid.x0 + u * (grid.x1 - grid.x0), h <= 0.5 ? -40 : h - sink, grid.z0 + v * (grid.z1 - grid.z0));
      uv.setXY(k, u, 1 - v);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Fondo lejano en una pasada propia: cielo con nubes, resto de Gran Canaria con
 * imagen real, el océano, el mar de nubes de los alisios y Tenerife con el Teide.
 */
export function buildBackdrop(
  files: StageFiles,
  far: { isla: Int16Array; tenerife: Int16Array; islaTexture: THREE.Texture },
  atm: Atmosphere,
  condition: Condition,
): Backdrop {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(66, 1, 20, 260_000);
  const disposables: { dispose(): void }[] = [far.islaTexture];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const wet = condition === 'mojado';

  const sky = skyDome(atm, condition);
  keep(sky.geometry);
  keep(sky.material as THREE.Material);
  scene.add(sky);
  scene.fog = new THREE.FogExp2(atm.fogColor, wet ? 0.00011 : 0.000045);
  const sun = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity * 0.8);
  sun.position.copy(atm.sunDir);
  scene.add(sun, new THREE.HemisphereLight('#bcd4f0', '#6a5a44', atm.skyIntensity * 1.3));

  const { meta } = files;
  const island = new THREE.Mesh(keep(reliefMesh(meta.isla, far.isla, 6)), keep(new THREE.MeshLambertMaterial({ map: far.islaTexture })));
  scene.add(island);

  const sea = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(400_000, 400_000)),
    keep(new THREE.MeshPhongMaterial({ color: wet ? '#3d4a55' : '#24567f', shininess: 60, specular: '#8fa8bb' })),
  );
  sea.rotation.x = -Math.PI / 2;
  scene.add(sea);

  const teide = new THREE.Mesh(keep(reliefMesh(meta.tenerife, far.tenerife, 0)), keep(new THREE.MeshLambertMaterial({ color: '#5b5a55', fog: false })));
  // Tenerife está a ~100 km: se atenúa a mano para que siga siendo visible sobre la calima.
  const teideMat = teide.material as THREE.MeshLambertMaterial;
  teideMat.color.lerp(atm.fogColor, 0.55);
  teideMat.emissive.copy(atm.fogColor).multiplyScalar(0.22);
  teide.visible = !wet;
  scene.add(teide);

  // Mar de nubes al norte, por debajo del tramo.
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
  // Por debajo del punto más bajo del tramo.
  const level = Math.min(...meta.road.map((p) => p[2])) - 190;
  for (const [dy, opacity] of [[0, 0.95], [45, 0.6]]) {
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
