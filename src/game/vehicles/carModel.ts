import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarSpec } from '../../data/cars';
import { clamp, smoothstep } from '../../utils/math';
import { WHEEL_RADIUS } from './vehicleSim';

export interface CarLook {
  body: string;
  accent: string;
  rims: string;
  livery: 'lisa' | 'franjas' | 'diagonal' | 'bicolor';
  number: number;
}

export interface CarMesh {
  group: THREE.Group;
  /** Orden: delantera izq, delantera der, trasera izq, trasera der. */
  wheels: THREE.Group[];
  brakeLights: THREE.MeshBasicMaterial;
  dispose(): void;
}

type Curve = [number, number][];

/** Siluetas originales: (z, altura sobre el suelo) y (z, media anchura). */
interface Shape {
  top: Curve;
  belt: Curve;
  bottom: Curve;
  width: Curve;
  roofHalf: number;
  /** Rangos en z de lunas y pilares. */
  cabin: [number, number];
  roof: [number, number];
  pillars: [number, number][];
  wing: { z: number; y: number; chord: number; span: number };
}

const SHAPES: Record<CarSpec['shape'], Shape> = {
  hatch: {
    top: [[-1.96, 0.66], [-1.93, 0.9], [-1.86, 1.0], [-1.6, 1.3], [-1.42, 1.41], [-1.0, 1.455], [-0.3, 1.47], [0.0, 1.44], [0.2, 1.36], [0.86, 1.0], [1.1, 0.96], [1.55, 0.89], [1.82, 0.81], [1.95, 0.7], [1.99, 0.56]],
    belt: [[-1.96, 0.64], [-1.86, 0.95], [-0.9, 0.96], [0.2, 0.91], [0.86, 0.93], [1.55, 0.85], [1.99, 0.54]],
    bottom: [[-1.96, 0.36], [-1.82, 0.25], [1.78, 0.21], [1.99, 0.24]],
    width: [[-1.96, 0.72], [-1.86, 0.8], [-1.25, 0.83], [0, 0.81], [1.25, 0.83], [1.72, 0.8], [1.9, 0.72], [1.99, 0.6]],
    roofHalf: 0.59,
    cabin: [-1.84, 0.84],
    roof: [-1.44, 0.1],
    pillars: [[-0.42, -0.33], [-1.9, -1.28]],
    wing: { z: -1.5, y: 1.52, chord: 0.36, span: 1.3 },
  },
  wide: {
    top: [[-1.98, 0.64], [-1.95, 0.9], [-1.86, 1.0], [-1.6, 1.28], [-1.4, 1.38], [-1.0, 1.43], [-0.25, 1.445], [0.06, 1.41], [0.26, 1.33], [0.92, 0.97], [1.15, 0.93], [1.6, 0.86], [1.86, 0.78], [1.99, 0.66], [2.03, 0.52]],
    belt: [[-1.98, 0.62], [-1.86, 0.95], [-0.9, 0.95], [0.26, 0.89], [0.92, 0.9], [1.6, 0.82], [2.03, 0.5]],
    bottom: [[-1.98, 0.32], [-1.84, 0.22], [1.8, 0.17], [2.03, 0.2]],
    width: [[-1.98, 0.76], [-1.88, 0.86], [-1.3, 0.88], [0, 0.84], [1.3, 0.88], [1.76, 0.86], [1.94, 0.77], [2.03, 0.62]],
    roofHalf: 0.58,
    cabin: [-1.84, 0.9],
    roof: [-1.42, 0.16],
    pillars: [[-0.36, -0.27], [-1.9, -1.26]],
    wing: { z: -1.56, y: 1.56, chord: 0.46, span: 1.56 },
  },
  coupe: {
    top: [[-1.96, 0.72], [-1.92, 0.93], [-1.3, 0.985], [-0.86, 1.34], [-0.5, 1.385], [0.12, 1.38], [0.3, 1.32], [0.8, 0.97], [1.2, 0.93], [1.8, 0.86], [1.93, 0.78], [1.96, 0.6]],
    belt: [[-1.96, 0.7], [-1.3, 0.94], [0.8, 0.92], [1.8, 0.82], [1.96, 0.58]],
    bottom: [[-1.96, 0.42], [-1.8, 0.28], [1.8, 0.26], [1.96, 0.34]],
    width: [[-1.96, 0.68], [-1.82, 0.76], [-1.2, 0.78], [0, 0.76], [1.2, 0.78], [1.82, 0.75], [1.96, 0.68]],
    roofHalf: 0.55,
    cabin: [-1.2, 0.76],
    roof: [-0.84, 0.12],
    pillars: [[-0.3, -0.22], [-1.3, -0.94]],
    wing: { z: -1.8, y: 1.1, chord: 0.24, span: 1.34 },
  },
};

const sample = (c: Curve, z: number): number => {
  if (z <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (z <= c[i][0]) {
      const t = (z - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
      return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
    }
  }
  return c[c.length - 1][1];
};

const PAINT = 0;
const GLASS = 1;
const DARK = 2;
/** Coordenada v de la decoración en cada punto del contorno (bajos → techo). */
const PROFILE_V = [0, 0.04, 0.08, 0.14, 0.2, 0.26, 0.3, 0.42, 0.45, 0.475, 0.5];
const HALF = PROFILE_V.length - 1;
const ARCH = WHEEL_RADIUS + 0.085;

/** Carrocería: secciones transversales cosidas a lo largo del coche, con pasos de rueda. */
function bodyGeometry(shape: Shape, axles: number[], ground: number): THREE.BufferGeometry {
  const zMin = shape.top[0][0];
  const zMax = shape.top[shape.top.length - 1][0];
  const set = new Set<number>();
  for (let i = 0; i <= 80; i++) set.add(zMin + ((zMax - zMin) * i) / 80);
  for (const zw of axles) for (let i = -8; i <= 8; i++) set.add(clamp(zw + (ARCH * i) / 8, zMin, zMax));
  for (const c of [shape.top, shape.belt, shape.width]) for (const [z] of c) set.add(z);
  for (const [a, b] of [shape.cabin, shape.roof, ...shape.pillars]) set.add(a), set.add(b);
  const zs = [...set].sort((a, b) => a - b);

  const rings = zs.map((z) => {
    const bottom = sample(shape.bottom, z);
    let top = sample(shape.top, z);
    const belt = Math.min(sample(shape.belt, z), top - 0.015);
    let w = sample(shape.width, z);
    let arch = 0;
    for (const zw of axles) {
      const d = Math.abs(z - zw);
      if (d < ARCH) arch = Math.max(arch, WHEEL_RADIUS + Math.sqrt(ARCH * ARCH - d * d));
      w += 0.045 * smoothstep(0.62, 0.36, d);
    }
    const cabin = z >= shape.cabin[0] && z <= shape.cabin[1];
    const rw = cabin ? Math.min(shape.roofHalf + Math.max(0, belt + 0.35 - top) * 0.5, w * 0.92) : w * 0.76;
    top = Math.max(top, arch + 0.12);
    const y = (v: number) => Math.max(v, arch);
    const door = belt - bottom;
    const half: [number, number][] = [
      [0, bottom], [w * 0.84, y(bottom)], [w * 0.97, y(bottom + 0.09) + (arch ? 0.01 : 0)], [w, Math.max(bottom + door * 0.36, arch + 0.03)],
      [w * 1.004, Math.max(bottom + door * 0.66, arch + 0.06)], [w * 0.985, Math.max(belt - 0.07, arch + 0.085)], [w * 0.93, Math.max(belt, arch + 0.1)],
      [rw, top - 0.055], [rw * 0.86, top - 0.014], [rw * 0.5, top + 0.004], [0, top + 0.014],
    ];
    const full = [...half, ...half.slice(1, -1).reverse().map(([x, yy]): [number, number] => [-x, yy])];
    return full.map(([x, yy]) => new THREE.Vector3(x, ground + yy, z));
  });

  const positions: number[] = [];
  const uvs: number[] = [];
  const groups: number[][] = [[], [], []];
  const N = rings[0].length;
  rings.forEach((ring, i) => {
    const u = (zs[i] - zMin) / (zMax - zMin);
    for (let j = 0; j <= N; j++) {
      const p = ring[j % N];
      positions.push(p.x, p.y, p.z);
      uvs.push(u, j <= HALF ? PROFILE_V[j] : 1 - PROFILE_V[N - j]);
    }
  });
  const stride = N + 1;
  const within = (z: number, [a, b]: [number, number]) => z > a && z < b;
  for (let i = 0; i + 1 < rings.length; i++) {
    const z = (zs[i] + zs[i + 1]) / 2;
    const cabin = within(z, shape.cabin);
    const pillar = shape.pillars.some((p) => within(z, p));
    const screen = cabin && !within(z, shape.roof);
    for (let j = 0; j < N; j++) {
      const k = j < HALF ? j : N - 1 - j; // simétrico
      let mat = PAINT;
      if (k <= 1) mat = DARK;
      else if (k === 6 && cabin && !pillar && z < shape.cabin[1] - 0.16) mat = GLASS;
      else if (k >= 7 && screen) mat = GLASS;
      const a = i * stride + j;
      const b = a + stride;
      groups[mat].push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  // Tapas delantera y trasera.
  for (const end of [0, rings.length - 1]) {
    const c = new THREE.Vector3();
    rings[end].forEach((p) => c.add(p));
    c.divideScalar(N);
    const centre = positions.length / 3;
    positions.push(c.x, c.y, c.z);
    uvs.push(end ? 1 : 0, 0.5);
    for (let j = 0; j < N; j++) {
      const a = end * stride + j;
      const b = a + 1;
      groups[j < 3 || j > N - 4 ? DARK : PAINT].push(...(end ? [centre, b, a] : [centre, a, b]));
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const index: number[] = [];
  groups.forEach((g, m) => {
    geo.addGroup(index.length, g.length, m);
    index.push(...g);
  });
  geo.setIndex(index);
  const creased = toCreasedNormals(geo, THREE.MathUtils.degToRad(38));
  geo.dispose();
  return creased;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Decoración pintada sobre la carrocería desplegada: u = largo, v = contorno. */
function liveryTexture(look: CarLook) {
  const W = 2048;
  const H = 1024;
  return canvasTexture(W, H, (g) => {
    const row = (v: number) => (1 - v) * H;
    const band = (v0: number, v1: number, u0 = 0, u1 = 1) => g.fillRect(u0 * W, row(v1), (u1 - u0) * W, row(v0) - row(v1));
    /** Pinta algo igual en los dos costados. */
    const both = (fn: (v: (x: number) => number) => void) => (fn((x) => x), fn((x) => 1 - x));
    g.fillStyle = look.body;
    g.fillRect(0, 0, W, H);
    g.fillStyle = look.accent;
    if (look.livery === 'franjas') {
      for (const [a, b] of [[0.474, 0.49], [0.51, 0.526]]) band(a, b);
      both((v) => band(Math.min(v(0.1), v(0.125)), Math.max(v(0.1), v(0.125))));
    } else if (look.livery === 'bicolor') {
      both((v) => {
        g.beginPath();
        g.moveTo(0, row(v(0)));
        g.lineTo(0, row(v(0.3)));
        g.lineTo(W * 0.3, row(v(0.24)));
        g.lineTo(W * 0.72, row(v(0.13)));
        g.lineTo(W, row(v(0.1)));
        g.lineTo(W, row(v(0)));
        g.fill();
      });
    } else if (look.livery === 'diagonal') {
      both((v) => {
        for (const [x, width] of [[430, 260], [740, 90], [870, 36]]) {
          g.beginPath();
          g.moveTo(x, row(v(0.06)));
          g.lineTo(x + width, row(v(0.06)));
          g.lineTo(x + width - 330, row(v(0.43)));
          g.lineTo(x - 330, row(v(0.43)));
          g.fill();
        }
        g.beginPath();
        g.moveTo(W * 0.78, row(v(0.5)));
        g.lineTo(W, row(v(0.5)));
        g.lineTo(W, row(v(0.4)));
        g.fill();
      });
    }
    // Rótulos ficticios: tamaño en metros; el costado izquierdo se lee al revés en la textura.
    const label = (text: string, u: number, v: number, size: number) => {
      for (const side of [1, -1]) {
        g.save();
        g.translate(u * W, row(side > 0 ? v : 1 - v));
        g.scale((-side * 512 * size) / 100, (side * 330 * size) / 100);
        g.font = 'italic 800 100px "Barlow Condensed", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 14;
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(8,10,12,0.75)';
        g.strokeText(text, 0, 0);
        g.fillStyle = '#ffffff';
        g.fillText(text, 0, 0);
        g.restore();
      }
    };
    label('ALISIO', 0.27, 0.232, 0.17);
    label('RALLY CANARIAS', 0.44, 0.105, 0.12);
    label('BARRANCO', 0.78, 0.262, 0.1);
    // Juntas de puertas, capó y portón.
    g.fillStyle = 'rgba(0,0,0,0.55)';
    both((v) => {
      for (const u of [0.4, 0.7]) band(Math.min(v(0.06), v(0.3)), Math.max(v(0.06), v(0.3)), u, u + 0.0022);
    });
    band(0.31, 0.69, 0.735, 0.7375);
    // Suciedad de asfalto en los bajos.
    both((v) => {
      const grad = g.createLinearGradient(0, row(v(0.05)), 0, row(v(0.17)));
      grad.addColorStop(0, 'rgba(58,48,38,0.6)');
      grad.addColorStop(1, 'rgba(58,48,38,0)');
      g.fillStyle = grad;
      band(Math.min(v(0), v(0.17)), Math.max(v(0), v(0.17)));
    });
  });
}

/** Modelo 3D procedural, con origen en el centro de gravedad. */
export function createCarMesh(spec: CarSpec, look: CarLook, ghost = false): CarMesh {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const see = ghost ? { transparent: true, opacity: 0.28, depthWrite: false } : {};
  const std = (color: THREE.ColorRepresentation, opts: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2, ...see, ...opts }));
  const add = (geo: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0, parent: THREE.Object3D = shell) => {
    const mesh = new THREE.Mesh(track(geo), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = !ghost;
    mesh.receiveShadow = !ghost;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  const shape = SHAPES[spec.shape];
  const ground = -spec.cogHeight;
  const axles = [spec.wheelbase * (1 - spec.weightFront), -spec.wheelbase * spec.weightFront];
  // La carrocería se centra entre ejes con algo más de voladizo delante.
  const offset = (axles[0] + axles[1]) / 2 + 0.09;
  const shell = new THREE.Group();
  shell.position.z = offset;
  group.add(shell);
  const inner0 = axles.map((z) => z - offset);
  const zFront = shape.top[shape.top.length - 1][0];
  const zRear = shape.top[0][0];
  const halfAt = (z: number) => sample(shape.width, z);

  const paint = track(new THREE.MeshPhysicalMaterial({
    map: ghost ? null : track(liveryTexture(look)), color: ghost ? look.body : '#ffffff',
    roughness: 0.34, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.07, side: THREE.DoubleSide, ...see,
  }));
  const glass = std('#0b141d', { roughness: 0.04, metalness: 0.95, side: THREE.DoubleSide });
  const dark = std('#121417', { roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide });
  const accent = std(look.accent, { roughness: 0.3, metalness: 0.4 });
  const chrome = std('#c4cad1', { roughness: 0.2, metalness: 0.95 });
  add(bodyGeometry(shape, inner0, ground), [paint, glass, dark]);
  // Aletas: un labio que remata cada paso de rueda.
  for (const z of inner0) {
    for (const side of [-1, 1]) {
      const lip = add(new THREE.TorusGeometry(ARCH + 0.012, 0.028, 8, 28, Math.PI * 1.06), spec.shape === 'wide' ? dark : paint, side * (halfAt(z) + 0.05), ground + WHEEL_RADIUS, z);
      lip.rotation.set(0, Math.PI / 2, 0);
      lip.rotateZ(-Math.PI * 0.03);
      lip.scale.z = 1.7;
      add(new THREE.CircleGeometry(ARCH, 24), dark, side * (halfAt(z) - 0.3), ground + WHEEL_RADIUS + 0.02, z).rotation.y = (side * Math.PI) / 2;
    }
  }

  // Alerón de dos planos con derivas.
  const { wing } = shape;
  const plane = (y: number, z: number, chord: number, span: number, tilt: number, m: THREE.Material) => {
    const g = new THREE.CylinderGeometry(chord * 1.5, chord * 1.5, span, 10, 1, true, -0.34, 0.68).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(0, -chord * 1.5, 0);
    const blade = add(g, m, 0, ground + y, z);
    blade.rotation.x = -tilt;
    return blade;
  };
  if (spec.shape === 'coupe') {
    add(box(wing.span, 0.03, wing.chord), dark, 0, ground + wing.y, wing.z).rotation.x = -0.16;
    for (const x of [-0.5, 0.5]) add(box(0.05, 0.16, 0.14), dark, x, ground + wing.y - 0.08, wing.z);
  } else {
    const wingMat = std(look.accent, { roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
    plane(wing.y + 0.05, wing.z - 0.16, wing.chord, wing.span, 0.16, wingMat);
    plane(wing.y - 0.09, wing.z - 0.24, wing.chord * 0.62, wing.span, 0.24, dark);
    for (const x of [-wing.span / 2, wing.span / 2]) add(box(0.022, 0.26, wing.chord + 0.1), dark, x, ground + wing.y - 0.02, wing.z - 0.18);
    for (const x of [-wing.span * 0.22, wing.span * 0.22]) add(box(0.03, 0.2, 0.2), dark, x, ground + wing.y - 0.1, wing.z - 0.08);
  }

  // Toma de aire del techo y antena.
  const roofZ = (shape.roof[0] + shape.roof[1]) / 2;
  const roofY = ground + sample(shape.top, roofZ);
  add(box(0.3, 0.075, 0.34), dark, 0, roofY + 0.045, shape.roof[1] - 0.24);
  add(box(0.22, 0.04, 0.02), chrome, 0, roofY + 0.055, shape.roof[1] - 0.06);
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 5), dark, -0.3, roofY + 0.25, roofZ - 0.35).rotation.x = -0.35;

  // Frontal: calandra, faros con carcasa negra y splitter.
  const lampOn = track(new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6dc').multiplyScalar(1.5), ...see }));
  const brakeLights = track(new THREE.MeshBasicMaterial({ color: '#5a0d0d', ...see }));
  const redGlass = std('#7d0b0b', { roughness: 0.12, metalness: 0.2 });
  const surfaceX = (z: number) => halfAt(z);
  const fy = ground + sample(shape.belt, zFront - 0.2);
  const fw = surfaceX(zFront);
  const wideFace = spec.shape !== 'coupe';
  add(box(fw * (wideFace ? 1.5 : 1.7), wideFace ? 0.2 : 0.13, 0.05), dark, 0, ground + (wideFace ? 0.4 : 0.62), zFront - 0.012);
  add(box(fw * 1.1, 0.075, 0.04), dark, 0, fy - 0.12, zFront - 0.025);
  add(box(fw * 1.12, 0.012, 0.05), chrome, 0, fy - 0.075, zFront - 0.02);
  add(box(fw * 2.1, 0.022, 0.26), dark, 0, ground + sample(shape.bottom, zFront) - 0.01, zFront - 0.09);
  for (const side of [-1, 1]) {
    if (wideFace) {
      const pod = add(new THREE.SphereGeometry(1, 18, 12).scale(0.2, 0.075, 0.16), glass, side * (fw + 0.02), fy - 0.075, zFront - 0.13);
      pod.rotation.set(0.1, side * 0.55, side * 0.16);
      for (const d of [0, 1]) {
        const lens = add(new THREE.SphereGeometry(0.034, 12, 8), lampOn, side * (fw - 0.07 + d * 0.13), fy - 0.082 + d * 0.012, zFront + 0.004 - d * 0.075);
        lens.scale.z = 0.6;
      }
      add(box(0.17, 0.1, 0.04), dark, side * (fw - 0.02), ground + 0.36, zFront - 0.04).rotation.y = side * 0.5;
    } else {
      for (const x of [fw * 0.5, fw * 0.82]) add(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 20).rotateX(Math.PI / 2), lampOn, side * x, ground + 0.63, zFront + 0.005);
    }
  }

  // Trasera: pilotos envolventes, luneta, matrícula, difusor y escape.
  const ry = ground + sample(shape.belt, zRear + 0.12);
  const rw = surfaceX(zRear);
  for (const side of [-1, 1]) {
    if (wideFace) {
      const pod = add(new THREE.SphereGeometry(1, 18, 12).scale(0.17, 0.115, 0.1), redGlass, side * (rw - 0.03), ry - 0.11, zRear + 0.045);
      pod.rotation.set(0, side * -0.35, side * -0.14);
      add(new THREE.TorusGeometry(0.066, 0.017, 8, 20).scale(1.35, 0.8, 1), brakeLights, side * (rw - 0.07), ry - 0.11, zRear - 0.048).rotation.y = side * -0.2;
    } else {
      add(box(0.3, 0.12, 0.03), redGlass, side * (rw - 0.18), ry - 0.12, zRear - 0.002);
      add(box(0.12, 0.09, 0.02), brakeLights, side * (rw - 0.1), ry - 0.12, zRear - 0.018);
    }
    add(box(0.17, 0.15, 0.03), dark, side * (rw - 0.06), ground + 0.42, zRear + 0.004);
  }
  add(box(rw * 1.75, 0.13, 0.06), dark, 0, ground + 0.33, zRear + 0.01);
  for (let i = -3; i <= 3; i++) add(box(0.016, 0.15, 0.26), dark, i * rw * 0.22, ground + 0.24, zRear + 0.1);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 16, 1, true).rotateX(Math.PI / 2), chrome, wideFace ? 0 : rw * 0.5, ground + 0.34, zRear - 0.05);
  add(new THREE.CylinderGeometry(0.043, 0.043, 0.1, 16).rotateX(Math.PI / 2), dark, wideFace ? 0 : rw * 0.5, ground + 0.34, zRear - 0.04);

  // Retrovisores, faldones y faldillas.
  const mirrorZ = shape.cabin[1] - 0.14;
  for (const side of [-1, 1]) {
    const x = side * (halfAt(mirrorZ) + 0.1);
    const y = ground + sample(shape.belt, mirrorZ) + 0.04;
    add(new THREE.SphereGeometry(0.085, 14, 10).scale(1.25, 0.72, 0.62), accent, x, y, mirrorZ);
    add(box(0.12, 0.03, 0.04), dark, x - side * 0.08, y - 0.04, mirrorZ);
    add(box(0.05, 0.09, inner0[0] - inner0[1] - ARCH * 2), dark, side * (halfAt(0) * 0.99), ground + 0.25, (inner0[0] + inner0[1]) / 2);
  }

  if (!ghost) {
    const num = track(canvasTexture(256, 192, (g) => {
      g.fillStyle = '#f4f4f0';
      g.fillRect(0, 0, 256, 192);
      g.fillStyle = '#c51f17';
      g.fillRect(0, 0, 256, 34);
      g.fillStyle = '#101214';
      g.font = 'italic 800 150px "Barlow Condensed", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(look.number), 128, 122);
      g.fillStyle = '#fff';
      g.font = 'italic 800 28px "Barlow Condensed", sans-serif';
      g.fillText('RALLY CANARIAS', 128, 18);
    }));
    const plate = track(new THREE.MeshStandardMaterial({ map: num, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }));
    const doorZ = 0.02;
    for (const side of [-1, 1]) {
      const p = add(new THREE.PlaneGeometry(0.42, 0.3), plate, side * (halfAt(doorZ) + 0.01), ground + 0.72, doorZ);
      p.rotation.y = (side * Math.PI) / 2;
    }
    const top = add(new THREE.PlaneGeometry(0.46, 0.34), plate, 0, roofY + 0.022, roofZ - 0.2);
    top.rotation.set(-Math.PI / 2, 0, Math.PI);

    const tag = track(canvasTexture(256, 64, (g) => {
      g.fillStyle = '#f1f1ee';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#1b3f94';
      g.fillRect(0, 0, 26, 64);
      g.fillStyle = '#15171a';
      g.font = '800 50px "Barlow Condensed", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(`GC ${String(1000 + look.number * 37)} RC`, 140, 34);
    }));
    add(new THREE.PlaneGeometry(0.46, 0.115), track(new THREE.MeshStandardMaterial({ map: tag, roughness: 0.4 })), 0, ground + 0.52, zRear - 0.012).rotation.y = Math.PI;

    // Sombra de contacto.
    const blob = track(canvasTexture(128, 256, (g) => {
      g.filter = 'blur(12px)';
      g.fillStyle = 'rgba(0,0,0,0.75)';
      g.beginPath();
      g.roundRect(22, 22, 84, 212, 34);
      g.fill();
    }));
    const shadow = add(
      new THREE.PlaneGeometry(2.3, 4.6),
      track(new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })),
      0, ground + 0.05, 0,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.castShadow = false;
    shadow.receiveShadow = false;
  }

  // Ruedas: neumático torneado, llanta de diez radios y disco de freno.
  const R = WHEEL_RADIUS;
  const tyreProfile: [number, number][] = [[0.215, -0.11], [0.255, -0.128], [0.295, -0.124], [R - 0.004, -0.098], [R, -0.04], [R - 0.006, 0], [R, 0.04], [R - 0.004, 0.098], [0.295, 0.124], [0.255, 0.128], [0.215, 0.11]];
  const tyre = track(new THREE.LatheGeometry(tyreProfile.map(([r, y]) => new THREE.Vector2(r, y)), 32).rotateZ(-Math.PI / 2));
  const barrel = track(new THREE.CylinderGeometry(0.218, 0.218, 0.2, 28, 1, true).rotateZ(Math.PI / 2));
  const lip = track(new THREE.TorusGeometry(0.212, 0.014, 8, 32).rotateY(Math.PI / 2));
  const spoke = track(new THREE.BoxGeometry(0.03, 0.17, 0.036).translate(0, 0.125, 0));
  const hub = track(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 12).rotateZ(Math.PI / 2));
  const disc = track(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 28).rotateZ(Math.PI / 2));
  const rubber = std('#0c0d0e', { roughness: 0.92, metalness: 0 });
  const rimMat = std(look.rims, { roughness: 0.28, metalness: 0.85 });
  const discMat = std('#77706a', { roughness: 0.4, metalness: 0.9 });
  const inner = std('#1a1c1f', { roughness: 0.6, side: THREE.DoubleSide });
  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const wheel = new THREE.Group();
    wheel.rotation.order = 'YXZ';
    const out = i % 2 ? -1 : 1; // izquierda = +X
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.x = x * out;
      mesh.castShadow = !ghost;
      wheel.add(mesh);
      return mesh;
    };
    part(tyre, rubber);
    part(barrel, inner);
    part(disc, discMat, 0.02);
    part(lip, rimMat, 0.105);
    part(hub, rimMat, 0.095);
    for (let k = 0; k < 10; k++) part(spoke, rimMat, 0.092).rotation.x = (k * Math.PI * 2) / 10;
    wheels.push(wheel);
    group.add(wheel);
  }

  return { group, wheels, brakeLights, dispose: () => disposables.forEach((d) => d.dispose()) };
}
