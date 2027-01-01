import * as THREE from 'three';
import type { Part, Wear } from './damage';
import { wearStage } from './damage';
import type { CarMesh } from './carModel';

/** Con qué piezas hace falta soltar cada rueda: la delantera y la trasera del lado de los mecánicos. */
const WHEELS: [number, Part[]][] = [[0, ['suspension_del', 'frenos_del', 'direccion', 'neumaticos']], [2, ['suspension_tra', 'frenos_tra', 'transmision']]];
const LIFT = 0.3;
const ease = (t: number) => t * t * (3 - 2 * t);
const span = (t: number, a: number, b: number) => ease(Math.min(1, Math.max(0, (t - a) / (b - a))));

/**
 * El coche en el taller: sube sobre borriquetas, sueltan las ruedas que toca y las dejan en el suelo.
 * `up` va de 0 (en el suelo) a 1 (todo desmontado); al terminar se recorre al revés.
 */
export class RepairBay {
  readonly group = new THREE.Group();
  private readonly trash: { dispose(): void }[] = [];
  private readonly stands: THREE.Group[] = [];
  private readonly off: { wheel: THREE.Group; home: THREE.Vector3; to: THREE.Vector3; hub: THREE.Group }[] = [];
  private readonly torch: THREE.PointLight;
  private readonly spark: THREE.Points | null = null;
  private readonly baseY: number;
  private time = 0;

  constructor(private readonly car: CarMesh, parts: readonly Part[], wear: Wear, track: number) {
    const keep = <T extends { dispose(): void }>(x: T) => (this.trash.push(x), x);
    this.baseY = car.group.position.y;
    const yellow = keep(new THREE.MeshStandardMaterial({ color: '#d99a12', roughness: 0.45, metalness: 0.3 }));
    const steel = keep(new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.3, metalness: 0.9 }));
    const leg = keep(new THREE.CylinderGeometry(0.012, 0.016, 0.3, 8));
    const post = keep(new THREE.CylinderGeometry(0.019, 0.019, 0.26, 10));
    const head = keep(new THREE.BoxGeometry(0.09, 0.025, 0.05));
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const s = new THREE.Group();
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const l = new THREE.Mesh(leg, yellow);
        l.position.set(dx * 0.06, 0.14, dz * 0.06);
        l.rotation.set(-dz * 0.28, 0, dx * 0.28);
        s.add(l);
      }
      const p = new THREE.Mesh(post, steel);
      p.position.y = 0.33;
      const h = new THREE.Mesh(head, steel);
      h.position.y = 0.465;
      s.add(p, h);
      s.traverse((o) => { o.castShadow = true; });
      s.position.set(x * (track / 2 - 0.2), 0, z * 0.72);
      this.stands.push(s);
      this.group.add(s);
    }
    for (const [i, needs] of WHEELS) {
      if (!parts.some((p) => needs.includes(p))) continue;
      const wheel = car.wheels[i];
      // Al soltar la rueda quedan a la vista el disco y la pinza.
      const hub = new THREE.Group();
      hub.add(wheel.children[0].children[2].clone(), wheel.children[1].clone());
      hub.position.copy(wheel.position);
      hub.visible = false;
      car.group.add(hub);
      const z = wheel.position.z;
      this.off.push({ wheel, hub, home: wheel.position.clone(), to: new THREE.Vector3(wheel.position.x + 1.25, 0.11, z + (i ? 0.35 : -1)) });
    }
    this.torch = new THREE.PointLight('#a9d4ff', 0, 4, 1.6);
    // Con la carrocería tocada, saltan chispas donde trabaja quien la endereza.
    const metal = parts.includes('carroceria') || parts.some((p) => wearStage(wear[p]) > 2);
    if (metal) {
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
      this.spark = new THREE.Points(g, keep(new THREE.PointsMaterial({ color: '#ffb45a', size: 0.016, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
      this.spark.frustumCulled = false;
      this.group.add(this.spark);
    }
    this.torch.position.set(0.55, 0.62, 2.15);
    this.group.add(this.torch);
  }

  /** `up`: avance del montaje (0 … 1). `work`: si se está trabajando de verdad, con chispas. */
  update(dt: number, up: number, work: boolean) {
    this.time += dt;
    const lift = span(up, 0, 0.45) * LIFT;
    this.car.group.position.y = this.baseY + lift;
    // En alto, la sombra de contacto sobra: la de la luz ya cae donde toca.
    const ground = this.car.group.getObjectByName('suelo');
    if (ground) ground.visible = lift < 0.01;
    for (const s of this.stands) {
      s.visible = up > 0.3;
      s.scale.setScalar(Math.max(0.01, span(up, 0.3, 0.45)));
    }
    this.off.forEach(({ wheel, hub, home, to }, n) => {
      const t = span(up, 0.5 + n * 0.08, 0.92 + n * 0.08);
      hub.visible = t > 0.02;
      // El disco y la pinza se quedan en el coche.
      wheel.children[1].visible = wheel.children[0].children[2].visible = !hub.visible;
      // Sale recta, baja y se tumba en el suelo con la llanta hacia arriba.
      const out = Math.min(1, t * 2.5);
      const down = span(t, 0.35, 1);
      wheel.position.set(home.x + (to.x - home.x) * (0.28 * out + 0.72 * down), home.y * (1 - down) + (to.y - this.baseY - lift) * down, home.z + (to.z - home.z) * down);
      wheel.rotation.z = (Math.PI / 2) * down;
    });
    // Ráfagas de un par de segundos con pausas: nadie suelda sin parar.
    const on = work && !!this.spark && Math.sin(this.time * 0.9) > 0.25;
    this.torch.intensity = on ? 1.5 + 2.5 * Math.random() : 0;
    if (this.spark) {
      this.spark.visible = on;
      const p = this.spark.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const age = (this.time * 1.9 + i * 0.137) % 1;
        const a = i * 2.4;
        p.setXYZ(i, 0.55 + Math.cos(a) * age * 0.42, 0.62 + age * (0.5 + 0.3 * Math.sin(i * 7.1)) - age * age * 1.25, 2.12 + Math.abs(Math.sin(a)) * age * 0.5);
      }
      p.needsUpdate = true;
    }
  }

  dispose() {
    this.car.group.position.y = this.baseY;
    for (const { wheel, hub, home } of this.off) {
      wheel.position.copy(home);
      wheel.rotation.z = 0;
      wheel.children[1].visible = wheel.children[0].children[2].visible = true;
      this.car.group.remove(hub);
    }
    this.trash.forEach((t) => t.dispose());
  }
}

/** Manchas bajo el coche: refrigerante verde en el morro, aceite oscuro bajo el motor y la caja. */
export function puddles(wear: Wear): THREE.Group & { dispose(): void } {
  const group = new THREE.Group();
  const trash: { dispose(): void }[] = [];
  const spill = (color: string, z: number, size: number, seed: number) => {
    const s = new THREE.Shape();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = size * (0.75 + 0.16 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 5 + seed * 2.3));
      s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 1.25, Math.sin(a) * r);
    }
    const g = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.82, polygonOffset: true, polygonOffsetFactor: -2 });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(0.12 * Math.sin(seed), 0.006, z);
    mesh.receiveShadow = true;
    trash.push(g, m);
    group.add(mesh);
  };
  if (wearStage(wear.radiador) > 1) spill('#1f6b4a', 1.95, 0.2 + 0.3 * wear.radiador, 1);
  if (wearStage(wear.motor) > 1) spill('#0b0a09', 1.1, 0.2 + 0.3 * wear.motor, 2.4);
  if (wearStage(wear.transmision) > 1) spill('#14100c', -0.7, 0.18 + 0.28 * wear.transmision, 4.1);
  return Object.assign(group, { dispose: () => trash.forEach((t) => t.dispose()) });
}
