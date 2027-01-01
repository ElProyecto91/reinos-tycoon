import { useEffect, useRef, useState } from 'react';
import { Button, Panel, Screen } from '../components/ui';
import { InputManager } from '../game/controls/input';
import { keyName, keysFor, moved, NO_BINDS, padFor, pads, snapshot, TARGETS, withKey, withPad, type PadBind, type Target } from '../game/controls/binds';
import { useSettings } from '../stores/settings';
import { tr } from '../i18n';

interface Wait { target: Target; what: 'key' | 'pad' }

const padName = (b: PadBind) => ('button' in b ? (b.button < 0 ? '–' : tr`Botón ${b.button + 1}`) : tr`Eje ${b.axis + 1} ${b.end > b.rest ? '+' : '−'}`);

function Bar({ label, value, centred = false }: { label: string; value: number; centred?: boolean }) {
  return (
    <div className="mb-2 grid grid-cols-[6rem_1fr] items-center gap-2">
      <span className="race-label text-sm text-white/60">{label}</span>
      <div className="relative h-3 bg-white/10" role="meter" aria-label={label} aria-valuemin={centred ? -1 : 0} aria-valuemax={1} aria-valuenow={Math.round(value * 100) / 100}>
        <div className="absolute inset-y-0 bg-ambar" style={centred ? { left: `${50 + Math.min(0, value) * 50}%`, width: `${Math.abs(value) * 50}%` } : { left: 0, width: `${value * 100}%` }} />
        {centred && <div className="absolute inset-y-0 left-1/2 w-px bg-white/60" />}
      </div>
    </div>
  );
}

/** Asignar teclas, mando y volante, con la respuesta a la vista para comprobarlo antes de correr. */
export default function Controls() {
  const { binds, set } = useSettings();
  const [wait, setWait] = useState<Wait | null>(null);
  const [live, setLive] = useState({ steer: 0, throttle: 0, brake: 0, devices: '' });
  const rest = useRef<ReturnType<typeof snapshot>>([]);

  // Lo que recibiría el coche ahora mismo.
  useEffect(() => {
    if (wait) return;
    const input = new InputManager(binds);
    input.attach();
    let last = performance.now();
    let raf = requestAnimationFrame(function loop(now) {
      const { steer, throttle, brake } = input.read(Math.min(0.1, (now - last) / 1000));
      last = now;
      const devices = pads().map((p) => p.id.replace(/\s*\(.*$/, '')).join(' · ');
      setLive((l) => (l.steer === steer && l.throttle === throttle && l.brake === brake && l.devices === devices ? l : { steer, throttle, brake, devices }));
      raf = requestAnimationFrame(loop);
    });
    return () => { cancelAnimationFrame(raf); input.detach(); };
  }, [binds, wait]);

  useEffect(() => {
    if (!wait) return;
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      if (wait.what === 'key' && e.code && e.code !== 'Escape') set({ binds: withKey(binds, wait.target, e.code) });
      if (wait.what === 'key' || e.code === 'Escape') setWait(null);
    };
    window.addEventListener('keydown', key);
    let raf = 0;
    if (wait.what === 'pad') {
      raf = requestAnimationFrame(function loop() {
        const list = pads();
        // Un mando no existe para el navegador hasta que se toca: su reposo se apunta entonces.
        for (const s of snapshot(list)) if (!rest.current.some((r) => r.id === s.id)) rest.current.push(s);
        const found = moved(list, rest.current, wait.target === 'throttle' || wait.target === 'brake');
        if (found) {
          set({ binds: withPad(binds, wait.target, found, list[0].id) });
          setWait(null);
        } else raf = requestAnimationFrame(loop);
      });
    }
    return () => { window.removeEventListener('keydown', key); cancelAnimationFrame(raf); };
  }, [wait, binds, set]);

  const listen = (target: Target, what: Wait['what']) => {
    rest.current = snapshot(pads());
    setWait((w) => (w?.target === target && w.what === what ? null : { target, what }));
  };
  const cell = (target: Target, what: Wait['what'], text: string, name: string) => {
    const on = wait?.target === target && wait.what === what;
    return (
      <button type="button" aria-label={`${tr(name)}: ${what === 'key' ? tr`Teclado` : tr`Mando`}`} aria-pressed={on} onClick={(e) => { e.currentTarget.blur(); listen(target, what); }} className={`race-label min-h-11 w-full px-2 py-2 text-sm ${on ? 'animate-pulse bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>
        {on ? (what === 'key' ? tr`Pulsa una tecla…` : tr`Pulsa o mueve…`) : text}
      </button>
    );
  };
  return (
    <Screen title={tr`Mandos`} kicker={tr`Teclas, mando y volante`} back="ajustes">
      <div className="grid items-start gap-4 md:grid-cols-[3fr_2fr]">
        <Panel>
          <div className="race-label mb-2 grid grid-cols-[1.2fr_1fr_1fr] gap-2 text-sm text-white/50"><span /><span className="text-center">{tr`Teclado`}</span><span className="text-center">{tr`Mando`}</span></div>
          {TARGETS.map(([t, name]) => (
            <div key={t} className="mb-1.5 grid grid-cols-[1.2fr_1fr_1fr] items-center gap-2">
              <span className="race-label text-sm leading-tight">{tr(name)}</span>
              {cell(t, 'key', keysFor(binds, t).map((k) => tr(keyName(k))).join(' · ') || '–', name)}
              {cell(t, 'pad', padName(padFor(binds, t)), name)}
            </div>
          ))}
        </Panel>
        <Panel>
          <h2 className="race-title mb-2 text-2xl">{tr`Pruébalo`}</h2>
          <Bar label={tr`Volante`} value={live.steer} centred />
          <Bar label={tr`Gas`} value={live.throttle} />
          <Bar label={tr`Freno`} value={live.brake} />
          <p className="my-3 text-sm text-white/65">{live.devices ? tr`Conectado: ${live.devices}` : tr`Ningún mando a la vista. Conéctalo y pulsa cualquier botón.`}</p>
          <p className="mb-4 text-xs text-white/50">{tr`Toca una casilla y pulsa lo que quieras usar. Con un volante, gíralo del todo a un lado y pisa cada pedal hasta el fondo. Esc cancela, y en carrera siempre es pausa.`}</p>
          <Button tone="ghost" className="!px-5 !py-2" onClick={() => set({ binds: NO_BINDS })}>{tr`Volver a los de fábrica`}</Button>
        </Panel>
      </div>
    </Screen>
  );
}
