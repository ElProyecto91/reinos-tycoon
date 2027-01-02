import * as THREE from 'three';
import type { Quality } from '../engine/quality';

/**
 * Plantas fotografiadas en Blender desde ocho ángulos (tools/blender).
 * El juego dibuja un solo plano por planta que mira a la cámara, elige las dos fotos
 * vecinas al ángulo de visión y las ilumina con el relieve guardado de cada hoja.
 */
export const windTime = { value: 0 };

export interface PlantPhoto {
  /** Metros que abarca cada foto. */
  w: number;
  h: number;
  /** Altura real de la planta en metros. */
  alto: number;
  /** Claridad media de la foto, para llevar cada especie a la suya. */
  tono: number;
  colour: THREE.Texture;
  /** R y B: inclinación de la superficie; G: transparencia. */
  extra: THREE.Texture;
}

export type PlantName =
  | 'pino' | 'pino_alto' | 'laurel' | 'laurel_b' | 'brezo_a' | 'brezo_b' | 'retama_a'
  | 'arbusto_a' | 'arbusto_b' | 'arbusto_c' | 'arbusto_d' | 'palmera' | 'hierba_a' | 'hierba_b' | 'cardon_a' | 'cardon_b'
  | 'tabaiba' | 'tunera' | 'platanera' | 'drago' | 'aulaga' | 'tajinaste' | 'pitera' | 'pitera_flor' | 'helecho' | 'vid';

export type Plants = Partial<Record<PlantName, PlantPhoto>>;

const url = (file: string) => `${import.meta.env.BASE_URL}plantas/${file}`;

/** Reduce la lámina a la mitad: en móviles modestos ahorra tres cuartas partes de la memoria. */
function halve(t: THREE.Texture) {
  const image = t.image as HTMLImageElement;
  const c = document.createElement('canvas');
  c.width = image.naturalWidth / 2;
  c.height = image.naturalHeight / 2;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, c.width, c.height);
  t.dispose();
  const out = new THREE.CanvasTexture(c);
  out.colorSpace = t.colorSpace;
  return out;
}

/** Solo se cargan las especies que crecen en el tramo: cada una ocupa memoria de la tarjeta gráfica. */
export async function loadPlants(names: PlantName[], quality: Quality): Promise<Plants> {
  const loader = new THREE.TextureLoader();
  const r = await fetch(url('plantas.json'));
  if (!r.ok) throw new Error(`plantas.json: ${r.status}`);
  const index = (await r.json()) as Record<PlantName, { w: number; h: number; alto: number; tono: number }>;
  const load = async (file: string, srgb: boolean) => {
    let t: THREE.Texture = await loader.loadAsync(url(file));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (quality.name === 'bajo') t = halve(t);
    t.anisotropy = 4;
    return t;
  };
  const all = await Promise.all(names.map(async (name) => {
    const [colour, extra] = await Promise.all([load(`${name}_c.webp`, true), load(`${name}_n.webp`, false)]);
    return [name, { ...index[name], colour, extra }] as const;
  }));
  return Object.fromEntries(all);
}

const PARS = /* glsl */ `
  varying vec2 vView0; varying vec2 vView1; varying float vBlend;
  varying vec3 vRight; varying vec3 vUp; varying vec3 vFront; varying vec2 vQuad; varying vec3 vLocal;`;

const PLACE = /* glsl */ `
  vec3 root = instanceMatrix[3].xyz;
  float sx = length(instanceMatrix[0].xyz);
  float sy = length(instanceMatrix[1].xyz);
  #ifdef FROM_LIGHT
    vec3 eye = vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
  #else
    vec3 eye = vec3(cameraPosition.x - root.x, 0.0, cameraPosition.z - root.z);
  #endif
  eye = normalize(eye + vec3(1e-4, 0.0, 0.0));
  vec3 right = vec3(eye.z, 0.0, -eye.x);
  // Ángulo desde el que se mira la planta, contando su propio giro.
  float turn = (atan(eye.x, eye.z) - atan(-instanceMatrix[0].z, instanceMatrix[0].x)) / 6.2831853;
  float k = fract(turn) * 8.0;
  float k0 = floor(k);
  float k1 = mod(k0 + 1.0, 8.0);
  k0 = mod(k0, 8.0);
  vBlend = smoothstep(0.3, 0.7, fract(k));
  vQuad = vec2(position.x / size.x, position.y / size.y);
  vec2 q = vec2(vQuad.x + 0.5, vQuad.y);
  vView0 = vec2((mod(k0, 4.0) + q.x) * 0.25, 1.0 - (floor(k0 * 0.25) + 1.0 - q.y) * 0.5);
  vView1 = vec2((mod(k1, 4.0) + q.x) * 0.25, 1.0 - (floor(k1 * 0.25) + 1.0 - q.y) * 0.5);
  float bend = wind * q.y * q.y * sin(windTime * 1.6 + root.x * 0.37 + root.z * 0.53);
  vec3 place = root + right * (position.x * sx + bend) + vec3(0.0, position.y * sy, 0.0);
  vRight = mat3(viewMatrix) * right;
  vUp = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);
  vFront = mat3(viewMatrix) * eye;
  vec2 suv = (root.xz - satRect.xy) / satRect.zw;
  vec3 sat = local > 0.0 ? textureLod(satMap, vec2(suv.x, 1.0 - suv.y), 1.0).rgb + 0.01 : vec3(1.0);
  vLocal = mix(vec3(1.0), sat / dot(sat, vec3(0.2126, 0.7152, 0.0722)), local);`;

const SAMPLE = /* glsl */ `
  vec4 extra = mix(texture2D(extraMap, vView0), texture2D(extraMap, vView1), vBlend);
  // De lejos las hojas finas se promedian con el hueco: se compensa para que la copa no se vacíe.
  vec2 px = fwidth(vView0) * texels;
  float cover = extra.g * (1.0 + 0.28 * max(0.0, log2(max(px.x, px.y))));`;

/** Foto aérea del tramo: las matas toman parte del color del suelo donde crecen. */
export interface Tone {
  map: THREE.Texture;
  /** x0, z0, ancho y fondo en metros. */
  rect: THREE.Vector4;
}

export interface Look {
  /** Metros de la planta con escala 1. */
  height: number;
  tint: string;
  /** Claridad media de su follaje. */
  light: number;
  /** Vaivén de la punta en metros. */
  wind: number;
  local?: number;
  low?: boolean;
}

function patch(material: THREE.Material, photo: PlantPhoto, look: Look, tone: Tone, light: boolean) {
  const image = photo.extra.image as { width: number; height: number };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      extraMap: { value: photo.extra },
      size: { value: new THREE.Vector2(photo.w, photo.h) },
      texels: { value: new THREE.Vector2(image.width, image.height) },
      wind: { value: light ? look.wind : 0 },
      satMap: { value: tone.map },
      satRect: { value: tone.rect },
      local: { value: look.local ?? 0 },
      lift: { value: look.low ? 0.75 : 0 },
      windTime,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${light ? '' : '#define FROM_LIGHT\n'}uniform float windTime, wind, local; uniform vec2 size; uniform sampler2D satMap; uniform vec4 satRect;${PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PLACE}`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(place, 1.0);\n gl_Position = projectionMatrix * mvPosition;');
    let f = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D extraMap; uniform vec2 texels; uniform float lift;${PARS}`);
    if (light) {
      f = f
        .replace('#include <map_fragment>', `${SAMPLE}
          diffuseColor.rgb *= mix(texture2D(map, vView0).rgb, texture2D(map, vView1).rgb, vBlend) * vLocal;
          diffuseColor.a = cover;`)
        .replace('#include <normal_fragment_begin>', `
          vec2 tilt = extra.rb * 2.0 - 1.0;
          // El relieve de la hoja más la forma redonda de la copa.
          tilt = tilt * 0.75 + vec2(vQuad.x * 1.1, (vQuad.y - 0.35) * 0.6 + lift);
          vec3 normal = normalize(vRight * tilt.x + vUp * tilt.y + vFront * sqrt(max(0.06, 1.0 - dot(tilt, tilt))));
          vec3 nonPerturbedNormal = normal;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            // Hoja a contraluz: deja pasar parte del sol, más amarillo.
            reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.05, 1.1, 0.68) * RECIPROCAL_PI
              * (0.12 + 0.4 * max(0.0, -dot(normal, directionalLights[0].direction)));
          #endif`);
    } else f = f.replace('#include <map_fragment>', `${SAMPLE}\n diffuseColor.a = cover;`);
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => `planta${light}`;
}

export interface PlantModel {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shadow: THREE.Material;
  /** Escala para que la planta mida lo pedido. */
  fit: number;
}

type Keep = <T extends { dispose(): void }>(x: T) => T;

export function plantModel(photo: PlantPhoto, look: Look, tone: Tone, smooth: boolean, keep: Keep): PlantModel {
  const { w, h } = photo;
  const geometry = keep(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, h / 2, 0), Math.hypot(w, h) / 2);
  const material = keep(new THREE.MeshLambertMaterial({ map: photo.colour, color: look.tint, alphaTest: 0.42, alphaToCoverage: smooth, side: THREE.DoubleSide }));
  material.color.multiplyScalar(look.light / photo.tono);
  patch(material, photo, look, tone, true);
  const shadow = keep(new THREE.MeshDepthMaterial({ alphaTest: 0.42, side: THREE.DoubleSide }));
  patch(shadow, photo, look, tone, false);
  return { geometry, material, shadow, fit: look.height / photo.alto };
}
