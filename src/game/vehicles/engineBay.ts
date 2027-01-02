import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Loft } from './body/loft';

type V = [number, number, number];

/** Pinta una pieza y la lleva a su sitio; cuanto más honda, menos luz le llega. */
function piece(g: THREE.BufferGeometry, color: string, at: V, turn: V, rim: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  flat.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at));
  const p = flat.getAttribute('position');
  const n = flat.getAttribute('normal');
  const c = new THREE.Color(color);
  const rgb = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const deep = Math.min(1, Math.max(0, (rim - p.getY(i)) / 0.42));
    const k = (1 - 0.82 * deep ** 0.8) * (0.72 + 0.28 * n.getY(i));
    rgb.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  flat.deleteAttribute('uv');
  return flat;
}
const tube = (points: V[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), points.length * 7, r, 9);
const cyl = (r: number, h: number, n = 20, top = r) => new THREE.CylinderGeometry(top, r, h, n);
const block = (w: number, h: number, d: number, r = 0.012) => new RoundedBoxGeometry(w, h, d, 2, r);

/**
 * Hueco del motor, a la medida de cada morro: bloque transversal, admisión y escape con turbo, filtro, batería,
 * torretas con su barra, depósitos y radiador con electroventilador. Ejes de la carrocería; `back` y `front` son su largo.
 */
export function engineBay(l: Loft, back: number, front: number) {
  const mid = (back + front) / 2;
  const long = front - back;
  const rim = Math.min(l.top(back), l.top(mid), l.top(front) + 0.06) - 0.035;
  const wide = Math.min(l.rail(back), l.rail(mid)) - 0.05;
  const floor = rim - 0.46;
  const metal: THREE.BufferGeometry[] = [];
  const dull: THREE.BufferGeometry[] = [];
  const m = (g: THREE.BufferGeometry, c: string, at: V, turn: V = [0, 0, 0]) => { metal.push(piece(g, c, at, turn, rim)); };
  const d = (g: THREE.BufferGeometry, c: string, at: V, turn: V = [0, 0, 0]) => { dull.push(piece(g, c, at, turn, rim)); };

  // Cajón: fondo, cortafuegos con su manta térmica, pases de rueda y frente.
  const inner = Math.min(wide, 0.56);
  d(block(wide * 2, 0.02, long + 0.1), '#121316', [0, floor, mid]);
  d(block(wide * 2, 0.5, 0.02), '#2c2e32', [0, rim - 0.28, back - 0.005]);
  m(block(wide * 1.3, 0.24, 0.016), '#b9a06a', [0, rim - 0.2, back + 0.014]);
  for (const s of [1, -1]) {
    d(block(0.02, 0.44, long + 0.06), '#3a3d42', [s * inner, rim - 0.27, mid]);
    d(block(Math.max(0.03, wide - inner + 0.05), 0.02, long + 0.04), '#3a3d42', [s * (inner + wide) / 2, rim - 0.055, mid]);
    // Torreta: copa, rodamiento y tres tuercas.
    const [x, z] = [s * (inner - 0.085), back + long * 0.3];
    m(cyl(0.088, 0.06, 28, 0.078), '#3d4046', [x, rim - 0.085, z]);
    m(cyl(0.05, 0.022, 24), '#c9a227', [x, rim - 0.045, z]);
    m(cyl(0.016, 0.03, 12), '#c8ccd0', [x, rim - 0.03, z]);
    for (let i = 0; i < 3; i++) m(cyl(0.008, 0.016, 6), '#d3d7da', [x + 0.064 * Math.cos(i * 2.094), rim - 0.05, z + 0.064 * Math.sin(i * 2.094)]);
  }
  // Barra de torretas, arqueada sobre el motor.
  const tower = back + long * 0.3;
  m(tube([[inner - 0.085, rim - 0.022, tower], [inner * 0.5, rim - 0.008, tower], [0, rim - 0.006, tower], [-inner * 0.5, rim - 0.008, tower], [-inner + 0.085, rim - 0.022, tower]], 0.0125), '#c3241b', [0, 0, 0]);

  // Bloque, culata y tapa de balancines roja con nervios, bobinas y tapón.
  const ez = back + long * 0.53;
  m(block(0.44, 0.2, 0.2), '#6f7379', [0.02, rim - 0.29, ez]);
  m(block(0.45, 0.07, 0.215), '#a5a9ae', [0.02, rim - 0.165, ez]);
  const cover: V = [0.02, rim - 0.1, ez];
  m(block(0.43, 0.06, 0.19, 0.02), '#a3140f', cover);
  for (let i = 0; i < 6; i++) m(block(0.4, 0.008, 0.007, 0.003), '#c41f18', [0.02, rim - 0.068, ez - 0.07 + i * 0.011]);
  for (let i = 0; i < 4; i++) {
    const x = 0.17 - i * 0.1;
    d(block(0.05, 0.026, 0.07), '#17181b', [x, rim - 0.06, ez + 0.03]);
    d(tube([[x, rim - 0.055, ez + 0.06], [x - 0.01, rim - 0.04, ez + 0.1], [-0.02, rim - 0.062, ez + 0.13]], 0.005), '#101114', [0, 0, 0]);
    // Admisión hacia el cortafuegos; escape hacia delante.
    m(tube([[x, rim - 0.15, ez - 0.1], [x, rim - 0.1, ez - 0.17], [x * 0.96, rim - 0.11, ez - 0.215]], 0.021), '#b6babf', [0, 0, 0]);
    m(tube([[x, rim - 0.17, ez + 0.1], [x, rim - 0.2, ez + 0.155], [0.02 + (x - 0.02) * 0.4, rim - 0.25, ez + 0.185]], 0.017), '#8d6f54', [0, 0, 0]);
    m(cyl(0.007, 0.012, 6), '#d6dadd', [x + 0.05, rim - 0.064, ez - 0.082]);
  }
  m(cyl(0.022, 0.022, 18), '#17181b', [0.19, rim - 0.062, ez - 0.04]);
  m(cyl(0.032, 0.44, 20).rotateZ(Math.PI / 2), '#aeb3b8', [0.02, rim - 0.11, ez - 0.222]);
  // Turbo: caracola de escape oxidada, caracola de admisión y su tubo hasta el intercooler.
  m(new THREE.TorusGeometry(0.045, 0.027, 12, 26), '#6b4b36', [0.03, rim - 0.235, ez + 0.2], [0, Math.PI / 2, 0]);
  m(new THREE.TorusGeometry(0.046, 0.025, 12, 26), '#c6cacf', [-0.065, rim - 0.235, ez + 0.2], [0, Math.PI / 2, 0]);
  m(cyl(0.03, 0.06, 18).rotateZ(Math.PI / 2), '#c6cacf', [-0.115, rim - 0.235, ez + 0.2]);
  d(tube([[-0.14, rim - 0.235, ez + 0.2], [-0.22, rim - 0.19, ez + 0.17], [-0.3, rim - 0.12, ez + 0.1], [-0.33, rim - 0.1, ez + 0.02]], 0.03), '#1c1e22', [0, 0, 0]);
  for (const [x, y, z] of [[-0.19, -0.21, 0.19], [-0.325, -0.103, 0.045]] as V[]) m(new THREE.TorusGeometry(0.0315, 0.003, 6, 22), '#d7dbde', [x, rim + y, ez + z], [0, 0.9, 0]);
  // Filtro de aire de carbono y batería con sus bornes.
  d(block(0.17, 0.12, 0.17, 0.025), '#1a1b1e', [-inner + 0.12, rim - 0.12, ez + 0.02]);
  d(block(0.14, 0.012, 0.14, 0.005), '#26282c', [-inner + 0.12, rim - 0.055, ez + 0.02]);
  const by = ez + 0.06;
  d(block(0.15, 0.15, 0.21), '#1b1c20', [inner - 0.1, rim - 0.145, by]);
  d(block(0.152, 0.03, 0.212), '#c8261c', [inner - 0.1, rim - 0.085, by]);
  for (const [z, c] of [[0.07, '#c4241b'], [-0.07, '#26282c']] as const) { m(cyl(0.011, 0.022, 12), '#b9bdc2', [inner - 0.07, rim - 0.06, by + z]); d(block(0.032, 0.02, 0.028, 0.006), c, [inner - 0.07, rim - 0.05, by + z]); }
  // Servofreno con su bomba y el bote, y vaso de expansión.
  m(cyl(0.095, 0.05, 28).rotateX(Math.PI / 2), '#1d1f23', [inner - 0.24, rim - 0.14, back + 0.045]);
  d(block(0.09, 0.055, 0.06, 0.014), '#d9d4bd', [inner - 0.24, rim - 0.07, back + 0.1]);
  m(cyl(0.02, 0.018, 16), '#c9a227', [inner - 0.24, rim - 0.036, back + 0.1]);
  d(new THREE.SphereGeometry(0.066, 20, 14).scale(1, 0.85, 1), '#cfcabb', [-inner + 0.1, rim - 0.115, back + 0.085]);
  m(cyl(0.023, 0.02, 16), '#15161a', [-inner + 0.1, rim - 0.052, back + 0.085]);

  // Radiador con sus depósitos, ventilador y manguitos.
  const rz = front - 0.05;
  const half = Math.min(l.rail(front) - 0.1, 0.44);
  const ry = Math.min(rim - 0.1, l.top(front) - 0.09);
  m(block(half * 2, 0.045, 0.06), '#b4b9be', [0, ry, rz]);
  m(block(half * 2 - 0.02, 0.3, 0.035), '#33363b', [0, ry - 0.17, rz]);
  for (let i = 0; i < 20; i++) m(block((half * 2 - 0.05) / 24, 0.28, 0.038, 0.002), '#4b4f55', [-half + 0.035 + (i * (half * 2 - 0.07)) / 19, ry - 0.17, rz]);
  m(cyl(0.022, 0.016, 18), '#c9a227', [half - 0.09, ry + 0.028, rz]);
  d(new THREE.TorusGeometry(0.125, 0.014, 10, 36), '#141518', [0.1, ry - 0.16, rz - 0.055]);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    d(block(0.1, 0.035, 0.006, 0.002), '#1b1d20', [0.1 + 0.065 * Math.cos(a), ry - 0.16 + 0.065 * Math.sin(a), rz - 0.055], [0.5, 0, a]);
  }
  d(tube([[half - 0.06, ry - 0.005, rz - 0.03], [half - 0.07, ry - 0.01, rz - 0.1], [0.27, rim - 0.16, ez + 0.14], [0.25, rim - 0.18, ez + 0.06]], 0.019), '#1f4fa8', [0, 0, 0]);
  d(tube([[-half + 0.06, ry - 0.25, rz - 0.03], [-0.28, rim - 0.3, ez + 0.14], [-0.22, rim - 0.3, ez + 0.04]], 0.019), '#1f4fa8', [0, 0, 0]);
  // Cableado y latiguillos.
  d(tube([[inner - 0.05, rim - 0.06, back + 0.05], [0.2, rim - 0.05, back + 0.035], [-0.1, rim - 0.055, back + 0.04], [-inner + 0.06, rim - 0.06, back + 0.06]], 0.011), '#0f1013', [0, 0, 0]);
  m(tube([[inner - 0.24, rim - 0.09, back + 0.13], [inner - 0.14, rim - 0.16, back + 0.2], [inner - 0.05, rim - 0.2, tower]], 0.0045), '#c7cbd0', [0, 0, 0]);

  const group = new THREE.Group();
  const shiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75 });
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
  const made = [[metal, shiny], [dull, matte]].map(([list, material]) => {
    const mesh = new THREE.Mesh(mergeGeometries(list as THREE.BufferGeometry[]), material as THREE.Material);
    (list as THREE.BufferGeometry[]).forEach((g) => g.dispose());
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  });
  // Varilla que sujeta el capó.
  const from = new THREE.Vector3(inner - 0.02, rim - 0.04, front - 0.16);
  const reach = front - 0.3 - back;
  const to = new THREE.Vector3(inner - 0.1, l.top(back) + Math.sin(0.95) * reach - 0.05, back + Math.cos(0.95) * reach);
  const stay = new THREE.Mesh(cyl(0.006, from.distanceTo(to), 8), shiny);
  stay.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(stay.geometry.getAttribute('position').count * 3).fill(0.55), 3));
  stay.position.lerpVectors(from, to, 0.5);
  stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  group.add(stay);
  return { group, prop: stay, dispose: () => { for (const o of [...made, stay]) o.geometry.dispose(); shiny.dispose(); matte.dispose(); } };
}
