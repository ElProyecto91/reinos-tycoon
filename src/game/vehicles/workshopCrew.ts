import * as THREE from 'three';
import { crowdFocus, loadCast, person, type Cast } from '../world/crowd';
import { cap, TOOLS, type Tool } from '../world/workwear';
import { wearStage, type Part, type Wear } from './damage';
import { caseSign } from './workshopSigns';

/** Orden de los gestos en public/taller/gestos.bin (tools/blender/gente.py y faenas.py). */
const MOVES = { agachado: 0, hablar: 1, mirar: 2, apuntar: 3, rueda: 4, motor: 5, chapa: 6, bajos: 7 } as const;
type Move = keyof typeof MOVES;

/** Medidas del coche que necesitan para ponerse en su sitio. */
export interface Size { wheelbase: number; track: number; nose: number; half(z: number): number }

/** Dónde se trabaja cada pieza. Una persona por puesto, aunque arregle varias. */
type Post = 'motor' | 'delante' | 'detras' | 'bajos' | 'chapa';
export const POSTS: Record<Part, Post> = {
  motor: 'motor', radiador: 'motor', suspension_del: 'delante', frenos_del: 'delante', direccion: 'delante', neumaticos: 'delante',
  suspension_tra: 'detras', frenos_tra: 'detras', transmision: 'bajos', carroceria: 'chapa',
};

/** Puestos que hacen falta, empezando por lo que peor está. */
export function postsFor(parts: readonly Part[], wear: Wear, most: number): Post[] {
  const posts = [...parts].sort((a, b) => wear[b] - wear[a]).map((p) => POSTS[p]);
  return [...new Set(posts)].slice(0, most);
}

interface Spot { who: number; move: Move; tool?: Tool; at: [number, number, number]; turn: number; phase: number }

const SIDE = Math.PI / 2;
function spotOf(post: Post, s: Size): Omit<Spot, 'who' | 'phase'> {
  const wb = s.wheelbase / 2;
  // El taco de la pistola cae 3 cm a la izquierda del eje de quien la lleva.
  const wheel = (z: number): Omit<Spot, 'who' | 'phase'> => ({ move: 'rueda', tool: 'pistola', at: [s.track / 2 + 0.66, 0, z + 0.03], turn: -SIDE });
  switch (post) {
    case 'motor': return { move: 'motor', tool: 'carraca', at: [0.1, 0, s.nose + 0.16], turn: Math.PI };
    case 'delante': return wheel(wb);
    case 'detras': return wheel(-wb);
    case 'bajos': return { move: 'bajos', tool: 'carraca', at: [-0.72, 0.07, -0.25], turn: -SIDE };
    case 'chapa': return { move: 'chapa', tool: 'lija', at: [s.half(0) + 0.42, 0, 0], turn: -SIDE };
  }
}

/** Altura a la que apoya las manos el gesto «apuntar» (m). */
const DESK = 0.93;

/** Camilla con ruedas para trabajar debajo. */
function creeper() {
  const group = new THREE.Group();
  const pad = new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.7 });
  const frame = new THREE.MeshStandardMaterial({ color: '#b3201a', roughness: 0.4, metalness: 0.3 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    group.add(o);
  };
  add(new THREE.BoxGeometry(0.46, 0.035, 0.95), pad, 0, 0.115, -0.33);
  add(new THREE.BoxGeometry(0.3, 0.05, 0.16), pad, 0, 0.155, -0.72);
  for (const x of [-0.2, 0.2]) add(new THREE.BoxGeometry(0.03, 0.025, 0.95), frame, x, 0.085, -0.33);
  for (const x of [-0.2, 0.2]) for (const z of [0.08, -0.74]) add(new THREE.CylinderGeometry(0.035, 0.035, 0.022, 14).rotateZ(Math.PI / 2), pad, x, 0.035, z);
  return { group, dispose: () => { group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); pad.dispose(); frame.dispose(); } };
}

/** Puesto de quien dirige: una caja de transporte con ruedas, el portátil y los papeles. Queda bajo sus manos. */
function desk() {
  const group = new THREE.Group();
  const trash: { dispose(): void }[] = [];
  const mat = (color: string, roughness: number, metalness = 0, glow = 0) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: glow ? color : '#000000', emissiveIntensity: glow });
    trash.push(m);
    return m;
  };
  const [shell, edge, rubber, paper, grey] = [mat('#17191d', 0.55), mat('#a9afb5', 0.35, 0.8), mat('#0c0d0e', 0.8), mat('#d9d6cc', 0.8), mat('#3a3d42', 0.4, 0.5)];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, tilt = 0) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.rotation.x = tilt;
    o.castShadow = o.receiveShadow = true;
    trash.push(g);
    group.add(o);
    return o;
  };
  const [w, h, d, z] = [1, DESK - 0.13, 0.55, 0.53];
  add(new THREE.BoxGeometry(w, h, d), shell, 0, 0.13 + h / 2, z);
  for (const x of [-w / 2, w / 2]) for (const k of [z - d / 2, z + d / 2]) {
    add(new THREE.BoxGeometry(0.025, h, 0.025), edge, x, 0.13 + h / 2, k);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16).rotateZ(Math.PI / 2), rubber, x * 0.84, 0.05, k + (k < z ? 0.08 : -0.08));
  }
  for (const y of [0.14, 0.62, DESK - 0.01]) for (const k of [z - d / 2, z + d / 2]) add(new THREE.BoxGeometry(w + 0.02, 0.022, 0.022), edge, 0, y, k);
  for (const y of [0.14, 0.62, DESK - 0.01]) for (const x of [-w / 2, w / 2]) add(new THREE.BoxGeometry(0.022, 0.022, d), edge, x, y, z);
  const plate = caseSign();
  plate.mesh.position.set(0, 0.38, z + d / 2 + 0.004);
  group.add(plate.mesh);
  trash.push(plate);
  // Hoja de ruta bajo las manos y portátil al lado, con el trazado del tramo.
  add(new THREE.BoxGeometry(0.42, 0.003, 0.3), paper, -0.02, DESK + 0.002, z - 0.08).rotation.y = 0.12;
  add(new THREE.BoxGeometry(0.34, 0.016, 0.23), grey, 0.3, DESK + 0.008, z + 0.1);
  add(new THREE.BoxGeometry(0.34, 0.23, 0.009), grey, 0.3, DESK + 0.12, z + 0.24, 0.3);
  const screen = document.createElement('canvas');
  screen.width = 256; screen.height = 160;
  const c = screen.getContext('2d')!;
  c.fillStyle = '#0b1016'; c.fillRect(0, 0, 256, 160);
  c.fillStyle = '#f2b705'; c.fillRect(0, 0, 256, 14);
  for (const [color, seed, at] of [['#35c46a', 1, 50], ['#4aa3ff', 2.2, 92], ['#ff5a3c', 3.7, 134]] as const) {
    c.strokeStyle = color; c.lineWidth = 2.5; c.beginPath();
    for (let x = 8; x < 248; x += 3) c.lineTo(x, at + 13 * Math.sin(x * 0.05 * seed) * Math.cos(x * 0.021 + seed));
    c.stroke();
  }
  const map = new THREE.CanvasTexture(screen);
  map.colorSpace = THREE.SRGBColorSpace;
  const lit = new THREE.MeshBasicMaterial({ map });
  trash.push(map, lit);
  const face = add(new THREE.PlaneGeometry(0.32, 0.2), lit, 0.3, DESK + 0.121, z + 0.2345, 0);
  face.rotation.set(-0.3, Math.PI, 0);
  return { group, dispose: () => trash.forEach((t) => t.dispose()) };
}

/** El equipo: quien dirige, con su tablilla, y los mecánicos en su puesto o, sin trabajo, charlando junto al banco. */
export class WorkshopCrew {
  readonly group = new THREE.Group();
  private cast: Cast | null = null;
  private trash: { dispose(): void }[] = [];
  private wanted: Spot[] = [];
  private gone = false;

  constructor(private readonly most: number, sharp: 'justa' | 'normal' | 'fina') {
    crowdFocus.value.set(0, -1e4, 0);
    void loadCast('taller', ['mecanico_a', 'mecanico_b', 'jefe'], sharp).then((cast) => {
      if (this.gone) { cast.dispose(); return; }
      this.cast = cast;
      this.show();
    }).catch((e: unknown) => console.warn('Mecánicos no disponibles', e));
  }

  /** `parts`: lo que se está reparando; vacío si no hay obra. */
  work(parts: readonly Part[], wear: Wear, size: Size) {
    const posts = postsFor(parts, wear, this.most);
    const jobs: Spot[] = posts.map((post, i) => ({ ...spotOf(post, size), ...(post === 'chapa' && wearStage(wear.carroceria) > 1 && { tool: 'amoladora' as const }), who: i % 2, phase: i * 0.37 }));
    // Quien dirige, enfrente de donde mira la cámara.
    const far = posts[0] === 'bajos' ? 1 : -1;
    this.wanted = posts.length
      ? [...jobs, { who: 2, move: 'apuntar', at: [2.15 * far, 0, size.nose + 0.1], turn: -2.5 * far, phase: 0.3 }]
      : [
        { who: 2, move: 'apuntar', at: [-2.9, 0, 0.9], turn: 1.3, phase: 0.3 },
        { who: 0, move: 'hablar', at: [-3.35, 0, -2.75], turn: 0.45, phase: 0.1 },
        { who: 1, move: 'mirar', at: [3.2, 0, -3.1], turn: -0.6, phase: 0.6 },
      ];
    this.show();
  }

  private clear() {
    this.group.clear();
    this.trash.forEach((t) => t.dispose());
    this.trash = [];
  }

  private show() {
    const { cast } = this;
    if (!cast) return;
    this.clear();
    for (const s of this.wanted) {
      const hat = s.who < 2 ? [cap(cast.people[s.who], s.who ? '#141519' : '#b51913', '#f2b705')] : [];
      const one = person(cast, s.who, MOVES[s.move], s.phase, [...(s.tool ? [TOOLS[s.tool]] : []), ...hat]);
      const holder = new THREE.Group();
      holder.position.set(...s.at);
      holder.rotation.y = s.turn;
      holder.add(one.mesh);
      if (s.move === 'bajos') {
        const bed = creeper();
        bed.group.position.y = -s.at[1];
        holder.add(bed.group);
        this.trash.push(bed);
      } else if (s.move === 'apuntar') {
        const table = desk();
        holder.add(table.group);
        this.trash.push(table);
      }
      this.trash.push(one);
      this.group.add(holder);
    }
  }

  dispose() {
    this.gone = true;
    this.clear();
    this.cast?.dispose();
  }
}
