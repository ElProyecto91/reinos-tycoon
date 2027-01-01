import type { RaceResult } from '../engine/session';
import { PHYSICS, Simulation, type SimConfig } from '../engine/simulation';
import { decodeTape } from './inputs';

/** `result` nulo: con esos mandos no se llega a la meta. `other`: se corrió con otra versión de la física y no se puede saber. */
export interface Rerun { result: RaceResult | null; other: boolean }

/**
 * Lo que da de verdad una grabación de mandos: se vuelve a simular la carrera entera, sin dibujar.
 * Cede el hilo cada pocos pasos, así que la pantalla sigue respondiendo.
 */
export async function rerun(config: Omit<SimConfig, 'automatic'>, tape: string, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<Rerun> {
  const { physics, automatic, steps } = decodeTape(tape);
  if (physics !== PHYSICS) return { result: null, other: true };
  const sim = new Simulation({ ...config, automatic });
  try {
    for (let i = 0; i < steps.length && sim.session.phase !== 'finished'; i++) {
      const { input, recover, go } = steps[i];
      if (recover) sim.recover();
      // La cuenta atrás dura lo que duró: la tripulación puede tardar en subir.
      if (sim.session.phase === 'countdown') sim.session.countdown = go ? 0 : 1;
      sim.step(input);
      sim.events.length = 0;
      if (i % 300 === 299) await pause();
    }
    return { result: sim.session.retired ? null : sim.session.result, other: false };
  } finally {
    sim.dispose();
  }
}
