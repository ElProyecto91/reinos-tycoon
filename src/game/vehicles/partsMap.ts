import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarMesh } from './carModel';
import { PARTS, type Part } from './damage';
import { WHEEL_RADIUS as R } from './vehicleSim';

type V = [number, number, number];
const put = (g: THREE.BufferGeometry, at: V, turn: V = [0, 0, 0]) => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  return flat.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at));
};
const rod = (a: V, b: V, r: number) => {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), 12).toNonIndexed();
  g.deleteAttribute('uv');
  return g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())).setPosition(from.lerp(to, 0.5)));
};
class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly r: number, private readonly h: number, private readonly laps: number) { super(); }
  override getPoint(t: number, out = new THREE.Vector3()) {
    const a = t * this.laps * Math.PI * 2;
    return out.set(Math.cos(a) * this.r, (t - 0.5) * this.h, Math.sin(a) * this.r);
  }
}

/**
 * Radiografía del coche: cada pieza, en su sitio y con su forma, encendida por dentro de la chapa con el color de su daño.
 * Solo se dibuja la que se está mirando o reparando; lo demás queda limpio.
 */
export class PartsMap {
  private readonly shown = new Map<Part, { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; goal: number; own: boolean }>();
  private time = 0;

  constructor(private readonly car: CarMesh, private readonly wheelbase: number, private readonly track: number) {}

  private shape(part: Part): THREE.BufferGeometry {
    const { l, def } = this.car.body;
    const wb = this.wheelbase / 2;
    const side = this.track / 2;
    const cowl = def.screen[0];
    const bay = (cowl + l.z1) / 2;
    const both = (make: (s: number) => THREE.BufferGeometry[]) => [1, -1].flatMap(make);
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const list: THREE.BufferGeometry[] = (() => {
      switch (part) {
        case 'motor': return [put(box(0.46, 0.26, 0.24), [0.02, 0.47, bay]), put(box(0.44, 0.09, 0.2), [0.02, 0.66, bay]), put(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 14), [0.02, 0.6, bay - 0.2], [0, 0, Math.PI / 2]), put(new THREE.TorusGeometry(0.055, 0.03, 10, 22), [-0.04, 0.5, bay + 0.2], [0, Math.PI / 2, 0]), ...[0.17, 0.07, -0.03, -0.13].map((x) => rod([x, 0.62, bay - 0.1], [x, 0.6, bay - 0.2], 0.022))];
        case 'radiador': {
          const z = l.z1 - 0.13;
          const y = Math.min(l.top(z) - 0.25, 0.5);
          return [put(box(0.8, 0.045, 0.06), [0, y + 0.17, z]), put(box(0.8, 0.045, 0.06), [0, y - 0.17, z]), ...Array.from({ length: 15 }, (_, i) => put(box(0.018, 0.3, 0.03), [-0.364 + i * 0.052, y, z]))];
        }
        case 'transmision': return [put(new THREE.CylinderGeometry(0.13, 0.1, 0.34, 20), [-0.32, 0.4, bay], [0, 0, Math.PI / 2]), rod([-0.06, 0.32, bay - 0.1], [0, 0.3, -wb + 0.12], 0.032), put(new THREE.SphereGeometry(0.12, 20, 14), [0, 0.31, -wb]), ...both((s) => [rod([0, 0.31, -wb], [s * (side - 0.12), R, -wb], 0.02), rod([s * 0.1, 0.34, bay - 0.05], [s * (side - 0.12), R, wb], 0.02)])];
        case 'suspension_del': case 'suspension_tra': {
          const z = part === 'suspension_del' ? wb : -wb;
          return both((s) => {
            const x = s * (side - 0.2);
            return [put(new THREE.TubeGeometry(new Helix(0.062, 0.25, 5), 110, 0.0105, 7), [x - s * 0.03, 0.6, z], [0, 0, s * 0.12]), rod([x, 0.3, z], [x - s * 0.06, 0.78, z], 0.024), put(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 20), [x - s * 0.055, 0.745, z], [0, 0, s * 0.12]), rod([x + s * 0.04, 0.22, z], [s * 0.3, 0.24, z + 0.16], 0.017), rod([x + s * 0.04, 0.22, z], [s * 0.3, 0.24, z - 0.16], 0.017)];
          });
        }
        case 'direccion': {
          const eye = this.car.mounts.eye.clone().sub(this.car.body.shell.position);
          const hub: V = [eye.x, eye.y - 0.3, Math.min(cowl - 0.12, eye.z + 0.45)];
          const tilt = -0.42;
          return [rod([-0.36, 0.31, wb - 0.14], [0.36, 0.31, wb - 0.14], 0.032), ...both((s) => [rod([s * 0.36, 0.31, wb - 0.14], [s * (side - 0.14), 0.3, wb - 0.1], 0.014)]), rod([0.16, 0.33, wb - 0.14], [eye.x - 0.03, 0.55, wb - 0.4], 0.016), rod([eye.x - 0.03, 0.55, wb - 0.4], hub, 0.016), put(new THREE.TorusGeometry(0.165, 0.016, 10, 40), hub, [tilt, 0, 0]), ...[0, 2.1, 4.2].map((a) => put(new THREE.BoxGeometry(0.16, 0.022, 0.012).translate(0.08, 0, 0), hub, [tilt, 0, a]))];
        }
        case 'frenos_del': case 'frenos_tra': {
          const z = part === 'frenos_del' ? wb : -wb;
          return both((s) => [put(new THREE.CylinderGeometry(0.165, 0.165, 0.024, 40), [s * (side - 0.05), R, z], [0, 0, Math.PI / 2]), put(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 24), [s * (side - 0.03), R, z], [0, 0, Math.PI / 2]), put(new THREE.BoxGeometry(0.075, 0.15, 0.075), [s * (side - 0.05), R + 0.05, z - Math.sign(z) * 0.14], [Math.sign(z) * 0.35, 0, 0])]);
        }
        case 'neumaticos': return [wb, -wb].flatMap((z) => both((s) => [put(new THREE.TorusGeometry(R - 0.055, 0.06, 14, 48).scale(1, 1, 1.9), [s * side, R, z], [0, Math.PI / 2, 0])]));
        default: return [];
      }
    })();
    const g = mergeGeometries(list);
    list.forEach((x) => x.dispose());
    return g;
  }

  private make(part: Part) {
    const own = part !== 'carroceria';
    const material = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
      uniforms: { tint: { value: new THREE.Color() }, glow: { value: 0 }, thin: { value: own ? 0 : 1 } },
      vertexShader: 'varying vec3 vN, vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying vec3 vN, vV; uniform vec3 tint; uniform float glow, thin;
        void main() {
          float edge = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float a = mix(0.34 + 0.62 * pow(edge, 1.6), 0.03 + 0.75 * pow(edge, 3.0), thin) * glow;
          gl_FragColor = vec4(mix(tint, vec3(1.0), 0.35 * pow(edge, 3.0)), a);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(own ? this.shape(part) : this.car.body.skin.geometry, material);
    mesh.renderOrder = 20;
    mesh.frustumCulled = false;
    mesh.userData.glow = true;
    this.car.body.shell.add(mesh);
    if (!own) mesh.position.copy(this.car.body.skin.position);
    return { mesh, goal: 0, own };
  }

  /** Qué piezas se encienden y de qué color. */
  light(parts: ReadonlyMap<Part, string>) {
    for (const part of PARTS) {
      const color = parts.get(part);
      let on = this.shown.get(part);
      if (color && !on) this.shown.set(part, (on = this.make(part)));
      if (!on) continue;
      on.goal = color ? 1 : 0;
      if (color) on.mesh.material.uniforms.tint.value.set(color);
    }
  }

  update(dt: number, inside = false) {
    this.time += dt;
    const beat = 0.78 + 0.22 * Math.sin(this.time * 3.2);
    for (const { mesh, goal, own } of this.shown.values()) {
      const glow = mesh.material.uniforms.glow;
      mesh.userData.level = (mesh.userData.level ?? 0) + (goal - (mesh.userData.level ?? 0)) * Math.min(1, dt * 7);
      glow.value = mesh.userData.level * beat;
      mesh.visible = !inside && glow.value > 0.01;
      if (!own) mesh.geometry = this.car.body.skin.geometry;
    }
  }

  dispose() {
    for (const { mesh, own } of this.shown.values()) {
      mesh.removeFromParent();
      mesh.material.dispose();
      if (own) mesh.geometry.dispose();
    }
    this.shown.clear();
  }
}
