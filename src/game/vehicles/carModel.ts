import * as THREE from 'three';
import type { CarSpec } from '../../data/cars';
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

type P = [number, number];

/** Perfiles laterales originales (z, y) de cada carrocería. */
const PROFILES: Record<CarSpec['shape'], { body: P[]; glass: P[]; rear: [P, P]; front: [P, P]; width: number; wing: number }> = {
  hatch: {
    body: [[-1.9, -0.1], [-1.95, 0.42], [-1.72, 0.55], [-1.45, 0.98], [-0.2, 1.04], [0.45, 0.62], [1.55, 0.44], [1.98, 0.24], [1.98, -0.1]],
    glass: [[-1.5, 0.6], [-1.32, 0.92], [-0.22, 0.97], [0.33, 0.62]],
    rear: [[-1.72, 0.55], [-1.45, 0.98]], front: [[-0.2, 1.04], [0.45, 0.62]],
    width: 1.66, wing: 1,
  },
  wide: {
    body: [[-1.95, -0.12], [-2.0, 0.44], [-1.75, 0.56], [-1.4, 0.96], [-0.15, 1.02], [0.55, 0.6], [1.6, 0.42], [2.02, 0.2], [2.02, -0.12]],
    glass: [[-1.44, 0.6], [-1.26, 0.9], [-0.18, 0.95], [0.43, 0.6]],
    rear: [[-1.75, 0.56], [-1.4, 0.96]], front: [[-0.15, 1.02], [0.55, 0.6]],
    width: 1.74, wing: 1.5,
  },
  coupe: {
    body: [[-1.9, -0.08], [-1.92, 0.5], [-1.25, 0.55], [-0.85, 0.98], [0.15, 1.0], [0.6, 0.6], [1.85, 0.52], [1.95, 0.1], [1.9, -0.08]],
    glass: [[-1.08, 0.6], [-0.8, 0.92], [0.11, 0.94], [0.48, 0.6]],
    rear: [[-1.25, 0.55], [-0.85, 0.98]], front: [[0.15, 1.0], [0.6, 0.6]],
    width: 1.58, wing: 0.5,
  },
};

function extrude(points: P[], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, bevelOffset: -bevel,
  });
  // La forma está en (z, y): giramos para que la extrusión vaya en X.
  geo.rotateY(-Math.PI / 2);
  geo.translate((width - bevel * 2) / 2, 0, 0);
  return geo;
}

function textTexture(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w = 128, h = 128) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Modelo 3D procedural, con origen en el centro de gravedad. */
export function createCarMesh(spec: CarSpec, look: CarLook, ghost = false): CarMesh {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const mat = (color: THREE.ColorRepresentation, opts: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({
      color, roughness: 0.42, metalness: 0.25,
      ...(ghost ? { transparent: true, opacity: 0.3, depthWrite: false } : {}),
      ...opts,
    }));
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(track(geo), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = !ghost;
    parent.add(mesh);
    return mesh;
  };

  const prof = PROFILES[spec.shape];
  const w = prof.width;
  const paint = mat(look.body);
  const accent = mat(look.accent);
  const dark = mat('#14171b', { roughness: 0.75, metalness: 0.1 });
  const glass = mat('#0e1a26', { roughness: 0.08, metalness: 0.8 });
  // El suelo del modelo queda a `cogHeight` por debajo del origen.
  const base = 0.27 - spec.cogHeight;

  add(extrude(prof.body, w, 0.09), paint, 0, base, 0);
  add(extrude(prof.glass, w + 0.012, 0.02), glass, 0, base, 0);

  // Luneta y parabrisas sobre las caras inclinadas de la carrocería.
  const pane = (a: P, b: P, inset: number) => {
    const dz = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dz, dy);
    const mz = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    // Normal hacia fuera (arriba) de la arista.
    const sign = dz >= 0 ? 1 : -1;
    const nz = (-dy / len) * sign;
    const ny = (dz / len) * sign;
    const m = add(new THREE.BoxGeometry(w * inset, 0.03, len * 0.78), glass, 0, base + my + ny * 0.012, mz + nz * 0.012);
    m.rotation.x = -Math.atan2(dy, dz);
  };
  pane(prof.rear[0], prof.rear[1], 0.8);
  pane(prof.front[0], prof.front[1], 0.82);

  const roofFront = prof.glass[2];
  const roofRear = prof.glass[1];
  const roofZ = (roofFront[0] + roofRear[0]) / 2;
  const roofY = base + Math.max(...prof.body.map((p) => p[1])) + 0.005;
  add(new THREE.BoxGeometry(w * 0.78, 0.035, (roofFront[0] - roofRear[0]) * 0.92), accent, 0, roofY, roofZ);
  add(new THREE.BoxGeometry(0.26, 0.09, 0.3), dark, 0, roofY + 0.06, roofZ + 0.25); // toma de aire

  // Decoración
  if (look.livery === 'franjas') {
    for (const x of [-0.24, 0.24]) {
      add(new THREE.BoxGeometry(0.16, 0.02, 1.0), accent, x, base + 0.54, 1.05).rotation.x = 0.165;
    }
  } else if (look.livery === 'bicolor') {
    add(new THREE.BoxGeometry(w + 0.02, 0.26, 3.5), accent, 0, base + 0.05, 0);
  } else if (look.livery === 'diagonal') {
    for (const side of [-1, 1]) {
      for (const [i, z] of [-0.55, -0.1].entries()) {
        const stripe = add(new THREE.BoxGeometry(0.02, 0.62, i ? 0.14 : 0.3), accent, (side * w) / 2 + side * 0.006, base + 0.22, z);
        stripe.rotation.x = 0.6;
      }
    }
  }

  // Parachoques, alerón, faros y detalles
  add(new THREE.BoxGeometry(w * 0.96, 0.18, 0.16), dark, 0, base - 0.04, 1.96);
  add(new THREE.BoxGeometry(w * 0.96, 0.2, 0.16), dark, 0, base - 0.02, -1.92);
  add(new THREE.BoxGeometry(w * 0.45, 0.1, 0.05), dark, 0, base + 0.14, 2.01);
  const wingY = base + (spec.shape === 'coupe' ? 0.64 : 1.06);
  const wingZ = spec.shape === 'coupe' ? -1.78 : -1.55;
  add(new THREE.BoxGeometry(w * 0.86, 0.045, 0.24 * prof.wing + 0.12), accent, 0, wingY, wingZ);
  for (const x of [-w * 0.34, w * 0.34]) add(new THREE.BoxGeometry(0.05, 0.14, 0.1), dark, x, wingY - 0.08, wingZ);

  const head = track(new THREE.MeshBasicMaterial({ color: '#fff6d5', transparent: ghost, opacity: ghost ? 0.3 : 1 }));
  const brakeLights = track(new THREE.MeshBasicMaterial({ color: '#5a0d0d', transparent: ghost, opacity: ghost ? 0.3 : 1 }));
  for (const x of [-w * 0.33, w * 0.33]) {
    add(new THREE.BoxGeometry(0.3, 0.1, 0.05), head, x, base + 0.24, 1.99);
    add(new THREE.BoxGeometry(0.3, 0.12, 0.05), brakeLights, x, base + 0.34, -1.97);
    add(new THREE.BoxGeometry(0.16, 0.09, 0.14), dark, Math.sign(x) * (w / 2 + 0.07), base + 0.66, 0.42);
    add(new THREE.BoxGeometry(0.3, 0.26, 0.03), dark, x * 1.3, base - 0.2, -1.45); // faldillas
  }

  if (!ghost) {
    const num = track(textTexture((g, cw, ch) => {
      g.fillStyle = '#f4f4f0';
      g.fillRect(0, 0, cw, ch);
      g.fillStyle = '#101214';
      g.font = 'italic 800 86px "Barlow Condensed", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(look.number), cw / 2, ch / 2 + 4);
    }));
    const plate = track(new THREE.MeshBasicMaterial({ map: num }));
    for (const side of [-1, 1]) {
      const p = add(new THREE.PlaneGeometry(0.44, 0.34), plate, side * (w / 2 + 0.008), base + 0.24, 0.12);
      p.rotation.y = (side * Math.PI) / 2;
    }
    const roofPlate = add(new THREE.PlaneGeometry(0.5, 0.5), plate, 0, roofY + 0.025, roofZ - 0.28);
    roofPlate.rotation.set(-Math.PI / 2, 0, Math.PI);
  }

  // Aletines sobre las ruedas
  for (const z of [spec.wheelbase * (1 - spec.weightFront), -spec.wheelbase * spec.weightFront]) {
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(0.16, 0.09, 0.82), dark, side * (w / 2 + 0.03), base + 0.14, z);
    }
  }

  // Ruedas
  const tyre = track(new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.25, 18));
  tyre.rotateZ(Math.PI / 2);
  const rim = track(new THREE.CylinderGeometry(WHEEL_RADIUS * 0.64, WHEEL_RADIUS * 0.64, 0.262, 14));
  rim.rotateZ(Math.PI / 2);
  const spoke = track(new THREE.BoxGeometry(0.27, WHEEL_RADIUS * 1.2, 0.055));
  const rubber = mat('#101113', { roughness: 0.95, metalness: 0 });
  const rimMat = mat(look.rims, { roughness: 0.3, metalness: 0.7 });
  const hub = mat('#22262b');
  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const wheel = new THREE.Group();
    wheel.rotation.order = 'YXZ';
    const t = new THREE.Mesh(tyre, rubber);
    t.castShadow = !ghost;
    wheel.add(t, new THREE.Mesh(rim, hub));
    for (let k = 0; k < 3; k++) {
      const s = new THREE.Mesh(spoke, rimMat);
      s.rotation.x = (k * Math.PI) / 3;
      wheel.add(s);
    }
    wheels.push(wheel);
    group.add(wheel);
  }

  return { group, wheels, brakeLights, dispose: () => disposables.forEach((d) => d.dispose()) };
}
