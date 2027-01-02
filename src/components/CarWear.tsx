import { PARTS, PART_NAMES, STAGE_NAMES, VITAL, wearStage, type Part, type Wear } from '../game/vehicles/damage';
import { tr } from '../i18n';

const COLORS = ['#4ade80', '#d9e04a', '#ffb400', '#ff6a1f', '#ff2a1f'];
export const wearColor = (v: number) => COLORS[wearStage(v)];

/** Vista desde arriba con el morro hacia arriba, en una caja de 64 × 124. */
const DRAW: Record<Part, React.ReactNode> = {
  carroceria: <path d="M19 7Q32 2 45 7Q52 10 53.500 22L54.500 40L53.500 58L54.500 88L53.500 106Q52 114 44 116Q32 119 20 116Q12 114 10.500 106L9.500 88L10.500 58L9.500 40L10.500 22Q12 10 19 7Z" fill="none" stroke="currentColor" strokeWidth="3" />,
  radiador: <path d="M20 10.500Q32 7.500 44 10.500V14H20Z" />,
  motor: <path d="M22 17h20v5h2v8h-2v5H22v-5h-2v-8h2Z" />,
  direccion: <><path d="M16 37.500h32v2.600H16z" /><circle cx="24" cy="55" r="5.500" fill="none" stroke="currentColor" strokeWidth="2.400" /><path d="M23 40h2v10h-2z" /></>,
  suspension_del: <path d="M13 21l5 3-5 3 5 3-5 3zM51 21l-5 3 5 3-5 3 5 3z" />,
  suspension_tra: <path d="M13 87l5 3-5 3 5 3-5 3zM51 87l-5 3 5 3-5 3 5 3z" />,
  frenos_del: <path d="M7.600 20h2.600v14H7.600zM53.800 20h2.600v14h-2.600z" />,
  frenos_tra: <path d="M7.600 86h2.600v14H7.600zM53.800 86h2.600v14h-2.600z" />,
  neumaticos: <path d="M2 17q0-2 2-2h2.800v24H4q-2 0-2-2zM62 17q0-2-2-2h-2.800v24H60q2 0 2-2zM2 83q0-2 2-2h2.800v24H4q-2 0-2-2zM62 83q0-2-2-2h-2.800v24H60q2 0 2-2z" />,
  transmision: <path d="M29.500 38.500h5V88h5v7h-15v-7h5z" />,
};

/** Coche visto desde arriba, con cada parte en el color de su estado. Al empeorar una, destella. */
export function CarWear({ wear, className = '' }: { wear: Wear; className?: string }) {
  const text = PARTS.map((p) => `${tr(PART_NAMES[p])} ${tr(STAGE_NAMES[wearStage(wear[p])])}`).join(', ');
  return (
    <svg viewBox="0 0 64 124" className={className} role="img" aria-label={text}>
      <path d="M19 7Q32 2 45 7Q52 10 53.500 22L54.500 40L53.500 58L54.500 88L53.500 106Q52 114 44 116Q32 119 20 116Q12 114 10.500 106L9.500 88L10.500 58L9.500 40L10.500 22Q12 10 19 7Z" fill="rgb(11 16 22 / 0.78)" />
      <path d="M8 44l-5 2v4l6 1zM56 44l5 2v4l-6 1z" fill="rgb(255 255 255 / 0.35)" />
      <path d="M14.500 47Q32 40 49.500 47L46 58H18Z" fill="rgb(140 180 210 / 0.35)" />
      <path d="M18 60h28v24H18z" fill="rgb(255 255 255 / 0.09)" />
      <path d="M18 86h28l3 9Q32 99 15 95Z" fill="rgb(140 180 210 / 0.25)" />
      {PARTS.map((p) => (
        // La clave cambia cada diez puntos: así el destello se repite con cada golpe.
        <g key={`${p}${Math.floor(wear[p] * 10)}`} fill="currentColor" className={wear[p] > 0.1 ? 'wear-hit' : 'opacity-60'} style={{ color: wearColor(wear[p]) }}>{DRAW[p]}</g>
      ))}
    </svg>
  );
}

/** Silueta en carrera: estado de todo el coche y, debajo, la pieza que peor está. */
export function LiveWear({ wear, limit }: { wear: Wear; limit?: number }) {
  // Con regla de abandono interesan las piezas que pueden parar el coche.
  const worst = (limit ? VITAL : PARTS).reduce((a, p) => (wear[p] > wear[a] ? p : a));
  const pct = Math.round(wear[worst] * 100);
  const danger = !!limit && pct >= limit - 25;
  return (
    <div className="flex w-20 flex-col items-center sm:w-24" data-testid="danos">
      <CarWear wear={wear} className="h-28 sm:h-36" />
      {wearStage(wear[worst]) > 0 && (
        <div className={`race-label mt-1 w-full bg-black/65 px-1 py-0.5 text-center text-[11px] leading-tight ${danger ? 'animate-pulse' : ''}`} style={{ color: wearColor(wear[worst]) }}>
          {tr(PART_NAMES[worst])}<span className="tabnum block text-sm">{pct} %{limit ? <span className="text-white/60"> / {limit}</span> : null}</span>
        </div>
      )}
    </div>
  );
}

/** Lista con barra y daño de cada parte: el mismo porcentaje que en carrera y en el taller. */
export function WearList({ wear, children }: { wear: Wear; children?: (p: Part) => React.ReactNode }) {
  return (
    <ul className="grid gap-1.5">
      {PARTS.map((p) => (
        <li key={p} className="race-label flex items-center gap-3 text-sm">
          <span className="w-36">{tr(PART_NAMES[p])}</span>
          <span className="h-2 min-w-12 flex-1 -skew-x-12 bg-white/10"><span className="block h-full" style={{ width: `${Math.round(wear[p] * 100)}%`, background: wearColor(wear[p]) }} /></span>
          <span className="tabnum w-10 text-right">{Math.round(wear[p] * 100)} %</span>
          {children?.(p)}
        </li>
      ))}
    </ul>
  );
}
