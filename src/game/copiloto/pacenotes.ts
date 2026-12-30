import type { Corner, Track } from '../stages/track';

export type NoteIcon = 'izquierda' | 'derecha' | 'horquilla-izq' | 'horquilla-der' | 'rasante' | 'salida' | 'meta' | 'recta';

export interface PaceNote {
  /** Distancia en el tramo donde empieza lo anunciado. */
  s: number;
  icon: NoteIcon;
  /** 1 (muy cerrada) a 6 (muy abierta); 0 en horquillas y no curvas. */
  grade: number;
  text: string;
  warnings: string[];
}

export function cornerGrade(radius: number): number {
  if (radius <= 18) return 1;
  if (radius <= 28) return 2;
  if (radius <= 42) return 3;
  if (radius <= 62) return 4;
  if (radius <= 90) return 5;
  return 6;
}

export function buildPaceNotes(track: Track): PaceNote[] {
  const notes: PaceNote[] = [{ s: track.startS, icon: 'salida', grade: 0, text: 'Salida', warnings: [] }];
  const corners = track.corners.filter((c) => c.s0 >= track.startS && c.s0 < track.finishS);
  corners.forEach((c: Corner, i) => {
    const right = c.angle > 0;
    const hairpin = c.radius <= 24 && Math.abs(c.angle) >= 125;
    const side = right ? 'derecha' : 'izquierda';
    const grade = hairpin ? 0 : cornerGrade(c.radius);
    let text = hairpin ? `Horquilla ${side}` : `${right ? 'Derecha' : 'Izquierda'} ${grade}`;
    if (!hairpin && c.s1 - c.s0 > 75) text += ' larga';
    const warnings: string[] = [];
    if (c.shape && !hairpin) warnings.push(c.shape);
    if (c.radius < 32) warnings.push('no cortar');
    // Curva cerrada con caída por fuera tras una zona rápida.
    const mid = track.at((c.s0 + c.s1) / 2);
    const outside = right ? mid.left : mid.right;
    const previous = corners[i - 1];
    if (c.radius < 45 && outside === 'barranco' && c.s0 - (previous?.s1 ?? 0) > 90) warnings.push('peligro');
    const next = corners[i + 1];
    const gap = next ? next.s0 - c.s1 : Infinity;
    if (gap < 30 && next) text += ' y';
    else if (next && gap >= 80) warnings.push(`${Math.round(gap / 10) * 10}`);
    notes.push({ s: c.s0, icon: hairpin ? (right ? 'horquilla-der' : 'horquilla-izq') : side, grade, text, warnings });
  });
  // Rasantes: la pendiente pasa de subir a bajar.
  for (let i = 15; i < track.samples.length - 15; i++) {
    const a = track.samples[i - 14];
    const b = track.samples[i + 14];
    const p = track.samples[i];
    if (a.grade > 1.5 && b.grade < -1.5 && Math.abs(p.grade) < 1.5 && p.s > track.startS + 60 && p.s < track.finishS - 40) {
      if (!notes.some((n) => n.icon === 'rasante' && Math.abs(n.s - p.s) < 150))
        notes.push({ s: p.s, icon: 'rasante', grade: 0, text: 'Rasante', warnings: [] });
    }
  }
  notes.push({ s: track.finishS, icon: 'meta', grade: 0, text: 'Meta', warnings: [] });
  return notes.sort((a, b) => a.s - b.s);
}

export const noteSpeech = (n: PaceNote) => [n.text, ...n.warnings].join(', ');

/** Entrega cada nota una sola vez, con antelación proporcional a la velocidad. */
export class Copilot {
  private next = 0;
  constructor(readonly notes: PaceNote[]) {}

  reset() {
    this.next = 0;
  }

  update(s: number, speed: number): PaceNote | null {
    while (this.next < this.notes.length && this.notes[this.next].s < s - 12) this.next++;
    const n = this.notes[this.next];
    if (n && n.s - s <= Math.max(50, speed * 2.8)) {
      this.next++;
      return n;
    }
    return null;
  }

  /** Próxima nota por delante, para el indicador visual de distancia. */
  upcoming(s: number, count = 3): PaceNote[] {
    const out: PaceNote[] = [];
    for (const n of this.notes) {
      if (n.s > s - 4 && n.icon !== 'salida') out.push(n);
      if (out.length === count) break;
    }
    return out;
  }
}
