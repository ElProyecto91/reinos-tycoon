import type { CarSpec } from '../../data/cars';
import type { RaceResult } from '../../game/engine/session';
import { STEP } from '../../game/engine/session';

export type ResultStatus = 'valido' | 'revision' | 'no_valido';

export interface Validation {
  status: ResultStatus;
  flags: string[];
}

/**
 * Comprobaciones de coherencia. La simulación corre en el dispositivo del jugador,
 * así que esto detecta trampas burdas y errores, NO garantiza que no haya trampas.
 */
export function validateResult(r: RaceResult, car: CarSpec, stageLength: number, expectedSplits: number): Validation {
  const bad: string[] = [];
  const review: string[] = [];
  const vmax = car.gears[car.gears.length - 1];

  if (r.splits.length !== expectedSplits) bad.push('recorrido_incompleto');
  if (r.splits.some((t, i) => !(t > (i ? r.splits[i - 1] : 0)))) bad.push('parciales_desordenados');
  if (Math.abs(r.splits[r.splits.length - 1] - r.driveTime) > 0.02) bad.push('tiempo_incoherente');
  if (r.driveTime < stageLength / vmax) bad.push('tiempo_imposible');
  if (Math.abs(r.total - r.driveTime - r.penalties.reduce((a, p) => a + p.seconds, 0)) > 0.01) bad.push('penalizaciones_incoherentes');

  if (r.telemetry.maxSpeed > vmax * 1.15) review.push('velocidad_excesiva');
  if (r.telemetry.maxStepDistance > vmax * 1.3 * STEP + 0.15) review.push('salto_de_posicion');
  // Cámara lenta: el tiempo real supera claramente al simulado.
  if (r.telemetry.wallTime > r.driveTime * 1.12 + 2) review.push('simulacion_ralentizada');
  // Aceleración del reloj: el tiempo real es menor que el simulado.
  if (r.telemetry.wallTime < r.driveTime * 0.95 - 1) review.push('reloj_acelerado');
  if (r.telemetry.pauses > 0) review.push('pausas');

  return { status: bad.length ? 'no_valido' : review.length ? 'revision' : 'valido', flags: [...bad, ...review] };
}

export const FLAG_LABELS: Record<string, string> = {
  recorrido_incompleto: 'Recorrido incompleto',
  parciales_desordenados: 'Parciales fuera de orden',
  tiempo_incoherente: 'Tiempo incoherente',
  tiempo_imposible: 'Tiempo físicamente imposible',
  penalizaciones_incoherentes: 'Penalizaciones incoherentes',
  velocidad_excesiva: 'Velocidad por encima de la máxima',
  salto_de_posicion: 'Salto de posición',
  simulacion_ralentizada: 'El juego fue a cámara lenta (equipo lento o manipulación)',
  reloj_acelerado: 'Reloj acelerado',
  pausas: 'Carrera con pausas',
  danos_incoherentes: 'El estado del coche no cuadra con el de la salida',
  tiempo_sospechoso: 'Mucho más rápido de lo que se espera en este tramo',
  averiado: 'Las reglas de la liga no dejaban seguir con esos daños',
  envio_tardio: 'Enviado mucho después de correr (corte de red o intento repetido)',
  salida_sin_confirmar: 'La salida no llegó al servidor (mala cobertura o intento repetido)',
};
