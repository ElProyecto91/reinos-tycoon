import { useSyncExternalStore, type PointerEvent } from 'react';
import type { TouchButton } from '../game/controls/input';

type Press = (b: TouchButton, pressed: boolean) => void;

function Pad({ b, press, label, className, children }: { b: TouchButton; press: Press; label: string; className: string; children: React.ReactNode }) {
  const set = (on: boolean) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const active = el.dataset.on === '1';
    if (on === active) return;
    el.dataset.on = on ? '1' : '';
    if (on) el.setPointerCapture?.(e.pointerId);
    press(b, on);
  };
  return (
    <button
      type="button" aria-label={label}
      onPointerDown={set(true)} onPointerUp={set(false)} onPointerCancel={set(false)} onLostPointerCapture={set(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={`no-select race-title pointer-events-auto flex items-center justify-center border-2 border-white/35 bg-black/35 text-white backdrop-blur-sm data-[on=1]:border-ambar data-[on=1]:bg-ambar/50 ${className}`}
    >
      {children}
    </button>
  );
}

const Arrow = ({ flip }: { flip?: boolean }) => (
  <svg viewBox="0 0 48 48" className={`w-3/5 ${flip ? '-scale-x-100' : ''}`} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M40 38 C38 22 28 17 9 18 M20 7 L8 18 L20 30" />
  </svg>
);
const Pedal = ({ long }: { long?: boolean }) => (
  <svg viewBox={long ? '0 0 40 72' : '0 0 60 44'} className={long ? 'h-4/5' : 'w-4/5'} fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
    <rect x="2" y="2" width={long ? 36 : 56} height={long ? 68 : 40} rx="7" />
    {(long ? [14, 27, 40, 53] : [13, 28]).flatMap((y) => (long ? [12, 27] : [13, 30, 47]).map((x) => <circle key={`${x}-${y}`} cx={x} cy={y + 2} r="3.2" />))}
  </svg>
);
const Lever = () => (
  <svg viewBox="0 0 48 48" className="w-3/5" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" aria-hidden="true">
    <path d="M10 40 L34 12 M28 8 L39 17 M6 40 H28" />
  </svg>
);

const onResize = (fn: () => void) => {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
};

export function TouchControls({ press, swap, scale: wanted, manual }: { press: Press; swap: boolean; scale: number; manual: boolean }) {
  const width = useSyncExternalStore(onResize, () => window.innerWidth);
  // Los dos grupos caben siempre, también con el móvil en vertical: 452 px a tamaño normal, 516 con cambio manual.
  const scale = Math.min(wanted, (width - 40) / (manual ? 516 : 452));
  const s = (v: number) => ({ zoom: v });
  const steering = (
    <div className="flex items-end gap-3" style={s(scale)}>
      <Pad b="left" press={press} label="Izquierda" className="h-24 w-24 rounded-2xl"><Arrow /></Pad>
      <Pad b="right" press={press} label="Derecha" className="h-24 w-24 rounded-2xl"><Arrow flip /></Pad>
    </div>
  );
  const pedals = (
    <div className="flex items-end gap-2.5" style={s(scale)}>
      {manual && (
        <div className="flex flex-col gap-2">
          <Pad b="shiftUp" press={press} label="Subir marcha" className="h-13 w-13 rounded-full text-2xl">+</Pad>
          <Pad b="shiftDown" press={press} label="Bajar marcha" className="h-13 w-13 rounded-full text-2xl">−</Pad>
        </div>
      )}
      <Pad b="handbrake" press={press} label="Freno de mano" className="h-20 w-18 rounded-2xl"><Lever /></Pad>
      <Pad b="brake" press={press} label="Freno" className="h-22 w-24 rounded-2xl"><Pedal /></Pad>
      <Pad b="throttle" press={press} label="Acelerador" className="h-32 w-20 rounded-2xl"><Pedal long /></Pad>
    </div>
  );
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {swap ? pedals : steering}
      {swap ? steering : pedals}
    </div>
  );
}
