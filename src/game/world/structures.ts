import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from '../engine/quality';
import type { StageData } from '../engine/world';
import type { Barrier, Prop } from '../stages/scenery';
import { CORNERS, STOREY, type Volume } from '../stages/footing';
import { archHalf } from '../stages/track';
import { bySector, centre, instanced, type Sector } from './instancing';
import type { Library } from './materials';
import { textBanner, texture } from './textures';
import type { Flora } from '../stages/flora';
import type { IslandLook } from './island';

type Keep = <T extends { dispose(): void }>(x: T) => T;

class Mesher {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];

  quad(p: THREE.Vector3[], uv: [number, number][], color: THREE.Color) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(p[i].x, p[i].y, p[i].z);
      this.uv.push(uv[i][0], uv[i][1]);
      this.col.push(color.r, color.g, color.b);
    }
  }

  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Módulos modelados en Blender (tools/blender/fachadas.py): solo la pared toma el color de cada casa. */
function facadeMaterial(lib: Library, joinery: string, night: boolean) {
  const mat = new THREE.MeshStandardMaterial({ map: lib.tex.fachada, vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.reliefMap = { value: lib.tex.fachada_n };
    shader.uniforms.joinery = { value: new THREE.Color(joinery) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D reliefMap; uniform vec3 joinery;')
      .replace('#include <color_fragment>', `vec3 relief = texture2D(reliefMap, vMapUv).rgb;
        diffuseColor.rgb *= mix(joinery, vColor.rgb, relief.b);`)
      .replace('#include <normal_fragment_maps>', `{
        // Las paredes son verticales: el eje horizontal del módulo sale de la propia normal.
        vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 side = normalize(cross(up, normal));
        vec2 t = relief.rg * 2.0 - 1.0;
        normal = normalize(side * t.x + up * t.y + normal * sqrt(max(0.05, 1.0 - dot(t, t))));
      }`);
  };
  if (night) {
    const day = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, gl) => {
      day.call(mat, shader, gl);
      // Ventanas encendidas: una de cada tres, con luz cálida tras los visillos.
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `{
        vec2 cell = floor(vMapUv * vec2(4.0, 2.0));
        vec2 spot = vMapUv * vec2(4.0, 2.0) - cell;
        vec3 raw = pow(texture2D(map, vMapUv).rgb, vec3(0.4545));
        float light = dot(raw, vec3(0.333));
        float grey = max(raw.r, max(raw.g, raw.b)) - min(raw.r, min(raw.g, raw.b));
        // El hueco del cristal; el ventanuco (último módulo de arriba) es más pequeño.
        vec4 hole = mod(cell.x, 4.0) > 2.5 && mod(cell.y, 2.0) > 0.5 ? vec4(0.42, 0.4, 0.59, 0.64) : vec4(0.355, 0.05, 0.65, 0.745);
        float pane = (1.0 - relief.b) * step(hole.x, spot.x) * step(spot.x, hole.z) * step(hole.y, spot.y) * step(spot.y, hole.w)
          * (1.0 - smoothstep(0.04, 0.06, grey)) * (1.0 - smoothstep(0.55, 0.68, light));
        float who = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        totalEmissiveRadiance += pane * step(who, 0.34) * mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.55, 0.2), fract(who * 31.0)) * (0.12 + light * 0.9);
      }`);
    };
  }
  mat.customProgramCacheKey = () => (night ? 'fachada-noche' : 'fachada');
  return mat;
}

/** Casas sobre las huellas reales: azotea con pretil o tejado canario a dos aguas. */
function addHouse(h: Volume, variant: number, look: IslandLook, walls: Mesher, tiles: Mesher, flat: Mesher) {
  const c = Math.cos(h.rot);
  const s = Math.sin(h.rot);
  const at = (a: number, y: number, b: number) => new THREE.Vector3(h.x + c * a + s * b, y, h.z - s * a + c * b);
  const color = new THREE.Color(look.walls[variant]);
  const plinth = color.clone().multiplyScalar(0.5).lerp(new THREE.Color('#6b6257'), 0.4);
  const hw = h.w / 2;
  const hd = h.d / 2;
  const corners = CORNERS.map(([a, b]) => [a * hw, b * hd]);
  for (let i = 0; i < 4; i++) {
    const [a0, b0] = corners[i];
    const [a1, b1] = corners[(i + 1) % 4];
    const len = Math.hypot(a1 - a0, b1 - b0);
    const u = Math.max(1, Math.round(len / 3)) / 4;
    // El entero no cambia el dibujo (se repite); de noche distingue unas casas de otras.
    const u0 = ((variant * 3 + i * 5) % 4) / 4 + ((Math.abs(Math.round(h.x * 7 + h.z * 13)) + i) % 23) * 4;
    const tall = h.roof - h.base[i];
    // Medianera: donde no cabe una planta a la vista, pared ciega.
    const blind = tall < STOREY;
    const foot = blind ? h.roof : h.base[i];
    // Un palmo de zócalo es piedra; un muro entero asomando por la ladera va encalado como la casa.
    const bare = foot - h.bottom > 5.2;
    flat.quad([at(a0, h.bottom, b0), at(a1, h.bottom, b1), at(a1, foot, b1), at(a0, foot, b0)], [[0, 0], [1, 0], [1, 1], [0, 1]], blind || bare ? color : plinth);
    if (blind) continue;
    const floors = Math.max(1, Math.round(tall / 3));
    for (let f = 0; f < floors; f++) {
      const [y0, y1] = [foot + (tall * f) / floors, foot + (tall * (f + 1)) / floors];
      const v = f ? 0.5 : 0;
      const su = u0 + (f % 2) * 0.5;
      walls.quad([at(a0, y0, b0), at(a1, y0, b1), at(a1, y1, b1), at(a0, y1, b0)], [[su, v], [su + u, v], [su + u, v + 0.5], [su, v + 0.5]], color);
    }
  }
  const uvs: [number, number][] = [[0, 0], [h.w / 3, 0], [h.w / 3, h.d / 3], [0, h.d / 3]];
  if (look.tiled && variant % (look.tiled + 1) === 0 && Math.min(h.w, h.d) > 4) {
    const rise = Math.min(1.7, h.d * 0.24);
    const o = 0.25;
    const ridge0 = at(-hw, h.roof + rise, 0);
    const ridge1 = at(hw, h.roof + rise, 0);
    const white = new THREE.Color('#ffffff');
    tiles.quad([at(-hw - o, h.roof - 0.05, hd + o), at(hw + o, h.roof - 0.05, hd + o), ridge1, ridge0], uvs, white);
    tiles.quad([at(hw + o, h.roof - 0.05, -hd - o), at(-hw - o, h.roof - 0.05, -hd - o), ridge0, ridge1], uvs, white);
    for (const side of [-1, 1]) {
      const tri = [at(side * hw, h.roof, side * hd), at(side * hw, h.roof, -side * hd), at(side * hw, h.roof + rise, 0)];
      flat.quad([tri[0], tri[1], tri[2], tri[2]], [[0, 0], [1, 0], [0.5, 1], [0.5, 1]], color);
    }
  } else {
    const roof = color.clone().multiplyScalar(0.55).lerp(new THREE.Color(look.tiled ? '#8d5a45' : '#d8d2c4'), variant % 2 ? 0.55 : 0.15);
    flat.quad([at(-hw, h.roof - 0.02, hd), at(hw, h.roof - 0.02, hd), at(hw, h.roof - 0.02, -hd), at(-hw, h.roof - 0.02, -hd)], uvs, roof);
    for (let i = 0; i < 4; i++) {
      const [a0, b0] = corners[i];
      const [a1, b1] = corners[(i + 1) % 4];
      flat.quad([at(a0, h.roof - 0.05, b0), at(a1, h.roof - 0.05, b1), at(a1, h.roof + 0.45, b1), at(a0, h.roof + 0.45, b0)], uvs, color);
    }
  }
}

/** Pretiles continuos de mampostería: una sola pieza que sigue la curva, con albardilla. */
function stoneWalls(list: Barrier[], lift = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const T = 2.1; // metros por repetición de la textura
  // Sección: base exterior hundida → coronación → base interior.
  const section: [number, number][] = ([[-0.21, -2.6], [-0.21, 0.62], [-0.27, 0.62], [-0.27, 0.76], [0.27, 0.76], [0.27, 0.62], [0.21, 0.62], [0.21, -2.6]] as [number, number][]).map(([x, y]) => [x * (1 + lift * 0.6), y > 0 ? y + lift : y]);
  let run = 0;
  let prev: Barrier | null = null;
  const end = (b: Barrier, k: number) => [b.x + Math.sin(b.rot) * b.len * 0.5 * k, b.y - Math.sin(b.pitch) * b.len * 0.5 * k, b.z + Math.cos(b.rot) * b.len * 0.5 * k];
  const ring = (at: number[], rot: number, u: number, flat: boolean) => {
    const start = pos.length / 3;
    let v = 0;
    section.forEach(([x, y], i) => {
      if (i) v += Math.hypot(x - section[i - 1][0], y - section[i - 1][1]);
      for (let twin = 0; twin < 2; twin++) {
        pos.push(at[0] + Math.cos(rot) * x, at[1] + y, at[2] - Math.sin(rot) * x);
        uv.push(flat ? x / T : u / T, flat ? y / T : v / T);
      }
    });
    return start;
  };
  const cap = (at: number[], rot: number, front: boolean) => {
    const k = ring(at, rot, 0, true);
    for (const [a, b, c] of [[0, 1, 6], [0, 6, 7], [2, 3, 4], [2, 4, 5]]) {
      const t = [a, b, c].map((i) => k + i * 2);
      idx.push(...(front ? t : t.reverse()));
    }
  };
  let last = -1;
  for (const b of list) {
    const from = end(b, -1);
    const to = end(b, 1);
    const joined = prev && Math.hypot(end(prev, 1)[0] - from[0], end(prev, 1)[2] - from[2]) < 0.8;
    if (!joined) {
      if (prev) cap(end(prev, 1), prev.rot, true);
      cap(from, b.rot, false);
      last = ring(from, b.rot, run, false);
    }
    run += b.len;
    const next = ring(to, b.rot, run, false);
    for (let i = 0; i + 1 < section.length; i++) {
      const p = i * 2 + 1;
      const q = i * 2 + 2;
      idx.push(last + p, next + p, last + q, last + q, next + p, next + q);
    }
    last = next;
    prev = b;
  }
  if (prev) cap(end(prev, 1), prev.rot, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Hoyos de La Geria: cráter de picón que sigue el terreno y medio corro de piedra a barlovento (nordeste). */
function pitMeshes(pits: Prop[], { terrain }: StageData) {
  const N = 12;
  const mesh = () => ({ pos: [] as number[], uv: [] as number[], idx: [] as number[] });
  const [bed, wall] = [mesh(), mesh()];
  for (const p of pits) {
    const vertex = (m: typeof bed, a: number, r: number, h: number, u: number, v: number) => {
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r;
      m.pos.push(x, terrain.surface(x, z) + h, z);
      m.uv.push(u, v);
      return m.pos.length / 3 - 1;
    };
    const middle = vertex(bed, 0, 0, 0.03, p.x / 2.4, p.z / 2.4);
    const rings = [[1.25, 0.16], [1.75, 0.26], [2.7, -0.2]].map(([r, h]) => Array.from({ length: N }, (_, k) => {
      const a = (k / N) * Math.PI * 2;
      return vertex(bed, a, r * p.scale, h, (p.x + Math.cos(a) * r) / 2.4, (p.z + Math.sin(a) * r) / 2.4);
    }));
    for (let k = 0; k < N; k++) {
      const n = (k + 1) % N;
      bed.idx.push(middle, rings[0][n], rings[0][k]);
      for (const i of [0, 1]) bed.idx.push(rings[i][k], rings[i][n], rings[i + 1][k], rings[i][n], rings[i + 1][n], rings[i + 1][k]);
    }
    const profile: [number, number][] = [[1.55, 0], [1.6, 0.62], [1.92, 0.62], [2, -0.1]];
    let last: number[] = [];
    for (let k = 0; k <= 9; k++) {
      const a = -Math.PI / 4 + (k / 9 - 0.5) * 3.1;
      let v = 0;
      const row = profile.flatMap(([r, h], i) => {
        if (i) v += Math.hypot(r - profile[i - 1][0], h - profile[i - 1][1]);
        const low = k === 0 || k === 9 ? Math.min(h, 0.2) : h;
        return [0, 1].map(() => vertex(wall, a, r * p.scale, low, (a * 1.75 + p.x) / 2.1, v / 2.1));
      });
      for (let i = 0; last.length && i + 1 < profile.length; i++) {
        const [a0, b0, a1, b1] = [last[i * 2 + 1], last[i * 2 + 2], row[i * 2 + 1], row[i * 2 + 2]];
        wall.idx.push(a0, b0, a1, a1, b0, b1);
      }
      last = row;
    }
  }
  const build = (m: typeof bed) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
    g.setIndex(m.idx);
    g.computeVertexNormals();
    return g;
  };
  return { bed: build(bed), walls: build(wall) };
}

export function buildStructures(data: StageData, lib: Library, look: IslandLook, flora: Flora, quality: Quality, night: boolean, keep: Keep): { sectors: Sector[]; fixed: THREE.Group } {
  const { track, barriers, houses, props } = data;
  const sectors: Sector[] = [];
  const fixed = new THREE.Group();

  // Edificios
  const wallMat = keep(facadeMaterial(lib, look.joinery, night));
  const tileMat = keep(new THREE.MeshStandardMaterial({ map: lib.tex.teja, normalMap: lib.tex.teja_n, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  const flatMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  for (const items of bySector(houses, 250).values()) {
    const walls = new Mesher();
    const tiles = new Mesher();
    const flat = new Mesher();
    for (const h of items) h.parts.forEach((p, i) => addHouse(p, (h.variant + i * 3) & 7, look, walls, tiles, flat));
    const group = new THREE.Group();
    for (const [mesher, mat] of [[walls, wallMat], [tiles, tileMat], [flat, flatMat]] as const) {
      const geo = mesher.build();
      if (!geo) continue;
      const mesh = new THREE.Mesh(keep(geo), mat);
      mesh.castShadow = quality.shadows;
      mesh.receiveShadow = quality.shadows;
      group.add(mesh);
    }
    sectors.push({ near: group, ...centre(items), reach: 1.3 });
  }

  // Guardarraíl de doble onda y pretil de piedra
  const railShape: [number, number][] = [[-0.02, 0.5], [0.035, 0.56], [-0.02, 0.63], [0.035, 0.7], [-0.02, 0.76]];
  // Construido a mano para que la sección quede en (x, y) y la longitud en z.
  const profile = new THREE.BufferGeometry();
  {
    const p: number[] = [];
    for (let i = 0; i + 1 < railShape.length; i++) {
      const [x0, y0] = railShape[i];
      const [x1, y1] = railShape[i + 1];
      p.push(x0, y0, -0.5, x1, y1, -0.5, x1, y1, 0.5, x0, y0, -0.5, x1, y1, 0.5, x0, y0, 0.5);
    }
    profile.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    profile.computeVertexNormals();
  }
  keep(profile);
  const postGeo = keep(new THREE.BoxGeometry(0.07, 0.78, 0.1).translate(0, 0.36, -0.42));
  const steel = keep(new THREE.MeshStandardMaterial({ color: '#8f979e', metalness: 0.55, roughness: 0.62, envMapIntensity: 0.7, side: THREE.DoubleSide }));
  const stone = keep(new THREE.MeshStandardMaterial({ map: lib.tex.muro, normalMap: lib.tex.muro_n, normalScale: new THREE.Vector2(1.4, 1.4), color: look.masonry, roughness: 0.95 }));
  stone.color.multiplyScalar(1.7);
  const barrierOpts = { scale: (b: Barrier): [number, number, number] => [1, 1, b.len], rot: (b: Barrier): [number, number] => [b.rot, b.pitch] };
  for (const items of bySector(barriers, 200).values()) {
    const rails = items.filter((b) => b.kind === 'guardarrail');
    const walls = items.filter((b) => b.kind === 'muro');
    const group = new THREE.Group();
    if (rails.length) {
      group.add(instanced(rails, profile, steel, { ...barrierOpts, receive: quality.shadows }));
      group.add(instanced(rails, postGeo, steel, { rot: barrierOpts.rot }));
    }
    if (walls.length) {
      const m = new THREE.Mesh(keep(stoneWalls(walls)), stone);
      m.castShadow = m.receiveShadow = quality.shadows;
      group.add(m);
    }
    sectors.push({ near: group, ...centre(items), reach: 0.8 });
  }

  // Bancales de piedra seca
  const dry = keep(stone.clone());
  dry.color.set(look.masonry).lerp(new THREE.Color('#ffffff'), 0.35).multiplyScalar(2.6);
  for (const items of bySector(flora.terraces, 160).values()) {
    // Cada muro va seguido: se ordena por altura en la ladera y luego por recorrido, tal como se generó.
    const m = new THREE.Mesh(keep(stoneWalls(items, 0.45)), dry);
    m.castShadow = m.receiveShadow = quality.shadows;
    sectors.push({ near: m, ...centre(items), reach: 0.8 });
  }
  if (flora.pits.length) {
    const cinder = keep(new THREE.MeshStandardMaterial({ map: lib.tex.tierra, color: '#5a5350', roughness: 1 }));
    for (const items of bySector(flora.pits, 110).values()) {
      const { bed, walls } = pitMeshes(items, data);
      const group = new THREE.Group();
      for (const [geo, mat] of [[bed, cinder], [walls, stone]] as const) {
        const m = new THREE.Mesh(keep(geo), mat);
        m.receiveShadow = quality.shadows;
        m.castShadow = quality.shadows && mat === stone;
        group.add(m);
      }
      sectors.push({ near: group, ...centre(items), reach: 0.7 });
    }
  }

  // Señales y postes
  const chevronTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c0170f';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#fff';
    for (const x of [40, 120]) {
      g.beginPath();
      g.moveTo(x, 14);
      g.lineTo(x + 34, 14);
      g.lineTo(x + 92, 64);
      g.lineTo(x + 34, 114);
      g.lineTo(x, 114);
      g.lineTo(x + 58, 64);
      g.fill();
    }
    return keep(texture(c));
  })();
  const sign = keep(new THREE.PlaneGeometry(1.35, 0.7).translate(0, 1.35, 0));
  const signMat = keep(new THREE.MeshLambertMaterial({ map: chevronTex, side: THREE.DoubleSide, emissive: '#222222' }));
  const signPost = keep(new THREE.BoxGeometry(0.08, 1.1, 0.08).translate(0, 0.55, -0.04));
  const dark = keep(new THREE.MeshLambertMaterial({ color: '#4a4e54' }));
  const poleGeo = keep(new THREE.CylinderGeometry(0.11, 0.15, 8.2, 8).translate(0, 4.1, 0));
  const arm = keep(new THREE.BoxGeometry(1.3, 0.09, 0.09).translate(0, 7.8, 0));
  const wood = keep(new THREE.MeshLambertMaterial({ color: '#5b5046' }));
  const kmPost = keep(new THREE.BoxGeometry(0.36, 0.95, 0.16).translate(0, 0.47, 0));
  const kmMat = keep(new THREE.MeshLambertMaterial({ color: '#ece9df' }));
  const kmTop = keep(new THREE.BoxGeometry(0.38, 0.26, 0.18).translate(0, 0.9, 0));
  const red = keep(new THREE.MeshLambertMaterial({ color: '#c0170f' }));

  const rot = (p: Prop): [number, number] => [p.rot, 0];
  // Hito de arista: poste blanco de un metro con franja negra y captafaro ámbar a la derecha, blanco a la izquierda.
  // Todo en una pieza coloreada por vértices: un solo dibujado por grupo.
  const box = (w: number, h: number, d: number, y: number, color: string, glow = 1) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(0, y, 0);
    const c = new THREE.Color(color).multiplyScalar(glow);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
    return g;
  };
  const guides = ['#ffa21f', '#ffffff'].map((eye) => {
    const parts = [box(0.12, 1.05, 0.07, 0.5, '#ece9df'), box(0.125, 0.2, 0.075, 0.84, '#15171a'), box(0.06, 0.13, 0.085, 0.84, eye, 1.8)];
    const merged = keep(mergeGeometries(parts)!);
    parts.forEach((g) => g.dispose());
    return merged;
  });
  const guideMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const furniture = props.filter((p) => p.kind === 'chevron' || p.kind === 'poste' || p.kind === 'hito' || p.kind === 'baliza');
  for (const items of bySector(furniture, 200).values()) {
    const group = new THREE.Group();
    const of = (kind: Prop['kind']) => items.filter((p) => p.kind === kind);
    const chevrons = of('chevron');
    if (chevrons.length) group.add(instanced(chevrons, sign, signMat, { rot }), instanced(chevrons, signPost, dark, { rot }));
    const poles = of('poste');
    if (poles.length) group.add(instanced(poles, poleGeo, wood, { rot, cast: quality.shadows }), instanced(poles, arm, wood, { rot }));
    const marks = of('hito');
    if (marks.length) group.add(instanced(marks, kmPost, kmMat, { rot }), instanced(marks, kmTop, red, { rot }));
    guides.forEach((geo, n) => {
      const side = items.filter((p) => p.kind === 'baliza' && p.variant === n);
      if (side.length) group.add(instanced(side, geo, guideMat, { rot }));
    });
    sectors.push({ near: group, ...centre(items), reach: 0.7 });
  }

  // Arcos de salida y meta.
  const arch = (s: number, label: string, color: string) => {
    const p = track.at(s);
    const g = new THREE.Group();
    const half = archHalf(p);
    const tube = keep(new THREE.MeshStandardMaterial({ color: '#b9bfc6', metalness: 0.8, roughness: 0.35 }));
    const upright = keep(new THREE.CylinderGeometry(0.09, 0.09, 5.4, 8).translate(0, 2.7, 0));
    for (const x of [-half, half]) {
      for (const z of [-0.25, 0.25]) {
        const m = new THREE.Mesh(upright, tube);
        m.position.set(x, -0.3, z);
        m.castShadow = quality.shadows;
        g.add(m);
      }
    }
    const tex = keep(texture(textBanner(label, color)));
    const banner = keep(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.18 }));
    for (const [z, rotY] of [[-0.27, Math.PI], [0.27, 0]]) {
      const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(half * 2 + 0.2, 1.25)), banner);
      m.position.set(0, 4.55, z);
      m.rotation.y = rotY;
      m.castShadow = quality.shadows;
      g.add(m);
    }
    const line = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(p.width, 0.6)),
      keep(new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.035;
    line.receiveShadow = quality.shadows;
    g.add(line);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.h;
    fixed.add(g);
  };
  const [from, to] = data.name.split('–').map((t) => t.trim().toUpperCase());
  arch(track.startS, `SALIDA · ${from}`, '#c51f17');
  arch(track.finishS, `META · ${to ?? from}`, '#15181d');

  return { sectors, fixed };
}
