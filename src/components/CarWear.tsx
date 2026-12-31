import { PARTS, PART_NAMES, STAGE_NAMES, wearStage, type Part, type Wear } from '../game/vehicles/damage';

const COLORS = ['#4ade80', '#d9e04a', '#ffb400', '#ff3b1f'];
export const wearColor = (v: number) => COLORS[wearStage(v)];

const DRAW: Record<Part, React.ReactNode> = {
  motor: <rect x="13" y="7" width="14" height="13" rx="2" />,
  direccion: <path d="M8 24h24v3H8z M18.5 24h3v9h-3z" />,
  suspension: <path d="M3 16h5v13H3z M32 16h5v13h-5z M3 51h5v13H3z M32 51h5v13h-5z" />,
  cambio: <path d="M16.5 36h7v16h-7z" />,
};

/** Coche visto desde arriba, con cada parte en el color de su estado. */
export function CarWear({ wear, className = '' }: { wear: Wear; className?: string }) {
  const text = PARTS.map((p) => `${PART_NAMES[p]} ${STAGE_NAMES[wearStage(wear[p])]}`).join(', ');
  return (
    <svg viewBox="0 0 40 76" className={className} role="img" aria-label={text}>
      <path d="M11 3h18q4 1 4 8v54q0 7-5 8H12q-5-1-5-8V11q0-7 4-8z" fill="rgb(11 16 22 / 0.72)" stroke="rgb(255 255 255 / 0.5)" strokeWidth="1.4" />
      {PARTS.map((p) => <g key={p} fill={wearColor(wear[p])}>{DRAW[p]}</g>)}
    </svg>
  );
}

/** Lista con barra y estado de cada parte. */
export function WearList({ wear, children }: { wear: Wear; children?: (p: Part) => React.ReactNode }) {
  return (
    <ul className="grid gap-1.5">
      {PARTS.map((p) => (
        <li key={p} className="race-label flex items-center gap-3 text-sm">
          <span className="w-24">{PART_NAMES[p]}</span>
          <span className="h-2 min-w-12 flex-1 -skew-x-12 bg-white/10"><span className="block h-full" style={{ width: `${Math.round((1 - wear[p]) * 100)}%`, background: wearColor(wear[p]) }} /></span>
          <span className="tabnum w-10 text-right">{Math.round((1 - wear[p]) * 100)}%</span>
          {children?.(p)}
        </li>
      ))}
    </ul>
  );
}
