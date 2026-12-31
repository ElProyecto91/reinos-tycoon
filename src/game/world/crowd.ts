import * as THREE from 'three';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { Prop } from '../stages/scenery';
import { windTime } from './billboard';
import { bySector, centre, instanced, type Sector } from './instancing';

/**
 * Público y comisarios. Cuerpos y gestos vienen de tools/blender/gente.py; la tarjeta gráfica
 * mueve los huesos leyendo una lámina con la pose de cada fotograma, así que cien personas
 * animadas cuestan lo mismo que cien estatuas para el procesador.
 */
type Vec = [number, number, number];

interface Level {
  vertices: number; indices: number; min: Vec; max: Vec;
  pos: number; normal: number; uv: number; sombra: number; hueso: number; peso: number; tris: number;
}

interface Body {
  sexo: 'f' | 'm';
  /** Giro y posición de cada hueso en reposo. */
  reposo: number[][];
  niveles: [Level, Level];
}

interface Index {
  huesos: number;
  fotogramas: number;
  padres: number[];
  gestos: Record<'f' | 'm', { giros: number; cadera: number; segundos: number }[]>;
  personas: Record<string, Body>;
}

export const PEOPLE = ['comisario', 'ella_a', 'el_a', 'ella_b', 'el_b', 'peque', 'el_c', 'ella_c', 'el_d', 'ella_d', 'el_e', 'ella_e', 'el_f', 'el_g'] as const;

/** Gestos en el orden de gente.py. */
const LOOK = 3;
const CHEERS = [0, 1, 2, 4];

export interface PersonModel {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  colour: THREE.Texture;
  poses: THREE.DataTexture;
  seconds: number[];
  rows: number;
}

/** Punto al que mira el público: el coche. */
export const crowdFocus = { value: new THREE.Vector3(0, -1e4, 0) };

/** Cuántas personas distintas se cargan: cada una ocupa memoria de la tarjeta gráfica. */
export const castOf = (quality: Quality) => PEOPLE.slice(0, quality.name === 'bajo' ? 7 : PEOPLE.length);

/** Persona que ocupa un sitio: la 0 es siempre el comisario. */
export const personAt = (p: Prop, cast: number) => (p.variant === 0 ? 0 : 1 + ((p.variant - 1) % (cast - 1)));

function geometry(bin: ArrayBuffer, l: Level): THREE.BufferGeometry {
  const n = l.vertices;
  const q = new Uint16Array(bin, l.pos, n * 3);
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = l.min[i % 3] + (q[i] / 65535) * (l.max[i % 3] - l.min[i % 3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // Las normales se rellenan a cuatro bytes: es lo que esperan las tarjetas gráficas.
  const raw = new Int8Array(bin, l.normal, n * 3);
  const normal = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) normal.set(raw.subarray(i * 3, i * 3 + 3), i * 4);
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin, l.uv, n * 2), 2, true));
  g.setAttribute('shade', new THREE.BufferAttribute(Float32Array.from(new Uint8Array(bin, l.sombra, n), (v) => v / 255), 1));
  g.setAttribute('joint', new THREE.BufferAttribute(new Uint8Array(bin, l.hueso, n * 4), 4));
  g.setAttribute('pull', new THREE.BufferAttribute(new Uint8Array(bin, l.peso, n * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, l.tris, l.indices), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.5);
  return g;
}

/** Aplica los gestos comunes a las proporciones de un cuerpo: una fila por fotograma, tres casillas por hueso. */
export function posesOf(bin: ArrayBuffer, index: Index, body: Body): { data: Uint16Array<ArrayBuffer>; width: number; rows: number } {
  const { huesos, fotogramas, padres } = index;
  const clips = index.gestos[body.sexo];
  const width = huesos * 3;
  const rows = fotogramas + 1;
  const data = new Uint16Array(width * rows * clips.length * 4);
  const rest = body.reposo.map((r) => ({ q: new THREE.Quaternion(r[0 + 1], r[2], r[3], r[0]), t: new THREE.Vector3(r[4], r[5], r[6]) }));
  const offset = rest.map((r, b) => (padres[b] < 0 ? r.t.clone() : r.t.clone().sub(rest[padres[b]].t).applyQuaternion(rest[padres[b]].q.clone().invert())));
  const world = rest.map(() => ({ q: new THREE.Quaternion(), t: new THREE.Vector3() }));
  const turn = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  clips.forEach((clip, c) => {
    const spins = new Int16Array(bin, clip.giros, fotogramas * huesos * 4);
    const hips = new Float32Array(bin, clip.cadera, fotogramas * 3);
    const leg = rest[0].t.y / (body.sexo === 'f' ? 0.92 : 0.9);
    for (let row = 0; row < rows; row++) {
      // La última fila repite la primera: entre las dos se interpola el cierre del bucle.
      const f = row % fotogramas;
      for (let b = 0; b < huesos; b++) {
        const k = (f * huesos + b) * 4;
        const w = world[b];
        w.q.set(spins[k + 1], spins[k + 2], spins[k + 3], spins[k]).normalize();
        if (padres[b] < 0) w.t.set(hips[f * 3] * leg, hips[f * 3 + 1] * leg, hips[f * 3 + 2] * leg);
        else w.t.copy(offset[b]).applyQuaternion(world[padres[b]].q).add(world[padres[b]].t);
        turn.copy(rest[b].q).invert().premultiply(w.q);
        m.makeRotationFromQuaternion(turn);
        at.copy(rest[b].t).applyQuaternion(turn).negate().add(w.t);
        const e = m.elements;
        const o = ((c * rows + row) * width + b * 3) * 4;
        const cells = [e[0], e[4], e[8], at.x, e[1], e[5], e[9], at.y, e[2], e[6], e[10], at.z];
        for (let i = 0; i < 12; i++) data[o + i] = THREE.DataUtils.toHalfFloat(cells[i]);
      }
    }
  });
  return { data, width, rows };
}

export const loadPeople = (quality: Quality) => loadCast('gente', castOf(quality), quality.name === 'bajo' ? 1 : 4);

/** Personas de una carpeta preparada con gente.py. */
export async function loadCast(folder: string, names: readonly string[], sharp: number): Promise<PersonModel[]> {
  const url = (file: string) => `${import.meta.env.BASE_URL}${folder}/${file}`;
  const [index, bin] = await Promise.all([
    fetch(url('gente.json')).then((r) => r.json() as Promise<Index>),
    fetch(url('gente.bin')).then((r) => r.arrayBuffer()),
  ]);
  const loader = new THREE.TextureLoader();
  return Promise.all(names.map(async (name) => {
    const body = index.personas[name];
    const colour = await loader.loadAsync(url(`${name}.webp`));
    colour.colorSpace = THREE.SRGBColorSpace;
    colour.anisotropy = sharp;
    const { data, width, rows } = posesOf(bin, index, body);
    const poses = new THREE.DataTexture(data, width, data.length / 4 / width, THREE.RGBAFormat, THREE.HalfFloatType);
    poses.minFilter = poses.magFilter = THREE.LinearFilter;
    poses.needsUpdate = true;
    return { near: geometry(bin, body.niveles[0]), far: geometry(bin, body.niveles[1]), colour, poses, seconds: Array.from({ length: 5 }, (_, i) => index.gestos[body.sexo][i]?.segundos ?? 1), rows };
  }));
}

const PARS = /* glsl */ `
  attribute vec4 joint; attribute vec4 pull; attribute float shade; attribute vec4 act; attribute vec4 cloth;
  uniform sampler2D poses; uniform vec2 poseSize; uniform float poseRows; uniform float seconds[5]; uniform float windTime; uniform vec3 focus;
  varying float vShade; varying vec4 vCloth;
  mat4 poseAt(float clip, float phase) {
    float row = clip * poseRows + fract(windTime / seconds[int(clip)] + phase) * (poseRows - 1.0) + 0.5;
    vec4 a = vec4(0.0); vec4 b = vec4(0.0); vec4 c = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      if (pull[i] < 0.004) continue;
      float x = joint[i] * 3.0 + 0.5;
      a += pull[i] * textureLod(poses, vec2(x, row) / poseSize, 0.0);
      b += pull[i] * textureLod(poses, vec2(x + 1.0, row) / poseSize, 0.0);
      c += pull[i] * textureLod(poses, vec2(x + 2.0, row) / poseSize, 0.0);
    }
    return transpose(mat4(a, b, c, vec4(0.0, 0.0, 0.0, 1.0)));
  }`;

const MOVE = /* glsl */ `
  vec3 toCar = focus - instanceMatrix[3].xyz;
  float away = length(toCar);
  // Al acercarse el coche, cada cual se arranca a su distancia.
  float cheer = 1.0 - smoothstep(26.0 + act.w * 22.0, 34.0 + act.w * 22.0, away);
  mat4 bones = cheer < 1.0 ? poseAt(act.x, act.z) : mat4(0.0);
  if (cheer > 0.0) bones = bones * (1.0 - cheer) + poseAt(act.y, act.z) * cheer;
  vec3 body = (bones * vec4(position, 1.0)).xyz;
  // La cabeza sigue al coche, el tronco acompaña y los pies no se mueven.
  vec3 local = transpose(mat3(instanceMatrix)) * toCar;
  float look = clamp(atan(local.x, local.z), -1.25, 1.25) * (1.0 - smoothstep(55.0, 80.0, away)) * smoothstep(0.7, 1.65, body.y);
  float cl = cos(look); float sl = sin(look);
  mat3 swing = mat3(cl, 0.0, -sl, 0.0, 1.0, 0.0, sl, 0.0, cl);
  body = swing * body;
  vShade = shade; vCloth = cloth;`;

function patch(material: THREE.Material, person: PersonModel, lit: boolean) {
  const image = person.poses.image as { width: number; height: number };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      poses: { value: person.poses }, poseSize: { value: new THREE.Vector2(image.width, image.height) }, poseRows: { value: person.rows },
      seconds: { value: person.seconds }, windTime, focus: crowdFocus,
    });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS}`);
    if (lit) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <beginnormal_vertex>', `${MOVE}\n vec3 objectNormal = swing * mat3(bones) * normal;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = body;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShade; varying vec4 vCloth;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          if (vMapUv.x < 0.624) {
            // Otra ropa para la misma persona: se tiñe la tela y se respeta la piel.
            vec3 c = diffuseColor.rgb;
            float skin = smoothstep(0.24, 0.32, c.g / (c.r + 1e-3)) * (1.0 - smoothstep(0.66, 0.78, c.g / (c.r + 1e-3))) * step(0.06, c.r);
            diffuseColor.rgb = mix(c, dot(c, vec3(0.3, 0.5, 0.2)) * vCloth.rgb, vCloth.a * (1.0 - skin));
          }
          diffuseColor.rgb *= vShade;
          // De lejos los mechones se promedian con el hueco: se compensa para que nadie se quede calvo.
          vec2 px = fwidth(vMapUv) * vec2(1024.0, 640.0);
          diffuseColor.a *= 1.0 + 0.3 * max(0.0, log2(max(px.x, px.y)));`);
    } else {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `${MOVE}\n vec3 transformed = body;`);
    }
  };
  material.customProgramCacheKey = () => `gente${lit}`;
}

/** Materiales de una persona: el que se ve y el que da sombra. */
export function personMaterials(p: PersonModel) {
  const lit = new THREE.MeshLambertMaterial({ map: p.colour, alphaTest: 0.45, side: THREE.DoubleSide });
  patch(lit, p, true);
  const shadow = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  patch(shadow, p, false);
  return { lit, shadow };
}

/** Alguien suelto que repite un gesto (número de orden en gente.py), fuera del público. */
export function person(p: PersonModel, gesture: number, phase: number) {
  const { lit, shadow } = personMaterials(p);
  const geo = p.near.clone();
  geo.setAttribute('act', new THREE.InstancedBufferAttribute(new Float32Array([gesture, gesture, phase, 0]), 4));
  geo.setAttribute('cloth', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
  const mesh = new THREE.InstancedMesh(geo, lit, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.customDepthMaterial = shadow;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return { mesh, dispose: () => { mesh.dispose(); geo.dispose(); lit.dispose(); shadow.dispose(); } };
}

export function buildCrowd(props: Prop[], people: PersonModel[], quality: Quality, keep: <T extends { dispose(): void }>(x: T) => T): Sector[] {
  const crowd = props.filter((p) => p.kind === 'persona');
  if (!people.length) return [];
  const rand = rng(23);
  const mats = people.map((p) => {
    const { lit, shadow } = personMaterials(p);
    return { lit: keep(lit), shadow: keep(shadow) };
  });
  const sectors: Sector[] = [];
  for (const items of bySector(crowd, 60).values()) {
    const near = new THREE.Group();
    const far = new THREE.Group();
    people.forEach((person, v) => {
      const list = items.filter((p) => personAt(p, people.length) === v);
      if (!list.length) return;
      // Gesto tranquilo, gesto al pasar el coche, fase y distancia a la que se arranca. El comisario no celebra.
      const act = Float32Array.from(list.flatMap(() => [rand() < 0.75 || v === 0 ? LOOK : 1, v === 0 ? 2 : CHEERS[Math.floor(rand() * 4)], rand(), rand()]));
      // La primera vez que sale en el grupo lleva su ropa; las demás, otro color.
      const cloth = Float32Array.from(list.flatMap((_, i) => {
        const c = new THREE.Color().setHSL(rand(), 0.25 + rand() * 0.4, 0.5);
        const k = 0.5 / (c.r * 0.3 + c.g * 0.5 + c.b * 0.2) + 0.4;
        return [c.r * k, c.g * k, c.b * k, i && v ? 0.55 + rand() * 0.3 : 0];
      }));
      for (const [group, source] of [[near, person.near], [far, person.far]] as const) {
        const geo = keep(source.clone());
        geo.setAttribute('act', new THREE.InstancedBufferAttribute(act, 4));
        geo.setAttribute('cloth', new THREE.InstancedBufferAttribute(cloth, 4));
        const mesh = instanced(list, geo, mats[v].lit, { rot: (p) => [p.rot, 0], scale: (p) => [p.scale, p.scale, p.scale], cast: quality.shadows, receive: quality.shadows });
        mesh.customDepthMaterial = mats[v].shadow;
        group.add(mesh);
      }
    });
    sectors.push({ near, far, ...centre(items), reach: 0.7, detail: quality.name === 'bajo' ? 12 : quality.name === 'medio' ? 32 : 55 });
  }
  return sectors;
}
