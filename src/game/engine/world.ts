import RAPIER from '@dimforge/rapier3d-compat';
import { driveRibbon } from '../stages/road';
import { buildBarriers, buildProps, type Barrier, type Prop } from '../stages/scenery';
import { Terrain } from '../stages/terrain';
import { Track } from '../stages/track';
import type { StageDef } from '../stages/types';

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface StageData {
  track: Track;
  terrain: Terrain;
  barriers: Barrier[];
  props: Prop[];
}

const cache = new Map<string, StageData>();

/** Geometría del tramo (se calcula una vez por sesión). */
export function loadStageData(def: StageDef): StageData {
  let data = cache.get(def.id);
  if (!data) {
    const track = new Track(def);
    const terrain = new Terrain(track);
    data = { track, terrain, barriers: buildBarriers(track), props: buildProps(track, terrain) };
    cache.set(def.id, data);
  }
  return data;
}

const nearColliders = new Map<string, { positions: Float32Array; indices: Uint32Array }[]>();

export function buildPhysicsWorld(data: StageData): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const id = data.track.def.id;
  let chunks = nearColliders.get(id);
  if (!chunks) {
    chunks = [...data.terrain.chunks(40, true)];
    nearColliders.set(id, chunks);
  }
  for (const c of chunks) world.createCollider(RAPIER.ColliderDesc.trimesh(c.positions, c.indices).setFriction(0.6));
  const road = driveRibbon(data.track);
  world.createCollider(RAPIER.ColliderDesc.trimesh(road.positions, road.indices).setFriction(0.6));

  const quat = (yaw: number, pitch: number) => {
    const sy = Math.sin(yaw / 2);
    const cy = Math.cos(yaw / 2);
    const sp = Math.sin(pitch / 2);
    const cp = Math.cos(pitch / 2);
    return { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
  };
  for (const b of data.barriers) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.14, 0.5, b.len / 2)
        .setTranslation(b.x, b.y + 0.5, b.z)
        .setRotation(quat(b.rot, b.pitch))
        .setFriction(0.05)
        .setRestitution(0.15),
    );
  }
  for (const p of data.props) {
    if (p.kind === 'pino' || p.kind === 'laurel' || p.kind === 'palmera') {
      const q = data.track.nearest(p.x, p.z, 22);
      if (q) world.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.3 * p.scale).setTranslation(p.x, p.y + 2, p.z));
    } else if (p.kind === 'casa') {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(3.2 * p.scale, 2.2 * p.scale, 2.5 * p.scale)
          .setTranslation(p.x, p.y + 2.2 * p.scale, p.z)
          .setRotation(quat(p.rot, 0)),
      );
    } else if (p.kind === 'roca') {
      world.createCollider(RAPIER.ColliderDesc.ball(1.1 * p.scale).setTranslation(p.x, p.y + 0.3, p.z));
    }
  }
  return world;
}
