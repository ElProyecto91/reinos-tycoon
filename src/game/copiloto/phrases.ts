import type { PaceNote } from './pacenotes';

/** Las distancias largas se cantan redondeadas a cientos, como en un rally. */
const spoken = (warning: string) => (Number(warning) > 800 ? String(Math.min(4000, Math.round(Number(warning) / 100) * 100)) : warning);

/** Trozos de una nota; cada uno es un fragmento grabado de `public/sonidos/copiloto.mp3`. */
export const notePhrases = (n: PaceNote) => [n.text, ...n.warnings.map(spoken)];

const GRADES = [1, 2, 3, 4, 5, 6];
const DISTANCES = [...Array.from({ length: 73 }, (_, i) => 80 + i * 10), ...Array.from({ length: 32 }, (_, i) => 900 + i * 100)];

/** Todo lo que puede decir el copiloto. */
export const PHRASES: string[] = [
  ...['Izquierda', 'Derecha'].flatMap((side) => GRADES.flatMap((g) => ['', ' larga', ' y', ' larga y'].map((end) => `${side} ${g}${end}`))),
  ...['Horquilla izquierda', 'Horquilla derecha'].flatMap((t) => [t, `${t} y`]),
  'cierra', 'abre', 'no cortar', 'peligro', 'Rasante', 'Salida', 'Meta',
  ...DISTANCES.map(String),
];
