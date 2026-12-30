import type { SegmentSpan, Track } from '../stages/track';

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
  if (radius <= 25) return 1;
  if (radius <= 34) return 2;
  if (radius <= 48) return 3;
  if (radius <= 68) return 4;
  if (radius <= 95) return 5;
  return 6;
}

const FLAG_TEXT = { noCortar: 'no cortar', estrecha: 'estrecha', peligro: 'peligro' } as const;

export function buildPaceNotes(track: Track): PaceNote[] {
  const notes: PaceNote[] = [
    { s: track.startS, icon: 'salida', grade: 0, text: 'Salida', warnings: [] },
  ];
  const corners = track.spans.filter((sp) => sp.angle !== 0 && sp.s0 < track.finishS);
  corners.forEach((sp: SegmentSpan, i) => {
    const right = sp.angle > 0;
    const hairpin = sp.radius <= 20 && Math.abs(sp.angle) >= 135;
    const side = right ? 'derecha' : 'izquierda';
    const grade = hairpin ? 0 : cornerGrade(sp.radius);
    let text = hairpin ? `Horquilla ${side}` : `${right ? 'Derecha' : 'Izquierda'} ${grade}`;
    if (!hairpin && (Math.abs(sp.angle) >= 100 || Math.abs(sp.angle) * (Math.PI / 180) * sp.radius > 95)) text += ' larga';
    const warnings: string[] = sp.flags.map((f) => FLAG_TEXT[f]);
    const next = corners[i + 1];
    const gap = next ? next.s0 - sp.s1 : Infinity;
    if (gap < 45 && next) text += ' y';
    else if (next && gap >= 60) warnings.push(`${Math.round(gap / 10) * 10}`);
    notes.push({
      s: sp.s0,
      icon: hairpin ? (right ? 'horquilla-der' : 'horquilla-izq') : side,
      grade, text, warnings,
    });
  });
  // Rasantes: la pendiente pasa de subir a bajar.
  for (let i = 15; i < track.samples.length - 15; i++) {
    const a = track.samples[i - 10];
    const b = track.samples[i + 10];
    const p = track.samples[i];
    if (a.grade - b.grade > 3 && p.grade <= (a.grade + b.grade) / 2 && a.grade > 0.5 && p.s < track.finishS - 40) {
      if (!notes.some((n) => n.icon === 'rasante' && Math.abs(n.s - p.s) < 120))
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
    if (n && n.s - s <= Math.max(55, speed * 3.2)) {
      this.next++;
      return n;
    }
    return null;
  }

  /** Próxima nota por delante, para el indicador visual de distancia. */
  upcoming(s: number, count = 2): PaceNote[] {
    return this.notes.filter((n) => n.s > s - 4 && n.icon !== 'salida').slice(0, count);
  }
}
