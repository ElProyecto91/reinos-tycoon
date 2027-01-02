import type { PaceNote } from '../game/copiloto/pacenotes';

const BEND = [0, 120, 90, 70, 52, 36, 22];

/** Flecha cuyo quiebro refleja lo cerrada que es la curva. */
export function NoteIcon({ note, size = 56 }: { note: PaceNote; size?: number }) {
  const left = note.icon === 'izquierda' || note.icon === 'horquilla-izq';
  const color = note.grade === 0 ? (note.icon.startsWith('horquilla') ? '#ff3b1f' : '#fff') : note.grade <= 2 ? '#ff3b1f' : note.grade <= 4 ? '#ffb400' : '#4ade80';
  let body;
  if (note.icon === 'rasante') body = <path d="M8 46 Q32 6 56 46" />;
  else if (note.icon === 'meta' || note.icon === 'salida') body = <path d="M16 56 V8 H50 L42 19 L50 30 H16" />;
  else if (note.icon.startsWith('horquilla')) body = (<><path d="M46 58 V26 A14 14 0 0 0 18 26 V44" /><path d="M9 36 L18 47 L27 36" /></>);
  else {
    const a = (BEND[note.grade] * Math.PI) / 180;
    const x = 28 + Math.sin(a) * 24;
    const y = 36 - Math.cos(a) * 24;
    const head = (d: number) => `${x + Math.sin(a + d) * 13} ${y - Math.cos(a + d) * 13}`;
    body = (<><path d={`M28 58 V36 L${x} ${y}`} /><path d={`M${head(Math.PI * 0.77)} L${x} ${y} L${head(-Math.PI * 0.77)}`} /></>);
  }
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" style={left ? { transform: 'scaleX(-1)' } : undefined} aria-hidden="true">
      {body}
    </svg>
  );
}
