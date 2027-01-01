import * as THREE from 'three';

type Follow = 'cerca' | 'media' | 'lejos';
type Mounted = 'capo' | 'interior' | 'parachoques' | 'lateral';
export type CameraMode = Follow | Mounted;
export const CAMERA_MODES: CameraMode[] = ['cerca', 'media', 'lejos', 'capo', 'interior', 'parachoques', 'lateral'];
export const CAMERA_NAMES: Record<CameraMode, string> = {
  cerca: 'Cercana', media: 'Media', lejos: 'Lejana', capo: 'Capó', interior: 'Interior', parachoques: 'Parachoques', lateral: 'Rueda',
};

const PRESET: Record<Follow, { back: number; up: number; look: number; fov: number }> = {
  cerca: { back: 4.9, up: 1.55, look: 4.5, fov: 60 },
  media: { back: 6.2, up: 2.0, look: 5, fov: 59 },
  lejos: { back: 8.8, up: 3.2, look: 6, fov: 56 },
};

/** Puntos de anclaje de las cámaras del coche, en sus ejes (origen en el centro de gravedad). */
export interface Mounts {
  eye: THREE.Vector3;
  hood: THREE.Vector3;
  bumper: THREE.Vector3;
  side: THREE.Vector3;
}
/** Anclaje, inclinación hacia abajo (rad), giro hacia la curva y campo de visión. */
const MOUNT: Record<Mounted, { at: keyof Mounts; pitch: number; turn: number; fov: number }> = {
  capo: { at: 'hood', pitch: 0.05, turn: 0.1, fov: 70 },
  interior: { at: 'eye', pitch: 0.1, turn: 0.35, fov: 68 },
  parachoques: { at: 'bumper', pitch: -0.01, turn: 0, fov: 74 },
  lateral: { at: 'side', pitch: 0.03, turn: 0, fov: 66 },
};
/** Metros por segundo a los que el efecto de velocidad llega al máximo (unos 160 km/h). */
const FAST = 45;
/** Cuánto manda la velocidad (0-1): se nota ya a 60 km/h y crece sin saltos. */
export const rush = (speed: number) => Math.min(1, Math.max(0, speed) / FAST) ** 1.25;
const isMounted = (m: CameraMode): m is Mounted => m in MOUNT;
/** Distancia mínima visible: dentro del coche hay cosas a un palmo. */
const NEAR = 0.4;
const NEAR_INSIDE = 0.1;
const FLIP = new THREE.Quaternion(0, 1, 0, 0); // la cámara mira hacia −z y el coche avanza hacia +z

export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.4, 16000);
  mode: CameraMode = 'media';
  shake = true;
  /** Otro plano está rodando a un palmo de las cosas. */
  closeup = false;
  mounts: Mounts | null = null;
  /** Giro de las ruedas delanteras: por dentro, la vista se adelanta a la curva. */
  steer = 0;
  private readonly tilt = new THREE.Quaternion();
  private lookIn = 0;
  private heading = new THREE.Vector3(0, 0, 1);
  private readonly pos = new THREE.Vector3();
  private fresh = true;
  private trauma = 0;
  private lastSpeed = 0;
  /** Aceleración suavizada: al acelerar la cámara se queda atrás y al frenar se echa encima. */
  private surge = 0;
  private t = 0;

  reset() {
    this.fresh = true;
    this.trauma = 0;
    this.surge = 0;
  }

  /** Cambia de cámara: entre las de persecución se desliza; al subirse al coche o bajarse, corta. */
  next() {
    const from = this.mode;
    this.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(from) + 1) % CAMERA_MODES.length];
    if (isMounted(from) || isMounted(this.mode)) this.reset();
  }

  /** ¿Se ve desde el puesto de conducción? */
  get inside() {
    return this.mode === 'interior';
  }

  bump(strength: number) {
    this.trauma = Math.min(1, this.trauma + strength);
  }

  update(dt: number, target: THREE.Vector3, quat: THREE.Quaternion, speed: number, velocity: THREE.Vector3, groundY: (x: number, z: number) => number) {
    const near = this.inside || this.mode === 'capo' || this.closeup ? NEAR_INSIDE : NEAR;
    if (this.camera.near !== near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.5);
    const push = dt > 0 && !this.fresh ? Math.max(-14, Math.min(9, (speed - this.lastSpeed) / dt)) : 0;
    this.surge += (push - this.surge) * (1 - Math.exp(-dt * 4));
    this.lastSpeed = speed;
    if (isMounted(this.mode) && this.mounts) return this.ride(dt, MOUNT[this.mode], target, quat, speed);
    const p = PRESET[isMounted(this.mode) ? 'media' : this.mode];
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    // Mira hacia donde va el coche, no solo hacia donde apunta: los derrapes se ven.
    const dir = fwd.clone().setY(0).normalize();
    if (speed > 6) dir.lerp(velocity.clone().setY(0).normalize(), 0.35).normalize();
    if (this.fresh) this.heading.copy(dir);
    else this.heading.lerp(dir, 1 - Math.exp(-dt * 6)).normalize();

    // Cuanto más deprisa, más baja y pegada va la cámara y más se abre el objetivo: el coche ocupa lo mismo,
    // pero el asfalto y las cunetas pasan mucho más rápido por los bordes.
    const tall = this.camera.aspect < 1;
    const fast = this.shake ? rush(speed) : rush(speed) * 0.4;
    const want = target.clone().addScaledVector(this.heading, -(p.back + fast * 0.9 + this.surge * (this.surge > 0 ? 0.09 : 0.045)));
    want.y += (tall ? p.up * 1.35 : p.up) * (1 - fast * 0.2);
    want.y = Math.max(want.y, groundY(want.x, want.z) + 0.8);
    if (this.fresh) this.pos.copy(want);
    else {
      // Avanza con el coche: sin esto se quedaría metros atrás justo cuando más corre.
      this.pos.x += velocity.x * dt;
      this.pos.z += velocity.z * dt;
      this.pos.lerp(want, 1 - Math.exp(-dt * 11));
    }
    const amp = this.shake ? this.trauma * 0.22 + fast * 0.016 : 0;
    this.camera.position.copy(this.pos);
    this.camera.position.x += Math.sin(this.t * 47) * Math.sin(this.t * 13) * amp;
    this.camera.position.y += Math.sin(this.t * 61) * Math.sin(this.t * 17 + 1) * amp;
    const look = target.clone().addScaledVector(this.heading, p.look);
    look.y += tall ? -0.6 : 0.75;
    this.camera.lookAt(look);
    this.zoomTo(p.fov + fast * (tall ? 9 : 16), dt);
    this.fresh = false;
  }

  /** Cámara atornillada al coche: conserva dos tercios de su cabeceo y balanceo, para sentir el asfalto sin marear. */
  private ride(dt: number, m: (typeof MOUNT)[Mounted], target: THREE.Vector3, quat: THREE.Quaternion, speed: number) {
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const level = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(fwd.x, fwd.z));
    const lean = level.clone().invert().multiply(quat);
    // El balanceo rápido se filtra; la pendiente, que cambia despacio, se sigue entera.
    if (this.fresh) this.tilt.copy(lean);
    else this.tilt.slerp(lean, 1 - Math.exp(-dt * 9));
    this.lookIn += (this.steer * m.turn - this.lookIn) * (this.fresh ? 1 : 1 - Math.exp(-dt * 5));
    this.fresh = false;
    this.camera.position.copy(this.mounts![m.at]).applyQuaternion(quat).add(target);
    const buzz = this.shake ? this.trauma * 0.012 + rush(speed) * 0.004 : 0;
    this.camera.position.y += Math.sin(this.t * 61) * Math.sin(this.t * 17 + 1) * buzz;
    const aim = new THREE.Quaternion().setFromEuler(new THREE.Euler(m.pitch, this.lookIn, 0, 'YXZ'));
    this.camera.quaternion.copy(level).multiply(this.tilt).multiply(aim).multiply(FLIP);
    this.zoomTo(m.fov + rush(speed) * (this.shake ? 10 : 4), dt, true);
  }

  private zoomTo(fov: number, dt: number, now = this.fresh) {
    const next = now ? fov : this.camera.fov + (fov - this.camera.fov) * (1 - Math.exp(-dt * 6));
    if (Math.abs(this.camera.fov - next) < 0.02) return;
    this.camera.fov = next;
    this.camera.updateProjectionMatrix();
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    // En vertical se abre el campo de visión para no perder la carretera.
    this.camera.zoom = aspect < 1 ? Math.max(0.68, aspect * 1.15) : 1;
    this.camera.updateProjectionMatrix();
  }
}
