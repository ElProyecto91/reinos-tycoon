import * as THREE from 'three';
import { wearStage, type Wear } from './damage';
import { WHEEL_RADIUS } from './vehicleSim';

/** Lo que cada avería le hace a una rueda: caída, convergencia y goma sin aire. */
interface Bend { camber: number; toe: number; flat: number }

/** Para los materiales: rotura del parabrisas (0 … 1) y faros fundidos (1: el derecho, 2: los dos). */
interface Broken { crack: { value: number }; dead: { value: number } }

export interface Wreckage {
  /** Deja el coche como corresponde a su estado, pieza a pieza. */
  show(w: Wear): void;
}

const euler = new THREE.Euler(0, 0, 0, 'YZX');
const turn = new THREE.Quaternion();
const shape = new THREE.Vector3();
const place = new THREE.Vector3();

/** Averías a la vista que no son chapa hundida: las abolladuras van aparte, en `showWear`. */
export function wreckage(shell: THREE.Group, wheels: THREE.Group[], lip: THREE.Mesh | undefined, disc: THREE.MeshPhysicalMaterial, wheelbase: number, { crack, dead }: Broken): Wreckage {
  const bends: Bend[] = wheels.map(() => ({ camber: 0, toe: 0, flat: 0 }));
  wheels.forEach((wheel, i) => {
    const bend = bends[i];
    const plain = wheel.updateMatrix;
    wheel.updateMatrix = function (this: THREE.Group) {
      plain.call(this);
      if (!bend.camber && !bend.toe && !bend.flat) return;
      // La rueda gira sobre su eje ya torcido; lo aplastado de la goma se queda siempre abajo.
      euler.set(this.rotation.x, this.rotation.y + bend.toe, this.rotation.z + bend.camber);
      turn.setFromEuler(euler);
      this.matrix.compose(place.copy(this.position).setY(this.position.y - WHEEL_RADIUS * bend.flat), turn, this.scale);
      if (bend.flat) this.matrix.premultiply(squash(this.position.y - WHEEL_RADIUS * bend.flat, 1 - bend.flat));
    };
  });
  const rest = { x: shell.rotation.x, z: shell.rotation.z, y: shell.position.y };
  const hang = lip && { at: lip.position.clone(), turn: lip.rotation.clone() };
  const sound = disc.color.clone();
  const burnt = new THREE.Color('#5d4f6e');
  return {
    show(w) {
      const at = (p: keyof Wear) => wearStage(w[p]);
      const front = at('suspension_del') > 1 ? w.suspension_del : 0;
      const rear = at('suspension_tra') > 1 ? w.suspension_tra : 0;
      const steer = at('direccion') > 1 ? w.direccion : 0;
      // Los mismos lados que las abolladuras: delante a la izquierda, detrás a la derecha.
      Object.assign(bends[0], { camber: -0.2 * front, toe: -0.14 * steer });
      bends[3].camber = 0.18 * rear;
      bends[1].flat = at('neumaticos') > 2 ? 0.1 * w.neumaticos : 0;
      shell.rotation.x = rest.x + (0.05 * (front - rear)) / wheelbase;
      shell.rotation.z = rest.z + 0.012 * (rear - front);
      shell.position.y = rest.y - 0.018 * (front + rear);
      crack.value = at('carroceria') > 1 ? w.carroceria : 0;
      const nose = Math.max(at('radiador'), at('motor'));
      dead.value = nose > 3 ? 2 : nose > 1 ? 1 : 0;
      disc.color.copy(sound).lerp(burnt, Math.max(at('frenos_del'), at('frenos_tra')) > 1 ? Math.max(w.frenos_del, w.frenos_tra) : 0);
      if (lip && hang) {
        // El labio del paragolpes se descuelga por una esquina.
        const loose = nose > 2 || at('carroceria') > 2;
        lip.rotation.set(hang.turn.x, hang.turn.y, hang.turn.z + (loose ? 0.09 : 0));
        lip.position.copy(hang.at).setY(hang.at.y - (loose ? 0.035 : 0));
      }
      const swing = at('transmision') > 2 ? 0.22 : 0;
      shell.traverse((o) => {
        if (o.name === 'escape') o.rotation.x = swing;
        // El retrovisor de la puerta: se pierde cuando la chapa está grave.
        if (o.userData.mirror) o.visible = at('carroceria') < 3;
      });
    },
  };
}

const flat = new THREE.Matrix4();
/** Achatar en vertical alrededor de una altura. */
function squash(y: number, k: number) {
  return flat.compose(place.set(0, y * (1 - k), 0), turn.identity(), shape.set(1, k, 1));
}

/** Grietas del parabrisas, para el cristal: estrella con anillos alrededor del golpe. `c`: dónde empieza y acaba la luna. */
export const CRACKS = `
  uniform float crack; uniform vec2 screenAt;
  float shatter(vec3 p) {
    if (crack < 0.01 || p.z > screenAt.x + 0.05 || p.z < screenAt.y - 0.05) return 0.0;
    vec2 q = vec2(p.x + 0.28, (p.z - mix(screenAt.x, screenAt.y, 0.45)) * 1.15);
    float r = length(q), reach = 0.16 + 0.62 * crack;
    float a = atan(q.y, q.x) * 2.2282 + 0.35 * sin(r * 23.0) * r + 0.25 * sin(r * 51.0 + q.x * 9.0) * r;
    float k = floor(a), jitter = fract(sin(k * 91.7) * 437.5);
    float ray = abs(fract(a) - 0.25 - 0.5 * jitter) * r / 2.2282;
    float length_ = reach * (0.35 + 0.65 * fract(sin(k * 17.3) * 951.1));
    float line = (1.0 - smoothstep(0.0012, 0.004, ray)) * step(r, length_);
    float ring = (1.0 - smoothstep(0.001, 0.0035, abs(r - (0.045 + 0.05 * jitter)))) + (1.0 - smoothstep(0.001, 0.003, abs(r - (0.12 + 0.07 * jitter)))) * step(0.5, crack);
    return clamp(line + ring * 0.8 + (1.0 - smoothstep(0.0, 0.03, r)) * 0.8, 0.0, 1.0);
  }`;
