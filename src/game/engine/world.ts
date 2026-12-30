import RAPIER from '@dimforge/rapier3d-compat';
import { driveRibbon } from '../stages/road';
import { buildBarriers, buildHouses, buildProps, type Barrier, type House, type Prop } from '../stages/scenery';
import { Terrain } from '../stages/terrain';
import { Track } from '../stages/track';
import type { StageDef, StageFiles } from '../stages/types';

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
  world.createCollider(RAPIER.ColliderDesc.trimesh(ground.positions, ground.indices).setFriction(0.6));
  const road = driveRibbon(data.track);
  world.createCollider(RAPIER.ColliderDesc.trimesh(road.positions, road.indices).setFriction(0.6));

  const yawQuat = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
  // Barreras fundidas en mallas de ~300 m: miles de cajas sueltas cuestan 4 veces más.
  for (const mesh of barrierMeshes(data.barriers)) {
    world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices).setFriction(0.05).setRestitution(0.15));
  }
  const reachable = (x: number, z: number, r = 0) => data.track.nearest(x, z, 22 + r) !== null;
  for (const h of data.houses) {
    if (!reachable(h.x, h.z, Math.hypot(h.w, h.d) / 2)) continue;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(h.w / 2, h.h / 2 + 0.5, h.d / 2)
        .setTranslation(h.x, h.y + h.h / 2 - 0.5, h.z)
        .setRotation(yawQuat(h.rot)),
    );
  }
  for (const p of data.props) {
    if (p.kind === 'pino' || p.kind === 'laurel' || p.kind === 'palmera' || p.kind === 'poste') {
      if (reachable(p.x, p.z)) world.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.24 * p.scale).setTranslation(p.x, p.y + 2, p.z));
    } else if (p.kind === 'roca' && reachable(p.x, p.z)) {
      world.createCollider(RAPIER.ColliderDesc.ball(0.8 * p.scale).setTranslation(p.x, p.y + 0.2, p.z));
    }
  }
  return world;
}
