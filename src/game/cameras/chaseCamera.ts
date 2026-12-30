import * as THREE from 'three';

export type CameraMode = 'cerca' | 'media' | 'lejos' | 'capo';
export const CAMERA_MODES: CameraMode[] = ['cerca', 'media', 'lejos', 'capo'];

const PRESET: Record<CameraMode, { back: number; up: number; look: number; fov: number }> = {
  cerca: { back: 4.9, up: 1.55, look: 4.5, fov: 60 },
  media: { back: 6.2, up: 2.0, look: 5, fov: 59 },
  lejos: { back: 8.8, up: 3.2, look: 6, fov: 56 },
  capo: { back: -0.5, up: 0.68, look: 14, fov: 72 },
};

export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.4, 16000);
  mode: CameraMode = 'media';
  shake = true;
  private heading = new THREE.Vector3(0, 0, 1);
  private readonly pos = new THREE.Vector3();
  private fresh = true;
  private trauma = 0;
  private t = 0;

  reset() {
    this.fresh = true;
    this.trauma = 0;
  }

  bump(strength: number) {
    this.trauma = Math.min(1, this.trauma + strength);
  }

  update(dt: number, target: THREE.Vector3, quat: THREE.Quaternion, speed: number, velocity: THREE.Vector3, groundY: (x: number, z: number) => number) {
    const p = PRESET[this.mode];
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    // Mira hacia donde va el coche, no solo hacia donde apunta: los derrapes se ven.
    const dir = fwd.clone().setY(0).normalize();
    if (speed > 6) dir.lerp(velocity.clone().setY(0).normalize(), 0.35).normalize();
    if (this.fresh || this.mode === 'capo') this.heading.copy(dir);
    else this.heading.lerp(dir, 1 - Math.exp(-dt * 6)).normalize();

    const want = target.clone().addScaledVector(this.heading, -p.back);
    const tall = this.camera.aspect < 1 && this.mode !== 'capo';
    want.y += tall ? p.up * 1.35 : p.up;
    if (this.mode !== 'capo') want.y = Math.max(want.y, groundY(want.x, want.z) + 0.8);
    if (this.fresh || this.mode === 'capo') this.pos.copy(want);
    else this.pos.lerp(want, 1 - Math.exp(-dt * 11));
    this.fresh = false;

    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.5);
    const amp = this.shake ? this.trauma * 0.22 + Math.min(speed, 50) * 0.00025 : 0;
    this.camera.position.copy(this.pos);
    this.camera.position.x += Math.sin(this.t * 47) * amp;
    this.camera.position.y += Math.sin(this.t * 61) * amp;
    const look = target.clone().addScaledVector(this.heading, p.look);
    look.y += this.mode === 'capo' ? 0.35 : tall ? -0.6 : 0.75;
    this.camera.lookAt(look);
    const fov = p.fov + Math.min(speed, 55) * 0.2;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    // En vertical se abre el campo de visión para no perder la carretera.
    this.camera.zoom = aspect < 1 ? Math.max(0.68, aspect * 1.15) : 1;
    this.camera.updateProjectionMatrix();
  }
}
