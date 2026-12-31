/** Grabación compacta de la trayectoria: posición y orientación a 10 Hz. */
export const REPLAY_EVERY = 12; // pasos de física (120 Hz) por fotograma grabado
export const REPLAY_HZ = 120 / REPLAY_EVERY;
const STRIDE = 7;

export interface Frame {
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
}

export class Recorder {
  private readonly data: number[] = [];

  push(p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number; w: number }) {
    this.data.push(
      Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100),
      Math.round(q.x * 30000), Math.round(q.y * 30000), Math.round(q.z * 30000), Math.round(q.w * 30000),
    );
  }

  /** Codifica como diferencias entre fotogramas en base36. */
  encode(): string {
    const out: string[] = [];
    for (let i = 0; i < this.data.length; i++) out.push((this.data[i] - (i >= STRIDE ? this.data[i - STRIDE] : 0)).toString(36));
    return out.join(',');
  }
}

export function decodeReplay(encoded: string): Frame[] {
  if (!encoded) return [];
  const values = encoded.split(',').map((t) => parseInt(t, 36));
  // Puede venir de otro dispositivo: ante un dato roto, sin repetición.
  if (values.some((v) => !Number.isFinite(v))) return [];
  for (let i = STRIDE; i < values.length; i++) values[i] += values[i - STRIDE];
  const frames: Frame[] = [];
  for (let i = 0; i + STRIDE <= values.length; i += STRIDE) {
    frames.push({
      x: values[i] / 100, y: values[i + 1] / 100, z: values[i + 2] / 100,
      qx: values[i + 3] / 30000, qy: values[i + 4] / 30000, qz: values[i + 5] / 30000, qw: values[i + 6] / 30000,
    });
  }
  return frames;
}
