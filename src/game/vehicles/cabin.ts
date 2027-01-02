import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Loft } from './body/loft';
import type { BodyDef, Look } from './body/types';

/** Los tres habitáculos: moderno, de serie y clásico. */
export type CabinKind = 0 | 1 | 2;
const KIND: Record<string, CabinKind> = { saxo: 1, impreza: 1, evo: 1, p106: 1, swift: 1, m3: 2, golf2: 2, sierra: 2, manta: 2, m36: 2 };
export const cabinOf = (body: string): CabinKind => KIND[body] ?? 0;

/** Interior de la chapa: gris en los modernos, del color del coche en los de serie y oscuro en los clásicos. */
export const lining = (kind: CabinKind, look: Look) => (kind === 1 ? new THREE.Color(look.body).multiplyScalar(0.4).lerp(new THREE.Color('#5a5d61'), 0.35) : new THREE.Color(kind ? '#625f5b' : '#6b7076'));
const CAGE = ['#8d9297', '#c9cac6', '#b9b6ae'];

/**
 * El sol solo entra por los cristales: para cada punto se sigue el rayo hasta la carrocería y se mira si sale por una
 * ventana. Vale en cualquier calidad, no gasta mapa de sombras y las manchas de luz se mueven al girar el coche.
 */
export const SUNLIT = `
  uniform vec4 shellZ, shellY; uniform float pillarZ; uniform vec3 sunIn; varying vec3 vCabin;
  float gate(float v, float a, float b, float e) { return smoothstep(a - e, a + e, v) * (1.0 - smoothstep(b - e, b + e, v)); }
  float cabinSun() {
    vec3 p = vCabin, s = sunIn;
    float roof = shellY.x, belt = shellY.y, tall = roof - belt;
    float up = s.y > 0.001 ? max(0.0, (roof - p.y) / s.y) : 1e3;
    float a = tall / (shellZ.x - shellZ.y), f = p.y - belt + (p.z - shellZ.x) * a, df = s.y + s.z * a;
    float front = df > 0.001 ? max(0.0, -f / df) : 1e3;
    float b = tall / (shellZ.z - shellZ.w), g = p.y - belt - (p.z - shellZ.w) * b, dg = s.y - s.z * b;
    float rear = dg > 0.001 ? max(0.0, -g / dg) : 1e3;
    float lean = (shellY.z - shellY.w) / tall, k = p.x * sign(s.x) - shellY.z + (p.y - belt) * lean, dk = abs(s.x) + s.y * lean;
    float side = dk > 0.001 ? max(0.0, -k / dk) : 1e3;
    float t = min(min(up, front), min(rear, side));
    if (t > 900.0 || t == up) return 0.0;
    vec3 h = p + s * t;
    float e = 0.01 + t * 0.012, tallness = gate(h.y, belt + 0.02, roof - 0.07, e);
    if (t == side) return tallness * gate(h.z, shellZ.z + 0.25, shellZ.x - (h.y - belt) / a - 0.09, e) * (1.0 - gate(h.z, pillarZ - 0.045, pillarZ + 0.045, e));
    return tallness * (1.0 - smoothstep(-e, e, abs(h.x) - shellY.z + (h.y - belt) * lean + 0.07));
  }`;

const suns = new WeakMap<THREE.Object3D, THREE.DirectionalLight | null>();

/** Medidas de este coche para `SUNLIT`. `aim` va en `onBeforeRender` de cada malla del interior. */
export function cabinLight(def: BodyDef, l: Loft, shell: THREE.Object3D) {
  const [cowl, header] = def.screen;
  const [backBase, backTop] = def.back;
  const roof = l.top(header - 0.35) - 0.03;
  const belt = l.belt(header - 0.3) + 0.02;
  const panes = def.windows(l).map((w) => w.map((q) => q[0]));
  const pillar = panes.length > 1 ? (Math.min(...panes[0]) + Math.max(...panes[1])) / 2 : backTop;
  const uniforms = {
    shellZ: { value: new THREE.Vector4(cowl, header, backTop, backBase) },
    shellY: { value: new THREE.Vector4(roof, belt, l.skin(header - 0.3, belt), l.rail(header - 0.3)) },
    /** Dónde acaba la puerta de quien conduce: su panel no debe asomar por detrás al abrirla. */
    doorEnd: { value: def.windows(l)[0][0][0] - 0.02 },
    pillarZ: { value: pillar }, sunIn: { value: new THREE.Vector3(0, 1, 0) }, sunOut: { value: new THREE.Vector3() },
  };
  const q = new THREE.Quaternion();
  const aim: THREE.Object3D['onBeforeRender'] = (_renderer, scene) => {
    let sun = suns.get(scene);
    if (sun === undefined) suns.set(scene, sun = scene.children.find((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight) ?? null);
    if (!sun) return;
    uniforms.sunOut.value.subVectors(sun.position, sun.target.position).normalize();
    uniforms.sunIn.value.copy(uniforms.sunOut.value).applyQuaternion(shell.getWorldQuaternion(q).invert());
  };
  return { uniforms, aim };
}
export type CabinLight = ReturnType<typeof cabinLight>;

/** La sombra de árboles y laderas se mira fuera del coche, hacia el sol: así el propio techo no tapa el interior. */
export const outsideShadow = (vertex: string) => vertex
  .replace('#include <common>', '#include <common>\nuniform vec3 sunOut;')
  .replace('#include <shadowmap_vertex>', `#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    worldPosition.xyz += sunOut * 3.0;
    #endif
    #include <shadowmap_vertex>`);

const LAYERS = 6;
const TILE = 256;
let grains: THREE.DataArrayTexture | undefined;

/** Grano de los materiales, sin descargar nada: plástico, tela, flocado, vinilo, carbono y cinta. RG = relieve, B = tono, A = brillo. */
export function grainTexture(): THREE.DataArrayTexture {
  if (grains) return grains;
  const N = TILE;
  const data = new Uint8Array(N * N * 4 * LAYERS);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  /** Ruido suave que casa por los bordes. */
  const noise = (cells: number) => {
    const c = Float32Array.from({ length: cells * cells }, rnd);
    return (x: number, y: number) => {
      const u = (x / N) * cells, v = (y / N) * cells;
      const i = Math.floor(u), j = Math.floor(v);
      const s = (u - i) ** 2 * (3 - 2 * (u - i)), t = (v - j) ** 2 * (3 - 2 * (v - j));
      const at = (a: number, b: number) => c[(a % cells) + (b % cells) * cells];
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
    };
  };
  const [n32, n64, n128, n8] = [noise(32), noise(64), noise(128), noise(8)];
  // Poros del vinilo: distancia al punto más cercano de una rejilla movida.
  const G = 26;
  const px = Float32Array.from({ length: G * G }, rnd), py = Float32Array.from({ length: G * G }, rnd);
  const pores = (x: number, y: number) => {
    const u = (x / N) * G, v = (y / N) * G;
    const i = Math.floor(u), j = Math.floor(v);
    let a = 9, b = 9;
    for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
      const k = ((i + p + G) % G) + ((j + q + G) % G) * G;
      const d = Math.hypot(i + p + px[k] - u, j + q + py[k] - v);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return Math.min(1, (b - a) * 2.6);
  };
  const wave = (t: number) => Math.abs(Math.sin(t * Math.PI));
  /** Altura (0-1), tono y brillo de cada capa. */
  const kinds: ((x: number, y: number) => [number, number, number])[] = [
    (x, y) => [n64(x, y) * 0.5 + n128(x, y) * 0.5, 0.94 + n8(x, y) * 0.12, n32(x, y) * 0.16 - 0.08],
    (x, y) => { const u = x / 8, v = y / 8, over = (Math.floor(u) + Math.floor(v)) % 2; const h = over ? wave(u) : wave(v); return [h, 0.84 + h * 0.2 + n64(x, y) * 0.06, 0]; },
    (x, y) => { const h = n128(x, y) * 0.65 + n64(x, y) * 0.35; return [h, 0.72 + h * 0.36 + n8(x, y) * 0.2, 0]; },
    (x, y) => { const h = pores(x, y); return [h * 0.85 + n64(x, y) * 0.15, 0.82 + h * 0.2, (1 - h) * 0.14 - 0.05]; },
    (x, y) => { const u = Math.floor(x / 16), v = Math.floor(y / 16), over = (u + v) % 4 < 2; const h = over ? wave(x / 16) : wave(y / 16); return [h, (over ? 1.35 : 0.65) + (n64(x, y) - 0.5) * 0.15, over ? 0.05 : -0.05]; },
    (x, y) => { const h = wave((x + Math.abs(((y / 32) % 2) - 1) * 24) / 12.8); return [h, 0.78 + h * 0.28, 0]; },
  ];
  const slope = [1.6, 1.4, 2.2, 2.4, 1.2, 1.6];
  const h = new Float32Array(N * N);
  kinds.forEach((fn, k) => {
    const o0 = k * N * N * 4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const [a, tone, shine] = fn(x, y);
      const i = x + y * N;
      h[i] = a;
      data[o0 + i * 4 + 2] = Math.min(255, tone * 128);
      data[o0 + i * 4 + 3] = 128 + shine * 255;
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = x + y * N;
      const dx = h[((x + 1) % N) + y * N] - h[((x + N - 1) % N) + y * N], dy = h[x + ((y + 1) % N) * N] - h[x + ((y + N - 1) % N) * N];
      data[o0 + i * 4] = THREE.MathUtils.clamp(128 - dx * slope[k] * 127, 0, 255);
      data[o0 + i * 4 + 1] = THREE.MathUtils.clamp(128 - dy * slope[k] * 127, 0, 255);
    }
  });
  grains = new THREE.DataArrayTexture(data, N, N, LAYERS);
  grains.wrapS = grains.wrapT = THREE.RepeatWrapping;
  grains.magFilter = THREE.LinearFilter;
  grains.minFilter = THREE.LinearMipmapLinearFilter;
  grains.generateMipmaps = true;
  grains.anisotropy = 4;
  grains.needsUpdate = true;
  return grains;
}

/** Jaula, acolchados, juntas de goma y techo por dentro, a medida de cada carrocería. Devuelve la barra de la puerta. */
export function cabinTrim(shell: THREE.Group, def: BodyDef, l: Loft, look: Look, kind: CabinKind, light: CabinLight, track: <T extends { dispose(): void }>(x: T) => T) {
  const header = def.screen[1];
  const z0 = header - 0.62; // arco principal, tras los asientos
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const top = (z: number) => P(l.rail(z) - 0.075, l.railY(z) - 0.075, z);
  const sill = (z: number) => P(l.skin(z, l.belt(z)) - 0.12, l.belt(z) - 0.02, z);
  const flip = (v: THREE.Vector3) => P(-v.x, v.y, v.z);
  const pieces: THREE.BufferGeometry[] = [];
  /** Color y rugosidad por vértice: todo sale en una sola orden de dibujo. */
  const dye = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, rough: number, open = 0.5) => {
    const c = new THREE.Color(color);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    g.setAttribute('finish', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, i) => (i % 2 ? open : rough)), 2));
    return g;
  };
  const pipe = (points: THREE.Vector3[], r: number, color: THREE.ColorRepresentation, rough: number, { round = 9, tension = 0.12, closed = false, open = 0.5, steps = 5 } = {}) =>
    dye(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed, 'catmullrom', tension), (points.length - 1) * steps, r, round, closed), color, rough, open);
  const bar = (...p: THREE.Vector3[]) => pipe(p, 0.019, CAGE[kind], 0.42);
  const FOAM = '#26272a';
  /** Funda de espuma sobre un tramo de barra, con sus bridas. */
  const pad = (a: THREE.Vector3, b: THREE.Vector3, r = 0.027) => {
    pieces.push(pipe([a, b], r, FOAM, 0.95, { round: 10, steps: 2 }));
    const d = b.clone().sub(a);
    const n = Math.max(2, Math.round(d.length() / 0.16));
    for (let i = 0; i < n; i++) {
      const c = a.clone().addScaledVector(d, (i + 0.5) / n);
      const w = d.clone().setLength(0.004);
      pieces.push(pipe([c.clone().sub(w), c.clone().add(w)], r + 0.0015, '#4a4c50', 0.6, { round: 10, steps: 1 }));
    }
  };

  const low = P(sill(z0).x, 0.3, z0);
  pieces.push(bar(low, sill(z0), top(z0), flip(top(z0)), flip(sill(z0)), flip(low)), bar(low, flip(top(z0))), bar(flip(low), top(z0)));
  const back = P(0.45, l.belt(def.back[0]) - 0.22, def.back[0] + 0.25);
  const foot = sill(def.screen[0] - 0.22);
  let door: THREE.BufferGeometry | null = null;
  for (const side of [(v: THREE.Vector3) => v, flip]) {
    // Montante del parabrisas, larguero del techo, apoyo trasero y barra de la puerta.
    pieces.push(bar(side(foot), side(top(header - 0.02)), side(top(z0))), bar(side(top(z0)), side(back)));
    const across = bar(side(foot), side(low));
    if (door) pieces.push(across); else door = across;
    const a = side(foot), b = side(top(header - 0.02)), c = side(top(z0));
    pad(b.clone().lerp(c, 0.12), b.clone().lerp(c, 0.8));
    // Cartela soldada en la esquina.
    const g = new THREE.BufferGeometry().setFromPoints([b, b.clone().lerp(a, 0.13), b.clone().lerp(c, 0.12), b, b.clone().lerp(c, 0.12), b.clone().lerp(a, 0.13)]);
    g.setIndex([0, 1, 2, 3, 4, 5]);
    g.computeVertexNormals();
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(12), 2));
    pieces.push(dye(g, CAGE[kind], 0.42));
  }
  const corner = top(header - 0.02);
  pieces.push(bar(corner, flip(corner)));

  // Techo por dentro, con sus nervios.
  const skinY = (x: number, z: number) => {
    const rx = l.rail(z), ry = l.railY(z);
    return ry + (l.top(z) - ry) * (1 - Math.min(1, Math.abs(x) / rx) ** 2.6);
  };
  const [za, zb] = [header + 0.045, def.back[1] + 0.02];
  const [nu, nv] = [12, 14];
  const pos: number[] = [], index: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const z = za + ((zb - za) * j) / nv, x = ((i / nu) * 2 - 1) * (l.rail(z) - 0.03);
    pos.push(x, skinY(x, z) - 0.018, z);
    if (i < nu && j < nv) { const a = j * (nu + 1) + i; index.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  roof.setIndex(index);
  roof.computeVertexNormals();
  if (roof.getAttribute('normal').getY(nu) > 0) { roof.setIndex(index.map((_, k) => index[k - (k % 3) + 2 - (k % 3)])); roof.computeVertexNormals(); }
  const inner = lining(kind, look);
  pieces.push(dye(roof, inner, 0.7, 0.8));
  for (const t of [0.22, 0.5, 0.78]) {
    const z = za + (zb - za) * t;
    pieces.push(pipe(Array.from({ length: 9 }, (_, i) => { const x = (i / 4 - 1) * (l.rail(z) - 0.06); return P(x, skinY(x, z) - 0.018, z); }), 0.012, inner, 0.6, { round: 6, steps: 1, open: 0.7 }));
  }

  // Juntas de goma de los cristales: tapan el canto dentado del recorte y rematan cada ventana.
  const seal = (points: THREE.Vector3[], r: number) => {
    const p = points.filter((v, i) => i === 0 || v.distanceTo(points[i - 1]) > 0.02);
    pieces.push(pipe(p, r, '#17181a', 0.8, { round: 6, tension: 0.05, closed: true, steps: 2, open: 0.6 }));
  };
  const [ca, cb] = [def.screen[0] - 0.02, header + 0.02];
  const edge = Array.from({ length: 7 }, (_, i) => { const z = ca + ((cb - ca) * i) / 6, x = l.rail(z) - 0.055; return P(x, skinY(x, z) - 0.012, z); });
  const across = (z: number, n = 5) => Array.from({ length: n }, (_, i) => { const x = (1 - ((i + 1) / (n + 1)) * 2) * (l.rail(z) - 0.055); return P(x, skinY(x, z) - 0.012, z); });
  seal([...edge, ...across(cb), ...edge.slice().reverse().map(flip), ...across(ca).reverse()], 0.013);
  for (const w of def.windows(l)) for (const k of [1, -1]) {
    seal(w.map(([z, y]) => {
      const belt = l.belt(z), bx = l.skin(z, belt), t = THREE.MathUtils.clamp((y - belt) / (l.railY(z) - belt), 0, 1);
      return P(k * (bx + (l.rail(z) - bx) * t + Math.sin(t * Math.PI) * 0.012 - 0.012), y, z);
    }), 0.012);
  }

  // Espejo interior, colgado de la barra delantera.
  const at = P(0, corner.y - 0.05, header - 0.05);
  pieces.push(pipe([P(0, corner.y, corner.z), at], 0.006, FOAM, 0.6, { round: 6, steps: 1 }));
  pieces.push(dye(new THREE.BoxGeometry(0.21, 0.046, 0.018).rotateX(-0.12).translate(at.x, at.y, at.z), FOAM, 0.6));
  pieces.push(dye(new THREE.PlaneGeometry(0.196, 0.036).rotateY(Math.PI).rotateX(-0.12).translate(at.x, at.y + 0.002, at.z - 0.0105), '#b9c0c5', -1, 1));

  // Mamparo entre el salpicadero y el vano motor.
  const wall = l.top(def.screen[0]) - 0.03;
  pieces.push(dye(new THREE.BoxGeometry(l.half(def.screen[0]) * 1.86, wall - 0.25, 0.02).translate(0, (wall + 0.25) / 2, def.screen[0] - 0.03), '#101011', 0.95, 0.2));

  const material = track(new THREE.MeshStandardMaterial({ vertexColors: true }));
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light.uniforms);
    shader.vertexShader = outsideShadow(shader.vertexShader)
      .replace('#include <common>', '#include <common>\nattribute vec2 finish; varying vec2 vFinish; varying vec3 vCabin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish; vCabin = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFinish;${SUNLIT}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x < 0.0 ? 0.03 : vFinish.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x < 0.0 ? 1.0 : 0.0;')
      .replace('#include <aomap_fragment>', `float beam = cabinSun();
        reflectedLight.directDiffuse *= beam; reflectedLight.directSpecular *= beam;
        reflectedLight.indirectDiffuse *= vFinish.y; reflectedLight.indirectSpecular *= vFinish.y;`);
  };
  const put = (g: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(track(g), material);
    mesh.receiveShadow = true;
    mesh.onBeforeRender = light.aim;
    shell.add(mesh);
    return mesh;
  };
  const all = mergeGeometries(pieces.map((g) => { g.deleteAttribute('uv'); return g; }))!;
  pieces.forEach((g) => g.dispose());
  put(all);
  door!.deleteAttribute('uv');
  put(door!).name = 'barra';
}
