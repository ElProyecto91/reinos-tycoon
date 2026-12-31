import * as THREE from 'three';
import type { Hit } from '../vehicles/damage';
import { WHEEL_OUT, type Vehicle } from '../vehicles/vehicleSim';
import { clamp } from '../../utils/math';
import { softDot } from '../world/textures';

interface Vec { x: number; y: number; z: number }

interface Particle {
  life: number;
  max: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
}

/** Chispas de la chapa contra piedra o metal: trazos que caen, rebotan una vez y se apagan. */
class Sparks {
  readonly mesh: THREE.LineSegments;
  private readonly pos: Float32Array;
  private readonly colour: Float32Array;
  /** Velocidad, vida, vida inicial y altura del suelo. */
  private readonly state: { x: number; y: number; z: number; life: number; max: number; floor: number }[];
  private next = 0;
  private alive = false;

  constructor(private readonly count: number) {
    this.pos = new Float32Array(count * 6);
    this.colour = new Float32Array(count * 6);
    this.state = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, life: 0, max: 1, floor: 0 }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colour, 3));
    this.mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  burst(at: THREE.Vector3, floor: number, velocity: THREE.Vector3, away: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      const k = this.next++ % this.count;
      const s = this.state[k];
      // Salen arrastradas por la marcha del coche, abiertas hacia el lado contrario al golpe.
      const along = 0.25 + Math.random() * 0.55;
      s.x = velocity.x * along + away.x * Math.random() * 3.5 + (Math.random() - 0.5) * 3;
      s.y = Math.random() * 3.6 - 0.2;
      s.z = velocity.z * along + away.z * Math.random() * 3.5 + (Math.random() - 0.5) * 3;
      s.life = s.max = 0.18 + Math.random() ** 2 * 0.7;
      s.floor = floor;
      this.pos.set([at.x, at.y + (Math.random() - 0.5) * 0.3, at.z], k * 6);
      this.pos.copyWithin(k * 6 + 3, k * 6, k * 6 + 3);
    }
    this.alive = this.mesh.visible = true;
  }

  update(dt: number) {
    if (!this.alive || !dt) return;
    this.alive = false;
    this.state.forEach((s, k) => {
      const i = k * 6;
      if (s.life <= 0) return;
      s.life -= dt;
      if (s.life <= 0) {
        this.colour.fill(0, i, i + 6);
        return;
      }
      this.alive = true;
      s.y -= 9.8 * dt;
      this.pos[i] += s.x * dt;
      this.pos[i + 1] += s.y * dt;
      this.pos[i + 2] += s.z * dt;
      if (this.pos[i + 1] < s.floor && s.y < 0) {
        this.pos[i + 1] = s.floor;
        s.y *= -0.35;
        s.x *= 0.6;
        s.z *= 0.6;
      }
      // El trazo mide lo que la chispa recorre en 25 ms: así se ve veloz a cualquier ritmo de imagen.
      this.pos[i + 3] = this.pos[i] - s.x * 0.025;
      this.pos[i + 4] = this.pos[i + 1] - s.y * 0.025;
      this.pos[i + 5] = this.pos[i + 2] - s.z * 0.025;
      const t = s.life / s.max;
      this.colour.set([3.2 * t, 1.9 * t * t, 0.75 * t * t * t, 1.4 * t, 0.5 * t * t, 0.08 * t], i);
    });
    this.mesh.visible = this.alive;
    this.mesh.geometry.getAttribute('position').needsUpdate = true;
    this.mesh.geometry.getAttribute('color').needsUpdate = true;
  }

  clear() {
    this.state.forEach((s) => { s.life = 0; });
    this.colour.fill(0);
    this.alive = this.mesh.visible = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Polvo, humo de neumático, agua pulverizada, chispas y marcas de frenada. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly sprites: THREE.Sprite[] = [];
  private readonly parts: Particle[] = [];
  private next = 0;
  private readonly texture = softDot();
  private readonly skid: THREE.Mesh;
  private readonly skidPos: Float32Array;
  private skidNext = 0;
  private readonly last: (THREE.Vector3 | null)[] = [null, null, null, null];
  private readonly tmp = new THREE.Vector3();
  private readonly sparks: Sparks;
  private static readonly SEGMENTS = 900;

  /** `light`: claridad del ambiente (el polvo de noche no brilla solo). */
  constructor(private readonly wet: boolean, count: number, private readonly light = 1) {
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthWrite: false, transparent: true }));
      s.visible = false;
      this.sprites.push(s);
      this.parts.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 1 });
      this.group.add(s);
    }
    this.sparks = new Sparks(count > 60 ? 220 : 90);
    this.group.add(this.sparks.mesh);
    this.skidPos = new Float32Array(Effects.SEGMENTS * 18);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3));
    this.skid = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: '#08080a', transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }),
    );
    this.skid.frustumCulled = false;
    this.group.add(this.skid);
  }

  reset() {
    this.parts.forEach((p, i) => {
      p.life = 0;
      this.sprites[i].visible = false;
    });
    this.skidPos.fill(0);
    this.skid.geometry.getAttribute('position').needsUpdate = true;
    this.last.fill(null);
    this.sparks.clear();
  }

  /** Golpe de la carrocería: chispas en el punto de contacto, más cuanto más fuerte y más deprisa. */
  strike(at: Vec, turn: Vec & { w: number }, velocity: Vec, hit: Hit, strength: number) {
    const q = new THREE.Quaternion(turn.x, turn.y, turn.z, turn.w);
    const v = new THREE.Vector3(velocity.x, velocity.y, velocity.z);
    this.tmp.set(hit.x, 0, hit.z).applyQuaternion(q).add(at as THREE.Vector3);
    const away = new THREE.Vector3(hit.dx, 0, hit.dz).applyQuaternion(q);
    this.sparks.burst(this.tmp, at.y - 0.45, v, away, Math.ceil(clamp(strength * v.length() * 1.6, 2, 46)));
  }

  private spawn(at: THREE.Vector3, color: string, size: number, life: number, spread: number, up: number) {
    const i = this.next++ % this.sprites.length;
    const s = this.sprites[i];
    const p = this.parts[i];
    s.position.set(at.x + (Math.random() - 0.5) * 0.5, at.y + 0.15, at.z + (Math.random() - 0.5) * 0.5);
    (s.material as THREE.SpriteMaterial).color.set(color).multiplyScalar(this.light);
    s.visible = true;
    p.life = p.max = life * (0.7 + Math.random() * 0.6);
    p.vx = (Math.random() - 0.5) * spread;
    p.vy = up * (0.5 + Math.random());
    p.vz = (Math.random() - 0.5) * spread;
    p.size = size;
  }

  private addSkid(a: THREE.Vector3, b: THREE.Vector3) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.05 || l > 3) return;
    const nx = (-dz / l) * 0.11;
    const nz = (dx / l) * 0.11;
    const k = (this.skidNext++ % Effects.SEGMENTS) * 18;
    this.skidPos.set(
      [a.x + nx, a.y, a.z + nz, a.x - nx, a.y, a.z - nz, b.x + nx, b.y, b.z + nz, a.x - nx, a.y, a.z - nz, b.x - nx, b.y, b.z - nz, b.x + nx, b.y, b.z + nz],
      k,
    );
    this.skid.geometry.getAttribute('position').needsUpdate = true;
  }

  update(dt: number, v: Vehicle, position: THREE.Vector3, rotation: THREE.Quaternion, emit: boolean) {
    const speed = Math.abs(v.speed);
    // Vapor del radiador: más espeso y oscuro cuanto peor está el motor.
    const ill = Math.max(v.damage.wear.motor, v.damage.wear.radiador * 0.8) - 0.3;
    if (emit && ill > 0 && Math.random() < dt * (6 + ill * 34)) {
      this.tmp.set((Math.random() - 0.5) * 0.7, 0.35, 1.35).applyQuaternion(rotation).add(position);
      this.spawn(this.tmp, ill > 0.4 ? '#6f7072' : '#c9cccf', 0.45 + ill * 0.5, 1.1, 0.5, 1.4);
    }
    for (let w = 0; w < 4; w++) {
      const wheel = v.wheels[w];
      const rear = w >= 2;
      const slipping = wheel.contact && wheel.slip > 0.4 && speed > 4;
      if (!emit || !wheel.contact) {
        this.last[w] = null;
        continue;
      }
      this.tmp.set(wheel.local.x * WHEEL_OUT, wheel.local.y - 0.34 + wheel.compression - 0.3, wheel.local.z).applyQuaternion(rotation).add(position);
      if (slipping && wheel.surface === 'asfalto' && !this.wet) {
        const prev = this.last[w];
        if (prev) this.addSkid(prev, this.tmp);
        if (!prev || prev.distanceTo(this.tmp) > 0.35) this.last[w] = (this.last[w] ?? new THREE.Vector3()).copy(this.tmp);
        if (rear && wheel.slip > 0.55 && Math.random() < dt * 40) this.spawn(this.tmp, '#d8d8d8', 0.7, 0.9, 0.8, 0.7);
      } else this.last[w] = null;
      if (!rear || speed < 4) continue;
      if (wheel.surface !== 'asfalto' && Math.random() < dt * Math.min(50, speed * 3)) this.spawn(this.tmp, this.wet ? '#6e6456' : '#b59a78', 1, 1.3, 1.8, 0.9);
      else if (this.wet && speed > 11 && Math.random() < dt * Math.min(60, speed * 2)) this.spawn(this.tmp, '#cbd5dd', 0.8, 0.55, 1.4, 1.2);
    }
    this.sparks.update(dt);
    this.parts.forEach((p, i) => {
      if (p.life <= 0) return;
      p.life -= dt;
      const s = this.sprites[i];
      if (p.life <= 0) {
        s.visible = false;
        return;
      }
      const t = 1 - p.life / p.max;
      s.position.x += p.vx * dt;
      s.position.y += p.vy * dt * (1 - t);
      s.position.z += p.vz * dt;
      s.scale.setScalar(p.size * (0.5 + t * 3));
      (s.material as THREE.SpriteMaterial).opacity = 0.55 * (1 - t) * Math.min(1, t * 8);
    });
  }

  dispose() {
    this.sparks.dispose();
    this.texture.dispose();
    this.sprites.forEach((s) => s.material.dispose());
    this.skid.geometry.dispose();
    (this.skid.material as THREE.Material).dispose();
  }
}
