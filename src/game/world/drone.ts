import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../../utils/math';
import type { StageData } from '../engine/world';
import { SAMPLE_SPACING } from '../stages/track';
import { softDot } from './textures';

/** Altura sobre la carretera y sobre lo que haya debajo, y lo que se aparta a cada lado (m). */
const HEIGHT = 10.5;
const SWAY = 7;
/** Radio de la vuelta a lo largo de la carretera y vueltas por segundo (rad/s). */
const LOOP = 9;
const TURN = 0.45;
/** Si se queda más lejos que esto es que ha habido un salto (reinicio, repetición): se coloca de golpe. */
const LOST = 90;

/**
 * Por dónde vuela: rodea al coche parado y, en marcha, va por delante cruzando la carretera de lado a lado.
 * Es solo decorado: no entra en la simulación ni en la comprobación de tiempos.
 */
export class Flight {
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  private readonly velocity = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private s = NaN;
  private speed = 0;
  private angle = 0.6;

  constructor(private readonly data: Pick<StageData, 'track' | 'terrain'>) {}

  private road(s: number) {
    const a = this.data.track.at(s);
    const b = this.data.track.at(s + SAMPLE_SPACING);
    const k = b.s > a.s ? clamp((s - a.s) / (b.s - a.s), 0, 1) : 0;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, h: Math.atan2(b.x - a.x, b.z - a.z) || a.h };
  }

  /** `s`: metro del tramo por el que va el coche; `speed`, su velocidad en m/s. */
  update(dt: number, s: number, speed: number) {
    const jump = !(Math.abs(s - this.s) < LOST);
    if (!dt && !jump) return;
    const ease = (rate: number) => (jump ? 1 : 1 - Math.exp(-dt * rate));
    this.angle += dt * TURN;
    this.speed += (Math.abs(speed) - this.speed) * ease(0.8);
    this.s = jump ? s : this.s + (s - this.s) * ease(4);
    const p = this.road(this.s + this.speed * 1.05 + LOOP * Math.cos(this.angle));
    const side = SWAY * Math.sin(this.angle);
    const want = new THREE.Vector3(p.x - Math.cos(p.h) * side, 0, p.z + Math.sin(p.h) * side);
    want.y = Math.max(p.y, this.data.terrain.height(want.x, want.z)) + HEIGHT + 0.8 * Math.sin(this.angle * 1.7);
    const from = this.position.clone();
    this.position.x += (want.x - from.x) * ease(5);
    this.position.z += (want.z - from.z) * ease(5);
    this.position.y += (want.y - from.y) * ease(2.2);

    // Se inclina hacia donde acelera y mira hacia donde va, como cualquier multirrotor.
    const now = jump ? new THREE.Vector3(Math.sin(p.h), 0, Math.cos(p.h)) : this.position.clone().sub(from).divideScalar(dt);
    this.velocity.lerp(now, ease(3));
    const pace = Math.hypot(this.velocity.x, this.velocity.z);
    const turn = pace > 0.5 ? Math.atan2(this.velocity.x, this.velocity.z) - this.euler.y : 0;
    const yaw = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.euler.y += yaw * ease(2.5);
    this.euler.x += (clamp(pace * 0.011, 0, 0.34) - this.euler.x) * ease(2);
    this.euler.z += (clamp(-yaw * 0.9, -0.38, 0.38) - this.euler.z) * ease(2);
    this.quaternion.setFromEuler(this.euler);
  }
}

const WHITE = '#aeb3b6';
const TANK = '#bcc1c0';
const GREY = '#70767b';
const BLACK = '#17191c';
/** Dónde va cada motor: 2,2 m de punta a punta, como el de verdad. */
const ARM = 0.78;
const CORNERS = [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** Radio de las hélices de 54 pulgadas. */
const BLADE = 0.685;

/** Dron agrícola grande: cuatro brazos con dos hélices cada uno, depósito blanco, batería arriba y patas de tubo. */
function airframe() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, colour: string) => {
    const flat = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(colour);
    const n = flat.getAttribute('position').count;
    flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    flat.deleteAttribute('uv');
    parts.push(flat);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: string, r = 0.03) => add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).translate(x, y, z), colour);
  const post = (r0: number, r1: number, h: number, x: number, y: number, z: number, colour: string, sides = 14) => add(new THREE.CylinderGeometry(r0, r1, h, sides).translate(x, y, z), colour);
  const tube = (points: [number, number, number][], r: number, colour: string) => {
    const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.12);
    add(new THREE.TubeGeometry(path, points.length * 5, r, 8), colour);
  };

  // Cuerpo: carcasa clara sobre un chasis negro, con el morro del radar y las dos cámaras.
  box(0.46, 0.17, 0.72, 0, 0.1, 0.02, WHITE, 0.07);
  box(0.4, 0.1, 0.8, 0, 0.0, 0, BLACK, 0.04);
  box(0.34, 0.13, 0.16, 0, 0.05, 0.43, WHITE, 0.05);
  box(0.22, 0.05, 0.02, 0, 0.06, 0.515, BLACK, 0.01);
  for (const x of [-0.13, 0.13]) add(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 10).rotateX(Math.PI / 2).translate(x, 0.005, 0.515), BLACK);
  add(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 16).rotateZ(Math.PI / 2).translate(0, -0.14, 0.4), BLACK);
  // Batería con su asa y antena.
  box(0.25, 0.25, 0.3, 0, 0.27, -0.16, GREY, 0.04);
  box(0.26, 0.05, 0.31, 0, 0.33, -0.16, BLACK, 0.02);
  tube([[-0.08, 0.39, -0.16], [-0.08, 0.44, -0.16], [0.08, 0.44, -0.16], [0.08, 0.39, -0.16]], 0.012, BLACK);
  post(0.055, 0.06, 0.2, 0, 0.28, 0.16, WHITE);
  post(0.03, 0.05, 0.03, 0, 0.395, 0.16, GREY);
  // Depósito: se estrecha hacia la bomba.
  const tank = new RoundedBoxGeometry(0.6, 0.46, 0.66, 3, 0.09);
  const at = tank.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const k = 0.72 + 0.28 * clamp((at.getY(i) + 0.23) / 0.3, 0, 1);
    at.setXYZ(i, at.getX(i) * k, at.getY(i), at.getZ(i) * k);
  }
  tank.computeVertexNormals();
  add(tank.translate(0, -0.27, -0.06), TANK);
  box(0.64, 0.035, 0.7, 0, -0.1, -0.06, GREY, 0.015);
  add(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 16).rotateX(Math.PI / 2).translate(0, -0.2, -0.4), BLACK);
  box(0.26, 0.1, 0.3, 0, -0.53, -0.06, BLACK, 0.03);

  for (const [x, z] of CORNERS) {
    const end: [number, number, number] = [x * ARM, 0.1, z * ARM];
    tube([[x * 0.17, 0.05, z * 0.25], [x * 0.34, 0.06, z * 0.4], end], 0.032, BLACK);
    // La bisagra por la que se pliega el brazo.
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.11, 12).translate(x * 0.33, 0.06, z * 0.39), GREY);
    post(0.045, 0.045, 0.3, end[0], 0.1, end[2], BLACK, 12);
    for (const up of [1, -1]) {
      post(0.085, 0.085, 0.085, end[0], 0.1 + up * 0.125, end[2], WHITE, 18);
      post(0.06, 0.06, 0.03, end[0], 0.1 + up * 0.185, end[2], GREY, 14);
      post(0.03, 0.03, 0.05, end[0], 0.1 + up * 0.215, end[2], BLACK, 10);
    }
  }
  // Patas: dos arcos abiertos con su patín.
  for (const x of [1, -1]) {
    for (const z of [0.34, -0.42]) tube([[x * 0.2, 0, z * 0.8], [x * 0.37, -0.2, z * 0.95], [x * 0.5, -0.69, z * 1.1]], 0.02, BLACK);
    tube([[x * 0.5, -0.7, 0.5], [x * 0.5, -0.71, 0], [x * 0.5, -0.7, -0.58]], 0.022, BLACK);
    // Pulverizador centrífugo al final de su brazo.
    tube([[x * 0.2, -0.05, -0.34], [x * 0.5, -0.16, -0.6], [x * 0.74, -0.2, -0.74]], 0.016, BLACK);
    post(0.04, 0.05, 0.17, x * 0.76, -0.27, -0.75, GREY, 12);
    post(0.07, 0.055, 0.03, x * 0.76, -0.37, -0.75, BLACK, 14);
  }
  return mergeGeometries(parts)!;
}

/** Hélice girando: la estela de sus dos palas, más marcada donde están en ese instante. */
function bladeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const sweep = g.createConicGradient(0, 128, 128);
  for (const t of [0, 0.5]) {
    sweep.addColorStop(t, 'rgba(18,20,22,0.85)');
    sweep.addColorStop(t + 0.035, 'rgba(18,20,22,0.5)');
    sweep.addColorStop(t + 0.16, 'rgba(18,20,22,0.13)');
    sweep.addColorStop(t + 0.46, 'rgba(18,20,22,0.1)');
    sweep.addColorStop(t + 0.5, 'rgba(18,20,22,0.85)');
  }
  g.fillStyle = sweep;
  g.beginPath();
  g.arc(128, 128, 126, 0, 7);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** El dron que acompaña la carrera desde el aire. */
export class Drone {
  readonly group = new THREE.Group();
  readonly flight: Flight;
  private readonly blades: THREE.InstancedMesh;
  private readonly lamps: THREE.PointsMaterial;
  private readonly owned: { dispose(): void }[];
  private time = 0;

  constructor(data: StageData, shadows: boolean) {
    this.flight = new Flight(data);
    const shell = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 });
    const body = new THREE.Mesh(airframe(), shell);
    body.castShadow = shadows;
    const blade = new THREE.MeshLambertMaterial({ map: bladeTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.blades = new THREE.InstancedMesh(new THREE.CircleGeometry(BLADE, 28).rotateX(-Math.PI / 2), blade, 8);
    // Luces de posición: rojas delante y verdes detrás.
    const spots = new THREE.BufferGeometry();
    spots.setAttribute('position', new THREE.Float32BufferAttribute(CORNERS.flatMap(([x, z]) => [x * 0.66, 0.05, z * 0.67]), 3));
    spots.setAttribute('color', new THREE.Float32BufferAttribute([3, 0.1, 0.1, 3, 0.1, 0.1, 0.1, 3, 0.5, 0.1, 3, 0.5], 3));
    this.lamps = new THREE.PointsMaterial({ size: 0.3, map: softDot(32), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.group.add(body, this.blades, new THREE.Points(spots, this.lamps));
    this.owned = [body.geometry, shell, this.blades, this.blades.geometry, blade, blade.map!, spots, this.lamps, this.lamps.map!];
    this.spin();
  }

  /** Cada pareja gira en sentidos contrarios. El giro dibujado es lento a propósito: a 1.000 vueltas por minuto parpadearía. */
  private spin() {
    const m = new THREE.Matrix4();
    CORNERS.forEach(([x, z], i) => [1, -1].forEach((up, j) => {
      m.makeRotationY(this.time * 23 * up * x * z + i + j).scale(new THREE.Vector3(up * x * z, 1, 1)).setPosition(x * ARM, 0.1 + up * 0.235, z * ARM);
      this.blades.setMatrixAt(i * 2 + j, m);
    }));
    this.blades.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, s: number, speed: number) {
    this.time += dt;
    this.flight.update(dt, s, speed);
    this.group.position.copy(this.flight.position);
    this.group.quaternion.copy(this.flight.quaternion);
    this.lamps.opacity = this.time % 1.2 < 0.75 ? 1 : 0.15;
    if (dt) this.spin();
  }

  dispose() {
    this.owned.forEach((o) => o.dispose());
  }
}
