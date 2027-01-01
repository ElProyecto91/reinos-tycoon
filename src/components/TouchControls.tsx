import { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore, type DOMAttributes, type PointerEvent } from 'react';
import type { TouchAxis, TouchButton } from '../game/controls/input';
import { useSettings } from '../stores/settings';
import { clamp } from '../utils/math';
import { tr } from '../i18n';

type Press = (b: TouchButton, pressed: boolean) => void;
type Slide = (a: TouchAxis, value: number | null) => void;

/** Tamaño de pantalla y escala de los botones; `edit` los convierte en piezas que se arrastran. */
const Board = createContext({ width: 1, height: 1, scale: 1, edit: false });
const side = (width: number, height: number) => (width > height ? 'h' : 'v');

/** Botón que se coloca arrastrando; en carrera hace lo que digan sus `handlers`. */
function Pad({ b, label, className, children, ...handlers }: { b: TouchButton | TouchAxis; label: string; className: string; children: React.ReactNode } & DOMAttributes<HTMLButtonElement>) {
  const { width, height, scale, edit } = useContext(Board);
  const layout = useSettings((s) => s.touchLayout);
  const key = side(width, height);
  const [mx, my] = layout[key][b] ?? [0, 0];
  const ref = useRef<HTMLButtonElement>(null);
  const grab = useRef<{ x: number; y: number; home: DOMRect } | null>(null);
  /** Pone el botón a `x`,`y` px de su sitio sin dejar que se salga de la pantalla; devuelve dónde queda. */
  const put = (x: number, y: number, home: DOMRect) => {
    const at = [clamp(x, 4 - home.left, width - 4 - home.right), clamp(y, 4 - home.top, height - 4 - home.bottom)];
    ref.current!.style.translate = `${at[0] / scale}px ${at[1] / scale}px`;
    return at;
  };
  // El sitio de partida se mide sin mover: depende del tamaño, del lado del volante y del cambio manual.
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.translate = 'none';
    if (mx || my) put(mx * width, my * height, el.getBoundingClientRect());
  });
  const drag = {
    onPointerDown(e: PointerEvent<HTMLButtonElement>) {
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      const now = el.style.translate;
      el.style.translate = 'none';
      const home = el.getBoundingClientRect();
      el.style.translate = now;
      const box = el.getBoundingClientRect();
      grab.current = { x: e.clientX - (box.left - home.left), y: e.clientY - (box.top - home.top), home };
    },
    onPointerMove(e: PointerEvent<HTMLButtonElement>) {
      const g = grab.current;
      if (g) put(e.clientX - g.x, e.clientY - g.y, g.home);
    },
    onPointerUp(e: PointerEvent<HTMLButtonElement>) {
      const g = grab.current;
      if (!g) return;
      grab.current = null;
      const [x, y] = put(e.clientX - g.x, e.clientY - g.y, g.home);
      useSettings.getState().set({ touchLayout: { ...layout, [key]: { ...layout[key], [b]: [x / width, y / height] } } });
    },
  };
  return (
    <button
      ref={ref} type="button" aria-label={label}
      {...(edit ? drag : handlers)}
      onContextMenu={(e) => e.preventDefault()}
      className={`no-select race-title pointer-events-auto flex touch-none items-center justify-center border-2 border-white/35 bg-black/35 text-white backdrop-blur-sm data-[on=1]:border-ambar data-[on=1]:bg-ambar/50 ${className}`}
    >
      {children}
    </button>
  );
}

/** Todo o nada. */
function Key({ press, ...pad }: { b: TouchButton; press: Press; label: string; className: string; children: React.ReactNode }) {
  const set = (on: boolean) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const active = el.dataset.on === '1';
    if (on === active) return;
    el.dataset.on = on ? '1' : '';
    if (on) el.setPointerCapture?.(e.pointerId);
    press(pad.b, on);
  };
  return <Pad {...pad} onPointerDown={set(true)} onPointerUp={set(false)} onPointerCancel={set(false)} onLostPointerCapture={set(false)} />;
}

/**
 * Con recorrido. El volante se centra donde se apoya el pulgar y ese centro lo sigue cuando se pasa del
 * tope, para que el contravolante empiece al instante. Los pedales pisan según la altura del dedo.
 */
function Slider({ slide, sens = 1, ...pad }: { b: TouchAxis; slide: Slide; sens?: number; label: string; className: string; children: React.ReactNode }) {
  const finger = useRef<{ id: number; centre: number } | null>(null);
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const f = finger.current;
    if (f?.id !== e.pointerId) return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    let value: number;
    if (pad.b === 'wheel') {
      const reach = (box.width * 0.32) / sens;
      f.centre = clamp(f.centre, e.clientX - reach, e.clientX + reach);
      value = (e.clientX - f.centre) / reach;
    } else value = clamp(0.25 + (0.9 * (box.bottom - e.clientY)) / box.height, 0.25, 1);
    el.style.setProperty('--v', String(value));
    slide(pad.b, value);
  };
  const end = (e: PointerEvent<HTMLButtonElement>) => {
    if (finger.current?.id !== e.pointerId) return;
    finger.current = null;
    e.currentTarget.dataset.on = '';
    e.currentTarget.style.setProperty('--v', '0');
    slide(pad.b, null);
  };
  const start = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (finger.current) return;
    finger.current = { id: e.pointerId, centre: e.clientX };
    e.currentTarget.dataset.on = '1';
    e.currentTarget.setPointerCapture?.(e.pointerId);
    move(e);
  };
  return <Pad {...pad} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />;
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

/** El pedal se llena hasta donde se pisa. */
const LEVEL = 'bg-linear-to-t from-ambar/60 to-ambar/60 bg-no-repeat bg-bottom bg-[length:100%_calc(var(--v,0)*100%)] data-[on=1]:bg-black/35';

export function TouchControls({ press, slide, mode, sens, swap, scale: wanted, manual, edit = false }: { press: Press; slide: Slide; mode: 'botones' | 'deslizar'; sens: number; swap: boolean; scale: number; manual: boolean; edit?: boolean }) {
  const width = useSyncExternalStore(onResize, () => window.innerWidth);
  const height = useSyncExternalStore(onResize, () => window.innerHeight);
  // Los dos grupos caben siempre, también con el móvil en vertical: 452 px a tamaño normal, 516 con cambio manual.
  const scale = Math.min(wanted, (width - 40) / (manual ? 516 : 452));
  const s = (v: number) => ({ zoom: v });
  const sliding = mode === 'deslizar';
  const steering = sliding ? (
    <div style={s(scale)}>
      <Slider b="wheel" slide={slide} sens={sens} label={tr`Volante`} className="relative h-24 w-51 rounded-2xl">
        <span className="absolute inset-x-4 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/25" aria-hidden="true" />
        <span className="h-14 w-14 translate-x-[calc(var(--v,0)*4.2rem)] rounded-full border-4 border-white/80 bg-black/40" aria-hidden="true" />
      </Slider>
    </div>
  ) : (
    <div className="flex items-end gap-3" style={s(scale)}>
      <Key b="left" press={press} label={tr`Izquierda`} className="h-24 w-24 rounded-2xl"><Arrow /></Key>
      <Key b="right" press={press} label={tr`Derecha`} className="h-24 w-24 rounded-2xl"><Arrow flip /></Key>
    </div>
  );
  const pedals = (
    <div className="flex items-end gap-2.5" style={s(scale)}>
      {manual && (
        <div className="flex flex-col gap-2">
          <Key b="shiftUp" press={press} label={tr`Subir marcha`} className="h-13 w-13 rounded-full text-2xl">+</Key>
          <Key b="shiftDown" press={press} label={tr`Bajar marcha`} className="h-13 w-13 rounded-full text-2xl">−</Key>
        </div>
      )}
      <Key b="handbrake" press={press} label={tr`Freno de mano`} className="h-20 w-18 rounded-2xl"><Lever /></Key>
      {sliding ? (
        <>
          <Slider b="brake" slide={slide} label={tr`Freno`} className={`h-32 w-24 rounded-2xl ${LEVEL}`}><Pedal /></Slider>
          <Slider b="throttle" slide={slide} label={tr`Acelerador`} className={`h-36 w-20 rounded-2xl ${LEVEL}`}><Pedal long /></Slider>
        </>
      ) : (
        <>
          <Key b="brake" press={press} label={tr`Freno`} className="h-22 w-24 rounded-2xl"><Pedal /></Key>
          <Key b="throttle" press={press} label={tr`Acelerador`} className="h-32 w-20 rounded-2xl"><Pedal long /></Key>
        </>
      )}
    </div>
  );
  return (
    <Board value={{ width, height, scale, edit }}>
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {swap ? pedals : steering}
      {swap ? steering : pedals}
    </div>
    </Board>
  );
}
