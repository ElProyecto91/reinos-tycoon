import type { PointerEvent } from 'react';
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

export function TouchControls({ press, swap, scale, manual }: { press: Press; swap: boolean; scale: number; manual: boolean }) {
  const s = (v: number) => ({ zoom: v });
  const steering = (
    <div className="flex items-end gap-3" style={s(scale)}>
      <Pad b="left" press={press} label="Izquierda" className="h-24 w-22 rounded-2xl text-5xl">◀</Pad>
      <Pad b="right" press={press} label="Derecha" className="h-24 w-22 rounded-2xl text-5xl">▶</Pad>
    </div>
  );
  const pedals = (
    <div className="flex items-end gap-3" style={s(scale)}>
      <div className="flex flex-col gap-3">
        {manual && (
          <div className="flex gap-2">
            <Pad b="shiftDown" press={press} label="Bajar marcha" className="h-13 w-13 rounded-full text-2xl">−</Pad>
            <Pad b="shiftUp" press={press} label="Subir marcha" className="h-13 w-13 rounded-full text-2xl">+</Pad>
          </div>
        )}
        <Pad b="handbrake" press={press} label="Freno de mano" className="h-16 w-16 self-end rounded-full text-base">MANO</Pad>
        <Pad b="brake" press={press} label="Freno" className="h-22 w-20 rounded-2xl text-xl">FRENO</Pad>
      </div>
      <Pad b="throttle" press={press} label="Acelerador" className="h-36 w-22 rounded-2xl text-2xl">GAS</Pad>
    </div>
  );
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {swap ? pedals : steering}
      {swap ? steering : pedals}
    </div>
  );
}
