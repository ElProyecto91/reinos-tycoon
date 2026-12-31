import * as THREE from 'three';
import type { CarSpec } from '../../data/cars';
import { dent } from './body/dent';
import { flareGeometry, loft, shellGeometry, type Loft } from './body/loft';
import { BODIES } from './body/models';
import { Sheet } from './body/sheet';
import { paintBody, type BodyDef, type Look } from './body/types';
import { WHEEL_RADIUS } from './vehicleSim';

export type CarLook = Look;

export interface CarMesh {
  group: THREE.Group;
  /** Orden: delantera izq, delantera der, trasera izq, trasera der. */
  wheels: THREE.Group[];
  setBrake(on: boolean): void;
  /** Hunde la chapa en un punto (ejes del coche, origen en el centro de gravedad). */
  dent(x: number, z: number, dx: number, dz: number, depth: number): void;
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

/** Dibujo de la llanta visto de frente (radio exterior 1). */
function rimShape(kind: BodyDef['spokes']): THREE.Shape {
  const s = new THREE.Shape().absarc(0, 0, 1, 0, Math.PI * 2, false);
  const n = kind === 'cinco' ? 5 : kind === 'diez' ? 10 : 16;
  const arm = kind === 'cinco' ? 0.27 : kind === 'diez' ? 0.13 : 0.075;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const half = Math.PI / n;
    const at = (r: number, k: number) => {
      const w = half - Math.asin(Math.min(0.95, (arm * (1.15 - 0.3 * r)) / 2 / r));
      return new THREE.Vector2(Math.cos(a + k * w) * r, Math.sin(a + k * w) * r);
    };
    const hole = new THREE.Path();
    const r0 = Math.min(0.62, Math.max(0.27, (arm * 1.25 * n) / (Math.PI * 2)));
    const pts = [at(r0, -0.9), at(0.55, -1), at(0.89, -1), at(0.905, -0.5), at(0.91, 0), at(0.905, 0.5), at(0.89, 1), at(0.55, 1), at(r0, 0.9)];
    hole.setFromPoints(pts.filter((p, k) => !(r0 >= 0.55 && (k === 1 || k === 7)) && Number.isFinite(p.x)));
    hole.closePath();
    s.holes.push(hole);
  }
  return s;
}

/** El cristal se reconoce en el atlas por su mezcla única de brillo y metal (GLASS en body/types.ts). */
const IS_GLASS = `
  bool isGlass(vec4 s){ return s.g < 0.12 && abs(s.b - 0.65) < 0.1 && s.r > 0.9; }`;

interface Interior {
  p: number[];
  n: number[];
  c: number[];
  i: number[];
}

let interior: Promise<Interior> | undefined;
const loadInterior = () => (interior ??= fetch(`${import.meta.env.BASE_URL}coches/interior.json`).then((r) => {
  if (!r.ok) throw new Error(`interior.json: ${r.status}`);
  return r.json() as Promise<Interior>;
}).catch((e: unknown) => {
  interior = undefined; // se vuelve a intentar con el siguiente coche
  throw e;
}));

/** Mono y casco del color elegido, conservando las sombras pintadas en Blender. */
function dress(d: Interior, look: CarLook): number[] {
  if (!look.suit && !look.helmet) return d.c;
  const out = d.c.slice();
  const suit = look.suit && new THREE.Color(look.suit);
  const helmet = look.helmet && new THREE.Color(look.helmet);
  for (let i = 0; i < out.length; i += 3) {
    const [r, g, b] = [out[i], out[i + 1], out[i + 2]];
    const light = (r + g + b) / 3;
    // El mono es lo único azulado del modelo; el casco, lo claro por encima de los hombros.
    const paint = b > r * 1.9 && b > 0.03 ? suit && { c: suit, k: b / 0.07 } : light > 0.1 && d.p[i + 1] > 0.95 ? helmet && { c: helmet, k: light / 0.6 } : null;
    if (paint) [out[i], out[i + 1], out[i + 2]] = [paint.c.r, paint.c.g, paint.c.b].map((v) => v * Math.min(1.1, paint.k));
  }
  return out;
}

/** Lo que se ve por los cristales: tripulación y baquets modelados en Blender, y la jaula, a medida de cada techo. */
function furnish(shell: THREE.Group, def: BodyDef, l: Loft, look: CarLook, gone: () => boolean, track: <T extends { dispose(): void }>(x: T) => T) {
  const header = def.screen[1];
  const z0 = header - 0.62; // arco principal, tras los asientos
  const top = (z: number) => new THREE.Vector3(l.rail(z) - 0.075, l.railY(z) - 0.075, z);
  const sill = (z: number) => new THREE.Vector3(l.skin(z, l.belt(z)) - 0.12, l.belt(z) - 0.02, z);
  const cage: THREE.BufferGeometry[] = [];
  const tube = (...points: THREE.Vector3[]) => cage.push(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.12), (points.length - 1) * 5, 0.021, 7)));
  const flip = (v: THREE.Vector3) => new THREE.Vector3(-v.x, v.y, v.z);
  const low = new THREE.Vector3(sill(z0).x, 0.3, z0);
  tube(low, sill(z0), top(z0), flip(top(z0)), flip(sill(z0)), flip(low));
  tube(low, flip(top(z0)));
  tube(flip(low), top(z0));
  const back = new THREE.Vector3(0.45, l.belt(def.back[0]) - 0.22, def.back[0] + 0.25);
  for (const side of [(v: THREE.Vector3) => v, flip]) {
    // Montante del parabrisas, larguero del techo y apoyo trasero.
    tube(side(sill(def.screen[0] - 0.22)), side(top(header - 0.02)), side(top(z0)));
    tube(side(top(z0)), side(back));
    tube(side(sill(def.screen[0] - 0.22)), side(low));
  }
  tube(top(header - 0.02), flip(top(header - 0.02)));
  const steel = track(new THREE.MeshStandardMaterial({ color: '#c9ccd0', roughness: 0.45, metalness: 0.1 }));
  for (const g of cage) shell.add(new THREE.Mesh(g, steel));

  loadInterior().then((d) => {
    if (gone()) return;
    const g = track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(dress(d, look), 3));
    g.setIndex(d.i);
    const crew = new THREE.Mesh(g, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })));
    // El modelo es para un techo a 1,43 m y 0,60 m de media anchura.
    crew.scale.set(l.rail(header - 0.3) / 0.6, (l.top(header - 0.35) - 0.02) / 1.41, 1);
    crew.position.z = header - 0.2;
    shell.add(crew);
  }, () => undefined);
}

/** Modelo 3D procedural, con origen en el centro de gravedad. */
export function createCarMesh(spec: CarSpec, look: CarLook, ghost = false, detail = 1): CarMesh {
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
  const std = (color: THREE.ColorRepresentation, opts: THREE.MeshPhysicalMaterialParameters = {}) =>
    track(new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0.2, ...see, ...opts }));
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = shell) => {
    const mesh = new THREE.Mesh(track(geo), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = !ghost;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  const brake = { value: 0 };
  const paint = std(ghost ? look.body : '#ffffff', { roughness: 0.32, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide });
  paint.shadowSide = THREE.BackSide; // con las dos caras, la chapa se haría sombra a sí misma
  let glass: THREE.MeshPhysicalMaterial | undefined;
  let disposed = false;
  if (!ghost) {
    const atlas = new Sheet(detail);
    paintBody(def, { sh: atlas, l, look }, WHEEL_RADIUS);
    const [map, surface, relief, glow] = atlas.textures().map(track);
    Object.assign(paint, {
      map, alphaTest: 0.5, roughnessMap: surface, metalnessMap: surface, clearcoatMap: surface, roughness: 1, metalness: 1,
      bumpMap: relief, bumpScale: 5, emissiveMap: glow, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1,
    });
    // Oclusión ambiental horneada en Blender para esta carrocería; hasta que llega, blanco.
    const shade = { value: track(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)) as THREE.Texture };
    shade.value.needsUpdate = true;
    new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}coches/${spec.body}.webp`).then((t) => {
      if (disposed) return t.dispose();
      shade.value = track(t);
    }, () => undefined);
    glass = std('#0b1013', { map, roughnessMap: surface, metalnessMap: surface, metalness: 0, roughness: 0.04, clearcoat: 0, transparent: true, opacity: 0.4, depthWrite: false, envMapIntensity: 1.5 });
    glass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${IS_GLASS}`)
        .replace('#include <map_fragment>', '')
        .replace('#include <roughnessmap_fragment>', 'if (!isGlass(texture2D(roughnessMap, vRoughnessMapUv))) discard;\nfloat roughnessFactor = roughness;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
        // De refilón el cristal refleja más de lo que deja ver.
        .replace('#include <opaque_fragment>', `diffuseColor.a = mix(diffuseColor.a, 1.0, pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0));
          diffuseColor.a = max(diffuseColor.a, min(1.0, dot(totalSpecular, vec3(0.4))));
          #include <opaque_fragment>`);
    };
    paint.onBeforeCompile = (shader) => {
      shader.uniforms.brakeOn = brake;
      shader.uniforms.shadeMap = shade;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float scar; varying float vScar; varying vec3 vPlace;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScar = scar; vPlace = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float brakeOn; uniform sampler2D shadeMap; varying float vScar; varying vec3 vPlace;${IS_GLASS}
          float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
        .replace('#include <map_fragment>', `if (isGlass(texture2D(roughnessMap, vRoughnessMapUv))) discard;
          #include <map_fragment>
          float shade = texture2D(shadeMap, vMapUv).r;
          diffuseColor.rgb *= mix(1.0, shade, 0.75);
          // Golpes: arañazos en imprimación y chapa ennegrecida donde más se ha hundido.
          float bare = smoothstep(0.02, 0.12, vScar);
          float scratch = step(1.0 - bare * 0.75, grain(vPlace * vec3(46.0, 210.0, 46.0)) * 0.6 + grain(vPlace * vec3(9.0, 60.0, 9.0)) * 0.4 + bare * 0.1);
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - bare * 0.35), vec3(0.2, 0.2, 0.21), scratch * step(0.001, bare));
          // Por dentro, la chapa va pintada de gris oscuro.
          if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.022);`)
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
  const steel = std('#a9afb5', { roughness: 0.25, metalness: 0.95 });

  const { shape } = def;
  const wb = shape.wheelbase / 2;
  const skin = add(shellGeometry(l), paint);
  if (glass) {
    const panes = new THREE.Mesh(skin.geometry, glass);
    panes.renderOrder = 2;
    shell.add(panes);
    furnish(shell, def, l, look, () => disposed, track);
  }
  const flares = flareGeometry(l, WHEEL_RADIUS);
  const sheet = [skin];
  if (flares.getAttribute('position').count) sheet.push(add(flares, paint));

  // Pasos de rueda: medio cilindro oscuro cerrado por dentro, y fondo plano.
  const arch = shape.arch.r;
  for (const z of [wb, -wb]) {
    for (const side of [1, -1]) {
      const depth = 0.42;
      const x = side * (l.half(z) - 0.02 - depth / 2);
      add(new THREE.CylinderGeometry(arch + 0.012, arch + 0.012, depth, 28, 1, true, -Math.PI * 0.56, Math.PI * 1.12).rotateZ(Math.PI / 2).rotateX(Math.PI), dark, x, WHEEL_RADIUS, z);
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
    sheet.push(add(new THREE.ExtrudeGeometry(lip, { depth: 0.018, bevelEnabled: false }).rotateX(Math.PI / 2), carbon, 0, l.bottom(l.z1) + 0.022, 0));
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
    add(new THREE.ExtrudeGeometry(s, { depth: 0.46, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.035, bevelSegments: 3 }).translate(0, 0, -0.23).rotateY(-Math.PI / 2), hood, 0, l.top(z) - 0.005, z);
    add(new THREE.PlaneGeometry(0.43, 0.06), dark, 0, l.top(z) + 0.042, z + 0.137).rotation.x = -0.2;
  }
  add(new THREE.CylinderGeometry(0.003, 0.006, 0.42, 5), dark, -0.28, l.top(-0.9) + 0.18, -0.95).rotation.x = -0.45;
  for (const x of [0.32, -0.16]) {
    const z = cowl - 0.09;
    const slope = Math.atan2(l.top(z - 0.3) - l.top(z), 0.3);
    const arm = add(box(0.55, 0.012, 0.014), dark, x, l.top(z) + 0.016, z);
    arm.rotation.set(slope, 0.1, 0);
  }

  // Retrovisores.
  const [mz, my] = def.mirror;
  for (const side of [1, -1]) {
    const x = side * (l.skin(mz, l.belt(mz)) + 0.115);
    const pod = add(new THREE.CapsuleGeometry(0.058, 0.085, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.95, 0.72), accent, x, my + 0.015, mz);
    pod.rotation.y = side * 0.12;
    add(new THREE.CircleGeometry(0.05, 18).scale(1.65, 0.95, 1).rotateY(Math.PI), steel, x, my + 0.015, mz - 0.042);
    add(box(0.12, 0.022, 0.05), carbon, x - side * 0.09, my - 0.035, mz + 0.005).rotation.z = side * 0.35;
  }

  // Escapes y argollas de remolque.
  for (const e of def.exhaust) {
    for (const dx of e.twin ? [-0.045, 0.045] : [0]) {
      add(new THREE.CylinderGeometry(0.036, 0.036, 0.16, 18, 1, true).rotateX(Math.PI / 2), std('#8d8a86', { roughness: 0.3, metalness: 0.95, side: THREE.DoubleSide }), e.x + dx, e.y, l.z0 - 0.02);
      add(new THREE.CircleGeometry(0.035, 16).rotateY(Math.PI), dark, e.x + dx, e.y, l.z0 - 0.03);
    }
  }
  const strap = std('#d21f1a', { roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  add(new THREE.TorusGeometry(0.035, 0.008, 6, 14, Math.PI * 1.5), strap, 0.4, l.bottom(l.z0) + 0.13, l.z0 - 0.03).rotation.y = Math.PI / 2;

  if (!ghost) {
    // Oclusión bajo el coche.
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.filter = 'blur(12px)';
    g.fillStyle = 'rgba(0,0,0,0.75)';
    g.beginPath();
    g.roundRect(22, 22, 84, 212, 34);
    g.fill();
    const shadow = add(
      new THREE.PlaneGeometry(2.4, l.z1 - l.z0 + 0.55),
      track(new THREE.MeshBasicMaterial({ map: track(new THREE.CanvasTexture(c)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })),
      0, 0.05, (l.z0 + l.z1) / 2,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.castShadow = shadow.receiveShadow = false;
  }

  // Ruedas: neumático con hombro y flanco, llanta calada, disco ventilado y pinza.
  const R = WHEEL_RADIUS;
  const RIM = 0.228;
  const tyreProfile: [number, number][] = [[RIM - 0.006, -0.1], [RIM + 0.006, -0.113], [RIM + 0.035, -0.119], [R - 0.028, -0.117], [R - 0.008, -0.106], [R - 0.001, -0.09], [R, -0.05], [R, -0.046], [R - 0.007, -0.044], [R - 0.007, -0.036], [R, -0.034], [R, 0.034], [R - 0.007, 0.036], [R - 0.007, 0.044], [R, 0.046], [R, 0.05], [R - 0.001, 0.09], [R - 0.008, 0.106], [R - 0.028, 0.117], [RIM + 0.035, 0.119], [RIM + 0.006, 0.113], [RIM - 0.006, 0.1]];
  const tyre = track(new THREE.LatheGeometry(tyreProfile.map(([r, y]) => new THREE.Vector2(r, y)), 44).rotateZ(-Math.PI / 2));
  const barrelGeo = track(new THREE.CylinderGeometry(RIM - 0.004, RIM - 0.02, 0.2, 36, 1, true).rotateZ(Math.PI / 2));
  const deep = def.spokes === 'bbs' ? 0.022 : 0.034;
  const face = track(new THREE.ExtrudeGeometry(rimShape(def.spokes), { depth: 1, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.18, bevelSegments: 2, curveSegments: 40 })
    .scale(RIM - 0.004, RIM - 0.004, deep).rotateY(Math.PI / 2));
  // Los radios se hunden hacia el buje.
  {
    const p = face.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getY(i), p.getZ(i)) / RIM;
      p.setX(i, p.getX(i) - 0.03 * (1 - Math.min(1, r / 0.92)) ** 1.4);
    }
    face.computeVertexNormals();
  }
  const cap = track(new THREE.CylinderGeometry(0.03, 0.034, 0.02, 16).rotateZ(Math.PI / 2));
  const nut = track(new THREE.CylinderGeometry(0.009, 0.009, 0.022, 6).rotateZ(Math.PI / 2));
  const disc = track(new THREE.CylinderGeometry(0.175, 0.175, 0.026, 36).rotateZ(Math.PI / 2));
  const hat = track(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 20).rotateZ(Math.PI / 2));
  const rubber = std('#121314', { roughness: 0.88, metalness: 0 });
  const rimMat = std(look.rims, { roughness: 0.3, metalness: 0.55, clearcoat: 0.7, clearcoatRoughness: 0.12 });
  const discMat = std('#8a837d', { roughness: 0.35, metalness: 0.95 });
  const barrelMat = std('#1b1d20', { roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const wheel = new THREE.Group();
    wheel.rotation.order = 'YXZ';
    const out = i % 2 ? -1 : 1; // izquierda = +X
    const hub = new THREE.Group();
    hub.rotation.y = out > 0 ? 0 : Math.PI;
    wheel.add(hub);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = !ghost;
      hub.add(mesh);
    };
    part(tyre, rubber);
    part(barrelGeo, barrelMat);
    part(face, rimMat, 0.076);
    part(disc, discMat, 0.012);
    part(hat, barrelMat, 0.02);
    part(cap, carbon, 0.088);
    for (let k = 0; k < 5; k++) part(nut, steel, 0.09, Math.cos(k * 1.2566) * 0.047, Math.sin(k * 1.2566) * 0.047);
    wheels.push(wheel);
    group.add(wheel);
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

  return { group, wheels, setBrake: (on) => { brake.value = on ? 1 : 0; }, dent: strike, dispose: () => {
    disposed = true;
    disposables.forEach((d) => d.dispose());
  } };
}
