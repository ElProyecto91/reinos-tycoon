import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { applyLook } from '../world/look';
import type { Backdrop } from '../world/sky';
import type { Quality } from './quality';

/** Desenfoque radial de velocidad, contraste, saturación y viñeta. */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, speed: { value: 0 }, aspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float speed, aspect; varying vec2 vUv;
    void main(){
      vec2 dir = vUv - vec2(0.5, 0.52);
      float r = length(dir * vec2(min(aspect, 1.6), 1.0));
      float amt = speed * smoothstep(0.24, 0.8, r) * 0.05;
      // Muestras desplazadas al azar en cada píxel: el barrido sale continuo y no como copias superpuestas.
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 col = vec3(0.0);
      for (int i = 0; i < 10; i++) col += texture2D(tDiffuse, vUv - dir * amt * (float(i) + grain) / 10.0).rgb;
      col /= 10.0;
      if (!(dot(col, vec3(1.0)) < 1e4)) col = vec3(1.0);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.08);
      col = 0.18 * pow(max(col, vec3(0.0)) / 0.18, vec3(1.05)); // contraste sin perder detalle en lo oscuro
      col *= 1.0 - smoothstep(0.45, 1.05, r) * 0.34;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class SceneRenderer {
  readonly gl: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private grade: ShaderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private ratio: number;

  constructor(canvas: HTMLCanvasElement, private readonly quality: Quality) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias && !quality.post, powerPreference: 'high-performance', stencil: false });
    this.ratio = Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio);
    this.gl.setPixelRatio(this.ratio);
    applyLook();
    this.gl.toneMapping = THREE.AgXToneMapping;
    this.gl.shadowMap.enabled = quality.shadows;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
  }

  setup(scene: THREE.Scene, camera: THREE.PerspectiveCamera, backdrop: Backdrop, effects: THREE.Scene) {
    if (!this.quality.post) return;
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(this.gl, target);
    const far = new RenderPass(backdrop.scene, backdrop.camera);
    const main = new RenderPass(scene, camera);
    main.clear = false;
    main.clearDepth = true;
    const dust = new RenderPass(effects, camera);
    dust.clear = false;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.5, 1.15);
    this.grade = new ShaderPass(GRADE);
    for (const pass of [far, main, dust, this.bloom, this.grade, new OutputPass()]) composer.addPass(pass);
    this.composer = composer;
  }

  get pixelRatio() {
    return this.ratio;
  }

  /** Para medir: cuenta el trabajo de todo el fotograma y no solo el de la última pasada. */
  count() {
    this.gl.info.autoReset = false;
  }

  /** Trabajo desde la última consulta. */
  get load() {
    const { calls, triangles } = this.gl.info.render;
    this.gl.info.reset();
    return { calls, triangles };
  }

  get gpu(): string {
    const { gl } = this;
    const more = gl.getContext().getExtension('WEBGL_debug_renderer_info');
    return String(gl.getContext().getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.getContext().RENDERER));
  }

  setPixelRatio(ratio: number) {
    this.ratio = ratio; // se aplica en `resize`, para no reservar el lienzo dos veces
  }

  resize(w: number, h: number) {
    if (this.gl.getPixelRatio() !== this.ratio) this.gl.setPixelRatio(this.ratio);
    const size = this.gl.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) this.gl.setSize(w, h, false);
    this.composer?.setPixelRatio(this.ratio);
    this.composer?.setSize(w, h);
    if (this.grade) this.grade.uniforms.aspect.value = w / h;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, backdrop: Backdrop, effects: THREE.Scene, blur: number) {
    backdrop.update(camera);
    if (this.composer) {
      this.grade!.uniforms.speed.value = blur;
      this.composer.render();
      return;
    }
    // Primero lo cercano y después el cielo y las montañas, en una franja de profundidad propia:
    // así solo se pintan los píxeles del fondo que se van a ver.
    const ctx = this.gl.getContext();
    // El borrado lo hace el primer dibujado, después de las sombras: cambiar de destino con la pantalla
    // a medias obliga a los móviles a guardarla y recuperarla.
    this.gl.autoClear = true;
    ctx.depthRange(0, 0.98);
    this.gl.render(scene, camera);
    this.gl.autoClear = false;
    ctx.depthRange(0.98, 1);
    this.gl.render(backdrop.scene, backdrop.camera);
    ctx.depthRange(0, 0.98);
    this.gl.render(effects, camera);
    ctx.depthRange(0, 1);
  }

  dispose() {
    this.bloom?.dispose();
    this.composer?.dispose();
    this.gl.dispose();
  }
}
