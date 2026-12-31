import RAPIER from '@dimforge/rapier3d-compat';
import { driveRibbons } from '../stages/road';
import { buildBarriers, buildHouses, buildProps, type Barrier, type House, type Prop } from '../stages/scenery';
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
}

const cache = new Map<string, StageData>();
const obstacles = new Map<string, Map<string, RAPIER.ColliderDesc[]>>();
const collision = new Map<string, { positions: Float32Array; indices: Uint32Array }>();

/** Geometría del tramo (se calcula una vez por sesión). */
export function buildStageData(def: StageDef, files: StageFiles): StageData {
  let data = cache.get(def.id);
  if (!data) {
    const track = new Track(def.seed, files);
    const terrain = new Terrain(track);
    const houses = buildHouses(track, terrain);
    data = { id: def.id, name: def.name, track, terrain, houses, barriers: buildBarriers(track), props: buildProps(track, terrain, houses) };
    cache.set(def.id, data);
  }
  return data;
}

export const cachedStage = (id: string): StageData | undefined => cache.get(id);

function barrierMeshes(barriers: Barrier[]) {
  const groups = new Map<number, { positions: number[]; indices: number[] }>();
  for (const b of barriers) {
    const key = Math.floor(b.s / 300);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { positions: [], indices: [] }));
    const fx = Math.sin(b.rot);
    const fz = Math.cos(b.rot);
    const rise = -Math.sin(b.pitch) * (b.len / 2);
    const base = g.positions.length / 3;
    // Prisma sin tapas inferiores: 4 esquinas por extremo.
    for (const end of [-1, 1]) {
      const x = b.x + (fx * end * b.len) / 2;
      const z = b.z + (fz * end * b.len) / 2;
      const y = b.y + rise * end;
      for (const [side, up] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) g.positions.push(x + fz * side * 0.14, y + up, z - fx * side * 0.14);
    }
    for (const [a, c] of [[1, 2], [2, 3], [3, 0]]) g.indices.push(base + a, base + c, base + 4 + a, base + c, base + 4 + c, base + 4 + a);
  }
  return [...groups.values()].map((g) => ({ positions: new Float32Array(g.positions), indices: new Uint32Array(g.indices) }));
}

export function buildPhysicsWorld(data: StageData): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  let ground = collision.get(data.id);
  if (!ground) {
    ground = data.terrain.collisionMesh();
    collision.set(data.id, ground);
  }
  world.createCollider(RAPIER.ColliderDesc.trimesh(ground.positions, ground.indices).setFriction(0.3));
  for (const road of driveRibbons(data.track)) world.createCollider(RAPIER.ColliderDesc.trimesh(road.positions, road.indices).setFriction(0.3));

  // Barreras fundidas en mallas de ~300 m: miles de cajas sueltas cuestan 4 veces más.
  for (const mesh of barrierMeshes(data.barriers)) {
    world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices).setFriction(0.05).setRestitution(0.15).setCollisionGroups(OBSTACLE));
  }
  return world;
}

const CELL = 48;
const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** Casas, árboles, postes y rocas que un coche puede alcanzar, repartidos en celdas de 48 m. */
function obstacleCells(data: StageData): Map<string, RAPIER.ColliderDesc[]> {
  const cells = new Map<string, RAPIER.ColliderDesc[]>();
  const put = (x: number, z: number, r: number, make: () => RAPIER.ColliderDesc) => {
    if (data.track.nearest(x, z, 36 + r) === null) return;
    // Lo que ocupa varias celdas se apunta en todas: así nunca falta al acercarse.
    const seen = new Set<string>();
    for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) seen.add(cellKey(x + a, z + b));
    const desc = make().setCollisionGroups(OBSTACLE);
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
  for (const p of data.props) {
    if (p.kind === 'pino' || p.kind === 'laurel' || p.kind === 'palmera' || p.kind === 'poste') {
      put(p.x, p.z, 0, () => RAPIER.ColliderDesc.cylinder(2, 0.24 * p.scale).setTranslation(p.x, p.y + 2, p.z));
    } else if (p.kind === 'roca') put(p.x, p.z, 0, () => RAPIER.ColliderDesc.ball(0.8 * p.scale).setTranslation(p.x, p.y + 0.2, p.z));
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
  private readonly cells: Map<string, RAPIER.ColliderDesc[]>;
  private live = new Map<RAPIER.ColliderDesc, RAPIER.Collider>();
  private at = '';

  constructor(private readonly world: RAPIER.World, data: StageData) {
    let cells = obstacles.get(data.id);
    if (!cells) obstacles.set(data.id, (cells = obstacleCells(data)));
    this.cells = cells;
  }

  update(x: number, z: number) {
    const key = cellKey(x, z);
    if (key === this.at) return;
    this.at = key;
    const next = new Map<RAPIER.ColliderDesc, RAPIER.Collider>();
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const desc of this.cells.get(cellKey(x + i * CELL, z + j * CELL)) ?? []) {
          if (!next.has(desc)) next.set(desc, this.live.get(desc) ?? this.world.createCollider(desc));
        }
      }
    }
    for (const [desc, c] of this.live) if (!next.has(desc)) this.world.removeCollider(c, false);
    this.live = next;
  }
}
