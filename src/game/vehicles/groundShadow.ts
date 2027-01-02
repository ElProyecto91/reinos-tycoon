import * as THREE from 'three';
import type { Loft } from './body/loft';
import { WHEEL_RADIUS } from './vehicleSim';

/** Lo que sobresale la sombra del sol alrededor del coche (m). */
const SPREAD = 1.9;

/**
 * Sombra del coche en el suelo, calculada y en un solo dibujo: la de contacto bajo la carrocería y las
 * ruedas y, en calidad baja, donde no hay mapa de sombras, también la del sol. Se apoya en los cuatro
 * puntos donde pisan las ruedas, así que sigue al firme y no a la carrocería cuando esta se inclina.
 */
export function groundShadow(l: Loft, wheelbase: number, cabin: [number, number], centre: number, wheels: THREE.Group[]) {
  const long = l.z1 - l.z0 + SPREAD * 2;
  const geometry = new THREE.PlaneGeometry(1.8 + SPREAD * 2, long, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, centre + (l.z0 + l.z1) / 2);
  const uniforms = {
    lift: { value: new THREE.Vector4() },
    axle: { value: new THREE.Vector3(1, 1, -1) },
    sun: { value: new THREE.Vector3() },
  };
  const half = l.half(0);
  const f = (v: number) => v.toFixed(3);
  const material = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 lift; uniform vec3 axle; varying vec2 vGround;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGround = position.xz;
        vec2 k = vec2(0.5 + 0.5 * position.x / axle.x, (position.z - axle.z) / (axle.y - axle.z));
        transformed.y = mix(mix(lift.w, lift.z, k.x), mix(lift.y, lift.x, k.x), k.y) + 0.025;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 axle, sun; varying vec2 vGround;
        // Rectángulo redondeado de media medida b, con el borde difuminado.
        float slab(vec2 p, vec2 b, float r, float soft) {
          vec2 q = abs(p) - b + r;
          return 1.0 - smoothstep(-soft, soft, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r);
        }`)
      .replace('#include <map_fragment>', `
        vec2 mid = vec2(0.0, uMid), body = vec2(uHalf, uLong);
        float under = slab(vGround - mid, body - 0.1, 0.3, 0.3) * 0.8;
        vec2 w = vec2(abs(vGround.x) - axle.x, vGround.y);
        float tyres = max(slab(w - vec2(0.0, axle.y), vec2(0.13, 0.17), 0.06, 0.11), slab(w - vec2(0.0, axle.z), vec2(0.13, 0.17), 0.06, 0.11));
        float sunny = 0.0;
        if (sun.z > 0.0) {
          for (int i = 0; i < 4; i++) sunny = max(sunny, slab(vGround - mid + sun.xy * (0.12 + 0.2 * float(i)), body * vec2(1.0, 1.0 - 0.03 * float(i)), 0.3, 0.05));
          for (int i = 0; i < 4; i++) sunny = max(sunny, slab(vGround - vec2(0.0, uRoof.x) + sun.xy * (0.8 + 0.18 * float(i)), vec2(uHalf - 0.1 - 0.06 * float(i), uRoof.y - 0.08 * float(i)), 0.2, 0.05));
        }
        diffuseColor.a *= 1.0 - (1.0 - under) * (1.0 - tyres * 0.85) * (1.0 - sunny * sun.z);
      `.replaceAll('uMid', f(centre + (l.z0 + l.z1) / 2)).replaceAll('uHalf', f(half)).replaceAll('uLong', f((l.z1 - l.z0) / 2))
        .replaceAll('uRoof', `vec2(${f(centre + (cabin[0] + cabin[1]) / 2)}, ${f((cabin[1] - cabin[0]) / 2)})`));
  };
  material.customProgramCacheKey = () => `suelo ${[centre, l.z0, l.z1, half, ...cabin].map(f).join()}`;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const light = { dir: null as THREE.Vector3 | null, strength: 0 };
  const d = new THREE.Vector3();
  const q = new THREE.Quaternion();
  mesh.onBeforeRender = () => {
    const foot = (i: number) => wheels[i].position.y - WHEEL_RADIUS;
    uniforms.lift.value.set(foot(0), foot(1), foot(2), foot(3));
    const a = wheels[0].position;
    if (a.x) uniforms.axle.value.set(a.x, a.z, a.z - wheelbase);
    if (!light.dir) return;
    d.copy(light.dir).applyQuaternion(mesh.getWorldQuaternion(q).invert());
    // Con el sol a ras, la sombra se saldría del dibujo.
    const reach = Math.min(1 / Math.max(0.2, d.y), 1.3 / Math.max(0.01, Math.hypot(d.x, d.z)));
    uniforms.sun.value.set(d.x * reach, d.z * reach, light.strength);
  };
  return {
    mesh,
    material,
    /** Sin mapa de sombras, la del sol la pone este dibujo. */
    setSun(dir: THREE.Vector3, strength: number) {
      light.dir = dir;
      light.strength = strength;
    },
  };
}
