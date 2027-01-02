import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { wearColor } from '../../components/CarWear';
import type { CarSpec } from '../../data/cars';
import { WorkshopSound } from '../../game/audio/workshopSound';
import { detectQuality, QUALITY } from '../../game/engine/quality';
import type { CarLook } from '../../game/vehicles/carModel';
import { PART_EFFECTS, PART_NAMES, PARTS, STAGE_NAMES, wearStage, type Part, type Wear } from '../../game/vehicles/damage';
import { Workshop, type Mark, type View } from '../../game/vehicles/workshop';
import { POSTS } from '../../game/vehicles/workshopCrew';
import { useSettings } from '../../stores/settings';
import { tr, trOptions } from '../../i18n';

export const VIEWS: [View, string][] = [['giro', 'Exterior'], ['frente', 'Delante'], ['trasera', 'Detrás'], ['lateral', 'Lateral'], ['interior', 'Interior']];
/** Separación mínima entre dos puntos de daño (píxeles). */
const APART = 30;
/** Puestos donde se trabaja ahora, para el sonido. */
const postsIn = (work: string | null, left: string) => (work === null || !left ? [] : [...new Set(left.split(',').map((p) => POSTS[p as Part]))]);
const percent = (v: number) => Math.round(v * 100);

/** Qué le pasa a la pieza elegida. `minutes`: lo que tardaría en repararse, si se sabe. */
function PartCard({ part, wear, minutes, fixing, onClose }: { part: Part; wear: number; minutes?: number; fixing: boolean; onClose: () => void }) {
  const color = wearColor(wear);
  const fine = wearStage(wear) === 0;
  return (
    <div data-testid="pieza" className="slide-in border-l-4 bg-black/80 px-4 py-3 backdrop-blur-sm sm:w-72" style={{ borderColor: color }}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="race-title text-2xl leading-none">{tr(PART_NAMES[part])}</h3>
        <button type="button" aria-label={tr`Cerrar`} onClick={onClose} className="-mt-2 -mr-3 grid h-10 w-10 shrink-0 place-items-center text-xl text-white/60 hover:text-white">×</button>
      </div>
      <div className="mt-1 flex items-baseline gap-2"><span className="race-title tabnum text-4xl leading-none" style={{ color }}>{percent(wear)} %</span><span className="race-label text-sm text-white/70">{fine ? tr`Sin daños que importen` : tr`Daño ${tr(STAGE_NAMES[wearStage(wear)])}`}</span></div>
      <div className="my-2 h-1.5 -skew-x-12 bg-white/15"><div className="h-full" style={{ width: `${Math.max(2, percent(wear))}%`, background: color }} /></div>
      {!fine && <p className="text-sm text-white/80">{tr(PART_EFFECTS[part])}.</p>}
      {fixing ? <p className="race-label mt-1 text-sm text-ambar">{tr`En reparación`}</p> : !!minutes && wear > 0 && <p className="race-label mt-1 text-sm text-white/70">{tr`Repararla lleva ${minutes} min`}</p>}
    </div>
  );
}

/**
 * El coche en la nave de asistencia. Se gira con el dedo o el ratón y se acerca con dos dedos o la rueda. Solo marca lo que
 * está dañado, y al elegir una pieza la cámara va hasta ella. `working`: piezas en obra; `pending`: las que aún no están listas.
 */
export function CarStage({ spec, look, wear, working = null, pending, minutes, part = null, onPart, children }: {
  spec: CarSpec; look: CarLook; wear: Wear; working?: Part[] | null; pending?: Part[]; minutes?: Partial<Record<Part, number>>;
  part?: Part | null; onPart?: (p: Part | null) => void; children?: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dots = useRef<Partial<Record<Part, HTMLButtonElement | null>>>({});
  const shop = useRef<Workshop | null>(null);
  const sound = useRef<WorkshopSound | null>(null);
  const [view, setView] = useState<View>('giro');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [veil, setVeil] = useState(false);
  const ambience = useSettings((s) => s.workshopSound);
  const volume = useSettings((s) => (s.muted ? 0 : s.volume));
  const quality = useSettings((s) => s.quality);
  const workKey = working ? working.join() : null;
  const leftKey = (pending ?? working ?? []).join();

  useEffect(() => {
    const el = canvas.current!;
    let made: Workshop;
    const place = (marks: Record<Part, Mark>, w: number, h: number) => {
      const shown = PARTS.filter((p) => dots.current[p]);
      const at = shown.map((p) => ({ x: marks[p].x, y: marks[p].y, seen: marks[p].seen }));
      // Dos puntos que se pisan se apartan lo justo para poder tocarlos.
      for (let round = 0; round < 4; round++) {
        for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
          if (at[i].seen < 0.1 || at[j].seen < 0.1) continue;
          const [dx, dy] = [at[j].x - at[i].x, at[j].y - at[i].y];
          const d = Math.hypot(dx, dy) || 1;
          if (d >= APART) continue;
          const push = (APART - d) / 2 / d;
          at[i].x -= dx * push; at[i].y -= dy * push; at[j].x += dx * push; at[j].y += dy * push;
        }
      }
      shown.forEach((p, i) => {
        const b = dots.current[p]!;
        const out = at[i].x < 8 || at[i].x > w - 8 || at[i].y < 8 || at[i].y > h - 8;
        b.style.transform = `translate(-50%, -50%) translate(${at[i].x.toFixed(1)}px, ${at[i].y.toFixed(1)}px)`;
        b.style.opacity = out ? '0' : String(at[i].seen);
        b.style.pointerEvents = out || at[i].seen < 0.3 ? 'none' : 'auto';
      });
    };
    try {
      made = new Workshop(el, {
        quality: QUALITY[quality === 'auto' ? detectQuality() : quality], still: matchMedia('(prefers-reduced-motion: reduce)').matches,
        onMarks: place, onReady: () => setReady(true),
      });
    } catch {
      setFailed(true);
      return;
    }
    shop.current = made;
    const fingers = new Map<number, { x: number; y: number }>();
    let awake = false;
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const down = (e: PointerEvent) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); awake = true; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
      const before = fingers.size === 2 ? spread() : 0;
      f.x = e.clientX;
      f.y = e.clientY;
      if (before) made.zoom(before / Math.max(20, spread()));
      // Con un dedo, subir y bajar sigue desplazando la página: la altura de la cámara se cambia con dos.
      made.drag(dx / fingers.size, e.pointerType === 'touch' && fingers.size === 1 ? 0 : dy / fingers.size);
    };
    const up = (e: PointerEvent) => { fingers.delete(e.pointerId); };
    const leave = () => { if (!fingers.size) awake = false; };
    // La rueda acerca solo después de haber tocado el coche: al pasar por encima, la página se desplaza como siempre.
    const wheel = (e: WheelEvent) => { if ((awake || e.ctrlKey) && made.zoom(Math.exp(e.deltaY * 0.0012))) e.preventDefault(); };
    const key = (e: KeyboardEvent) => {
      const turn = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }[e.key];
      if (turn) made.drag(turn[0], turn[1]);
      else if (e.key === '+' || e.key === '-') made.zoom(e.key === '+' ? 0.85 : 1.18);
      else return;
      e.preventDefault();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('keydown', key);
    return () => {
      shop.current = null;
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('keydown', key);
      made.dispose();
    };
  }, [quality]);

  const shown = useRef<{ shop: Workshop; spec: CarSpec; look: CarLook; wear: Wear; work: string | null } | null>(null);
  useEffect(() => {
    let timer = 0;
    let gone = false;
    const apply = () => {
      const now = shop.current;
      if (!now) return;
      const was = shown.current?.shop === now ? shown.current : null;
      if (was?.spec !== spec || was.look !== look || was.wear !== wear) now.setCar(spec, look, wear);
      now.setWork(workKey === null ? null : (workKey.split(',') as Part[]), leftKey ? (leftKey.split(',') as Part[]) : []);
      shown.current = { shop: now, spec, look, wear, work: workKey };
    };
    void document.fonts.load('italic 800 80px "Barlow Condensed"').catch(() => undefined).then(() => {
      if (gone) return;
      const was = shown.current;
      // Entrar en obra o terminarla es un corte: fundido y el coche ya está desmontado (o listo).
      if (was && was.shop === shop.current && (was.work === null) !== (workKey === null)) {
        setVeil(true);
        timer = window.setTimeout(() => { apply(); setView('giro'); setVeil(false); }, 260);
      } else apply();
    });
    return () => { gone = true; window.clearTimeout(timer); };
  }, [spec, look, wear, workKey, leftKey, quality]);

  useEffect(() => { sound.current?.setPosts(postsIn(workKey, leftKey)); }, [workKey, leftKey]);

  // Brilla por dentro la pieza elegida y la cámara va hasta ella.
  useEffect(() => {
    shop.current?.glow(new Map(part ? [[part, wearColor(wear[part])]] : []));
    if (part) shop.current?.focus(part);
  }, [part, wear, quality]);

  // Ambiente del taller: se puede callar, y calla del todo al salir.
  useEffect(() => {
    if (!ambience || !volume) return;
    const s = (sound.current = new WorkshopSound(volume));
    s.setPosts(postsIn(workKey, leftKey));
    void s.start();
    const wake = () => void s.start();
    window.addEventListener('pointerdown', wake, { once: true });
    return () => { window.removeEventListener('pointerdown', wake); sound.current = null; s.stop(); };
    // Los puestos cambian por su cuenta, sin volver a empezar el sonido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ambience, volume]);

  const show = useCallback((v: View) => {
    onPart?.(null);
    setView(v);
    // Para entrar o salir del habitáculo, un fundido: la cámara nunca atraviesa la chapa.
    if (v === 'interior' || view === 'interior') {
      setVeil(true);
      window.setTimeout(() => { shop.current?.look(v); setVeil(false); }, 200);
    } else shop.current?.look(v);
  }, [onPart, view]);
  const pick = (p: Part) => { if (view !== 'giro') setView('giro'); onPart?.(p === part ? null : p); };

  return (
    <div>
      <div className="relative overflow-hidden bg-[#08090b]">
        {failed ? <p className="grid h-64 place-items-center p-6 text-center text-white/60">{tr`Este navegador no puede dibujar el taller en 3D. Todo lo demás funciona igual.`}</p> : (
          <canvas ref={canvas} tabIndex={0} data-testid="coche-liga" data-vista={view} className={`block h-[clamp(17rem,48svh,26rem)] w-full cursor-grab touch-pan-y outline-offset-[-3px] transition-opacity duration-500 active:cursor-grabbing lg:h-[clamp(24rem,64svh,42rem)] ${ready && !veil ? 'opacity-100' : 'opacity-0'}`} style={veil ? { transitionDuration: '180ms' } : undefined} aria-label={tr`Vista 3D de ${spec.name}. Arrastra para girarlo.`} />
        )}
        {!ready && !failed && <p className="race-label pointer-events-none absolute inset-0 grid place-items-center text-sm text-white/50">{tr`Abriendo el Taller de Maxi…`}</p>}
        {onPart && !failed && PARTS.map((p) => (wearStage(wear[p]) > 0 || p === part || working?.includes(p)) && (
          <button key={p} ref={(b) => { dots.current[p] = b; }} type="button" onClick={() => pick(p)} title={tr(PART_NAMES[p])} aria-pressed={p === part} aria-label={tr`${tr(PART_NAMES[p])}: ${percent(wear[p])} % de daño`}
            className="group absolute top-0 left-0 grid h-11 w-11 place-items-center opacity-0" style={{ color: wearColor(wear[p]) }}>
            <span className={`block rounded-full border-2 border-current bg-black/55 transition-all ${p === part ? 'h-5 w-5 bg-current' : 'h-3 w-3 group-hover:h-4 group-hover:w-4'} ${working?.includes(p) ? 'animate-pulse' : ''}`} />
          </button>
        ))}
        {children && <div className="pointer-events-none absolute top-0 left-0 max-w-full bg-[radial-gradient(100%_100%_at_0_0,rgb(0_0_0/0.85),rgb(0_0_0/0.5)_55%,transparent)] p-3 pr-20 pb-10 sm:p-4 sm:pr-24 sm:pb-14">{children}</div>}
        <button type="button" aria-pressed={ambience} aria-label={tr`Sonido del taller`} title={tr`Sonido del taller`} onClick={() => useSettings.getState().set({ workshopSound: !ambience })} className="absolute top-2 right-2 grid h-11 w-11 place-items-center bg-black/55 hover:bg-black/80">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor" />{ambience ? <path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" /> : <path d="M15.500 9.500l5 5m0-5l-5 5" />}</svg>
        </button>
        {part && <div className="absolute bottom-3 left-3 hidden sm:block"><PartCard key={part} part={part} wear={wear[part]} minutes={minutes?.[part]} fixing={!!working?.includes(part)} onClose={() => { onPart?.(null); shop.current?.look('giro'); }} /></div>}
      </div>
      {part && <div className="sm:hidden"><PartCard key={part} part={part} wear={wear[part]} minutes={minutes?.[part]} fixing={!!working?.includes(part)} onClose={() => { onPart?.(null); shop.current?.look('giro'); }} /></div>}
      <div className="flex gap-1 overflow-x-auto bg-black/60 p-1.5" role="group" aria-label={tr`Vista`}>
        {trOptions(VIEWS).map(([v, text]) => <button key={v} type="button" aria-pressed={v === view && !part} onClick={() => show(v)} className={`cut race-label min-h-11 flex-1 px-1 text-[0.8rem] whitespace-nowrap sm:px-3 sm:text-base ${v === view && !part ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{text}</button>)}
      </div>
    </div>
  );
}

/** Estado mecánico de un vistazo: cada pieza con su daño. Al tocarla, la cámara va hasta ella. */
export function PartStrip({ wear, value, onChange, done = [] }: { wear: Wear; value: Part | null; onChange: (p: Part | null) => void; done?: Part[] }) {
  return (
    <div data-testid="piezas" className="grid grid-cols-2 gap-1 sm:grid-cols-5" role="group" aria-label={tr`Estado mecánico`}>
      {PARTS.map((p) => {
        const ok = done.includes(p);
        const v = ok ? 0 : wear[p];
        return (
          <button key={p} type="button" aria-pressed={value === p} onClick={() => onChange(value === p ? null : p)} className={`min-w-0 border-b-2 px-2.5 py-1.5 text-left transition ${value === p ? 'bg-white/16' : 'bg-white/5 hover:bg-white/10'}`} style={{ borderColor: wearColor(v) }}>
            <span className="race-label block truncate text-xs text-white/70">{tr(PART_NAMES[p])}</span>
            <span className="race-title tabnum text-xl leading-none" style={{ color: wearColor(v) }}>{ok ? tr`Lista` : `${percent(v)} %`}</span>
          </button>
        );
      })}
    </div>
  );
}
