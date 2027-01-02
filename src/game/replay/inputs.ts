import type { DriveInput } from '../vehicles/vehicleSim';

/** Finura con la que se guardan (y se aplican) volante y pedales: repetir la grabación da exactamente los mismos mandos. */
const STEER = 500;
const PEDAL = 100;
const HANDBRAKE = 1;
const UP = 2;
const DOWN = 4;
const RECOVER = 8;
const GO = 16;

/** Un tramo de pasos de física con los mismos mandos. */
interface Span { steps: number; steer: number; throttle: number; brake: number; bits: number }

export interface TapeStep { input: DriveInput; recover: boolean; go: boolean }

const clamp = (v: number, a: number) => Math.min(1, Math.max(a, v || 0));

/** Graba los mandos paso a paso, desde que se coloca el coche hasta que acaba la carrera. */
export class Tape {
  private readonly spans: Span[] = [];
  private pending = 0;

  /** Apunta los mandos de un paso y los devuelve redondeados: son los que se aplican. */
  push(i: DriveInput): DriveInput {
    const steer = Math.round(clamp(i.steer, -1) * STEER);
    const throttle = Math.round(clamp(i.throttle, 0) * PEDAL);
    const brake = Math.round(clamp(i.brake, 0) * PEDAL);
    const bits = (i.handbrake ? HANDBRAKE : 0) | (i.shiftUp ? UP : 0) | (i.shiftDown ? DOWN : 0);
    const last = this.spans.at(-1);
    if (last && !this.pending && last.steer === steer && last.throttle === throttle && last.brake === brake && (last.bits & 7) === bits) last.steps++;
    else this.spans.push({ steps: 1, steer, throttle, brake, bits: bits | this.pending });
    this.pending = 0;
    return play({ steps: 1, steer, throttle, brake, bits });
  }

  /** Justo antes del próximo paso se pide volver a la pista. */
  recover() {
    this.pending |= RECOVER;
  }

  /** El paso recién grabado es el que da la salida. */
  go() {
    const last = this.spans.at(-1)!;
    if (last.steps > 1) {
      last.steps--;
      this.spans.push({ ...last, steps: 1, bits: (last.bits & 7) | GO });
    } else last.bits |= GO;
    this.pending = 0;
  }

  encode(): string {
    let steer = 0;
    return this.spans.map((s) => {
      const text = [s.steps, s.steer - steer, s.throttle, s.brake, s.bits].map((n) => n.toString(36)).join(',');
      steer = s.steer;
      return text;
    }).join(':');
  }
}

const play = (s: Span): DriveInput => ({ steer: s.steer / STEER, throttle: s.throttle / PEDAL, brake: s.brake / PEDAL, handbrake: !!(s.bits & HANDBRAKE), shiftUp: !!(s.bits & UP), shiftDown: !!(s.bits & DOWN) });

/** Grabación completa: versión de la física, tipo de cambio y pasos. Viene de otro dispositivo: ante un dato roto, o una carrera de más de media hora, sin pasos. */
export function decodeTape(text: string): { physics: number; automatic: boolean; steps: TapeStep[] } {
  const [head, ...parts] = text.split(':');
  const [physics, automatic] = head.split(',').map(Number);
  return { physics, automatic: automatic === 1, steps: decodeSteps(parts) };
}

function decodeSteps(parts: string[]): TapeStep[] {
  const steps: TapeStep[] = [];
  let steer = 0;
  for (const part of parts) {
    const n = part.split(',').map((t) => parseInt(t, 36));
    if (n.length !== 5 || n.some((v) => !Number.isFinite(v)) || n[0] < 1 || steps.length + n[0] > 216000) return [];
    steer += n[1];
    const span: Span = { steps: n[0], steer, throttle: n[2], brake: n[3], bits: n[4] };
    const input = play(span);
    for (let i = 0; i < span.steps; i++) steps.push({ input, recover: i === 0 && !!(span.bits & RECOVER), go: i === 0 && !!(span.bits & GO) });
  }
  return steps;
}
