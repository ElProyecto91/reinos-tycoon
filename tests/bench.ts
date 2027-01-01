import RAPIER from '@dimforge/rapier3d-compat';
import { getCar } from '../src/data/cars';
import { STEP } from '../src/game/engine/session';
import { surfaceProps } from '../src/game/physics/surfaces';
import { Damage, noWear, type Wear } from '../src/game/vehicles/damage';
import { NO_INPUT, Vehicle } from '../src/game/vehicles/vehicleSim';

/** Coche en una explanada de asfalto seco, ya asentado sobre las ruedas. */
export function bench(wear: Wear = noWear(), spec = getCar('toyoda-yariz-r2'), assist = 0.6) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, -1, 0));
  const vehicle = new Vehicle(world, spec, { surfaceAt: () => 'asfalto', props: (s) => surfaceProps(s, 'seco', 'asfalto') }, true, assist, new Damage(1, wear));
  vehicle.place(0, 0, 0, 0);
  const run = (input: object, seconds: number) => {
    for (let i = 0; i < seconds / STEP; i++) {
      vehicle.update({ ...NO_INPUT, ...input }, STEP);
      world.step();
    }
  };
  run({}, 1);
  return { vehicle, run };
}
