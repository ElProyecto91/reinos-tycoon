import RAPIER from '@dimforge/rapier3d-compat';
import { driveRibbons } from '../stages/road';
import { boulderPoints, buildCliffs, CLIFFS, cliffSolid, type Cliff } from '../stages/rocks';
import { buildBarriers, buildHouses, buildProps, type Barrier, type House, type Prop } from '../stages/scenery';
import { buildStonework, wallMeshes, type Mesh, type Stonework } from '../stages/stonework';
import { Terrain } from '../stages/terrain';
import { archHalf, Track } from '../stages/track';
import type { StageDef, StageFiles } from '../stages/types';
import { OBSTACLE } from '../vehicles/vehicleSim';

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface StageData {
  id: string;
  name: string;
  track: Track;
  terrain: Terrain;
  barriers: Barrier[];
  houses: House[];
  props: Prop[];
  cliffs: Cliff[];
  stonework: Stonework;
}

const cache = new Map<string, StageData>();
const obstacles = new Map<string, Map<string, Obstacle[]>>();
const collision = new Map<string, { ground: Mesh; walls: Mesh[] }>();

/** Geometría del tramo (se calcula una vez por sesión). */
export function buildStageData(def: StageDef, files: StageFiles): StageData {
  let data = cache.get(def.id);
  if (!data) {
    const track = new Track(def.seed, files);
    const terrain = new Terrain(track);
    const houses = buildHouses(track, terrain);
    data = {
      id: def.id, name: def.name, track, terrain, houses, barriers: buildBarriers(track), props: buildProps(track, terrain, houses),
      cliffs: buildCliffs(track, terrain, houses), stonework: buildStonework(track, terrain, houses),
    };
    cache.set(def.id, data);
  }
  return data;
}

export const cachedStage = (id: string): StageData | undefined => cache.get(id);

export function buildPhysicsWorld(data: StageData): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  let solid = collision.get(data.id);
  if (!solid) {
    const { terraces, pits } = data.stonework;
    solid = { ground: data.terrain.collisionMesh(), walls: [...wallMeshes(data.barriers, 0.14, 1), ...wallMeshes(terraces, 0.27, 1.21, pits, data.terrain)] };
    collision.set(data.id, solid);
  }
  for (const m of [solid.ground, ...driveRibbons(data.track)]) world.createCollider(RAPIER.ColliderDesc.trimesh(m.positions, m.indices).setFriction(0.3));
  for (const m of solid.walls) {
    world.createCollider(RAPIER.ColliderDesc.trimesh(m.positions, m.indices).setFriction(0.05).setRestitution(0.15).setCollisionGroups(OBSTACLE));
  }
  return world;
}

const CELL = 48;
const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** Cómo se crea un obstáculo. Su forma solo se calcula al acercarse: las de los riscos ocupan. */
interface Obstacle { make: () => RAPIER.ColliderDesc; /** Los riscos cuestan veinte veces más que un tronco. */ heavy: boolean }

/** Casas, árboles, postes, riscos y peñascos que un coche puede alcanzar, repartidos en celdas de 48 m. */
function obstacleCells(data: StageData): Map<string, Obstacle[]> {
  const cells = new Map<string, Obstacle[]>();
  const put = (x: number, z: number, r: number, make: Obstacle['make'], heavy = false) => {
    if (data.track.nearest(x, z, 36 + r) === null) return;
    // Lo que ocupa varias celdas se apunta en todas: así nunca falta al acercarse.
    const seen = new Set<string>();
    for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) seen.add(cellKey(x + a, z + b));
    const desc: Obstacle = { make: () => make().setCollisionGroups(OBSTACLE), heavy };
    for (const key of seen) {
      const list = cells.get(key);
      if (list) list.push(desc);
      else cells.set(key, [desc]);
    }
  };
  for (const h of data.houses) {
    put(h.x, h.z, Math.hypot(h.w, h.d) / 2, () => RAPIER.ColliderDesc.cuboid(h.w / 2, h.h / 2 + 0.5, h.d / 2)
      .setTranslation(h.x, h.y + h.h / 2 - 0.5, h.z)
      .setRotation({ x: 0, y: Math.sin(h.rot / 2), z: 0, w: Math.cos(h.rot / 2) }));
  }
  for (const p of [...data.props, ...data.stonework.dragos]) {
    if (p.kind === 'pino' || p.kind === 'laurel' || p.kind === 'palmera' || p.kind === 'poste') {
      put(p.x, p.z, 0, () => RAPIER.ColliderDesc.cylinder(2, 0.24 * p.scale).setTranslation(p.x, p.y + 2, p.z));
    } else if (p.kind === 'drago') put(p.x, p.z, 0, () => RAPIER.ColliderDesc.cylinder(2, 0.4 * p.scale).setTranslation(p.x, p.y + 2, p.z));
    else if (p.kind === 'roca') put(p.x, p.z, 1.1 * p.scale, () => RAPIER.ColliderDesc.convexHull(boulderPoints(p))!.setTranslation(p.x, p.y, p.z));
    else if (p.kind === 'valla') {
      // Las dos patas de acero; por debajo del cartel se pasa.
      for (const side of [-2.9, 2.9]) {
        const [x, z] = [p.x + Math.cos(p.rot) * side, p.z - Math.sin(p.rot) * side];
        put(x, z, 0, () => RAPIER.ColliderDesc.cylinder(1.95, 0.1).setTranslation(x, p.y + 1.95, z));
      }
    }
  }
  for (const c of data.cliffs) {
    put(c.x, c.z, CLIFFS[c.v].length * c.scale * 0.56, () => {
      const { positions, indices } = cliffSolid(c);
      return RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
    }, true);
  }
  // Los postes de los arcos: quien se los lleva por delante, choca.
  for (const s of [data.track.startS, data.track.finishS]) {
    const p = data.track.at(s);
    for (const side of [-1, 1]) {
      const x = p.x + Math.cos(p.h) * side * archHalf(p);
      const z = p.z - Math.sin(p.h) * side * archHalf(p);
      put(x, z, 0, () => RAPIER.ColliderDesc.cylinder(2.5, 0.3).setTranslation(x, p.y + 2.2, z));
    }
  }
  return cells;
}

/**
 * Obstáculos vivos solo alrededor del coche. Cada cuerpo de choque cuesta en cada paso
 * aunque esté a kilómetros: con todo el tramo cargado, la física iba diez veces más lenta.
 */
export class Obstacles {
  private readonly cells: Map<string, Obstacle[]>;
  private live = new Map<Obstacle, RAPIER.Collider>();
  /** Lo que falta por crear: está a más de una celda, así que da tiempo de sobra. */
  private queue: Obstacle[] = [];
  private rest = 0;
  private at: [number, number] | null = null;

  constructor(private readonly world: RAPIER.World, data: StageData) {
    let cells = obstacles.get(data.id);
    if (!cells) obstacles.set(data.id, (cells = obstacleCells(data)));
    this.cells = cells;
  }

  /** Una vez por paso. Siempre en el mismo orden: volver a correr una carrera tiene que dar lo mismo. */
  update(x: number, z: number) {
    const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    if (this.at?.[0] !== i || this.at[1] !== j) this.move(i, j);
    // De uno en uno los que cuestan, y cada seis pasos: todos a la vez daban un tirón al cambiar de celda.
    if (this.rest-- > 0) return;
    this.rest = 0;
    for (let n = 0; n < 12 && this.queue.length; n++) if (this.create(this.queue.pop()!).heavy) { this.rest = 5; break; }
  }

  private create(o: Obstacle): Obstacle {
    this.live.set(o, this.world.createCollider(o.make()));
    return o;
  }

  private move(i: number, j: number) {
    // Tras un salto (la salida o una vuelta a la pista) hace falta todo ya.
    const jump = !this.at || Math.abs(this.at[0] - i) > 1 || Math.abs(this.at[1] - j) > 1;
    this.at = [i, j];
    const wanted = new Set<Obstacle>();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of this.cells.get(`${i + a},${j + b}`) ?? []) wanted.add(o);
    for (const [o, c] of this.live) {
      if (wanted.has(o)) continue;
      this.world.removeCollider(c, false);
      this.live.delete(o);
    }
    this.queue = [...wanted].filter((o) => !this.live.has(o));
    if (jump) while (this.queue.length) this.create(this.queue.pop()!);
  }
}
