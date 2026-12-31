import * as THREE from 'three';
import type { CarSpec } from '../../data/cars';
import type { Hour } from '../world/hours';
import { applyLook } from '../world/look';
import { atmosphere, environmentMap } from '../world/sky';
import { createCarMesh, type CarLook, type CarMesh } from './carModel';
import { WHEEL_OUT, WHEEL_RADIUS } from './vehicleSim';

/** Coche en reposo, con las ruedas en su sitio y el suelo en y = 0. */
export function parkedCar(spec: CarSpec, look: CarLook, detail = 1): CarMesh {
  const car = createCarMesh(spec, look, false, detail);
  car.group.position.y = spec.cogHeight;
  car.wheels.forEach((w, i) => {
    w.position.set((i % 2 ? -1 : 1) * (spec.track / 2) * WHEEL_OUT, WHEEL_RADIUS - spec.cogHeight, (i < 2 ? 1 - spec.weightFront : -spec.weightFront) * spec.wheelbase);
  });
  return car;
}

export interface Showroom {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Se llama en cada fotograma con el tiempo transcurrido. */
  onFrame: (dt: number) => void;
  /** Se llama al cambiar el tamaño, con la proporción de la imagen. */
  onResize: (aspect: number) => void;
  /** Lleva la luz y su sombra a donde está el coche. */
  aim(at: THREE.Vector3): void;
  dispose(): void;
}

/** Plató con la luz y el cielo de las carreras. Null si el navegador no puede dibujar en 3D. */
export function createShowroom(canvas: HTMLCanvasElement, radius: number, { shadowMap = 1024, hour = 'dia', sun }: { shadowMap?: number; hour?: Hour; sun?: THREE.Vector3 } = {}): Showroom | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  applyLook();
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 80);
  const atm = atmosphere('seco', hour);
  renderer.toneMappingExposure = atm.exposure * 1.05;
  const key = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity * 0.85);
  const from = sun ? sun.clone().setLength(radius * 3) : new THREE.Vector3(4, 6, 5).multiplyScalar(radius / 3);
  key.position.copy(from);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowMap, shadowMap);
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, far: radius * 8 });
  scene.add(key, key.target);
  // Refleja el mismo cielo fotografiado que se ve en carrera.
  let env: THREE.Texture | null = null;
  let gone = false;
  new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}materiales/${atm.sky.image}.webp`, (image) => {
    image.colorSpace = THREE.SRGBColorSpace;
    image.wrapS = THREE.RepeatWrapping;
    if (!gone) {
      env = environmentMap(renderer, atm, 'seco', image);
      scene.environment = env;
      scene.environmentIntensity = atm.skyIntensity * 1.15;
    }
    image.dispose();
  });

  const room: Showroom = { scene, camera, onFrame: () => {}, onResize: () => {}, aim: (at) => {
    key.target.position.copy(at);
    key.position.copy(at).add(from);
  }, dispose: () => {
    cancelAnimationFrame(raf);
    gone = true;
    env?.dispose();
    renderer.dispose();
  } };
  let raf = 0;
  let last = performance.now();
  let size = '';
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (size !== `${w}x${h}`) {
      size = `${w}x${h}`;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      room.onResize(camera.aspect);
      camera.updateProjectionMatrix();
    }
    room.onFrame(dt);
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(loop);
  return room;
}
