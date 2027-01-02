import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { STAGES } from '../src/data/stages';
import { Simulation } from '../src/game/engine/simulation';
import { buildPhysicsWorld, buildStageData, initPhysics, Obstacles, type StageData } from '../src/game/engine/world';
import { BOULDERS, CLIFFS, cliffSolid, insideCliff, propHeight } from '../src/game/stages/rocks';
import { SHOULDER } from '../src/game/stages/track';
import { readStage } from './stage-files';

/** Los modelos que se dibujan. */
const shapes = JSON.parse(readFileSync('public/materiales/riscos.json', 'utf8')) as Record<string, { p: number[]; i: number[] }[]>;
const SOME = ['valleseco-artenara', 'guatiza-haria', 'la-salemera', 'aguamansa'];
const stages = STAGES.filter((s) => !s.base && (process.env.TODOS || SOME.includes(s.id)));
const load = (id: string) => buildStageData(stages.find((s) => s.id === id)!, readStage(id));

/** Malla de choque con los triángulos tal como se dibujan, colocada igual. */
function drawn(world: RAPIER.World, name: string, at: { x: number; y: number; z: number; rot: number }, sx: number, sy: number) {
  const { p, i } = shapes[name][0];
  const [c, n] = [Math.cos(at.rot) * sx, Math.sin(at.rot) * sx];
  const v = new Float32Array(p.length);
  for (let k = 0; k < p.length; k += 3) v.set([at.x + p[k] * c + p[k + 2] * n, at.y + p[k + 1] * sy, at.z - p[k] * n + p[k + 2] * c], k);
  return world.createCollider(RAPIER.ColliderDesc.trimesh(v, new Uint32Array(i)));
}

/** Lanza el coche contra un punto desde `gap` metros y devuelve lo que pasa. */
function crash(data: StageData, target: { x: number; z: number }, from: { x: number; z: number }, speed: number) {
  const sim = new Simulation({ data, car: CARS[0], condition: 'seco', tyre: 'asfalto', automatic: true, assist: 0.6, damage: 1 });
  while (sim.session.phase !== 'running') sim.step();
  const d = Math.hypot(target.x - from.x, target.z - from.z);
  const [dx, dz] = [(target.x - from.x) / d, (target.z - from.z) / d];
  const near = data.track.nearest(from.x, from.z, 60)!;
  sim.trackIndex = near.index;
  sim.vehicle.place(from.x, data.terrain.surface(from.x, from.z), from.z, Math.atan2(dx, dz));
  sim.vehicle.body.setLinvel({ x: dx * speed, y: 0, z: dz * speed }, true);
  let hit = 0;
  let furthest = -Infinity;
  for (let t = 0; t < 120; t++) {
    sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    for (const e of sim.events.splice(0)) if (e.type === 'impact') hit = Math.max(hit, e.push);
    const p = sim.vehicle.body.translation();
    furthest = Math.max(furthest, (p.x - target.x) * dx + (p.z - target.z) * dz);
  }
  const out = { hit, furthest, speed: Math.hypot(sim.vehicle.body.linvel().x, sim.vehicle.body.linvel().z), worn: Math.max(...Object.values(sim.vehicle.damage.wear)) };
  sim.dispose();
  return out;
}

describe('rocas sólidas', () => {
  beforeAll(initPhysics);

  it.each(stages.map((s) => s.id))('%s: ninguna pisa el arcén, y chocan donde se ven', (id) => {
    const t0 = performance.now();
    const data = load(id);
    const ms = performance.now() - t0;
    const { track, cliffs, terrain } = data;
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const gaps: number[] = [];
    const ghost: number[] = [];
    let least = Infinity;
    cliffs.forEach((c, n) => {
      const { positions, indices } = cliffSolid(c);
      for (let k = 0; k < positions.length; k += 3) {
        const q = track.nearest(positions[k], positions[k + 2], 12);
        if (q) least = Math.min(least, q.dist - track.samples[q.index].width / 2 - SHOULDER);
      }
      if (n % 9) return;
      // Rayos a la altura de un coche, de la carretera hacia la roca, contra lo dibujado y contra lo sólido.
      const solid = world.createCollider(RAPIER.ColliderDesc.trimesh(positions, indices));
      const seen = drawn(world, CLIFFS[c.v].name, c, c.scale, c.tall);
      world.step();
      const half = CLIFFS[c.v].length * c.scale * 0.42;
      for (let side = -half; side <= half; side += 0.37) {
        for (const up of [0.4, 0.7, 1.1]) {
          const [nx, nz] = [Math.sin(c.rot), Math.cos(c.rot)];
          if (up + 0.45 * c.tall > 4.5 * c.tall) continue;
          const o = { x: c.x + nz * side + nx * 8, y: c.y + 0.45 * c.tall + up, z: c.z - nx * side + nz * 8 };
          const ray = new RAPIER.Ray(o, { x: -nx, y: 0, z: -nz });
          const a = solid.castRay(ray, 20, false);
          const b = seen.castRay(ray, 20, false);
          // Solo lo que asoma del talud: detrás ya para el terreno.
          if (b < 0 || terrain.surface(o.x - nx * b, o.z - nz * b) > o.y) continue;
          gaps.push(a < 0 ? 9 : Math.abs(a - b));
          // Muro invisible: lo sólido, claramente por delante de lo que se ve.
          ghost.push(a >= 0 && a < b - 0.5 ? 1 : 0);
        }
      }
      world.removeCollider(solid, false);
      world.removeCollider(seen, false);
    });
    world.free();
    gaps.sort((a, b) => a - b);
    const at = (q: number) => gaps[Math.floor((gaps.length - 1) * q)] ?? 0;
    const invisible = ghost.reduce((a, b) => a + b, 0) / ghost.length;
    console.log(id.padEnd(24), `${ms.toFixed(0)} ms`, 'riscos', cliffs.length, 'peñascos', data.props.filter((p) => p.kind === 'roca').length, 'bancales', data.stonework.terraces.length, 'hoyos', data.stonework.pits.length, 'dragos', data.stonework.dragos.length,
      'al arcén', least.toFixed(2), 'desvío', [0.5, 0.9, 0.99, 1].map((q) => at(q).toFixed(2)).join(' '), gaps.length, 'invisible', (invisible * 100).toFixed(1), '%');
    const people = data.props.filter((p) => p.kind === 'persona');
    const buried = people.filter((p) => insideCliff(cliffs, p.x, p.z)).length;
    console.log('  público', people.length, 'dentro de la roca, que no se dibuja', buried);
    expect(buried / people.length).toBeLessThan(0.25);
    expect(least).toBeGreaterThan(0.25);
    expect(at(0.5)).toBeLessThan(0.1);
    expect(at(0.9)).toBeLessThan(0.4);
    expect(invisible).toBeLessThan(0.05);
  });

  it('un peñasco choca con la forma que se dibuja', () => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const data = load(SOME[0]);
    const list = BOULDERS.map((_, v) => data.props.find((p) => p.kind === 'roca' && p.variant === v && p.scale > 0.6)!);
    for (const p of list) {
      const seen = drawn(world, BOULDERS[p.variant], p, p.scale, propHeight(p));
      const box = { lo: [Infinity, Infinity], hi: [-Infinity, -Infinity] };
      const v = seen.vertices();
      for (let k = 0; k < v.length; k += 3) [v[k], v[k + 2]].forEach((x, a) => { box.lo[a] = Math.min(box.lo[a], x); box.hi[a] = Math.max(box.hi[a], x); });
      const real = buildPhysicsWorld(data);
      new Obstacles(real, data).update(p.x, p.z);
      real.step();
      const inside = (x: number, z: number) => { let n = false; real.intersectionsWithPoint({ x, y: p.y + 0.35 * p.scale, z }, (c) => { n ||= c.shape.type === RAPIER.ShapeType.ConvexPolyhedron; return true; }); return n; };
      expect(inside(p.x, p.z)).toBe(true);
      for (const [x, z] of [[box.lo[0] - 0.05, p.z], [box.hi[0] + 0.05, p.z], [p.x, box.lo[1] - 0.05], [p.x, box.hi[1] + 0.05]]) expect(inside(x, z)).toBe(false);
      real.free();
    }
    world.free();
  });

  it.each(['risco', 'peñasco'])('dar contra un %s frena en seco y rompe, como un muro', (kind) => {
    const data = load(SOME[0]);
    const { track, terrain } = data;
    const spots = kind === 'risco'
      ? data.cliffs.map((c) => ({ x: c.x + Math.sin(c.rot) * 0.3, z: c.z + Math.cos(c.rot) * 0.3, size: 1, away: { x: Math.sin(c.rot), z: Math.cos(c.rot) } }))
      : data.props.filter((p) => p.kind === 'roca' && p.scale > 1.1).map((p) => {
        const s = track.samples[track.nearest(p.x, p.z, 40)?.index ?? 0];
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        return { x: p.x, z: p.z, size: p.scale, away: { x: (s.x - p.x) / d, z: (s.z - p.z) / d } };
      });
    // Con 8 m de carrera más o menos llanos hasta la roca, saliendo de la calzada.
    const onRoad = (s: (typeof spots)[number]) => { const q = track.nearest(s.x + s.away.x * 8, s.z + s.away.z * 8, 40); return !!q && q.dist < 1.6; };
    const clear = buildPhysicsWorld(data);
    clear.step();
    const open = (s: (typeof spots)[number]) => {
      const at = { x: s.x + s.away.x * 8, y: track.samples[track.nearest(s.x + s.away.x * 8, s.z + s.away.z * 8, 40)!.index].y + 0.5, z: s.z + s.away.z * 8 };
      const hit = clear.castRay(new RAPIER.Ray(at, { x: -s.away.x, y: 0, z: -s.away.z }), 5, true);
      return !hit;
    };
    const flat = spots.filter((s) => onRoad(s) && open(s) && [2, 4, 6, 8].every((d) => Math.abs(terrain.surface(s.x + s.away.x * d, s.z + s.away.z * d) - terrain.surface(s.x + s.away.x * 4, s.z + s.away.z * 4)) < 0.45)).slice(0, 10);
    clear.free();
    expect(flat.length).toBeGreaterThan(4);
    const runs = flat.map((s) => crash(data, s, { x: s.x + s.away.x * 8, z: s.z + s.away.z * 8 }, 16));
    console.log(kind, runs.map((r) => `golpe ${r.hit.toFixed(1)} m/s, pasa ${r.furthest.toFixed(1)} m, queda a ${r.speed.toFixed(1)}, daño ${r.worn.toFixed(2)}`));
    for (const r of runs) {
      expect(r.hit).toBeGreaterThan(5);
      expect(r.worn).toBeGreaterThan(0.1);
    }
  });
});
