/**
 * Visor de inspección: enseña un coche o el público de cerca, con la luz del juego, para revisar cada recurso
 * antes de integrarlo. Uso: `npm run dev` y abrir /tools/visor/ (no se publica con el juego).
 * Desde un guion: `await ver({ coche: 'peugiot-208-r4', giro: 40, alto: 1.2, lejos: 5, hora: 'dia' })`.
 */
import '@fontsource/barlow-condensed/latin-800-italic.css';
import * as THREE from 'three';
import { getCar, CARS } from '../../src/data/cars';
import { Game } from '../../src/game/engine/game';
import { QUALITY, type QualityName } from '../../src/game/engine/quality';
import type { Prop } from '../../src/game/stages/scenery';
import { showWear, type CarLook } from '../../src/game/vehicles/carModel';
import { noWear, type Wear } from '../../src/game/vehicles/damage';
import { parkedCar } from '../../src/game/vehicles/showroom';
import { windTime } from '../../src/game/world/billboard';
import { buildCrowd, crowdFocus, loadPeople, PEOPLE, performers, type Performer } from '../../src/game/world/crowd';
import type { Hour } from '../../src/game/world/hours';
import { applyLook } from '../../src/game/world/look';
import { atmosphere, environmentMap } from '../../src/game/world/sky';
import { DEFAULT_LOOKS, useSettings, type Settings } from '../../src/stores/settings';

interface View {
  coche?: string;
  look?: Partial<CarLook>;
  /** Personas por nombre; 'todas' las pone en fila. */
  gente?: string[] | 'todas';
  /** Lo que hace cada persona (gestos, objeto, ropa), y si pasa el coche. */
  hacen?: Partial<Performer>[];
  coche_a?: [number, number, number];
  /** Grados alrededor del objeto (0 = de frente), altura de la cámara, distancia, altura a la que mira y campo de visión. */
  giro?: number;
  alto?: number;
  lejos?: number;
  mira?: [number, number, number];
  fov?: number;
  hora?: Hour;
  calidad?: QualityName;
  tiempo?: number;
  /** Volante, giro y cabeceo del piloto, cabeceo del copiloto. */
  pose?: [number, number, number, number];
  /** Segundo de la subida de la tripulación al coche. */
  subida?: number;
  /** Cámara en un punto exacto (x a la izquierda del coche, y, z adelante); manda sobre giro, alto y lejos. */
  desde?: [number, number, number];
  /** Suciedad 0–1. */
  polvo?: number;
  /** Daño de cada pieza, 0–1. */
  averias?: Partial<Wear>;
  /** Sin fondo ni asfalto, solo el coche y su sombra: para las miniaturas (scripts/miniaturas.mjs). */
  recorte?: boolean;
  /** Solo el habitáculo, sin carrocería. */
  abierto?: boolean;
}

const canvas = document.querySelector('canvas')!;
const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
applyLook();
gl.toneMapping = THREE.AgXToneMapping;
gl.shadowMap.enabled = true;
gl.setSize(innerWidth, innerHeight, false);
const loader = new THREE.TextureLoader();

async function ver(v: View) {
  await document.fonts.load('italic 800 80px "Barlow Condensed"');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(v.fov ?? 30, innerWidth / innerHeight, 0.05, 200);
  const quality = QUALITY[v.calidad ?? 'alto'];
  const atm = atmosphere('seco', v.hora ?? 'dia');
  const sky = await loader.loadAsync(`/materiales/${atm.sky.image}.webp`);
  sky.colorSpace = THREE.SRGBColorSpace;
  gl.toneMappingExposure = atm.exposure;
  scene.environment = environmentMap(gl, atm, 'seco', sky);
  scene.environmentIntensity = atm.skyIntensity;
  scene.background = v.recorte ? null : scene.environment;
  scene.backgroundBlurriness = 0.25;
  scene.add(new THREE.HemisphereLight(atm.ambientColor, '#6d5a42', atm.ambient * 0.7));
  const sun = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity);
  sun.position.set(6, 9, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(4096);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, far: 40 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const [map, normalMap] = await Promise.all(['asfalto', 'asfalto_n'].map((n) => loader.loadAsync(`/materiales/${n}.webp`)));
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(16);
    t.anisotropy = 16;
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), v.recorte ? new THREE.ShadowMaterial({ opacity: 0.55 }) : new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.95 }));
  floor.receiveShadow = true;
  scene.add(floor);

  if (v.coche) {
    const spec = getCar(v.coche);
    const car = parkedCar(spec, { ...DEFAULT_LOOKS[spec.id], driver: 'Yeray Santana', codriver: 'Nira Medina', ...v.look } as CarLook);
    scene.add(car.group);
    for (let i = 0; i < 80 && !car.crew; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    if (v.polvo) car.setDirt(v.polvo);
    if (v.averias) showWear(car, { ...noWear(), ...v.averias });
    if (v.pose) car.crew?.pose(...v.pose);
    if (v.subida !== undefined) car.board(v.subida);
    if (v.abierto && car.crew) {
      const mesh = car.crew.mesh;
      const holder = new THREE.Group();
      holder.position.copy(mesh.parent!.getWorldPosition(new THREE.Vector3()));
      holder.add(mesh);
      scene.remove(car.group);
      scene.add(holder);
      mesh.castShadow = mesh.receiveShadow = true;
    }
  }
  let crowd: ReturnType<typeof buildCrowd> | null = null;
  if (v.gente) {
    windTime.value = v.tiempo ?? 1;
    crowdFocus.value.set(...(v.coche_a ?? [0, -1e4, 0]));
    const cast = await loadPeople(quality);
    const names = v.gente === 'todas' ? [...PEOPLE] : v.gente;
    const props = names.map((n, i) => ({ kind: 'persona', x: (i - (names.length - 1) / 2) * 0.85, y: 0, z: 0, rot: 0, scale: 1, variant: 1 }) as unknown as Prop);
    const all = performers(props, cast.people.length).map((p, i) => ({ ...p, who: PEOPLE.indexOf(names[i] as never), idle: 3, cheer: 0, item: null, gear: null, cloth: [0, 0, 0, 0], mood: [1, 0, 0.5], ...v.hacen?.[i % v.hacen.length] }) as Performer);
    crowd = buildCrowd(all, cast, quality);
    scene.add(crowd.group);
  }
  const a = THREE.MathUtils.degToRad(v.giro ?? 35);
  const [mx, my, mz] = v.mira ?? [0, 0.7, 0];
  const d = v.lejos ?? 7;
  camera.position.set(mx + Math.sin(a) * d, v.alto ?? 1.3, mz + Math.cos(a) * d);
  if (v.desde) camera.position.set(...v.desde);
  camera.lookAt(mx, my, mz);
  crowd?.update(camera);
  gl.render(scene, camera);
  gl.render(scene, camera);
}

Object.assign(window, { ver, coches: CARS.map((c) => c.id), listo: true });
if (location.hash) void ver(JSON.parse(decodeURIComponent(location.hash.slice(1))) as View);

/** Escena de un tramo desde donde se quiera, con el motor del juego: para fondos y para revisar paisajes. */
interface Scene {
  tramo: string;
  /** Metro del tramo donde se para el coche. */
  metro: number;
  ajustes?: Partial<Settings>;
  /** Cámara: metros hacia delante y a la izquierda del coche, altura, y a dónde mira (rumbo y cabeceo en grados). */
  ante?: number;
  lado?: number;
  altura?: number;
  rumbo?: number;
  cabeceo?: number;
  campo?: number;
  coche?: boolean;
  espera?: number;
}
let live: Game | null = null;

async function escena(v: Scene) {
  live?.dispose();
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
  document.body.replaceChildren(c);
  useSettings.setState({ quality: 'alto', muted: true, voice: false, crowd: false, ...v.ajustes });
  const game = (live = new Game(c, { stageId: v.tramo, demo: true, skip: v.metro }));
  await game.start();
  // Se usan las tripas del motor a propósito: esto es una herramienta, no el juego.
  const g = game as unknown as { raf: number; paused: boolean; arrival: unknown; replay: unknown; direct: (dt: number, p: THREE.Vector3, q: THREE.Quaternion) => void; car: { group: THREE.Group }; chase: { camera: THREE.PerspectiveCamera }; stage: { atmosphere: { sunDir: THREE.Vector3 } }; data: { terrain: { height(x: number, z: number): number } } };
  let info: object = {};
  if (v.altura !== undefined) {
    g.direct = (_dt, p, q) => {
      const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
      const l = new THREE.Vector3(f.z, 0, -f.x);
      const cam = g.chase.camera;
      cam.position.copy(p).addScaledVector(f, v.ante ?? 0).addScaledVector(l, v.lado ?? 0);
      cam.position.y = p.y - 0.45 + v.altura!;
      const h = Math.atan2(f.x, f.z) + THREE.MathUtils.degToRad(v.rumbo ?? 0);
      const t = THREE.MathUtils.degToRad(v.cabeceo ?? 0);
      cam.lookAt(cam.position.x + Math.sin(h) * Math.cos(t), cam.position.y + Math.sin(t), cam.position.z + Math.cos(h) * Math.cos(t));
      cam.fov = v.campo ?? 40;
      cam.updateProjectionMatrix();
      g.car.group.visible = v.coche ?? false;
      // Dirección del sol vista desde la cámara, para iluminar igual lo que se ponga encima.
      info = { sol: g.stage.atmosphere.sunDir.clone().applyQuaternion(cam.quaternion.clone().invert()).toArray().map((n) => +n.toFixed(3)) };
    };
    g.paused = true;
  }
  await new Promise((r) => setTimeout(r, v.espera ?? 1500));
  if (v.altura !== undefined) cancelAnimationFrame(g.raf); // imagen fija: deja la máquina libre para la captura
  return info;
}
/** Lo que cuesta dibujar la escena abierta: llamadas, triángulos y milisegundos por imagen. */
const coste = (veces = 5) => {
  const g = live as unknown as { renderer: { gl: THREE.WebGLRenderer; render: (...a: unknown[]) => void }; scene: THREE.Scene; chase: { camera: THREE.Camera }; stage: { backdrop: unknown }; effectScene: THREE.Scene };
  const { gl } = g.renderer;
  const ctx = gl.getContext();
  const times: number[] = [];
  gl.info.autoReset = false;
  for (let i = 0; i <= veces; i++) {
    gl.info.reset();
    const t = performance.now();
    g.renderer.render(g.scene, g.chase.camera, g.stage.backdrop, g.effectScene, 0);
    ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, new Uint8Array(4));
    if (i) times.push(performance.now() - t);
  }
  const { render, memory } = gl.info;
  return { dibujos: render.calls, triangulos: render.triangles, texturas: memory.textures, ms: Math.round(times.sort((a, b) => a - b)[veces >> 1]) };
};
Object.assign(window, { escena, coste, juego: () => live });
