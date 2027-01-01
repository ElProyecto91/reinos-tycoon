import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { rng } from '../../utils/math';
import type { Quality } from '../engine/quality';
import type { Prop } from '../stages/scenery';
import { windTime } from './billboard';
import { HOLD, holdable, ITEMS, type Item, type Spec } from './crowdItems';
import { worn, type Worn } from './crowdGear';

/**
 * Público, comisarios, prensa y asistencia. Cuerpos, caras y gestos vienen de tools/blender/gente.py; la tarjeta
 * gráfica mueve los huesos leyendo una lámina con la pose de cada fotograma, así que cien personas animadas cuestan
 * lo mismo que cien estatuas para el procesador. Cada una elige su nivel de detalle según lo cerca que esté.
 */
type Vec = [number, number, number];
/** Dónde está un trozo comprimido, cuánto ocupa, cuántos elementos tiene y de cuántos bytes. */
type Chunk = [offset: number, length: number, count: number, size: number];
type Sex = 'f' | 'm';

interface Body {
  sexo: Sex;
  /** Giro y posición de cada hueso en reposo. */
  reposo: number[][];
  min: Vec;
  max: Vec;
  /** Metros que mueve como mucho una expresión. */
  gesto: number;
  /** Estatura. */
  cima: number;
  ojos: [Vec, Vec];
  trozos: Record<string, Chunk>;
}

interface Index {
  huesos: number;
  fotogramas: number;
  padres: number[];
  gestos: { segundos: Partial<Record<Sex, number[]>>; trozos: Record<string, Chunk> };
  personas: Record<string, Body>;
}

/** En el orden de gente.py: las primeras son las que se cargan en calidad baja. */
export const PEOPLE = [
  'comisario', 'ella_a', 'el_a', 'ella_b', 'el_b', 'peque', 'el_c', 'ella_c', 'el_d', 'ella_d', 'el_e', 'ella_e', 'el_f', 'el_g', 'foto', 'prensa',
  'jefe', 'jefa', 'ella_f', 'el_h', 'nina', 'el_i', 'ella_g', 'el_j', 'comisaria', 'sanitario',
] as const;
export type PersonName = (typeof PEOPLE)[number];
const who = (name: PersonName) => PEOPLE.indexOf(name);
/** Quien está trabajando: no se mezcla con el público ni cambia de ropa. */
const STAFF: readonly number[] = (['comisario', 'comisaria', 'foto', 'prensa', 'sanitario', 'jefe', 'jefa'] as const).map(who);
const KIDS: readonly number[] = (['peque', 'nina'] as const).map(who);
/** Quien puede ir con mochila: con melena se le metería en la espalda. */
export const BAGS: readonly number[] = (['el_a', 'el_b', 'peque', 'el_d', 'el_f', 'ella_e', 'el_i', 'el_j'] as const).map(who);

/** Gestos en el orden de gente.py. */
const G = { puno: 0, palmas: 1, saluda: 2, mira: 3, anima: 4, salta: 5, aplaude: 6, espera: 7, habla: 8, bebe: 9, movil: 10, graba: 11, sentado: 12, mira2: 13, camara: 14 } as const;

export interface PersonModel {
  /** De más a menos detalle: comparten vértices y solo cambia la lista de triángulos. */
  levels: THREE.BufferGeometry[];
  colour: THREE.Texture;
  /** Relieve, aspereza y piel; en calidad baja no se carga. */
  surface: THREE.Texture | null;
  /** Cara con el doble de detalle, solo en calidad alta. */
  face: THREE.Texture | null;
  body: Body;
  /** Dónde empiezan sus gestos en la lámina de poses: casilla y fila. */
  origin: [number, number];
}

export interface Cast {
  people: PersonModel[];
  poses: THREE.DataTexture;
  rows: number;
  seconds: Partial<Record<Sex, number[]>>;
  dispose(): void;
}

/** Punto al que mira el público: el coche. */
export const crowdFocus = { value: new THREE.Vector3(0, -1e4, 0) };

/** Cuántas personas distintas se cargan: cada una ocupa memoria de la tarjeta gráfica. */
export const castOf = (quality: Quality) => PEOPLE.slice(0, quality.name === 'bajo' ? 7 : quality.name === 'medio' ? 18 : PEOPLE.length);

/** Quién ocupa cada sitio del público, por orden. El primero de cada grupo vigila el tramo; los cuatro primeros grupos son salida y meta. */
export function assignCast(spots: Prop[], cast: number): number[] {
  const crowd = Array.from({ length: cast }, (_, i) => i).filter((i) => !STAFF.includes(i));
  let group = -1;
  let n = 0;
  return spots.map((p) => {
    if (p.variant === 0) {
      group++;
      n = 0;
    } else n++;
    const staff = n === 0 ? (group % 2 ? 'comisaria' : 'comisario')
      : n === 4 && (group < 4 || group % 2) ? 'foto'
        : n === 6 && group < 4 ? (group % 2 ? 'jefa' : 'jefe')
          : n === 9 && group < 4 ? (group % 2 ? 'sanitario' : 'prensa') : null;
    if (staff && who(staff) < cast) return who(staff);
    if (n === 0) return 0;
    // La baraja del tramo tiene trece cartas; con más gente cargada, la mitad de las veces sale la de detrás.
    const v = p.variant - 1;
    const back = v + 13 < crowd.length && Math.abs(Math.sin(p.x * 12.9 + p.z * 78.2)) < 0.5;
    return crowd[(back ? v + 13 : v) % crowd.length];
  });
}

/** Lo que hace alguien del público: gesto tranquilo, gesto al pasar el coche y objeto en la mano. */
export interface Performer {
  x: number; y: number; z: number; rot: number; scale: number;
  who: number;
  idle: number;
  cheer: number;
  phase: number;
  /** De 0 a 1: a qué distancia del coche se arranca. */
  start: number;
  item: Item | null;
  /** Lo que lleva puesto. */
  gear: Worn | null;
  /** Color de la prenda de arriba y cuánto se nota. */
  cloth: [number, number, number, number];
  /** Claridad del pantalón, cuánto pierde el color y alegría de la cara. */
  mood: [number, number, number];
}

/** Polo de cada equipo. */
const TEAMS = ['#b3231f', '#1f3566', '#2e6b46', '#d0641c'].map((c) => new THREE.Color(c));
const SHIRTS = ['#e8e6e0', '#24262b', '#1f3566', '#b3231f', '#e0b21c', '#2f74b8', '#7c8288', '#2e6b46', '#d0641c', '#6d2f4d', '#8fb7cf', '#c9a98a'].map((c) => new THREE.Color(c));

export function performers(props: Prop[], cast: number): Performer[] {
  const spots = props.filter((p) => p.kind === 'persona');
  const rand = rng(23);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  const seen = new Set<number>();
  const kinds = assignCast(spots, cast);
  return spots.map((p, i) => {
    const id = kinds[i];
    if (p.variant === 0) seen.clear();
    const twin = seen.has(id);
    seen.add(id);
    const role = PEOPLE[id];
    const calm = pick([G.mira, G.mira2, G.espera, G.espera, G.habla]);
    let act: [idle: number, cheer: number, item: Item | null];
    const roll = rand();
    if (role === 'comisario' || role === 'comisaria') act = [G.bebe, G.bebe, 'radio'];
    else if (role === 'sanitario') act = [G.mira2, G.mira, 'botiquin'];
    else if (role === 'foto') act = [G.camara, G.graba, 'camara'];
    else if (role === 'prensa') act = [G.bebe, G.bebe, 'micro'];
    else if (role === 'jefe') act = [G.habla, G.palmas, null];
    else if (role === 'jefa') act = [G.movil, G.puno, 'carpeta'];
    else if (roll < 0.12) act = [calm, pick([G.puno, G.saluda]), 'bandera'];
    else if (KIDS.includes(id)) act = [calm, pick([G.puno, G.palmas, G.saluda, G.salta]), null];
    else if (roll < 0.3) act = [G.movil, G.graba, 'movil'];
    else if (roll < 0.4) act = [G.bebe, G.bebe, 'vaso'];
    else if (roll < 0.45) act = [G.sentado, G.sentado, 'silla'];
    else act = [calm, pick([G.puno, G.palmas, G.saluda, G.anima, G.salta, G.aplaude]), null];
    const staff = STAFF.includes(id);
    const boss = role === 'jefe' || role === 'jefa';
    const c = boss ? TEAMS[Math.floor(i / 7) % TEAMS.length] : pick(SHIRTS);
    const bag = role === 'foto' || (BAGS.includes(id) && act[2] !== 'silla' && Math.abs(Math.sin(p.x * 7.1 + p.z * 31.7)) < 0.45);
    return {
      x: p.x, y: p.y, z: p.z, rot: p.rot, scale: p.scale, who: id,
      idle: act[0], cheer: act[1], item: act[2], gear: boss ? 'cascos' : bag ? 'mochila' : null, phase: rand(), start: rand(),
      // La primera vez que sale en el grupo lleva su ropa; las demás, otro color.
      cloth: [c.r, c.g, c.b, boss ? 0.9 : twin && !staff ? 0.85 : 0],
      mood: [twin && !staff ? 0.55 + rand() * 0.8 : 1, twin && !staff ? rand() : 0, staff ? 0 : 0.35 + rand() * 0.65],
    };
  });
}

function unpack(bin: Uint8Array, [offset, length, count, size]: Chunk): ArrayBuffer {
  // El lector trabaja de cuatro en cuatro bytes.
  const out = new Uint8Array(count * size);
  MeshoptDecoder.decodeVertexBuffer(out, count, size, bin.subarray(offset, offset + length));
  return out.buffer;
}

export function geometries(bin: Uint8Array, body: Body): THREE.BufferGeometry[] {
  const { trozos } = body;
  const point = new Uint16Array(unpack(bin, trozos.pos));
  const normal = new Int8Array(unpack(bin, trozos.normal));
  const joint = new Uint8Array(unpack(bin, trozos.hueso));
  const pull = new Uint8Array(unpack(bin, trozos.peso));
  // Hay tarjetas que solo admiten dieciséis datos por vértice: la prenda viaja con el primer hueso, y la sombra
  // propia, en lugar del cuarto peso, que es lo que falta para sumar uno.
  for (let i = 0; i < joint.length; i += 4) {
    joint[i] += 32 * point[i + 3];
    pull[i + 3] = normal[i + 3] * 2;
  }
  const shared: Record<string, THREE.BufferAttribute> = {
    position: new THREE.BufferAttribute(point, 4, true),
    normal: new THREE.BufferAttribute(normal, 4, true),
    uv: new THREE.BufferAttribute(new Uint16Array(unpack(bin, trozos.uv)), 2, true),
    joint: new THREE.BufferAttribute(joint, 4),
    pull: new THREE.BufferAttribute(pull, 4, true),
    smile: new THREE.BufferAttribute(new Int8Array(unpack(bin, trozos.sonrisa)), 4, true),
    shout: new THREE.BufferAttribute(new Int8Array(unpack(bin, trozos.grito)), 4, true),
  };
  return [0, 1, 2].map((k) => {
    const [offset, length, count] = trozos[`n${k}`];
    const list = new Uint8Array(count * 2);
    MeshoptDecoder.decodeIndexBuffer(list, count, 2, bin.subarray(offset, offset + length));
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(shared)) g.setAttribute(name, a);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(list.buffer), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.5);
    return g;
  });
}

/** Tras los huesos van los apoyos de los objetos, en el orden de HOLD. */
const HOLDS = Object.keys(HOLD).length;
/** Cuerpos por fila de la lámina de poses, para no pasar del tamaño máximo de textura. */
const COLUMNS = 8;

type Clip = { spins: Int16Array; hips: Float32Array };

/** Aplica los gestos comunes a las proporciones de cada cuerpo: una fila por fotograma, tres casillas por hueso. */
export function posesOf(index: Index, clips: Partial<Record<Sex, Clip[]>>, bodies: Body[]) {
  const { huesos, fotogramas, padres } = index;
  const count = Math.max(...Object.values(clips).map((c) => c.length));
  const block = (huesos + HOLDS) * 3;
  const rows = fotogramas + 1;
  const width = block * Math.min(COLUMNS, bodies.length);
  const height = rows * count * Math.ceil(bodies.length / COLUMNS);
  const data = new Uint16Array(width * height * 4);
  const half = THREE.DataUtils.toHalfFloat;
  const turn = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const palms = [new THREE.Vector3(), new THREE.Vector3()];
  const origins: [number, number][] = [];
  bodies.forEach((body, who) => {
    const rest = body.reposo.map((r) => ({ q: new THREE.Quaternion(r[1], r[2], r[3], r[0]), t: new THREE.Vector3(r[4], r[5], r[6]) }));
    const offset = rest.map((r, b) => (padres[b] < 0 ? r.t.clone() : r.t.clone().sub(rest[padres[b]].t).applyQuaternion(rest[padres[b]].q.clone().invert())));
    const undo = rest.map((r) => r.q.clone().invert());
    const world = rest.map(() => ({ q: new THREE.Quaternion(), t: new THREE.Vector3() }));
    const x0 = (who % COLUMNS) * block;
    const y0 = Math.floor(who / COLUMNS) * rows * count;
    origins.push([x0, y0]);
    const leg = rest[0].t.y / (body.sexo === 'f' ? 0.92 : 0.9);
    clips[body.sexo]!.forEach(({ spins, hips }, c) => {
      for (let row = 0; row < rows; row++) {
        // La última fila repite la primera: entre las dos se interpola el cierre del bucle.
        const f = row % fotogramas;
        let o = ((y0 + c * rows + row) * width + x0) * 4;
        const write = () => {
          const e = m.elements;
          for (let i = 0; i < 3; i++) {
            data[o++] = half(e[i]);
            data[o++] = half(e[4 + i]);
            data[o++] = half(e[8 + i]);
            data[o++] = half(e[12 + i]);
          }
        };
        for (let b = 0; b < huesos; b++) {
          const k = (b * fotogramas + f) * 4;
          const w = world[b];
          w.q.set(spins[k + 1], spins[k + 2], spins[k + 3], spins[k]).normalize();
          if (padres[b] < 0) w.t.fromArray(hips, f * 3).multiplyScalar(leg);
          else w.t.copy(offset[b]).applyQuaternion(world[padres[b]].q).add(world[padres[b]].t);
          turn.multiplyQuaternions(w.q, undo[b]);
          m.makeRotationFromQuaternion(turn).setPosition(at.copy(rest[b].t).applyQuaternion(turn).negate().add(w.t));
          write();
        }
        // Las manos son los huesos 9 y 19 y la cabeza, el 5.
        for (const b of [19, 9, 5]) {
          m.makeRotationFromQuaternion(world[b].q).setPosition(world[b].t);
          write();
        }
        [19, 9].forEach((b, i) => palms[i].set(0.08, 0.03, 0).applyQuaternion(world[b].q).add(world[b].t));
        m.identity().setPosition(at.addVectors(palms[0], palms[1]).multiplyScalar(0.5));
        write();
        m.identity();
        write();
      }
    });
  });
  return { data, width, height, rows, origins };
}

type Sharpness = 'justa' | 'normal' | 'fina';
export const loadPeople = (quality: Quality) => loadCast('gente', castOf(quality), quality.name === 'bajo' ? 'justa' : quality.name === 'medio' ? 'normal' : 'fina');

/** Personas de una carpeta preparada con gente.py. */
export async function loadCast(folder: string, names: readonly string[], sharp: Sharpness): Promise<Cast> {
  const url = (file: string) => `${import.meta.env.BASE_URL}${folder}/${file}`;
  const get = async (file: string) => {
    const r = await fetch(url(file));
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r;
  };
  const bytes = async (file: string) => new Uint8Array(await (await get(file)).arrayBuffer());
  const loader = new THREE.TextureLoader();
  const image = async (file: string, srgb: boolean) => {
    const t = await loader.loadAsync(url(file));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = sharp === 'justa' ? 1 : 4;
    t.flipY = false;
    return t;
  };
  const [index, moves] = await Promise.all([get('gente.json').then((r) => r.json() as Promise<Index>), bytes('gestos.bin'), MeshoptDecoder.ready]);
  const { segundos, trozos } = index.gestos;
  const clips: Partial<Record<Sex, Clip[]>> = {};
  for (const sex of Object.keys(segundos) as Sex[]) {
    clips[sex] = segundos[sex]!.map((_, i) => ({ spins: new Int16Array(unpack(moves, trozos[`${sex}${i}`])), hips: new Float32Array(unpack(moves, trozos[`${sex}${i}c`])) }));
  }
  const { data, width, height, rows, origins } = posesOf(index, clips, names.map((n) => index.personas[n]));
  const poses = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  poses.minFilter = poses.magFilter = THREE.LinearFilter;
  poses.needsUpdate = true;
  const people = await Promise.all(names.map(async (name, i): Promise<PersonModel> => {
    const fine = sharp === 'fina';
    const plain = () => (sharp === 'justa' ? null : image(`${name}_n.webp`, false));
    const [bin, colour, surface, face] = await Promise.all([
      bytes(`${name}.bin`), image(`${name}.webp`, true),
      // Las láminas finas no se guardan para jugar sin conexión: si faltan, valen las normales.
      fine ? image(`hd/${name}_n.webp`, false).catch(plain) : plain(),
      fine ? image(`hd/${name}_cara.webp`, true).catch(() => null) : null,
    ]);
    const body = index.personas[name];
    return { levels: geometries(bin, body), colour, surface, face, body, origin: origins[i] };
  }));
  const dispose = () => {
    poses.dispose();
    for (const p of people) for (const t of [...p.levels, p.colour, p.surface, p.face]) t?.dispose();
  };
  return { people, poses, rows, seconds: segundos, dispose };
}

/** act: gesto tranquilo, gesto de ánimo, fase y arranque. source: casilla y fila de sus poses y segundos de cada gesto. */
const POSE = /* glsl */ `
  attribute vec4 act; attribute vec4 source; attribute vec4 mood;
  uniform sampler2D poses; uniform vec2 poseSize; uniform float poseRows; uniform float windTime; uniform vec3 focus;
  float rowOf(float clip, float length_) { return source.y + clip * poseRows + fract(windTime / length_ + act.z) * (poseRows - 1.0) + 0.5; }
  mat4 boneAt(float bone, float row) {
    vec2 at = vec2(source.x + bone * 3.0 + 0.5, row);
    return transpose(mat4(textureLod(poses, at / poseSize, 0.0), textureLod(poses, (at + vec2(1.0, 0.0)) / poseSize, 0.0), textureLod(poses, (at + vec2(2.0, 0.0)) / poseSize, 0.0), vec4(0.0, 0.0, 0.0, 1.0)));
  }
  float cheerOf(float away) {
    // Al acercarse el coche, cada cual se arranca a su distancia.
    return 1.0 - smoothstep(26.0 + act.w * 22.0, 34.0 + act.w * 22.0, away);
  }
  mat3 swingOf(vec3 toCar, float away, float height) {
    // La cabeza sigue al coche, el tronco acompaña y los pies no se mueven.
    vec3 local = transpose(mat3(instanceMatrix)) * toCar;
    float look = clamp(atan(local.x, local.z), -1.25, 1.25) * (1.0 - smoothstep(55.0, 80.0, away)) * smoothstep(0.4, 0.9, height / mood.w);
    float cl = cos(look); float sl = sin(look);
    return mat3(cl, 0.0, -sl, 0.0, 1.0, 0.0, sl, 0.0, cl);
  }`;

const SKIN = /* glsl */ `
  attribute vec4 joint; attribute vec4 pull;
  mat4 skinAt(float row) {
    vec4 w = vec4(pull.xyz, 1.0 - pull.x - pull.y - pull.z);
    mat4 m = w.x * boneAt(mod(joint.x, 32.0), row);
    for (int i = 1; i < 4; i++) if (w[i] > 0.003) m += w[i] * boneAt(joint[i], row);
    return m;
  }`;

const PARS = /* glsl */ `${POSE}${SKIN}
  attribute vec4 smile; attribute vec4 shout; attribute vec4 cloth;
  uniform vec3 low; uniform vec3 span; uniform float gesture;
  varying float vShade; varying vec4 vCloth; varying vec4 vWear;`;

const MOVE = /* glsl */ `
  vec3 toCar = focus - instanceMatrix[3].xyz;
  float away = length(toCar);
  float cheer = cheerOf(away);
  mat4 bones = cheer < 1.0 ? skinAt(rowOf(act.x, source.z)) : mat4(0.0);
  if (cheer > 0.0) bones = bones * (1.0 - cheer) + skinAt(rowOf(act.y, source.w)) * cheer;
  // La cara: media sonrisa de fondo, gritos a golpes cuando pasa el coche y parpadeo.
  float yell = cheer * smoothstep(0.3, 0.6, mood.z) * smoothstep(-0.2, 0.7, sin(windTime * (4.0 + act.w * 3.0) + act.z * 40.0));
  float grin = mood.z * mix(0.45, 1.0, cheer) * (1.0 - yell);
  float blink = 1.0 - smoothstep(0.02, 0.05, abs(fract(windTime / (2.6 + act.w * 2.4) + act.z * 7.0) - 0.5));
  vec3 face = smile.xyz * grin + shout.xyz * yell + vec3(0.0, smile.w, shout.w) * blink;
  vec3 body = (bones * vec4(low + position * span + face * gesture, 1.0)).xyz;
  mat3 swing = swingOf(toCar, away, body.y);
  body = swing * body;`;

const FRAGMENT = /* glsl */ `
  varying float vShade; varying vec4 vCloth; varying vec4 vWear;
  float skinness = 0.0;`;

/** Ropa distinta para la misma persona, sombra propia y mechones que no desaparecen de lejos. */
const colourOf = (p: PersonModel) => /* glsl */ `
  #include <map_fragment>
  ${p.face ? `{
    vec2 cell = vec2(0.375, 0.6); vec2 along = dFdx(vMapUv) / cell; vec2 across = dFdy(vMapUv) / cell;
    if (vMapUv.x > 0.6255 && vMapUv.y < 0.5995) diffuseColor.rgb = textureGrad(faceMap, (vMapUv - vec2(0.625, 0.0)) / cell, along, across).rgb;
  }` : ''}
  ${p.surface ? 'vec4 surface = texture2D(surfaceMap, vMapUv); skinness = clamp((surface.a - 0.35) / 0.65, 0.0, 1.0);'
    : 'skinness = smoothstep(0.35, 0.65, vWear.w);'}
  {
    vec3 c = diffuseColor.rgb;
    float grey = dot(c, vec3(0.3, 0.55, 0.15));
    float top = step(0.5, vWear.x) * step(vWear.x, 1.5);
    float bottom = step(1.5, vWear.x) * step(vWear.x, 2.5);
    c = mix(c, vCloth.rgb * (0.35 + 1.6 * grey), vCloth.a * top * (1.0 - skinness));
    c = mix(c, mix(c, vec3(grey), vWear.z) * vWear.y, bottom * (1.0 - skinness));
    diffuseColor.rgb = c * mix(clamp(vShade, 0.0, 1.0), 1.0, 0.12);
  }
  // De lejos los mechones se promedian con el hueco: se compensa para que nadie se quede calvo.
  vec2 px = fwidth(vMapUv) * vec2(1024.0, 640.0);
  diffuseColor.a *= 1.0 + 0.3 * max(0.0, log2(max(px.x, px.y)));`;

/** Relieve sin tangentes: se deducen de cómo cambia la lámina en pantalla. */
const NORMAL = /* glsl */ `
  {
    vec2 bump = surface.xy * 2.0 - 1.0;
    vec3 q0 = dFdx(-vViewPosition); vec3 q1 = dFdy(-vViewPosition);
    vec2 st0 = dFdx(vMapUv); vec2 st1 = dFdy(vMapUv);
    vec3 q1p = cross(q1, normal); vec3 q0p = cross(normal, q0);
    vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float k = det == 0.0 ? 0.0 : inversesqrt(det);
    normal = normalize((T * bump.x + B * bump.y) * k * RELIEF + normal * sqrt(max(0.05, 1.0 - dot(bump, bump))));
  }`;

/** La luz atraviesa la piel: en el borde de la sombra se corre hacia el rojo. El brillo no: se queda como estaba. */
const LIGHTS = THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF', /* glsl */ `
  vec3 wrap = vec3(0.34, 0.17, 0.12);
  vec3 soft = clamp((dot(geometryNormal, directLight.direction) + wrap) / (1.0 + wrap), 0.0, 1.0);
  reflectedLight.directDiffuse += mix(irradiance, soft * soft * directLight.color, skinness) * diffuseBRDF`);

function patch(material: THREE.Material, person: PersonModel, cast: Cast, lit: boolean) {
  const { min, max, gesto } = person.body;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      ...poseUniforms(cast), low: { value: new THREE.Vector3(...min) }, span: { value: new THREE.Vector3(...max).sub(new THREE.Vector3(...min)) }, gesture: { value: gesto },
      surfaceMap: { value: person.surface }, faceMap: { value: person.face },
    });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PARS}`);
    if (!lit) {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `${MOVE}\n vec3 transformed = body;`);
      return;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <beginnormal_vertex>', `${MOVE}
        vShade = pull.w; vCloth = cloth; float wear = floor(joint.x / 32.0); vWear = vec4(mod(wear, 4.0), mood.xy, step(3.5, wear));
        vec3 objectNormal = swing * mat3(bones) * normal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = body;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT}\n${person.surface ? 'uniform sampler2D surfaceMap;' : ''}${person.face ? 'uniform sampler2D faceMap;' : ''}`)
      .replace('#include <map_fragment>', colourOf(person))
      // Los mechones son láminas con la luz del cráneo: se iluminan igual por las dos caras.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surface.b;')
      .replace('#include <normal_fragment_maps>', !person.surface ? '' : NORMAL.replace('RELIEF', 'mix(1.0, 0.75, skinness)'))
      .replace('#include <lights_physical_pars_fragment>', LIGHTS)
      // Donde no llega el cielo tampoco se refleja.
      .replace('#include <aomap_fragment>', person.surface ? 'float open = smoothstep(0.35, 0.9, vShade); reflectedLight.indirectSpecular *= open; reflectedLight.directSpecular *= open;' : '');
  };
  material.customProgramCacheKey = () => `gente${lit}${!!person.surface}${!!person.face}`;
}

const poseUniforms = (cast: Cast) => {
  const { width, height } = cast.poses.image as { width: number; height: number };
  return { poses: { value: cast.poses }, poseSize: { value: new THREE.Vector2(width, height) }, poseRows: { value: cast.rows }, windTime, focus: crowdFocus };
};

/** Materiales de una persona: el que se ve y el que da sombra. */
function personMaterials(p: PersonModel, cast: Cast) {
  const common = { map: p.colour, alphaTest: 0.45, side: THREE.DoubleSide, alphaToCoverage: !!p.surface };
  const lit = p.surface ? new THREE.MeshStandardMaterial({ ...common, metalness: 0 }) : new THREE.MeshLambertMaterial(common);
  patch(lit, p, cast, true);
  const shadow = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  patch(shadow, p, cast, false);
  return { lit, shadow };
}

/** Un modelo repetido con sus datos por persona. Solo se vuelve a mandar a la tarjeta cuando cambia quién sale. */
class Troupe {
  readonly mesh: THREE.InstancedMesh;
  private shown: number[] = [];
  private next: number[] = [];
  private readonly rows: { attribute: THREE.InstancedBufferAttribute; read: (p: Performer) => readonly number[] }[];

  constructor(geometry: THREE.BufferGeometry, lit: THREE.Material, shadow: THREE.Material, size: number, private readonly cast: Cast, dressed: boolean, shadows: boolean) {
    const geo = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(geometry.attributes)) geo.setAttribute(name, a);
    geo.setIndex(geometry.index);
    geo.boundingSphere = geometry.boundingSphere;
    const row = (name: string, read: (p: Performer) => readonly number[]) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      geo.setAttribute(name, attribute);
      return { attribute, read };
    };
    this.rows = [
      row('act', (p) => [p.idle, p.cheer, p.phase, p.start]),
      row('source', (p) => {
        const { origin, body } = this.cast.people[p.who];
        const seconds = this.cast.seconds[body.sexo]!;
        return [...origin, seconds[p.idle], seconds[p.cheer]];
      }),
      row('mood', (p) => [...p.mood, this.cast.people[p.who].body.cima]),
      ...(dressed ? [row('cloth', (p) => p.cloth)] : []),
    ];
    this.mesh = new THREE.InstancedMesh(geo, lit, size);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = shadow;
    this.mesh.castShadow = this.mesh.receiveShadow = shadows;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  add(i: number) {
    this.next.push(i);
  }

  flush(all: Performer[], place: (p: Performer) => THREE.Matrix4) {
    const list = this.next;
    const same = list.length === this.shown.length && list.every((v, k) => v === this.shown[k]);
    this.next = this.shown;
    this.shown = list;
    this.next.length = 0;
    if (same) return;
    list.forEach((i, k) => {
      this.mesh.setMatrixAt(k, place(all[i]));
      for (const { attribute, read } of this.rows) attribute.set(read(all[i]), k * 4);
    });
    this.mesh.count = list.length;
    this.mesh.visible = list.length > 0;
    for (const a of [this.mesh.instanceMatrix, ...this.rows.map((r) => r.attribute)]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, list.length * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
  }
}

const quat = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const up = new THREE.Vector3(0, 1, 0);
const place = (p: Performer) => matrix.compose(new THREE.Vector3(p.x, p.y, p.z), quat.setFromAxisAngle(up, p.rot), new THREE.Vector3(p.scale, p.scale, p.scale));

/** Metros hasta los que se dibuja cada nivel de detalle y cuántas personas caben en el mejor. */
const DETAIL = { bajo: [0, 12, 0], medio: [7, 30, 8], alto: [15, 55, 26] } as const;

export interface Crowd {
  group: THREE.Group;
  update(camera: THREE.Camera, reach?: number): void;
  dispose(): void;
}

export function buildCrowd(all: Performer[], cast: Cast, quality: Quality): Crowd {
  const group = new THREE.Group();
  const trash: { dispose(): void }[] = [];
  const troupes = cast.people.map((person, v) => {
    const size = all.filter((p) => p.who === v).length;
    if (!size) return null;
    const { lit, shadow } = personMaterials(person, cast);
    trash.push(lit, shadow);
    return person.levels.map((g) => new Troupe(g, lit, shadow, size, cast, true, quality.shadows));
  });
  const pose = { pars: POSE, skin: SKIN, uniforms: poseUniforms(cast) };
  const props = new Map<Item, Troupe>();
  for (const item of Object.keys(ITEMS) as Item[]) {
    const size = all.filter((p) => p.item === item).length;
    if (!size) continue;
    const { geometry, lit, shadow } = holdable(ITEMS[item], cast.people[0].body.reposo.length, pose, quality.name !== 'bajo');
    trash.push(geometry, lit, shadow);
    props.set(item, new Troupe(geometry, lit, shadow, size, cast, false, quality.shadows));
  }
  // Lo que se lleva puesto se corta a la medida de cada cuerpo.
  const gear = cast.people.map((person, v) => {
    const wearers = all.filter((p) => p.who === v && p.gear);
    if (!wearers.length) return null;
    const { geometry, lit, shadow } = holdable(worn(wearers[0].gear!, person, v), cast.people[0].body.reposo.length, pose, quality.name !== 'bajo');
    trash.push(geometry, lit, shadow);
    return new Troupe(geometry, lit, shadow, wearers.length, cast, false, quality.shadows);
  });
  const everyone = [...troupes.flatMap((t) => t ?? []), ...props.values(), ...gear.flatMap((t) => t ?? [])];
  for (const t of everyone) group.add(t.mesh);

  const [best, good, seats] = DETAIL[quality.name];
  const level = new Uint8Array(all.length).fill(2);
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const near: [number, number][] = [];
  return {
    group,
    update(camera, reach = 1) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const far = quality.drawDistance * 0.7 * reach;
      const { x, y, z } = camera.position;
      near.length = 0;
      all.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.y + 1 - y, p.z - z);
        if (d > far) return;
        // Con sombra se deja margen: puede verse aunque quien la da quede fuera del encuadre.
        sphere.center.set(p.x, p.y + 1, p.z);
        sphere.radius = quality.shadows && d < quality.shadowRange ? 4 : 1.3;
        if (!frustum.intersectsSphere(sphere)) return;
        // Quien ya tiene un nivel lo conserva un poco más: en el límite no va y viene.
        const edge = (limit: number, l: number) => limit * (level[i] <= l ? 1.08 : 1);
        if (d < edge(best, 0)) near.push([d, i]);
        else {
          level[i] = d < edge(good, 1) ? 1 : 2;
          troupes[p.who]![level[i]].add(i);
        }
        if (p.item && d < good * 2) props.get(p.item)!.add(i);
        if (p.gear && d < good * 2) gear[p.who]!.add(i);
      });
      if (near.length > seats) near.sort((a, b) => a[0] - b[0]);
      near.forEach(([, i], k) => {
        level[i] = k < seats ? 0 : 1;
        troupes[all[i].who]![level[i]].add(i);
      });
      for (const t of everyone) t.flush(all, place);
    },
    dispose() {
      for (const t of [...everyone, ...trash]) t.dispose();
    },
  };
}

/** Alguien suelto que repite un gesto (número de orden en gente.py), fuera del público, con lo que lleve en las manos o en la cabeza. */
export function person(cast: Cast, who: number, gesture: number, phase: number, carries: readonly Spec[] = []) {
  const { lit, shadow } = personMaterials(cast.people[who], cast);
  const troupe = new Troupe(cast.people[who].levels[0], lit, shadow, 1, cast, true, true);
  const one: Performer = { x: 0, y: 0, z: 0, rot: 0, scale: 1, who, idle: gesture, cheer: gesture, phase, start: 0, item: null, gear: null, cloth: [0, 0, 0, 0], mood: [1, 0, 0.2] };
  const pose = { pars: POSE, skin: SKIN, uniforms: poseUniforms(cast) };
  const held = carries.map((spec) => {
    const made = holdable(spec, cast.people[0].body.reposo.length, pose, true);
    return { made, troupe: new Troupe(made.geometry, made.lit, made.shadow, 1, cast, false, true) };
  });
  const group = new THREE.Group();
  for (const t of [troupe, ...held.map((h) => h.troupe)]) {
    t.add(0);
    t.flush([one], place);
    group.add(t.mesh);
  }
  return { mesh: group, dispose: () => {
    for (const d of [troupe, lit, shadow, ...held.flatMap((h) => [h.troupe, h.made.geometry, h.made.lit, h.made.shadow])]) d.dispose();
  } };
}
