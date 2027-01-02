import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarSpec } from '../../data/cars';
import type { Mounts } from '../cameras/chaseCamera';
import { wearStage, type Part, type Wear } from './damage';
import { dent } from './body/dent';
import { CRACKS, wreckage, type Wreckage } from './wreck';
import { flareGeometry, loft, shellGeometry, type Loft } from './body/loft';
import { BODIES } from './body/models';
import { cutBonnet, cutDoor } from './body/door';
import { mouthGeometry } from './body/mouth';
import { Sheet, type Lamp, type Mouth } from './body/sheet';
import { paintBody, type BodyDef, type Look } from './body/types';
import { cabinLight, cabinOf, cabinTrim, lining, type CabinKind } from './cabin';
import { engineBay } from './engineBay';
import { groundShadow } from './groundShadow';
import { loadCrew, type Crew } from './interior';
import { WHEEL_RADIUS } from './vehicleSim';
import { createWheels } from './wheel';

export type CarLook = Look;

export interface CarMesh {
  group: THREE.Group;
  /** Orden: delantera izq, delantera der, trasera izq, trasera der. */
  wheels: THREE.Group[];
  setBrake(on: boolean): void;
  /** Tripulación, en cuanto se ha descargado. */
  readonly crew?: Crew;
  readonly mounts: Mounts;
  /** Suciedad acumulada (0 = recién lavado, 1 = fin de rally) y su color. */
  setDirt(amount: number, color?: THREE.Color): void;
  /** Hunde la chapa en un punto (ejes del coche, origen en el centro de gravedad). */
  dent(x: number, z: number, dx: number, dz: number, depth: number): void;
  /** Averías a la vista según el estado de cada pieza: ruedas torcidas, parabrisas, faros, escape… */
  wreck(w: Wear): void;
  /** Segundo de la subida al coche (puerta y tripulación), o `null` para dejarlo listo para correr. Falso si aún no hay tripulación. */
  board(t: number | null, light?: number): boolean;
  /** Capó: de 0 (cerrado) a 1 (abierto del todo), con el motor a la vista. */
  openBonnet(amount: number): void;
  /** Carrocería y sus medidas, para colgar de ella lo que enseña el taller. */
  readonly body: { shell: THREE.Group; skin: THREE.Mesh; l: Loft; def: BodyDef };
  /** Sombra del sol sin mapa de sombras: dirección hacia el sol y cuánto oscurece. */
  setSun(dir: THREE.Vector3, strength: number): void;
  /** Deja ver a través del coche con una trama (1 = entero). Solo en los que acompañan en una repetición. */
  fade(amount: number): void;
  dispose(): void;
}

/** Perfil alar: borde de ataque redondeado y salida afilada (cuerda 1, envergadura 1). */
function airfoil(chord: number, span: number, camber: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const N = 12;
  const at = (t: number) => 4 * camber * t * (1 - t);
  const thick = (t: number) => 0.6 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4);
  for (let i = 0; i <= N; i++) s[i ? 'lineTo' : 'moveTo'](i / N, at(i / N) + thick(i / N));
  for (let i = N; i >= 0; i--) s.lineTo(i / N, at(i / N) - thick(i / N));
  // Cuerda hacia atrás (−z), invertido para cargar hacia abajo.
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 4 })
    .translate(0, 0, -0.5).scale(chord, -chord, span).rotateY(Math.PI / 2);
}

/** Ópticas con volumen: aro cromado y lente abombada, apoyados en la chapa allí donde las pinta cada modelo. */
function lampGeometry(skin: THREE.Mesh, lamps: Lamp[]) {
  const ray = new THREE.Raycaster();
  skin.updateMatrixWorld(true);
  const back = new THREE.Matrix4().copy(skin.matrixWorld).invert();
  const origin = new THREE.Vector3().setFromMatrixPosition(skin.matrixWorld);
  const out: THREE.BufferGeometry[] = [];
  const tint = (g: THREE.BufferGeometry, r: number, gr: number, b: number) => {
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [r, gr, b][i % 3]), 3));
    return g;
  };
  for (const { x, y, r, on } of lamps) {
    ray.set(new THREE.Vector3(origin.x + x, origin.y + y, origin.z + 4), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(skin, false)[0];
    if (!hit) continue;
    const at = hit.point.clone().applyMatrix4(back);
    // El faro mira más hacia delante que la chapa que lo rodea.
    const n = hit.face!.normal.clone().setZ(Math.abs(hit.face!.normal.z)).lerp(new THREE.Vector3(0, 0, 1), 0.55).normalize();
    const m = new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n), new THREE.Vector3(1, 1, 1));
    const dome = new THREE.SphereGeometry(r * 0.8, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.5);
    const ring = new THREE.TorusGeometry(r * 0.9, r * 0.13, 7, 22);
    for (const g of [on ? tint(dome, 0.82, 0.86, 0.9) : tint(dome, 0.3, 0.33, 0.36), tint(ring, 0.55, 0.58, 0.62)]) out.push(g.applyMatrix4(m));
  }
  const g = mergeGeometries(out) ?? new THREE.BufferGeometry();
  out.forEach((q) => q.dispose());
  return g;
}

/** El cristal se reconoce en el atlas por su mezcla única de brillo y metal (GLASS en body/types.ts). */
const DIRT = `
  uniform float dirt; uniform vec3 dirtColor; uniform vec4 dirtAt;
  float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float cloud(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // Polvo y barro: los bajos, lo que escupe cada rueda hacia atrás, la zaga entera y salpicaduras sueltas.
  float grime(vec3 p) {
    if (dirt < 0.004) return 0.0;
    float n = cloud(p * vec3(5.0, 7.0, 4.0)) * 0.6 + cloud(p * 19.0) * 0.4;
    float low = smoothstep(0.85, 0.12, p.y);
    float front = p.z - dirtAt.x + 0.46, back = p.z + dirtAt.x + 0.42;
    float spray = (exp(-front * front * 6.0) + exp(-back * back * 7.0)) * smoothstep(1.0, 0.25, p.y);
    float tail = smoothstep(dirtAt.y + 0.5, dirtAt.y, p.z) * smoothstep(1.5, 0.35, p.y);
    float film = (low * 0.6 + spray * 0.85 + tail * 0.8 + 0.1) * (0.25 + 1.3 * n);
    // Cada gota es redonda, de un tamaño y en un sitio distinto dentro de su celda.
    vec3 cell = floor(p * 62.0), spot = fract(p * 62.0) - 0.5;
    float size = hash3(cell + 7.0);
    spot -= (vec3(hash3(cell + 1.0), hash3(cell + 2.0), hash3(cell + 3.0)) - 0.5) * 0.5;
    float drops = step(0.97 - 0.2 * spray - 0.06 * low, hash3(cell)) * smoothstep(0.1 + 0.32 * size * size, 0.04 + 0.24 * size * size, length(spot)) * (low + spray + tail);
    return clamp(dirt * film * 1.25 + drops * smoothstep(0.05, 0.7, dirt) * 0.8, 0.0, 0.94);
  }`;

const IS_GLASS = `
  bool isGlass(vec4 s){ return s.g < 0.12 && abs(s.b - 0.65) < 0.1 && s.r > 0.9; }`;

/** Lo que se ve por los cristales y desde dentro: tripulación, salpicadero, jaula y remates, a medida de cada techo. */
function furnish(shell: THREE.Group, def: BodyDef, l: Loft, look: CarLook, kind: CabinKind, gone: () => boolean, track: <T extends { dispose(): void }>(x: T) => T, ready: (c: Crew) => void) {
  const header = def.screen[1];
  const light = cabinLight(def, l, shell);
  cabinTrim(shell, def, l, look, kind, light, track);
  loadCrew(look, kind, light, gone).then((c) => {
    if (!c) return;
    track(c);
    // El modelo es para un techo a 1,43 m y 0,60 m de media anchura.
    c.fit(l.rail(header - 0.3) / 0.6, (l.top(header - 0.35) - 0.02) / 1.41, header - 0.2);
    shell.add(c.mesh);
    ready(c);
  }, () => undefined);
}

/** Modelo 3D procedural, con origen en el centro de gravedad. `mate`: acompaña en una repetición conjunta, sin habitáculo. */
/** Cara de abajo del capó: chapa pintada, sin barniz, con su bastidor de refuerzo en aspa. */
function bonnetUnderside(color: string, sheet: THREE.BufferGeometry) {
  sheet.computeBoundingBox();
  const { min, max } = sheet.boundingBox!;
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.6), roughness: 0.55, envMapIntensity: 1.6, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: -1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.sheet = { value: new THREE.Vector4(max.x, min.z, max.z, 0) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFrame;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFrame = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFrame; uniform vec4 sheet;
        // Distancia al nervio más cercano: el marco y dos diagonales.
        float rib(vec2 p) {
          vec2 q = vec2(abs(p.x) / sheet.x, (p.y - sheet.y) / (sheet.z - sheet.y));
          float edge = min(min(1.0 - q.x - 0.06, q.y - 0.05), 0.95 - q.y);
          return min(abs(edge - 0.03) - 0.03, abs(q.x - abs(q.y - 0.5) * 1.5) * 0.55 - 0.035);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ribs = rib(vFrame.xz);
        float soft = fwidth(ribs) + 0.004;
        diffuseColor.rgb *= mix(0.42, 1.0, 1.0 - smoothstep(0.0, soft, ribs)) * (1.0 - 0.55 * smoothstep(0.02, 0.0, abs(ribs - 0.008)));`);
  };
  m.customProgramCacheKey = () => 'bajocapo';
  return m;
}

export function createCarMesh(spec: CarSpec, look: CarLook, ghost = false, detail = 1, mate = false): CarMesh {
  const def = BODIES[spec.body];
  const l = loft(def.shape);
  const group = new THREE.Group();
  const shell = new THREE.Group();
  // La carrocería se define desde el centro entre ejes y a ras de suelo.
  shell.position.set(0, -spec.cogHeight, spec.wheelbase * (0.5 - spec.weightFront));
  group.add(shell);
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const see = ghost ? { transparent: true, opacity: 0.28, depthWrite: false } : {};
  const veils: { m: THREE.Material; full: number }[] = [];
  const std = (color: THREE.ColorRepresentation, opts: THREE.MeshPhysicalMaterialParameters = {}) => {
    const m = track(new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0.2, ...see, ...(mate && { alphaHash: true }), ...opts }));
    veils.push({ m, full: m.opacity });
    return m;
  };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = shell) => {
    const mesh = new THREE.Mesh(track(geo), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = !ghost;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  const brake = { value: 0 };
  const crack = { value: 0 };
  const dead = { value: 0 };
  const grime = { dirt: { value: 0 }, dirtColor: { value: new THREE.Color('#8a7458') }, dirtAt: { value: new THREE.Vector4(def.shape.wheelbase / 2, l.z0, def.screen[0], def.screen[1]) } };
  const paint = std(ghost ? look.body : '#ffffff', { roughness: 0.32, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide });
  paint.shadowSide = THREE.BackSide; // con las dos caras, la chapa se haría sombra a sí misma
  let glass: THREE.MeshPhysicalMaterial | undefined;
  let disposed = false;
  let lamps: Lamp[] = [];
  let mouths: Mouth[] = [];
  let crew: Crew | undefined;
  if (!ghost) {
    const atlas = new Sheet(detail, !mate);
    paintBody(def, { sh: atlas, l, look }, WHEEL_RADIUS);
    lamps = atlas.lamps;
    mouths = atlas.mouths;
    const [map, surface, relief, glow] = atlas.textures().map(track);
    Object.assign(paint, {
      map, alphaTest: mate ? 0 : 0.5, roughnessMap: surface, metalnessMap: surface, clearcoatMap: surface, roughness: 1, metalness: 1,
      bumpMap: relief, bumpScale: 5, emissiveMap: glow, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1,
    });
    // Oclusión ambiental horneada en Blender para esta carrocería; hasta que llega, blanco.
    const shade = { value: track(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)) as THREE.Texture };
    shade.value.needsUpdate = true;
    new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}coches/${spec.body}.webp`).then((t) => {
      if (disposed) return t.dispose();
      shade.value = track(t);
    }, () => undefined);
    glass = std('#0b1013', { map, roughnessMap: surface, metalnessMap: surface, metalness: 0, roughness: 0.04, clearcoat: 0, transparent: true, opacity: mate ? 0.88 : 0.4, depthWrite: false, envMapIntensity: 1.5, alphaHash: false });
    glass.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, grime, { crack, screenAt: { value: new THREE.Vector2(def.screen[0], def.screen[1]) } });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vPlace;${IS_GLASS}${DIRT}${CRACKS}`)
        .replace('#include <map_fragment>', '')
        .replace('#include <roughnessmap_fragment>', 'if (!isGlass(texture2D(roughnessMap, vRoughnessMapUv))) discard;\nfloat roughnessFactor = roughness;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
        // De refilón el cristal refleja más de lo que deja ver.
        .replace('#include <opaque_fragment>', `diffuseColor.a = mix(diffuseColor.a, 1.0, pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0));
          diffuseColor.a = max(diffuseColor.a, min(1.0, dot(totalSpecular, vec3(0.4))));
          // Polvo en los cristales; en el parabrisas, los limpias dejan sus dos arcos limpios.
          float veil = clamp(dirt * (0.18 + 0.5 * cloud(vPlace * 9.0)) + grime(vPlace) * 0.35, 0.0, 0.8);
          if (vPlace.z > dirtAt.w - 0.05) {
            vec2 fan = vec2(vPlace.x, (vPlace.z - dirtAt.z) * 1.15);
            float arc = min(abs(length(fan - vec2(0.42, 0.06)) - 0.33), abs(length(fan - vec2(-0.18, 0.06)) - 0.33));
            veil *= smoothstep(0.2, 0.235, arc) * 0.9 + 0.1;
          }
          outgoingLight = mix(outgoingLight * diffuseColor.a, dirtColor * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * 40.0, veil) / max(0.001, mix(diffuseColor.a, 1.0, veil));
          diffuseColor.a = mix(diffuseColor.a, 1.0, veil);
          float broken = shatter(vPlace);
          outgoingLight = mix(outgoingLight, vec3(0.75, 0.8, 0.82) * (0.35 + 0.65 * saturate(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(20.0)))), broken * 0.85);
          diffuseColor.a = max(diffuseColor.a, broken * 0.85);
          #include <opaque_fragment>`);
    };
    paint.onBeforeCompile = (shader) => {
      shader.uniforms.brakeOn = brake;
      Object.assign(shader.uniforms, grime);
      shader.uniforms.shadeMap = shade;
      shader.uniforms.inner = { value: lining(cabinOf(spec.body), look) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float scar; varying float vScar; varying vec3 vPlace;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScar = scar; vPlace = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float brakeOn; uniform vec3 inner; uniform sampler2D shadeMap; varying float vScar; varying vec3 vPlace;${IS_GLASS}${DIRT}`)
        .replace('#include <map_fragment>', `if (isGlass(texture2D(roughnessMap, vRoughnessMapUv))) discard;
          #include <map_fragment>
          float shade = texture2D(shadeMap, vMapUv).r;
          // La pintura fotografiada es más honda que la de una paleta: gana saturación en las sombras.
          diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.22));
          diffuseColor.rgb *= mix(1.0, shade, 0.75);
          // Golpes: arañazos en imprimación y chapa ennegrecida donde más se ha hundido.
          float bare = smoothstep(0.02, 0.12, vScar);
          float worn = cloud(vPlace * vec3(9.0, 64.0, 9.0)) * 0.45 + cloud(vPlace * vec3(38.0, 230.0, 38.0)) * 0.3 + cloud(vPlace * 15.0) * 0.25;
          float scratch = smoothstep(0.0, 0.05, worn - (0.86 - bare * 0.42));
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - bare * 0.35), vec3(0.2, 0.2, 0.21), scratch * step(0.001, bare));
          float mud = grime(vPlace);
          diffuseColor.rgb = mix(diffuseColor.rgb, dirtColor * (0.75 + 0.5 * cloud(vPlace * 31.0)), mud);
          // Por dentro, la chapa lleva el color del habitáculo.
          if (!gl_FrontFacing) diffuseColor.rgb = inner * (0.45 + 0.35 * smoothstep(0.3, 1.0, vPlace.y));`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          material.clearcoat *= 1.0 - min(1.0, mud * 1.6);
          material.roughness = mix(material.roughness, 0.95, min(1.0, mud * 1.4));`)
        .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\nspecularShade = smoothstep(0.1, 0.75, shade) * (gl_FrontFacing ? 1.0 : 0.0);')
        .replace('void main() {', 'float specularShade = 1.0;\nvoid main() {')
        .replace('#include <opaque_fragment>', 'outgoingLight -= (totalSpecular + clearcoatSpecularDirect + clearcoatSpecularIndirect) * (1.0 - specularShade) * 0.8;\noutgoingLight = max(outgoingLight, vec3(0.0));\n#include <opaque_fragment>')
        .replace('#include <emissivemap_fragment>', `vec3 glow = texture2D(emissiveMap, vEmissiveMapUv).rgb;
          float red = step(glow.g * 3.0, glow.r) * glow.r;
          totalEmissiveRadiance = mix(glow * 1.5, vec3(1.0, 0.045, 0.02) * red * (0.16 + brakeOn * 3.2), step(0.02, red));`);
    };
  }
  const dark = std('#101214', { roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  const carbon = std('#17191c', { roughness: 0.36, metalness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.15, side: THREE.DoubleSide });
  const accent = std(look.accent, { roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide });

  const { shape } = def;
  const wb = shape.wheelbase / 2;
  const skin = add(shellGeometry(l, detail >= 1 && !mate && !ghost), paint);
  if (glass) {
    const panes = new THREE.Mesh(skin.geometry, glass);
    panes.renderOrder = 2;
    shell.add(panes);
    if (!mate) furnish(shell, def, l, look, cabinOf(spec.body), () => disposed, track, (c) => { crew = c; });
  }
  let front: ReturnType<typeof add> | undefined;
  if (lamps.length) {
    const yellow = look.extras?.includes('faros');
    const optic = std(yellow ? '#ffd24a' : '#d8dde2', { roughness: 0.06, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02, vertexColors: true, emissive: yellow ? '#ffb928' : '#fff1d2', emissiveIntensity: 0.75 });
    // Solo brilla la lente encendida, no el aro ni los antiniebla apagados.
    optic.onBeforeCompile = (shader) => {
      shader.uniforms.dead = dead;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSide;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = position.x;');
      // Un faro roto: ni luz ni reflejo, el hueco negro.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float dead; varying float vSide;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float out_ = vColor.r > 0.7 || vColor.r < 0.4 ? step(0.5, dead) * max(step(vSide, 0.0), step(1.5, dead)) : 0.0;
          diffuseColor.rgb *= 1.0 - 0.93 * out_;`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= (1.0 - out_) * smoothstep(0.7, 0.8, vColor.r) * pow(saturate(dot(normal, vec3(0.0, 0.0, 1.0))), 2.0);');
    };
    front = add(lampGeometry(skin, lamps), optic);
  }
  const flares = flareGeometry(l, WHEEL_RADIUS);
  const sheet = [skin];
  // Los faros se hunden con la chapa que los sujeta.
  if (front) sheet.push(front);
  if (mouths.length) sheet.push(add(mouthGeometry(l, mouths), std('#ffffff', { roughness: 0.5, metalness: 0.1, vertexColors: true, side: THREE.DoubleSide })));
  if (flares.getAttribute('position').count) sheet.push(add(flares, paint));

  // Pasos de rueda: medio cilindro oscuro cerrado por dentro, y fondo plano.
  const arch = shape.arch.r;
  for (const z of [wb, -wb]) {
    for (const side of [1, -1]) {
      const depth = 0.42;
      const x = side * (l.half(z) - 0.02 - depth / 2);
      add(new THREE.CylinderGeometry(arch + 0.012, arch + 0.012, depth, 28, 1, true, -Math.PI * 0.56, Math.PI * 1.12).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), dark, x, WHEEL_RADIUS, z);
      add(new THREE.CircleGeometry(arch + 0.012, 24, -0.3, Math.PI + 0.6), dark, x - (side * depth) / 2, WHEEL_RADIUS, z).rotation.y = (side * Math.PI) / 2;
    }
  }
  const floor = (z0: number, z1: number, w: number) => add(box(w * 2, 0.02, z1 - z0), dark, 0, l.bottom((z0 + z1) / 2) + 0.015, (z0 + z1) / 2);
  floor(-wb + arch, wb - arch, l.half(0) * 0.92);
  floor(l.z0 + 0.12, -wb - arch, l.half(l.z0) * 0.95);
  floor(wb + arch, l.z1 - 0.12, l.half(l.z1) * 1.1);
  floor(-wb - arch, -wb + arch, 0.44);
  floor(wb - arch, wb + arch, 0.44);

  // Faldones y labio delantero que sigue la planta del paragolpes.
  for (const side of [1, -1]) add(box(0.05, 0.075, 2 * (wb - arch) - 0.06), carbon, side * (l.skin(0, l.bottom(0) + 0.04) - 0.005), l.bottom(0) + 0.03, 0);
  let edge: ReturnType<typeof add> | undefined;
  {
    const lip = new THREE.Shape();
    const pts: [number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const z = l.z1 - 0.34 + (0.34 * i) / 10;
      pts.push([l.skin(z, l.bottom(z) + 0.05) + 0.02, z + 0.035]);
    }
    lip.moveTo(pts[0][0], pts[0][1]);
    pts.slice(1).forEach(([x, z]) => lip.lineTo(x, z));
    lip.lineTo(0, l.z1 + shape.bulge[1] + 0.045);
    pts.slice().reverse().forEach(([x, z]) => lip.lineTo(-x, z));
    edge = add(new THREE.ExtrudeGeometry(lip, { depth: 0.018, bevelEnabled: false }).rotateX(Math.PI / 2), carbon, 0, l.bottom(l.z1) + 0.022, 0);
    sheet.push(edge);
  }
  // Faldillas de rally detrás de cada rueda.
  if (look.extras?.includes('faldillas')) {
    for (const z of [wb, -wb]) for (const side of [1, -1]) add(box(0.25, 0.27, 0.012), accent, side * (l.half(z) - 0.13), 0.2, z - arch - 0.02).rotation.x = 0.12;
  }
  // Parrilla de cuatro focos sobre el morro, atornillada a una barra.
  if (look.extras?.includes('focos')) {
    const z = l.z1 - 0.4;
    const reach = Math.min(0.46, l.rail(z) - 0.14);
    const y = l.top(z) + 0.1;
    add(new THREE.CylinderGeometry(0.011, 0.011, reach * 2 + 0.06, 8).rotateZ(Math.PI / 2), carbon, 0, y - 0.045, z - 0.07);
    const glassy = std('#aab3b9', { roughness: 0.12, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.02 });
    const bulb = std('#fff6de', { roughness: 0.3, emissive: new THREE.Color('#fff0c8'), emissiveIntensity: 0.6 });
    for (let i = 0; i < 4; i++) {
      const x = reach * (1 - (2 * i) / 3);
      const foot = l.top(z - 0.07) - 0.01;
      add(box(0.018, y - 0.04 - foot, 0.026), carbon, x, (y - 0.04 + foot) / 2, z - 0.07);
      const cup = new THREE.LatheGeometry([[0, -0.1], [0.04, -0.095], [0.07, -0.05], [0.078, 0], [0.078, 0.008], [0.068, 0.008], [0.066, 0]].map(([r, h]) => new THREE.Vector2(r, h)), 20).rotateX(Math.PI / 2);
      add(cup, dark, x, y, z);
      // Reflector hundido con la lámpara en el centro.
      add(new THREE.LatheGeometry([[0.067, 0.004], [0.05, -0.022], [0.016, -0.036]].map(([r, h]) => new THREE.Vector2(r, h)), 20).rotateX(Math.PI / 2), glassy, x, y, z);
      add(new THREE.SphereGeometry(0.021, 12, 8), bulb, x, y, z - 0.026);
    }
  }
  // Difusor.
  for (let i = -2; i <= 2; i++) add(box(0.014, 0.12, 0.24), carbon, i * 0.2, l.bottom(l.z0) - 0.03, l.z0 + 0.12);

  // Alerón.
  const { wing } = def;
  const plane = (y: number, z: number, chord: number, tilt: number, m: THREE.Material) => {
    const blade = add(airfoil(chord, wing.span, 0.07), m, 0, y, z);
    blade.rotation.x = tilt;
    return blade;
  };
  const endplate = (y: number, z: number, h: number, chord: number) => {
    const s = new THREE.Shape();
    s.moveTo(0.02, -h * 0.35).lineTo(0.05, h * 0.42).quadraticCurveTo(0.05, h * 0.5, 0, h * 0.5).lineTo(-chord * 0.95, h * 0.62).lineTo(-chord * 1.05, -h * 0.2).quadraticCurveTo(-chord * 0.6, -h * 0.55, 0.02, -h * 0.35);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: false }).rotateY(-Math.PI / 2);
    for (const side of [1, -1]) add(side > 0 ? g : g.clone(), accent, side * (wing.span / 2) + (side > 0 ? 0.016 : 0), y, z);
  };
  const strut = (x: number, y0: number, z0: number, y1: number, z1: number, chord: number) => {
    const s = new THREE.Shape([new THREE.Vector2(z0, y0), new THREE.Vector2(z1, y1), new THREE.Vector2(z1 - chord, y1), new THREE.Vector2(z0 - chord * 1.25, y0)]);
    add(new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: false }).rotateY(-Math.PI / 2), carbon, x + 0.009, 0, 0);
  };
  if (wing.kind === 'rally2') {
    plane(wing.y, wing.z + 0.06, wing.chord, 0.1, accent);
    plane(wing.y - 0.115, wing.z + 0.02, wing.chord * 0.72, 0.2, carbon);
    endplate(wing.y - 0.07, wing.z + 0.06, 0.24, wing.chord);
    for (const x of [0.3, -0.3]) strut(x, l.top(wing.z + 0.2) - 0.03, wing.z + 0.26, wing.y - 0.02, wing.z + 0.02, 0.16);
  } else if (wing.kind === 'techo') {
    plane(wing.y, wing.z + 0.14, wing.chord, 0.12, paint.map ? accent : paint);
    for (const x of [wing.span / 2, -wing.span / 2]) add(box(0.014, 0.075, wing.chord * 0.9), carbon, x, wing.y - 0.02, wing.z + 0.02);
  } else {
    const high = wing.kind === 'alto';
    plane(wing.y, wing.z + 0.12, wing.chord, 0.08, accent);
    for (const side of [1, -1]) {
      if (high) strut(side * wing.span * 0.42, l.top(wing.z) - 0.02, wing.z + 0.1, wing.y, wing.z + 0.08, 0.17);
      else {
        // Montantes que bajan en curva hasta la tapa del maletero.
        strut(side * (wing.span / 2 - 0.02), l.top(wing.z) - 0.03, wing.z + 0.18, wing.y + 0.005, wing.z + 0.11, wing.chord * 0.92);
      }
    }
  }

  // Toma de aire del techo, antena y limpiaparabrisas.
  const [cowl, header] = def.screen;
  if (def.scoop) {
    const z = header - 0.36;
    const s = new THREE.Shape().moveTo(0.16, 0).lineTo(0.13, 0.07).quadraticCurveTo(0.1, 0.085, 0.02, 0.075).lineTo(-0.2, 0.004).lineTo(-0.2, 0);
    add(new THREE.ExtrudeGeometry(s, { depth: 0.36, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 2 }).translate(0, 0, -0.18).rotateY(-Math.PI / 2), carbon, 0, l.top(z) - 0.004, z);
    add(new THREE.PlaneGeometry(0.33, 0.048), dark, 0, l.top(z) + 0.04, z + 0.166).rotation.x = -0.35;
  }
  if (def.hoodScoop) {
    const z = def.hoodScoop;
    const s = new THREE.Shape().moveTo(0.12, -0.03).lineTo(0.1, 0.075).quadraticCurveTo(0.08, 0.095, 0, 0.09).lineTo(-0.32, 0.02).lineTo(-0.32, -0.03);
    const hood = std(look.body, { roughness: 0.32, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide });
    add(new THREE.ExtrudeGeometry(s, { depth: 0.46, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.035, bevelSegments: 3 }).translate(0, 0, -0.23).rotateY(-Math.PI / 2), hood, 0, l.top(z) - 0.005, z).name = 'capo';
    const lip = add(new THREE.PlaneGeometry(0.43, 0.06), dark, 0, l.top(z) + 0.042, z + 0.137);
    lip.rotation.x = -0.2;
    lip.name = 'capo';
  }
  add(new THREE.CylinderGeometry(0.003, 0.006, 0.42, 5), dark, -0.28, l.top(-0.9) + 0.18, -0.95).rotation.x = -0.45;
  if (look.extras?.includes('banderin')) {
    // Banderín canario en la punta, ondeado por la marcha.
    const flag = new THREE.PlaneGeometry(0.27, 0.15, 12, 1).translate(-0.135, 0, 0);
    const at = flag.getAttribute('position');
    const [white, blue, yellow] = ['#f4f4f0', '#0768a9', '#ffcc00'].map((c) => new THREE.Color(c));
    for (let i = 0; i < at.count; i++) at.setZ(i, Math.sin(at.getX(i) * 26) * 0.02 * Math.min(1, -at.getX(i) * 9));
    flag.computeVertexNormals();
    const g = flag.toNonIndexed();
    flag.dispose();
    const px = g.getAttribute('position');
    const cols = new Float32Array(px.count * 3);
    for (let i = 0; i < px.count; i += 3) {
      const mid = (px.getX(i) + px.getX(i + 1) + px.getX(i + 2)) / 3;
      const c = mid > -0.09 ? white : mid > -0.18 ? blue : yellow;
      for (let k = 0; k < 3; k++) c.toArray(cols, (i + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    add(g, std('#ffffff', { vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide }), -0.28, l.top(-0.9) + 0.3, -1.045).rotation.y = -Math.PI / 2;
  }
  for (const x of [0.32, -0.16]) {
    const z = cowl - 0.09;
    const slope = Math.atan2(l.top(z - 0.3) - l.top(z), 0.3);
    const arm = add(box(0.55, 0.012, 0.014), dark, x, l.top(z) + 0.016, z);
    arm.rotation.set(slope, 0.1, 0);
  }

  // Retrovisores.
  const silver = std('#d5dde2', { roughness: 0.03, metalness: 1 });
  const [mz, my] = def.mirror;
  for (const side of [1, -1]) {
    const x = side * (l.skin(mz, l.belt(mz)) + 0.115);
    const cover = new THREE.CapsuleGeometry(0.058, 0.085, 6, 16).rotateZ(Math.PI / 2).scale(1, 0.95, 0.82);
    // La carcasa se corta a plano por detrás, donde va el cristal.
    const at = cover.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setZ(i, Math.max(at.getZ(i), -0.03));
    cover.computeVertexNormals();
    const mark = shell.children.length;
    add(cover, accent, x, my + 0.015, mz);
    const oval = (k: number) => new THREE.ShapeGeometry(new THREE.Shape().absellipse(0, 0, 0.092 * k, 0.049 * k, 0, Math.PI * 2), 14).rotateY(Math.PI);
    add(oval(1), dark, x, my + 0.015, mz - 0.0315);
    add(oval(0.9), silver, x, my + 0.015, mz - 0.0335);
    add(box(0.12, 0.022, 0.05), carbon, x - side * 0.09, my - 0.035, mz + 0.005).rotation.z = side * 0.35;
    if (side > 0) for (const o of shell.children.slice(mark)) Object.assign(o, { name: 'espejo', userData: { mirror: true } });
  }

  // Escapes y argollas de remolque.
  for (const e of def.exhaust) {
    for (const dx of e.twin ? [-0.045, 0.045] : [0]) {
      add(new THREE.CylinderGeometry(0.036, 0.036, 0.16, 18, 1, true).rotateX(Math.PI / 2), std('#8d8a86', { roughness: 0.3, metalness: 0.95, side: THREE.DoubleSide }), e.x + dx, e.y, l.z0 - 0.02).name = 'escape';
      add(new THREE.CircleGeometry(0.035, 16).rotateY(Math.PI), dark, e.x + dx, e.y, l.z0 - 0.03).name = 'escape';
    }
  }
  const strap = std('#d21f1a', { roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  add(new THREE.TorusGeometry(0.035, 0.008, 6, 14, Math.PI * 1.5), strap, 0.4, l.bottom(l.z0) + 0.13, l.z0 - 0.03).rotation.y = Math.PI / 2;

  // Lo que no se mueve ni se abolla va junto: un dibujo por material en vez de uno por pieza.
  for (const m of [dark, carbon, accent]) {
    const parts = shell.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material === m && !o.name && !sheet.includes(o));
    if (parts.length < 2) continue;
    const flat = parts.map((o) => {
      o.updateMatrix();
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      return g.applyMatrix4(o.matrix);
    });
    add(mergeGeometries(flat), m);
    flat.forEach((g) => g.dispose());
    shell.remove(...parts);
  }

  const { wheels, rubber, rim, steel } = createWheels(def.spokes, look.rims, ghost, std, track, look.extras?.includes('pinzas') ? '#f0b400' : undefined);
  group.add(...wheels);
  const wrecked: Wreckage | null = ghost ? null : wreckage(shell, wheels, edge, steel, spec.wheelbase, { crack, dead });
  const shade = ghost ? null : groundShadow(l, spec.wheelbase, [def.screen[0] - 2.3, def.screen[0] - 0.35], shell.position.z, wheels);
  if (shade) {
    track(shade.mesh.geometry);
    veils.push({ m: track(shade.material), full: 1 });
    shade.mesh.name = 'suelo';
    group.add(shade.mesh);
  }

  let hits = 0;
  const strike: CarMesh['dent'] = (x, z, dx, dz, depth) => {
    // El punto llega sobre una caja alrededor del coche: se lleva a la chapa real.
    const along = Math.min(l.z1 - 0.05, Math.max(l.z0 + 0.05, z - shell.position.z));
    const half = l.skin(along, 0.5);
    const at = new THREE.Vector3(Math.min(half, Math.max(-half, x)), 0.5, along);
    hits++;
    for (const m of sheet) dent(m.geometry, m.position, at, new THREE.Vector3(dx, 0, dz), depth, hits * 1.9);
  };

  const tread = new THREE.Color();
  const setDirt: CarMesh['setDirt'] = (amount, color) => {
    grime.dirt.value = amount;
    if (color) grime.dirtColor.value.copy(color);
    // La goma y la llanta se tiñen enteras: giran demasiado deprisa para ver manchas.
    rubber.color.copy(tread.set('#ffffff').lerp(tint.copy(grime.dirtColor.value).multiplyScalar(4.5), Math.min(0.75, amount * 0.9)));
    rim.color.copy(tread.set(look.rims).lerp(grime.dirtColor.value, Math.min(0.6, amount * 0.7)));
    rim.roughness = 0.28 + amount * 0.5;
    rim.clearcoat = 0.8 * (1 - amount);
  };
  const tint = new THREE.Color();

  // Ojos del piloto (el habitáculo se ajusta a cada techo), base del parabrisas, morro y aleta delantera izquierda.
  const roof = (l.top(header - 0.35) - 0.02) / 1.41;
  // A medio capó, por delante de la toma de aire si la hay: se ve el morro y nada de lo que hay debajo.
  const hoodAt = Math.max(cowl + (l.z1 - cowl) * 0.4, (def.hoodScoop ?? -9) + 0.2);
  const mounts: Mounts = {
    eye: new THREE.Vector3((0.36 * l.rail(header - 0.3)) / 0.6, 1.135 * roof, header - 0.2 - 0.25),
    hood: new THREE.Vector3(0, l.top(hoodAt) + 0.24, hoodAt),
    bumper: new THREE.Vector3(0, 0.55, l.z1 + 0.12),
    side: new THREE.Vector3(l.half(-wb + 0.5) + 0.5, 0.62, -wb + 0.55),
  };
  for (const v of Object.values(mounts) as THREE.Vector3[]) v.add(shell.position);

  // La puerta solo existe suelta mientras suben: después vuelve la chapa de una pieza.
  let open: { group: THREE.Group; done(): void } | null = null;
  const board: CarMesh['board'] = (t, light) => {
    if (!crew || !glass) return false;
    const angle = crew.board(t, light);
    const bar = shell.getObjectByName('barra');
    if (bar) bar.visible = angle < 0.02;
    if (t !== null && !open) {
      const { door, rest, hinge } = cutDoor(skin.geometry, def, l);
      const g = new THREE.Group();
      g.position.copy(hinge);
      shell.add(g);
      door.translate(-hinge.x, -hinge.y, -hinge.z);
      const leaf = new THREE.Mesh(door, paint);
      leaf.castShadow = leaf.receiveShadow = true;
      const pane = new THREE.Mesh(door, glass);
      pane.renderOrder = 2;
      g.add(leaf, pane);
      const pieces = shell.children.filter((o) => o.name === 'espejo');
      for (const o of pieces) g.attach(o);
      const twins = shell.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.geometry === skin.geometry && o !== skin);
      const whole = skin.geometry;
      const wear = (x: THREE.BufferGeometry) => { skin.geometry = x; for (const o of twins) o.geometry = x; };
      wear(rest);
      shell.updateWorldMatrix(true, true);
      crew.mesh.worldToLocal(shell.localToWorld(crew.hinge.copy(hinge)));
      crew.board(t, light);
      open = { group: g, done: () => { wear(whole); g.rotation.y = 0; g.updateMatrixWorld(); for (const o of pieces) shell.attach(o); shell.remove(g); door.dispose(); rest.dispose(); } };
    }
    if (open) open.group.rotation.y = -angle;
    if (open && t === null) {
      open.done();
      open = null;
    }
    return true;
  };

  // El capó, como la puerta: solo se corta la chapa mientras está abierto.
  let raised: { leaf: THREE.Group; prop: THREE.Object3D; done(): void } | null = null;
  const openBonnet: CarMesh['openBonnet'] = (amount) => {
    if (amount > 0.001 && !raised) {
      // Con focos sobre el morro, el capó acaba antes de su barra.
      const front = l.z1 - (look.extras?.includes('focos') ? 0.52 : 0.17);
      const { bonnet, rest, hinge } = cutBonnet(skin.geometry, def, l, front);
      bonnet.translate(-hinge.x, -hinge.y, -hinge.z);
      const leaf = new THREE.Group();
      leaf.position.copy(hinge);
      const sheetMetal = new THREE.Mesh(bonnet, paint);
      const under = bonnetUnderside(look.body, bonnet);
      const lining = new THREE.Mesh(bonnet, under);
      sheetMetal.castShadow = sheetMetal.receiveShadow = true;
      leaf.add(sheetMetal, lining);
      shell.add(leaf);
      const pieces = shell.children.filter((o) => o.name === 'capo');
      for (const o of pieces) leaf.attach(o);
      const bay = engineBay(l, def.screen[0] + 0.05, front);
      shell.add(bay.group);
      const twins = shell.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.geometry === skin.geometry && o !== skin);
      const whole = skin.geometry;
      const wear = (x: THREE.BufferGeometry) => { skin.geometry = x; for (const o of twins) o.geometry = x; };
      wear(rest);
      raised = { leaf, prop: bay.prop, done: () => {
        wear(whole);
        leaf.rotation.x = 0;
        leaf.updateMatrixWorld();
        for (const o of pieces) shell.attach(o);
        shell.remove(leaf, bay.group);
        bay.dispose();
        under.dispose();
        bonnet.dispose();
        rest.dispose();
      } };
    }
    if (!raised) return;
    raised.leaf.rotation.x = -0.95 * amount;
    raised.prop.visible = amount > 0.97;
    if (amount <= 0.001) {
      raised.done();
      raised = null;
    }
  };

  let veil = 1;
  const fade: CarMesh['fade'] = (amount) => {
    if (Math.abs(amount - veil) < 0.004) return;
    // Un coche a medio ver no debe dejar en el suelo una sombra entera.
    if ((amount > 0.6) !== (veil > 0.6)) group.traverse((o) => { if (o !== group) o.castShadow = amount > 0.6 && !(o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial); });
    veil = amount;
    for (const { m, full } of veils) m.opacity = full * amount;
  };
  return { group, wheels, mounts, setDirt, fade, board, openBonnet, body: { shell, skin, l, def }, setSun: (dir, strength) => shade?.setSun(dir, strength), get crew() { return crew; }, setBrake: (on) => { brake.value = on ? 1 : 0; }, dent: strike, wreck: (w) => wrecked?.show(w), dispose: () => {
    disposed = true;
    open?.done();
    raised?.done();
    disposables.forEach((d) => d.dispose());
  } };
}

/** Abolladuras que corresponden a un estado mecánico: lo que se ve cuadra con lo que se conduce. */
export function showWear(car: CarMesh, w: Wear) {
  const hits: [Part, number, number, number, number, number][] = [
    ['radiador', 0, 2, 0, -1, 0.17], ['motor', 0.3, 2, 0, -1, 0.17], ['direccion', -0.7, 1.9, 0.2, -0.98, 0.2],
    ['suspension_del', 0.85, 1.1, -1, 0, 0.15], ['frenos_del', -0.85, 1.2, 1, 0, 0.08], ['suspension_tra', -0.85, -1.2, 1, 0, 0.15],
    ['frenos_tra', 0.85, -1.3, -1, 0, 0.08], ['transmision', 0.3, -2, 0, 1, 0.17],
    ['carroceria', -0.85, 0.1, 1, 0, 0.12], ['carroceria', 0.5, -2, 0, 1, 0.12],
  ];
  for (const [part, x, z, dx, dz, depth] of hits) if (wearStage(w[part]) > 0) car.dent(x, z, dx, dz, w[part] * depth);
  car.wreck(w);
}
