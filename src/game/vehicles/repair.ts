import * as THREE from 'three';
import type { Part, Wear } from './damage';
import { wearStage } from './damage';
import type { CarMesh } from './carModel';

/** Con qué piezas hace falta soltar cada rueda: la delantera y la trasera del lado de los mecánicos. */
const WHEELS: [number, Part[]][] = [[0, ['suspension_del', 'frenos_del', 'direccion', 'neumaticos']], [2, ['suspension_tra', 'frenos_tra']]];
/** Con qué piezas se abre el capó. */
const BONNET: Part[] = ['motor', 'radiador'];
const LIFT = 0.3;

/**
 * El coche en el taller: sobre borriquetas, con el capó abierto si hace falta y las ruedas que tocan en el suelo.
 * Al soltarlo (`dispose`) el coche queda como estaba.
 */
export class RepairBay {
  readonly group = new THREE.Group();
  private readonly trash: { dispose(): void }[] = [];
  private readonly off: { wheel: THREE.Group; home: THREE.Vector3; hub: THREE.Group }[] = [];
  private readonly torch: THREE.PointLight;
  private readonly spark: THREE.Points | null = null;
  private readonly baseY: number;
  private readonly bonnet: boolean;
  private readonly seat = new THREE.Vector3();
  private readonly ground: THREE.Object3D | undefined;
  private time = 0;

  constructor(private readonly car: CarMesh, parts: readonly Part[], wear: Wear, track: number, wheelbase: number) {
    const keep = <T extends { dispose(): void }>(x: T) => (this.trash.push(x), x);
    this.baseY = car.group.position.y;
    this.bonnet = parts.some((p) => BONNET.includes(p));
    const yellow = keep(new THREE.MeshStandardMaterial({ color: '#d99a12', roughness: 0.45, metalness: 0.3 }));
    const steel = keep(new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.3, metalness: 0.9 }));
    const red = keep(new THREE.MeshStandardMaterial({ color: '#b51a13', roughness: 0.35, metalness: 0.35 }));
    const dark = keep(new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.7 }));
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
      this.group.add(s);
    }
    for (const [i, needs] of WHEELS) {
      if (!parts.some((p) => needs.includes(p))) continue;
      const wheel = car.wheels[i];
      // Al soltar la rueda quedan a la vista el disco y la pinza.
      const hub = new THREE.Group();
      hub.add(wheel.children[0].children[2].clone(), wheel.children[1].clone());
      hub.position.copy(wheel.position);
      car.group.add(hub);
      wheel.children[1].visible = wheel.children[0].children[2].visible = false;
      this.off.push({ wheel, hub, home: wheel.position.clone() });
      // Tumbada en el suelo, con la llanta hacia arriba.
      wheel.position.add(new THREE.Vector3(1.25, 0, i ? 0.35 : -1)).y = 0.11 - this.baseY - LIFT;
      wheel.rotation.z = Math.PI / 2;
    }
    this.torch = new THREE.PointLight('#a9d4ff', 0, 4, 1.6);
    // Con la carrocería tocada, saltan chispas donde trabaja quien la endereza.
    const metal = parts.includes('carroceria') && wearStage(wear.carroceria) > 1;
    if (metal) {
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
      this.spark = new THREE.Points(g, keep(new THREE.PointsMaterial({ color: '#ffb45a', size: 0.016, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
      this.spark.frustumCulled = false;
      this.group.add(this.spark);
    }
    // Donde toca el disco de la amoladora: el puesto de chapa de workshopCrew.ts.
    this.seat.set(car.body.l.half(0) + 0.03, 1.07, 0.03);
    this.torch.position.copy(this.seat).x += 0.12;
    this.group.add(this.torch);
    const jack = this.trolley(keep, red, steel, dark);
    jack.position.z = -wheelbase / 2 - 0.05;
    this.group.add(jack);
    car.group.position.y = this.baseY + LIFT;
    // En alto, la sombra de contacto sobra: la de la luz ya cae donde toca.
    this.ground = car.group.getObjectByName('suelo');
    if (this.ground) this.ground.visible = false;
    if (this.bonnet) car.openBonnet(1);
  }

  /** Gato de carretilla: largueros, brazo con su plato, ruedas y palanca. Entra por detrás. */
  private trolley(keep: <T extends { dispose(): void }>(x: T) => T, red: THREE.Material, steel: THREE.Material, dark: THREE.Material) {
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, tilt = 0) => {
      const o = new THREE.Mesh(keep(geo), m);
      o.position.set(x, y, z);
      o.rotation.x = tilt;
      o.castShadow = true;
      g.add(o);
    };
    for (const x of [-0.13, 0.13]) {
      add(new THREE.BoxGeometry(0.02, 0.1, 0.72), red, x, 0.1, -0.3);
      for (const [z, r] of [[0.04, 0.045], [-0.62, 0.06]]) add(new THREE.CylinderGeometry(r, r, 0.035, 18).rotateZ(Math.PI / 2), steel, x * 1.2, r, z);
    }
    for (const z of [-0.02, -0.64]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 10).rotateZ(Math.PI / 2), steel, 0, 0.1, z);
    add(new THREE.BoxGeometry(0.1, 0.055, 0.5), red, 0, 0.26, -0.22, 0.56);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 20), steel, 0, 0.405, 0);
    add(new THREE.CylinderGeometry(0.036, 0.036, 0.3, 16).rotateX(Math.PI / 2), steel, 0, 0.14, -0.45);
    add(new THREE.CylinderGeometry(0.015, 0.015, 1.05, 12), steel, 0, 0.56, -0.95, -0.62);
    add(new THREE.CylinderGeometry(0.021, 0.021, 0.17, 12), dark, 0, 0.95, -1.23, -0.62);
    return g;
  }

  /** `work`: si se trabaja en la chapa ahora mismo, con chispas. */
  update(dt: number, work: boolean) {
    this.time += dt;
    // Ráfagas de un par de segundos con pausas: nadie suelda sin parar.
    const on = work && !!this.spark && Math.sin(this.time * 0.9) > 0.25;
    this.torch.intensity = on ? 1.5 + 2.5 * Math.random() : 0;
    if (this.spark) {
      this.spark.visible = on;
      const p = this.spark.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const age = (this.time * 1.9 + i * 0.137) % 1;
        const a = i * 2.4;
        const out = age * (0.35 + 0.3 * Math.abs(Math.sin(i * 7.1)));
        p.setXYZ(i, this.seat.x + out * Math.abs(Math.cos(a)) * 0.7, this.seat.y + Math.sin(a) * out * 0.8 - age * age * 1.05, this.seat.z - out * (0.7 + 0.6 * Math.cos(a * 1.7)));
      }
      p.needsUpdate = true;
    }
  }

  dispose() {
    this.car.group.position.y = this.baseY;
    if (this.ground) this.ground.visible = true;
    if (this.bonnet) this.car.openBonnet(0);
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
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.45, polygonOffset: true, polygonOffsetFactor: -2 });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(0.12 * Math.sin(seed), 0.006, z);
    mesh.receiveShadow = true;
    trash.push(g, m);
    group.add(mesh);
  };
  if (wearStage(wear.radiador) > 1) spill('#0a1f14', 1.95, 0.16 + 0.24 * wear.radiador, 1);
  if (wearStage(wear.motor) > 1) spill('#0b0a09', 1.1, 0.2 + 0.3 * wear.motor, 2.4);
  if (wearStage(wear.transmision) > 1) spill('#14100c', -0.7, 0.18 + 0.28 * wear.transmision, 4.1);
  return Object.assign(group, { dispose: () => trash.forEach((t) => t.dispose()) });
}
