import { clamp } from '../../utils/math';
import type { DriveInput } from '../vehicles/vehicleSim';
import type { Simulation } from './simulation';

/** Piloto automático (pruebas y modo demostración; sus tiempos nunca se guardan). */
export function autopilot(sim: Simulation, grip = 7.2): DriveInput {
  const { track } = sim.config.data;
  const car = sim.vehicle;
  const pos = car.body.translation();
  const s = track.samples[sim.trackIndex].s;
  const speed = Math.max(0, car.speed);

  const target = track.at(Math.min(track.length, s + 5 + speed * 0.38));
  const f = car.forward;
  const dx = target.x - pos.x;
  const dz = target.z - pos.z;
  const right = -dx * f.z + dz * f.x;
  const ahead = dx * f.x + dz * f.z;
  const angle = Math.atan2(right, ahead);
  const maxSteer = car.spec.steerMax / (1 + Math.max(0, speed - 6) / 22);
  const L = car.spec.wheelbase;
  const delta = Math.atan((2 * L * Math.sin(angle)) / Math.max(4, Math.hypot(dx, dz)));
  const steer = clamp((delta / maxSteer) * 1.15, -1, 1);

  const wet = sim.config.condition === 'mojado' ? 0.72 : 1;
  const lat = grip * wet * car.spec.grip;
  let allowed = 70;
  for (let d = 0; d < 130; d += 4) {
    const p = track.at(Math.min(track.length, s + d));
    if (Math.abs(p.k) > 0.001) {
      const vc = Math.sqrt(lat / Math.abs(p.k));
      allowed = Math.min(allowed, Math.sqrt(vc * vc + 2 * lat * 0.75 * Math.max(0, d - 6)));
    }
  }
  return {
    throttle: speed < allowed ? clamp((allowed - speed) / 2, 0.15, 1) : 0,
    brake: speed > allowed + 1 ? clamp((speed - allowed) / 5, 0.2, 1) : 0,
    steer,
    handbrake: false,
  };
}
