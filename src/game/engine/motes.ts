import * as THREE from 'three';

/** Media caja de aire que acompaña a la cámara: baja, porque el polvo y los insectos van pegados a la carretera. */
const BOX = new THREE.Vector3(22, 6, 22);

/**
 * Motas de polvo e insectos en el aire. Parado no se ven; con velocidad pasan como
 * trazos finos, igual que en una cámara embarcada. Un solo dibujado, válido para móviles.
 */
export class Motes {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    box: { value: BOX },
    time: { value: 0 },
    eye: { value: new THREE.Vector3() },
    vel: { value: new THREE.Vector3() },
    lamp: { value: new THREE.Vector3() },
    lampDir: { value: new THREE.Vector3(0, 0, 1) },
    ink: { value: new THREE.Vector4() },
    beam: { value: 0 },
  };

  constructor(count: number, night: boolean, light: THREE.Color) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(count * 4).map(() => Math.random()), 4));
    geo.instanceCount = count;
    this.uniforms.ink.value.set(light.r, light.g, light.b, night ? 0.05 : 0.3);
    this.uniforms.beam.value = night ? 1 : 0;
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform vec3 box, eye, vel, lamp, lampDir; uniform float time, beam; uniform vec4 ink; varying vec4 vInk; varying vec2 vAt;
        void main(){
          vec3 p = seed.xyz * box + vec3(sin(time * 0.7 + seed.w * 40.0), sin(time * 0.9 + seed.x * 40.0) * 0.4, cos(time * 0.6 + seed.z * 40.0)) * 0.5;
          p = mod(p - eye + box * 0.5, box) - box * 0.5 + eye;
          vec3 streak = -vel * 0.014 + vec3(0.0, 0.004, 0.0);
          vec3 side = normalize(cross(streak, normalize(eye - p)));
          float d = distance(eye, p);
          // Nunca más fina que un píxel, para que no parpadee: se compensa con transparencia.
          float want = 0.0022 + seed.w * 0.0026;
          float wide = max(want, d * 0.0007);
          vec3 l = p - lamp;
          float reach = length(l);
          float cone = beam * smoothstep(0.82, 0.96, dot(l / max(reach, 0.1), lampDir)) * 14.0 / (10.0 + reach * reach * 0.12);
          float go = smoothstep(9.0, 32.0, length(vel));
          // De día, solo por debajo de los ojos: contra el cielo parecerían lluvia.
          go *= mix(smoothstep(0.7, -0.5, p.y - eye.y), 1.0, beam);
          vInk = vec4(ink.rgb + vec3(1.0, 0.95, 0.86) * cone, (ink.a + cone * 0.4) * go * want / wide * smoothstep(0.8, 2.5, d) * (1.0 - smoothstep(box.x * 0.36, box.x * 0.5, d)));
          vAt = position.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + streak * position.y + side * position.x * wide, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vInk; varying vec2 vAt;
        void main(){
          gl_FragColor = vec4(vInk.rgb, vInk.a * max(0.0, 1.0 - vAt.x * vAt.x) * smoothstep(0.0, 0.3, vAt.y) * smoothstep(1.0, 0.7, vAt.y));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(time: number, eye: THREE.Vector3, velocity: THREE.Vector3, lamp: THREE.Vector3, ahead: THREE.Vector3) {
    this.mesh.visible = velocity.lengthSq() > 81;
    this.uniforms.time.value = time;
    this.uniforms.eye.value.copy(eye);
    this.uniforms.vel.value.copy(velocity);
    this.uniforms.lamp.value.copy(lamp);
    this.uniforms.lampDir.value.copy(ahead);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
