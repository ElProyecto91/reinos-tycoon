import * as THREE from 'three';
import type { CarSpec } from '../../data/cars';
import type { Quality } from '../engine/quality';
import { windTime } from '../world/billboard';
import { applyLook } from '../world/look';
import { showWear, type CarLook, type CarMesh } from './carModel';
import { PARTS, type Part, type Wear } from './damage';
import { loadHall, ROOM, type Hall } from './hall';
import { Orbit, type Shot } from './orbit';
import { PartsMap } from './partsMap';
import { puddles, RepairBay } from './repair';
import { parkedCar } from './showroom';
import { POSTS, WorkshopCrew } from './workshopCrew';

export type View = 'giro' | 'frente' | 'trasera' | 'lateral' | 'interior';

/** Punto de la pantalla donde se señala una pieza. `seen`: 0 tapada … 1 a la vista. */
export interface Mark { x: number; y: number; seen: number }

const SHOTS: Record<Exclude<View, 'interior'>, Shot> = {
  giro: { at: [0, 0.62, 0], turn: 0.72, tilt: 0.14, far: 5.9 },
  frente: { at: [0, 0.6, 0.2], turn: 0.14, tilt: 0.1, far: 5.6 },
  trasera: { at: [0, 0.62, -0.2], turn: Math.PI - 0.24, tilt: 0.13, far: 5.1 },
  lateral: { at: [0, 0.6, 0], turn: Math.PI / 2, tilt: 0.06, far: 5 },
};
/** En obra, desde donde se ve trabajar en cada puesto. */
const WORKING: Record<string, Shot> = {
  motor: { at: [0.1, 0.85, 1.5], turn: 0.98, tilt: 0.17, far: 4.3 }, delante: { at: [0.5, 0.62, 0.9], turn: 0.86, tilt: 0.14, far: 4.1 },
  detras: { at: [0.5, 0.62, -0.7], turn: 2.3, tilt: 0.14, far: 4.1 }, bajos: { at: [-0.4, 0.5, 0], turn: -0.95, tilt: 0.07, far: 4.3 }, chapa: { at: [0.5, 0.75, 0.2], turn: 0.7, tilt: 0.12, far: 4.3 },
};
/** Segundos sin tocar hasta que la cámara vuelve a pasear. */
const REST = 7;

export interface WorkshopOptions {
  quality: Quality;
  /** Sin paseos ni recorridos de cámara. */
  still: boolean;
  onMarks: (marks: Record<Part, Mark>, width: number, height: number) => void;
  onReady: () => void;
}

/** Nave de asistencia con el coche en medio: cámara, piezas señaladas, mecánicos y montaje. No sabe nada de la interfaz. */
export class Workshop {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 2, 0.1, 160);
  private readonly orbit = new Orbit(SHOTS.giro, ROOM, { min: [-0.9, 0, -2], max: [0.9, 1.45, 2] });
  private readonly key = new THREE.DirectionalLight('#fff3e2', 2.1);
  private readonly shade = new THREE.ShadowMaterial({ opacity: 0.62, color: '#020203' });
  private readonly slab: THREE.Mesh;
  private readonly crew: WorkshopCrew;
  private readonly marks = Object.fromEntries(PARTS.map((p) => [p, { x: 0, y: 0, seen: 0 }])) as Record<Part, Mark>;
  private hall: Hall | null = null;
  private car: CarMesh | null = null;
  private spec: CarSpec | null = null;
  private wear: Wear | null = null;
  private map: PartsMap | null = null;
  private bay: RepairBay | null = null;
  private spills: ReturnType<typeof puddles> | null = null;
  private working: Part[] = [];
  /** Lo que se ha llevado al taller en esta reparación; vacío si el coche no está en obra. */
  private job: Part[] = [];
  private get busy() { return this.job.length > 0; }
  private view: View = 'giro';
  private glance = { turn: 0, tilt: 0 };
  private calm = REST;
  private raf = 0;
  private last = performance.now();
  private size = '';
  private seen = true;
  private gone = false;
  private sinceShadow = 9;
  private odd = false;
  /** Medio campo de visión en horizontal (grados). */
  private half = 25.5;
  private readonly watch: IntersectionObserver;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: WorkshopOptions) {
    const { quality } = options;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    applyLook();
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color('#07080a');
    // Las lámparas de encima del coche: la única luz con sombra; el resto ya está en las láminas y en el reflejo.
    this.key.position.set(1.1, 4.6, 1.7);
    this.key.castShadow = quality.shadows;
    this.key.shadow.mapSize.setScalar(Math.min(2048, quality.shadowSize));
    this.key.shadow.radius = 7;
    this.key.shadow.normalBias = 0.02;
    Object.assign(this.key.shadow.camera, { left: -3.6, right: 3.6, top: 3.9, bottom: -3.9, near: 1, far: 9 });
    this.slab = new THREE.Mesh(new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2), this.shade);
    this.slab.position.y = 0.004;
    this.slab.receiveShadow = true;
    this.slab.renderOrder = 1;
    this.slab.visible = quality.shadows;
    this.crew = new WorkshopCrew(quality.name === 'bajo' ? 2 : 3, quality.name === 'bajo' ? 'justa' : quality.name === 'medio' ? 'normal' : 'fina');
    this.scene.add(this.key, this.key.target, this.slab, this.crew.group);
    void loadHall(this.renderer, quality).then((hall) => {
      if (this.gone) { hall.dispose(); return; }
      this.hall = hall;
      this.scene.environment = hall.environment;
      this.scene.environmentIntensity = 1.15;
      this.scene.add(hall.group);
      if (this.car) options.onReady();
    }).catch((e: unknown) => {
      // Sin la nave, el coche se ve igual.
      console.warn('Nave no disponible', e);
      if (!this.gone) { this.scene.add(new THREE.HemisphereLight('#ffffff', '#555555', 2.5)); if (this.car) options.onReady(); }
      this.failed = true;
    });
    this.watch = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; });
    this.watch.observe(canvas);
    this.raf = requestAnimationFrame(this.loop);
  }

  private failed = false;

  /** Cambia el coche que está en el box. */
  setCar(spec: CarSpec, look: CarLook, wear: Wear) {
    this.dropCar();
    const car = parkedCar(spec, look);
    showWear(car, wear);
    car.setDirt(0.06 + 0.5 * wear.carroceria, new THREE.Color('#7a5a42'));
    this.car = car;
    this.spec = spec;
    this.wear = wear;
    this.map = new PartsMap(car, spec.wheelbase, spec.track);
    this.spills = puddles(wear);
    this.scene.add(car.group, this.spills);
    const { l, shell } = car.body;
    const z = shell.position.z;
    const half = Math.max(l.half(0), l.half(spec.wheelbase / 2)) + 0.06;
    this.orbit.setCar({ min: [-half, 0, l.z0 + z - 0.05], max: [half, l.top(-0.2) + 0.05, l.z1 + z + 0.05] });
    this.mount();
    this.light();
    if (this.hall || this.failed) this.options.onReady();
  }

  /** Piezas en obra (null si el coche no está en reparación) y, de ellas, las que aún no han terminado. */
  setWork(parts: readonly Part[] | null, pending: readonly Part[] = parts ?? []) {
    const was = this.busy;
    this.working = [...pending];
    if ((parts ?? []).join() !== this.job.join()) { this.job = [...(parts ?? [])]; this.mount(); }
    this.staff();
    this.light();
    if (was !== this.busy) this.look('giro', true);
  }

  private staff() {
    if (!this.car || !this.spec || !this.wear) return;
    const { l, shell } = this.car.body;
    this.crew.work(this.busy ? this.working : [], this.wear, { wheelbase: this.spec.wheelbase, track: this.spec.track, nose: l.z1 + shell.position.z, half: (z) => l.half(z - shell.position.z) });
  }

  private mount() {
    if (this.bay) {
      this.scene.remove(this.bay.group);
      this.bay.dispose();
      this.bay = null;
    }
    if (!this.car || !this.spec || !this.wear || !this.busy) return;
    this.bay = new RepairBay(this.car, this.job, this.wear, this.spec.track, this.spec.wheelbase);
    this.scene.add(this.bay.group);
  }

  private dropCar() {
    if (!this.car) return;
    if (this.bay) { this.scene.remove(this.bay.group); this.bay.dispose(); this.bay = null; }
    this.map?.dispose();
    this.scene.remove(this.car.group);
    if (this.spills) { this.scene.remove(this.spills); this.spills.dispose(); }
    this.car.dispose();
    this.car = null;
  }

  private lit: ReadonlyMap<Part, string> = new Map();
  /** Piezas encendidas por dentro de la chapa, cada una con su color. */
  glow(parts: ReadonlyMap<Part, string>) {
    this.lit = parts;
    this.light();
  }

  private light() { this.map?.light(this.lit); }

  /** Cambia de cámara. En obra, la general es la del puesto donde se trabaja. */
  look(view: View, cut = false) {
    this.calm = view === 'giro' ? REST - 2 : 0;
    const was = this.view;
    this.view = view;
    this.glance = { turn: 0, tilt: 0 };
    if (view === 'interior') return;
    const jump = cut || was === 'interior' || this.options.still;
    const shot = view === 'giro' && this.busy && this.working.length ? WORKING[POSTS[this.working.reduce((a, p) => (this.wear![p] > this.wear![a] ? p : a))]] : SHOTS[view];
    this.orbit.go(shot, jump);
  }

  /** Se acerca a una pieza por el lado desde el que se está mirando. */
  focus(part: Part) {
    if (!this.spec || !this.car) return;
    const inside = this.view === 'interior';
    if (inside) this.view = 'giro';
    this.calm = -30;
    // En obra, por el lado donde está quien la arregla.
    const side = this.busy ? (POSTS[part] === 'bajos' ? -1 : 1) : Math.sin(this.orbit.shot.turn) < 0 ? -1 : 1;
    const lift = this.car.group.position.y - this.spec.cogHeight;
    const [x, y, z] = this.spot(part, side);
    const wheel = { far: 1.75, tilt: 0.16, turn: side * (z > 0 ? 1.12 : 2.0) };
    const how: Partial<Record<Part, { far: number; tilt: number; turn: number }>> = {
      motor: { far: 2.9, tilt: 0.5, turn: side * 0.55 }, radiador: { far: 2.5, tilt: 0.16, turn: side * 0.3 }, direccion: { far: 2.6, tilt: 0.34, turn: side * 0.9 },
      transmision: { far: 4, tilt: 0.3, turn: side * 1.2 }, carroceria: { far: 4.7, tilt: 0.2, turn: side * 0.95 }, neumaticos: { far: 3.6, tilt: 0.12, turn: side * 1.15 },
    };
    this.orbit.go({ at: [x * 0.8, y + lift, z], ...(how[part] ?? wheel) }, this.options.still || inside);
  }

  /** Dedo o ratón, en píxeles. */
  drag(dx: number, dy: number) {
    this.calm = 0;
    if (this.view === 'interior') {
      this.glance.turn = Math.min(1.5, Math.max(-1.5, this.glance.turn + dx * 0.004));
      this.glance.tilt = Math.min(0.5, Math.max(-0.6, this.glance.tilt + dy * 0.003));
    } else this.orbit.drag(-dx * 0.0075, dy * 0.005);
  }

  zoom(k: number): boolean {
    this.calm = 0;
    return this.view !== 'interior' && this.orbit.pinch(k);
  }

  /** Dónde está cada pieza (ejes del mundo, con el coche en el suelo), en el lado que se pida. */
  private spot(part: Part, side: number): [number, number, number] {
    const { l, shell } = this.car!.body;
    const wb = this.spec!.wheelbase / 2;
    const o = shell.position.z;
    const x = (this.spec!.track / 2 + 0.1) * side;
    const nose = l.z1;
    const cowl = this.car!.body.def.screen[0];
    switch (part) {
      case 'motor': { const z = (cowl + nose) / 2; return [0.1 * side, l.top(z), z + o]; }
      case 'radiador': return [0.12 * side, 0.5, nose + o];
      case 'direccion': return [0.42 * side, l.top(cowl + 0.12) - 0.02, cowl + 0.12 + o];
      case 'suspension_del': return [x, 0.76, wb + o];
      case 'frenos_del': return [x, 0.33, wb + o];
      case 'suspension_tra': return [x, 0.76, -wb + o];
      case 'frenos_tra': return [x, 0.33, -wb + o];
      case 'neumaticos': return [x, 0.1, wb + 0.2 + o];
      case 'transmision': return [x * 0.98, 0.26, o];
      case 'carroceria': return [(l.half(0) + 0.02) * side, 0.72, -0.1 + o];
    }
  }

  private place(w: number, h: number) {
    if (!this.car || !this.spec) return;
    const side = this.orbit.eye.x < 0 ? -1 : 1;
    const lift = this.car.group.position.y - this.spec.cogHeight;
    const p = new THREE.Vector3();
    const to = new THREE.Vector3();
    for (const part of PARTS) {
      const [x, y, z] = this.spot(part, side);
      p.set(x, y + lift, z);
      // Hacia fuera desde el eje del coche: si no mira a la cámara, está al otro lado.
      to.copy(this.orbit.eye).sub(p).normalize();
      const out = part === 'motor' || part === 'direccion' ? to.y * 2.2 + 0.25 : part === 'radiador' ? to.z * 1.6 : to.x * side * 2;
      p.project(this.camera);
      const m = this.marks[part];
      m.x = ((p.x + 1) / 2) * w;
      m.y = ((1 - p.y) / 2) * h;
      m.seen = this.view === 'interior' || p.z > 1 ? 0 : Math.min(1, Math.max(0, out));
    }
    this.options.onMarks(this.marks, w, h);
  }

  private readonly loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h || !this.seen || document.hidden) return;
    if (this.size !== `${w}x${h}`) {
      this.size = `${w}x${h}`;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.options.quality.maxPixelRatio));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
    }
    this.step(dt, w, h);
    this.renderer.render(this.scene, this.camera);
  };

  private step(dt: number, w: number, h: number) {
    windTime.value += dt;
    const { car } = this;
    const { still } = this.options;
    this.bay?.update(dt, this.working.includes('carroceria') && !still);
    car?.crew?.empty();
    const inside = this.view === 'interior' && !!car;
    this.map?.update(dt, inside);
    // Nadie toca: la cámara pasea despacio, yendo y viniendo para no dar la espalda al taller.
    this.calm += dt;
    if (!still && !inside && this.view === 'giro' && this.calm > REST) this.orbit.drag(Math.sin((this.calm - REST) * 0.16) * dt * 0.075, 0);
    this.orbit.update(dt);
    const aspect = w / h;
    if (inside) {
      const eye = car.mounts.eye.clone().applyMatrix4(car.group.matrixWorld);
      this.camera.position.copy(eye);
      this.camera.lookAt(eye.x * 0.55 - Math.sin(this.glance.turn) * 2, eye.y - 0.42 + this.glance.tilt * 2, eye.z + Math.cos(this.glance.turn) * 2);
      this.camera.fov = aspect < 1 ? 88 : 68;
      this.camera.near = 0.04;
    } else {
      this.camera.position.copy(this.orbit.eye);
      this.camera.lookAt(this.orbit.target);
      // De lado el coche ocupa todo su largo y la pared no deja alejarse más.
      const half = this.view === 'lateral' ? 33 : 25.5;
      this.half = still ? half : this.half + (half - this.half) * (1 - Math.exp(-dt * 3.4));
      // En vertical hace falta más campo para que quepa el coche entero.
      this.camera.fov = Math.min(66, Math.max(36, 2 * THREE.MathUtils.RAD2DEG * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.half)) / aspect)));
      this.camera.near = 0.1;
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    // La sombra se rehace en cada imagen en calidad alta y, en las demás, unas pocas veces por segundo.
    this.sinceShadow += dt;
    const every = this.options.quality.name === 'alto' ? 0 : 0.08;
    this.renderer.shadowMap.autoUpdate = false;
    if (this.sinceShadow >= every) { this.renderer.shadowMap.needsUpdate = true; this.sinceShadow = 0; }
    // En calidad media el suelo refleja una imagen sí y otra no: está difuminado y no se nota.
    this.odd = !this.odd;
    if (this.hall && !inside && (this.odd || this.options.quality.name === 'alto')) {
      const ground = car?.group.getObjectByName('suelo');
      this.hall.reflect(this.renderer, this.scene, this.camera, [this.slab, ...(this.spills ? [this.spills] : []), ...(ground ? [ground] : [])]);
    }
    this.place(w, h);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    this.dropCar();
    this.crew.dispose();
    this.hall?.dispose();
    this.slab.geometry.dispose();
    this.shade.dispose();
    this.key.shadow.dispose();
    this.renderer.dispose();
  }
}
