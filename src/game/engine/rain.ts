import * as THREE from 'three';

/** Media anchura de la caja de lluvia que acompaña a la cámara. */
const BOX = new THREE.Vector3(26, 16, 26);

/** Gotas que caen alrededor de la cámara. Se alargan según la velocidad relativa, como en una foto con obturación lenta. */
export class Rain {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    box: { value: BOX },
    time: { value: 0 },
    eye: { value: new THREE.Vector3() },
    fall: { value: new THREE.Vector3(2.2, -13, 1) },
    camVel: { value: new THREE.Vector3() },
    lamp: { value: new THREE.Vector3() },
    lampDir: { value: new THREE.Vector3(0, 0, 1) },
    ink: { value: new THREE.Vector4() },
    beam: { value: 0 },
  };

  constructor(drops: number, night: boolean, light: THREE.Color) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(drops * 4).map(() => Math.random());
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    geo.instanceCount = drops;
    this.uniforms.ink.value.set(light.r, light.g, light.b, night ? 0.14 : 0.5);
    this.uniforms.beam.value = night ? 1 : 0;
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform vec3 box, eye, fall, camVel, lamp, lampDir; uniform float time, beam; uniform vec4 ink; varying vec4 vInk; varying vec2 vAt;
        void main(){
          vec3 v = fall * (0.85 + seed.w * 0.3);
          vec3 p = seed.xyz * box + v * time;
          p = mod(p - eye + box * 0.5, box) - box * 0.5 + eye;
          vec3 streak = (v - camVel) * 0.026;
          vec3 toEye = normalize(eye - p);
          vec3 side = normalize(cross(streak, toEye));
          float d = distance(eye, p);
          // Nunca más fina que un píxel, para que no parpadee: se compensa con transparencia.
          float want = 0.0034;
          float wide = max(want, d * 0.0007);
          vec3 at = p + streak * position.y + side * position.x * wide;
          vec3 l = p - lamp;
          float reach = length(l);
          float cone = beam * smoothstep(0.82, 0.96, dot(l / max(reach, 0.1), lampDir)) * 14.0 / (10.0 + reach * reach * 0.12);
          vInk = vec4(ink.rgb + vec3(1.0, 0.95, 0.86) * cone, (ink.a + cone * 0.3) * want / wide * smoothstep(0.6, 2.0, d) * (1.0 - smoothstep(box.x * 0.36, box.x * 0.5, d)));
          vAt = position.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vInk; varying vec2 vAt;
        void main(){
          gl_FragColor = vec4(vInk.rgb, vInk.a * max(0.0, 1.0 - vAt.x * vAt.x) * smoothstep(0.0, 0.2, vAt.y) * smoothstep(1.0, 0.7, vAt.y));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(time: number, eye: THREE.Vector3, velocity: THREE.Vector3, lamp: THREE.Vector3, ahead: THREE.Vector3) {
    this.uniforms.time.value = time;
    this.uniforms.eye.value.copy(eye);
    this.uniforms.camVel.value.copy(velocity);
    this.uniforms.lamp.value.copy(lamp);
    this.uniforms.lampDir.value.copy(ahead);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
