import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { IUniform } from 'three';

/** Lo que la gente lleva en la mano, modelado en metros y pintado por vértices. Cada objeto cuelga de un apoyo del esqueleto. */
export type Item = 'bandera' | 'movil' | 'vaso' | 'camara' | 'micro' | 'radio' | 'botiquin' | 'silla' | 'carpeta';

/** Apoyos que crowd.ts añade detrás de los huesos: mano derecha, izquierda, cabeza, entre las dos manos y suelo. */
export const HOLD = { derecha: 0, izquierda: 1, cabeza: 2, manos: 3, suelo: 4 } as const;
type Hold = keyof typeof HOLD;

/** Apoyo, posición y giro (grados). En la mano, X va hacia los dedos, Y sale de la palma y Z hacia el pulgar (la derecha). */
type Grip = [hold: Hold, at: [number, number, number], turn: [number, number, number]];

export interface Spec {
  parts: () => THREE.BufferGeometry[];
  /** Dónde se agarra. Lo que se lleva puesto no se agarra: trae sus huesos y sus pesos, como el cuerpo. */
  idle: Grip | null;
  /** Al animar, si cambia de agarre. */
  cheer?: Grip;
  /** Tela que ondea. */
  waves?: boolean;
  roughness?: number;
}

export function paint(g: THREE.BufferGeometry, colour: string | ((x: number, y: number, z: number) => string), at: [number, number, number] = [0, 0, 0], turn: [number, number, number] = [0, 0, 0]) {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.attributes.position;
  const c = new THREE.Color();
  const rgb = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const mid = [0, 1, 2].map((k) => (p.getComponent(i, k) + p.getComponent(i + 1, k) + p.getComponent(i + 2, k)) / 3);
    c.set(typeof colour === 'string' ? colour : colour(mid[0], mid[1], mid[2]));
    for (let k = 0; k < 3; k++) c.toArray(rgb, (i + k) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  flat.deleteAttribute('uv');
  const r = turn.map(THREE.MathUtils.degToRad);
  return flat.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r[0], r[1], r[2])).setPosition(...at));
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const rod = (r: number, h: number, sides = 8, top = r) => new THREE.CylinderGeometry(top, r, h, sides);
const bar = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r: number, colour: string) => {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const g = rod(r, from.distanceTo(to), 7);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())).setPosition(from.lerp(to, 0.5)));
  return paint(g, colour);
};

export const ITEMS: Record<Item, Spec & { idle: Grip }> = {
  bandera: {
    // Bandera de Canarias de mano: blanco, azul y amarillo.
    parts: () => [
      paint(rod(0.006, 0.78), '#d9cfb8', [0, 0.24, 0]),
      paint(new THREE.PlaneGeometry(0.42, 0.28, 12, 5), (x) => (x < -0.07 ? '#f2f2ee' : x < 0.07 ? '#1f5fb4' : '#f3c512'), [0.216, 0.48, 0]),
    ],
    idle: ['derecha', [0.075, 0.03, 0], [90, 0, 0]], waves: true, roughness: 0.8,
  },
  movil: {
    parts: () => [paint(box(0.073, 0.15, 0.008), '#15171a'), paint(box(0.067, 0.142, 0.001), '#2b4a63', [0, 0, 0.0046]), paint(box(0.024, 0.03, 0.002), '#2f3237', [0.018, 0.052, -0.005])],
    idle: ['derecha', [0.1, 0.028, 0.012], [-90, 0, -90]],
    cheer: ['manos', [0, 0.05, 0.03], [0, 180, 90]], roughness: 0.25,
  },
  vaso: {
    parts: () => [paint(rod(0.033, 0.115, 16), (_, y) => (Math.abs(y) > 0.05 ? '#b9bec3' : y > 0.012 ? '#f3c512' : '#1f6fb4')), paint(rod(0.028, 0.004, 16), '#8e9499', [0, 0.059, 0])],
    idle: ['derecha', [0.078, 0.042, 0], [90, 0, 0]], roughness: 0.35,
  },
  camara: {
    // Réflex con teleobjetivo claro, empuñadura y visera.
    parts: () => [
      paint(box(0.145, 0.095, 0.062), '#17181a'), paint(box(0.06, 0.035, 0.055), '#1c1d20', [0, 0.062, 0]), paint(box(0.034, 0.1, 0.085), '#111214', [-0.066, -0.004, 0.008]),
      paint(rod(0.036, 0.07, 18), '#1a1b1e', [0, 0, 0.065], [90, 0, 0]), paint(rod(0.041, 0.13, 18), '#dcdbd4', [0, 0, 0.16], [90, 0, 0]),
      paint(rod(0.043, 0.012, 18), '#b32020', [0, 0, 0.222], [90, 0, 0]), paint(rod(0.044, 0.07, 18, 0.052), '#141517', [0, 0, 0.262], [90, 0, 0]),
      paint(rod(0.04, 0.002, 18), '#22314a', [0, 0, 0.2985], [90, 0, 0]),
    ],
    idle: ['manos', [0, 0, 0], [12, 0, 0]], cheer: ['manos', [0, 0.01, -0.005], [0, 0, 0]], roughness: 0.4,
  },
  micro: {
    parts: () => [paint(rod(0.013, 0.17, 12, 0.016), '#1b1c1f'), paint(new THREE.SphereGeometry(0.031, 14, 10), '#26272b', [0, 0.108, 0]), paint(box(0.058, 0.05, 0.058), '#c51f17', [0, 0.056, 0]), paint(box(0.0585, 0.014, 0.0585), '#f2f2ee', [0, 0.056, 0])],
    idle: ['derecha', [0.075, 0.032, 0.02], [90, 0, 0]], roughness: 0.7,
  },
  radio: {
    parts: () => [paint(box(0.056, 0.115, 0.032), '#17191b'), paint(box(0.044, 0.028, 0.002), '#8fa39a', [0, 0.024, 0.0165]), paint(rod(0.006, 0.13), '#0f1011', [-0.018, 0.12, 0]), paint(rod(0.008, 0.016), '#d2571d', [0.014, 0.064, 0])],
    idle: ['derecha', [0.078, 0.034, 0.015], [90, 0, 0]], roughness: 0.55,
  },
  botiquin: {
    parts: () => [
      paint(box(0.36, 0.25, 0.17), '#c2261d', [0, -0.2, 0]), paint(box(0.365, 0.02, 0.174), '#e9e7e0', [0, -0.12, 0]),
      ...[1, -1].flatMap((s) => [paint(box(0.1, 0.03, 0.002), '#f4f4f0', [0, -0.215, 0.0862 * s]), paint(box(0.03, 0.1, 0.002), '#f4f4f0', [0, -0.215, 0.0862 * s])]),
      bar([-0.09, -0.08, 0], [-0.05, 0, 0], 0.008, '#1d1d1f'), bar([0.09, -0.08, 0], [0.05, 0, 0], 0.008, '#1d1d1f'), bar([-0.05, 0, 0], [0.05, 0, 0], 0.012, '#1d1d1f'),
    ],
    idle: ['izquierda', [0.075, 0.03, 0], [90, 0, 90]], roughness: 0.75,
  },
  carpeta: {
    // Tablilla con la hoja de tiempos.
    parts: () => [
      paint(box(0.23, 0.32, 0.006), '#5b3a22'), paint(box(0.205, 0.28, 0.002), '#efeee8', [0, -0.012, 0.004]), paint(box(0.08, 0.022, 0.012), '#a9adb2', [0, 0.143, 0.006]),
      ...Array.from({ length: 9 }, (_, i) => paint(box(i ? 0.17 : 0.12, 0.004, 0.0004), i ? '#7d8287' : '#b3231f', [i ? 0 : -0.025, 0.1 - i * 0.026, 0.0052])),
    ],
    idle: ['derecha', [0.12, 0.03, 0.05], [-90, 0, -90]], roughness: 0.7,
  },
  silla: {
    // Silla plegable de camping: tubo de aluminio y lona.
    parts: () => [
      ...[-1, 1].flatMap((s) => [
        bar([0.27 * s, 0, 0.3], [0.27 * s, 0.44, -0.12], 0.011, '#b8bcc0'), bar([0.27 * s, 0, -0.2], [0.27 * s, 0.62, 0.28], 0.011, '#b8bcc0'),
        bar([0.27 * s, 0.4, -0.1], [0.27 * s, 0.92, -0.2], 0.011, '#b8bcc0'), bar([0.27 * s, 0.63, 0.3], [0.27 * s, 0.63, -0.13], 0.016, '#26282b'),
      ]),
      bar([-0.27, 0.03, 0.27], [0.27, 0.03, 0.27], 0.009, '#b8bcc0'),
      paint(box(0.54, 0.015, 0.43), '#24507c', [0, 0.44, 0.08], [-4, 0, 0]), paint(box(0.54, 0.4, 0.015), '#24507c', [0, 0.72, -0.165], [-11, 0, 0]),
    ],
    idle: ['suelo', [0, 0, 0], [0, 0, 0]], roughness: 0.75,
  },
};

const matrixOf = ([, at, turn]: Grip) => {
  const [x, y, z] = turn.map(THREE.MathUtils.degToRad);
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z)).setPosition(...at);
};

/** Geometría y materiales de un objeto. `bones` es el número de huesos: los apoyos van detrás. */
export function holdable(spec: Spec, bones: number, pose: { pars: string; skin: string; uniforms: Record<string, IUniform> }, fine: boolean) {
  const geometry = mergeGeometries(spec.parts());
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
  const grip: Grip = spec.idle ?? ['suelo', [0, 0, 0], [0, 0, 0]];
  const other = spec.cheer ?? grip;
  const seat = !spec.idle ? 'cuerpo' : grip[0] === 'suelo' ? 'suelo' : 'mano';
  const uniforms = {
    ...pose.uniforms, holdA: { value: matrixOf(grip) }, holdB: { value: matrixOf(other) },
    support: { value: new THREE.Vector2(bones + HOLD[grip[0]], bones + HOLD[other[0]]) },
  };
  const move = /* glsl */ `
    vec3 toCar = focus - instanceMatrix[3].xyz;
    float away = length(toCar);
    float cheer = cheerOf(away);
    mat4 hold = ${seat === 'cuerpo' ? 'skinAt(rowOf(act.x, source.z)) * (1.0 - cheer) + skinAt(rowOf(act.y, source.w)) * cheer' : 'boneAt(support.x, rowOf(act.x, source.z)) * holdA * (1.0 - cheer) + boneAt(support.y, rowOf(act.y, source.w)) * holdB * cheer'};
    vec3 local = position;
    ${spec.waves ? `float loose = smoothstep(0.0, 0.3, local.x);
    local.z += loose * 0.045 * sin(local.x * 17.0 - windTime * (7.0 + 6.0 * cheer) + act.z * 30.0) + loose * 0.02 * sin(local.y * 21.0 + windTime * 5.0);
    local.y -= loose * local.x * 0.12 * (1.0 - cheer);` : ''}
    vec3 held = (hold * vec4(local, 1.0)).xyz;
    mat3 swing = ${{ suelo: 'mat3(1.0)', mano: 'swingOf(toCar, away, hold[3].y)', cuerpo: 'swingOf(toCar, away, held.y)' }[seat]};
    held = swing * held;`;
  const common = { vertexColors: true, side: spec.waves ? THREE.DoubleSide : THREE.FrontSide };
  const lit = fine ? new THREE.MeshStandardMaterial({ ...common, roughness: spec.roughness ?? 0.6 }) : new THREE.MeshLambertMaterial(common);
  const shadow = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  for (const m of [lit, shadow]) {
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${pose.pars}\n${seat === 'cuerpo' ? pose.skin : 'uniform mat4 holdA; uniform mat4 holdB; uniform vec2 support;'}`);
      shader.vertexShader = m === lit
        ? shader.vertexShader.replace('#include <beginnormal_vertex>', `${move}\n vec3 objectNormal = swing * mat3(hold) * normal;`).replace('#include <begin_vertex>', 'vec3 transformed = held;')
        : shader.vertexShader.replace('#include <begin_vertex>', `${move}\n vec3 transformed = held;`);
    };
    m.customProgramCacheKey = () => `objeto${m === lit}${!!spec.waves}${seat}`;
  }
  return { geometry, lit, shadow };
}
