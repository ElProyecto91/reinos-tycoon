import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Prop } from '../stages/scenery';
import type { Quality } from '../engine/quality';
import { windTime } from './billboard';
import type { Furniture } from './furniture';
import { bySector, centre, instanced, type Sector } from './instancing';
import { texture } from './textures';

/** Marcas inventadas para el juego: ninguna pretende ser una empresa real. La única publicidad de verdad es la de SPONSOR. */
interface Brand {
  name: string;
  line: string;
  ground: string;
  ink: string;
  accent: string;
  icon: 'sol' | 'monte' | 'rueda' | 'ola' | 'platano' | 'cabra' | 'hoja' | 'taza';
}

const BRANDS: Brand[] = [
  { name: 'GOFIO EL ALISIO', line: 'Energía de aquí', ground: '#f0c23a', ink: '#3b2411', accent: '#b5401f', icon: 'sol' },
  { name: 'NEUMÁTICOS MALPAÍS', line: 'Agarran hasta en la lava', ground: '#14171c', ink: '#ffffff', accent: '#ff4a1f', icon: 'rueda' },
  { name: 'PLÁTANOS LA CUMBRITA', line: 'Con sus pintitas', ground: '#1f6b3a', ink: '#ffffff', accent: '#ffd63d', icon: 'platano' },
  { name: 'QUESERÍA LA CABRA VELOZ', line: 'Curado en curvas', ground: '#f4efe4', ink: '#1c2a4a', accent: '#c02b2b', icon: 'cabra' },
  { name: 'REFRESCOS CALIMA', line: 'Cuando aprieta el sur', ground: '#e2571e', ink: '#ffffff', accent: '#ffe08a', icon: 'ola' },
  { name: 'TALLERES EL PERENQUÉN', line: 'Se pega a todo', ground: '#1b3f8f', ink: '#ffffff', accent: '#7fe04b', icon: 'hoja' },
  { name: 'CAFÉ BARRANCO HONDO', line: 'Leche y leche', ground: '#4a2a1a', ink: '#f6e7cf', accent: '#e0a04a', icon: 'taza' },
  { name: 'MOJO TÍA CHANA', line: 'Pica y pasa factura', ground: '#b11f24', ink: '#ffffff', accent: '#7ac143', icon: 'monte' },
];

const W = 1024;
const H = 216;
/** Cada uno de los dos carteles de Semitua, en su proporción original, debajo de las marcas inventadas. */
const SPONSOR = 384;
const SHEET = H * 4 + SPONSOR;
/** Parte de los carteles que son de Semitua. */
export const SPONSOR_SHARE = 0.3;

export const loadSponsor = () => new THREE.ImageLoader().loadAsync(`${import.meta.env.BASE_URL}carteles/semitua.webp`);

/** Qué carteles son de Semitua, repartidos por igual a lo largo del tramo y siempre los mismos. */
export function sponsored(ads: Prop[]): Set<Prop> {
  const nth = (i: number) => Math.round(i * SPONSOR_SHARE);
  return new Set([...ads].sort((a, b) => a.s - b.s).filter((_, i) => nth(i + 1) > nth(i)));
}

function drawIcon(g: CanvasRenderingContext2D, icon: Brand['icon'], x: number, y: number, r: number, a: string, b: string) {
  g.save();
  g.translate(x, y);
  g.fillStyle = a;
  g.strokeStyle = a;
  g.lineCap = g.lineJoin = 'round';
  const disc = (px: number, py: number, pr: number) => {
    g.beginPath();
    g.arc(px, py, pr, 0, 7);
    g.fill();
  };
  if (icon === 'sol') {
    disc(0, 0, r * 0.55);
    g.lineWidth = r * 0.16;
    for (let i = 0; i < 12; i++) {
      const t = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(t) * r * 0.74, Math.sin(t) * r * 0.74);
      g.lineTo(Math.cos(t) * r, Math.sin(t) * r);
      g.stroke();
    }
  } else if (icon === 'monte') {
    g.beginPath();
    g.moveTo(-r, r * 0.7);
    g.lineTo(-r * 0.15, -r * 0.8);
    g.lineTo(r * 0.2, -r * 0.2);
    g.lineTo(r * 0.45, -r * 0.5);
    g.lineTo(r, r * 0.7);
    g.fill();
  } else if (icon === 'rueda') {
    disc(0, 0, r);
    g.fillStyle = b;
    disc(0, 0, r * 0.62);
    g.fillStyle = a;
    for (let i = 0; i < 5; i++) {
      g.rotate((Math.PI * 2) / 5);
      g.fillRect(-r * 0.09, 0, r * 0.18, r * 0.66);
    }
  } else if (icon === 'ola') {
    g.lineWidth = r * 0.24;
    for (const dy of [-0.5, 0.05, 0.6]) {
      g.beginPath();
      for (let i = 0; i <= 24; i++) g.lineTo(-r + (i / 12) * r, dy * r + Math.sin(i * 0.78) * r * 0.2);
      g.stroke();
    }
  } else if (icon === 'platano') {
    g.lineWidth = r * 0.36;
    for (const k of [0, 0.42]) {
      g.beginPath();
      g.arc(-r * 0.2 + k * r, -r * 0.75, r * 1.2, 0.35, 1.75);
      g.stroke();
    }
  } else if (icon === 'cabra') {
    g.beginPath();
    g.ellipse(0, r * 0.2, r * 0.42, r * 0.7, 0, 0, 7);
    g.fill();
    g.lineWidth = r * 0.17;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(s * r * 0.62, -r * 0.45, r * 0.45, s > 0 ? Math.PI * 0.95 : Math.PI * 1.35, s > 0 ? Math.PI * 1.65 : Math.PI * 2.05);
      g.stroke();
      g.beginPath();
      g.moveTo(s * r * 0.36, -r * 0.1);
      g.lineTo(s * r * 0.85, r * 0.1);
      g.stroke();
    }
  } else if (icon === 'hoja') {
    g.beginPath();
    g.ellipse(0, 0, r, r * 0.45, -0.7, 0, 7);
    g.fill();
    for (const [px, py] of [[-0.75, 0], [0.1, 0.75], [0.7, 0], [-0.1, -0.75]]) disc(px * r, py * r, r * 0.17);
  } else {
    g.fillRect(-r * 0.7, -r * 0.3, r * 1.15, r * 1.05);
    g.lineWidth = r * 0.17;
    g.beginPath();
    g.arc(r * 0.5, r * 0.15, r * 0.32, -1.5, 1.5);
    g.stroke();
    for (const px of [-0.4, 0, 0.35]) {
      g.beginPath();
      g.moveTo(px * r, -r * 0.5);
      g.quadraticCurveTo((px + 0.18) * r, -r * 0.75, px * r, -r);
      g.stroke();
    }
  }
  g.restore();
}

/** Lámina de 2×4 pancartas de lona, con sus arrugas, ollaos y polvo de carretera, y los dos carteles de Semitua. */
function brandSheet(sponsor: HTMLImageElement) {
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = SHEET;
  const g = c.getContext('2d')!;
  g.drawImage(sponsor, 0, H * 4, W * 2, SPONSOR);
  BRANDS.forEach((b, i) => {
    const x = (i % 2) * W;
    const y = Math.floor(i / 2) * H;
    g.save();
    g.beginPath();
    g.rect(x, y, W, H);
    g.clip();
    g.translate(x, y);
    g.fillStyle = b.ground;
    g.fillRect(0, 0, W, H);
    g.fillStyle = b.accent;
    g.beginPath();
    g.moveTo(W, 0);
    g.lineTo(W - 90, 0);
    g.lineTo(W - 150, H);
    g.lineTo(W, H);
    g.fill();
    drawIcon(g, b.icon, 112, H / 2, 72, b.accent, b.ground);
    g.fillStyle = b.ink;
    g.textBaseline = 'alphabetic';
    g.font = 'italic 800 118px "Barlow Condensed", sans-serif';
    g.fillText(b.name, 214, 122, 650);
    g.font = 'italic 700 50px "Barlow Condensed", sans-serif';
    g.fillStyle = b.accent;
    g.fillText(b.line, 216, 182, 640);
    // Lona tensada por los ollaos y salpicada de polvo por abajo.
    for (let k = 0; k < 9; k++) {
      const px = (k + 0.5) * (W / 9);
      const fold = g.createLinearGradient(px - 40, 0, px + 40, 0);
      fold.addColorStop(0, 'rgba(0,0,0,0)');
      fold.addColorStop(0.45, `rgba(0,0,0,${0.05 + (k % 3) * 0.03})`);
      fold.addColorStop(0.55, 'rgba(255,255,255,0.07)');
      fold.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fold;
      g.fillRect(px - 40, 0, 80, H);
      g.fillStyle = '#8d9095';
      for (const py of [9, H - 9]) {
        g.beginPath();
        g.arc(px, py, 5, 0, 7);
        g.fill();
      }
    }
    const dust = g.createLinearGradient(0, H * 0.45, 0, H);
    dust.addColorStop(0, 'rgba(120,98,72,0)');
    dust.addColorStop(1, 'rgba(120,98,72,0.34)');
    g.fillStyle = dust;
    g.fillRect(0, 0, W, H);
    g.restore();
  });
  return c;
}

/** Bandera de Canarias: blanco, azul y amarillo en franjas verticales. */
export function flagTexture() {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 128;
  const g = c.getContext('2d')!;
  ['#f3f3f0', '#0a5fa8', '#ffcb05'].forEach((colour, i) => {
    g.fillStyle = colour;
    g.fillRect(i * 64, 0, 64, 128);
  });
  return texture(c);
}

/** Tela que ondea: `pole` es el borde sujeto al mástil, en x = 0. */
export function clothMaterial(map: THREE.Texture) {
  const mat = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float windTime;')
      .replace('#include <beginnormal_vertex>', `
        float far = position.x / 1.8;
        float beat = windTime * 6.5 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;
        float curl = position.x * 4.2 - beat + position.y * 0.8;
        vec3 objectNormal = normalize(vec3(-cos(curl) * 0.65 * far, 0.0, 1.0));`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        transformed.z += sin(curl) * 0.16 * far;
        transformed.y -= far * far * (0.12 + 0.05 * sin(beat * 0.37));`);
  };
  mat.customProgramCacheKey = () => 'bandera';
  return mat;
}

/** Cartel de `w`×`h` metros centrado a la altura `y`, con el trozo de la lámina que va de `top` a `top + tall` en la columna `column`. */
function panel(w: number, h: number, y: number, column: number, top: number, tall: number) {
  const g = new THREE.PlaneGeometry(w, h).translate(0, y, 0);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (column + 0.004 + uv.getX(i) * 0.992) / 2, 1 - (top + (0.01 + (1 - uv.getY(i)) * 0.98) * tall) / SHEET);
  return g;
}
const brandPlane = (w: number, h: number, y: number, brand: number) => panel(w, h, y, brand % 2, Math.floor(brand / 2) * H, H);

/** Pancartas junto al público, vallas de carretera y mástiles con la bandera. */
export function buildAds(props: Prop[], sponsor: HTMLImageElement, quality: Quality, furniture: Furniture, keep: <T extends { dispose(): void }>(x: T) => T): Sector[] {
  const list = props.filter((p) => p.kind === 'pancarta' || p.kind === 'valla' || p.kind === 'bandera');
  if (!list.length) return [];
  const sheet = keep(new THREE.MeshLambertMaterial({ map: keep(texture(brandSheet(sponsor))) }));
  const back = keep(new THREE.MeshLambertMaterial({ color: '#77736b', side: THREE.BackSide }));
  const steel = keep(new THREE.MeshLambertMaterial({ color: '#8b9196' }));
  const cloth = keep(clothMaterial(keep(flagTexture())));
  const strips = BRANDS.map((_, i) => brandPlane(4, 0.84, 0.5, i));
  const boards = BRANDS.map((_, i) => brandPlane(8, 1.7, 3.1, i));
  // Los de Semitua conservan su proporción; junto al público son algo más altos, para que el quitamiedos no tape el nombre.
  const large = [0, 1].map((i) => panel(6.4, 2.4, 3.1, i, H * 4, SPONSOR));
  const small = [0, 1].map((i) => panel(3.6, 1.35, 0.9, i, H * 4, SPONSOR));
  const paid = sponsored(list.filter((p) => p.kind !== 'bandera'));
  const turn = new Map([...paid].map((p, i) => [p, i % 2]));
  const face = (p: Prop) => {
    const own = turn.get(p);
    if (own !== undefined) return (p.kind === 'valla' ? large : small)[own];
    return (p.kind === 'valla' ? boards : strips)[p.variant];
  };
  const legs = keep(new THREE.BoxGeometry(0.14, 3.9, 0.14).translate(0, 1.95, -0.1));
  const stake = keep(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 5).translate(-2, 0.45, -0.03));
  const mast = keep(new THREE.CylinderGeometry(0.03, 0.045, 5.6, 7).translate(0, 2.8, 0));
  const flag = keep(new THREE.PlaneGeometry(1.8, 1.2, 14, 3).translate(0.93, 4.95, 0));
  flag.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.9, 4.9, 0), 1.6);
  const rot = (p: Prop): [number, number] => [p.rot, 0];
  const out: Sector[] = [];
  for (const items of bySector(list, 200).values()) {
    const near = new THREE.Group();
    const add = (some: Prop[], geo: THREE.BufferGeometry, mat: THREE.Material, cast = quality.shadows, owners = some) => {
      if (!some.length) return;
      const mesh = instanced(some, geo, mat, { rot, cast, receive: quality.shadows });
      furniture.add(owners, mesh);
      near.add(mesh);
    };
    // Los carteles del grupo van en una sola malla, sean de la marca que sean: un dibujo por delante y otro por detrás.
    const signs = items.filter((p) => p.kind !== 'bandera');
    const faces = signs.map((p) => face(p).clone().rotateY(p.rot).translate(p.x, p.y, p.z));
    if (faces.length) {
      const all = keep(mergeGeometries(faces)!);
      const front = new THREE.Mesh(all, sheet);
      front.castShadow = front.receiveShadow = quality.shadows;
      near.add(front, new THREE.Mesh(all, back));
      // Delante y detrás comparten geometría: basta con mover una.
      furniture.addMerged(signs, front, all.attributes.position.count / signs.length);
    }
    const shift = (some: Prop[], x: number) => some.map((p) => ({ ...p, x: p.x + Math.cos(p.rot) * x, z: p.z - Math.sin(p.rot) * x }));
    const lonas = items.filter((p) => p.kind === 'pancarta');
    const ours = lonas.filter((p) => turn.has(p));
    const others = lonas.filter((p) => !turn.has(p));
    add([...others, ...shift(ours, 0.3), ...shift(ours, 3.7)], stake, steel, false, [...others, ...ours, ...ours]);
    const vallas = items.filter((p) => p.kind === 'valla');
    for (const x of [-2.9, 2.9]) add(shift(vallas, x), legs, steel);
    const flags = items.filter((p) => p.kind === 'bandera');
    add(flags, mast, steel);
    add(flags, flag, cloth, false);
    out.push({ near, ...centre(items), reach: 0.85 });
  }
  return out;
}
