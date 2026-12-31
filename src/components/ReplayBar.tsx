import type { ReactNode } from 'react';
import type { ReplayCamera } from '../game/cameras/director';
import type { Game } from '../game/engine/game';
import { useHud } from '../stores/hud';
import { formatTime } from '../utils/math';
import { tr } from '../i18n';

const CAMERAS: [ReplayCamera, string][] = [['tv', 'Televisión'], ['lateral', 'Lateral'], ['helicoptero', 'Helicóptero'], ['coche', 'Coche']];
const SPEEDS = [0.25, 0.5, 1, 2, 4];

/** Mandos de la repetición. */
export function ReplayBar({ title, control, onExit, exit, kicker = tr`Repetición`, children }: { title: string; control: Game['replayControl']; onExit: () => void; exit: string; kicker?: string; children?: ReactNode }) {
  const { replay: r, speed } = useHud();
  if (!r) return null;
  const chip = (on: boolean) => `race-label px-2.5 py-1.5 text-sm ${on ? 'bg-ambar text-black' : 'bg-white/12 hover:bg-white/20'}`;
  return (
    <div className="safe pointer-events-none absolute inset-0 z-20 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3 p-3">
        <div className="hud-shadow border-l-4 border-rojo bg-black/55 px-3 py-1.5">
          <div className="race-label text-xs text-ambar">{kicker}</div>
          <div className="race-title text-2xl">{title}</div>
        </div>
        <button type="button" onClick={onExit} className="race-label pointer-events-auto bg-black/65 px-4 py-2.5 text-sm hover:bg-black/85">{exit}</button>
      </div>
      {children && <div className="flex min-h-0 flex-1 flex-col items-start px-3">{children}</div>}
      <div className="pointer-events-auto m-3 bg-black/65 p-3">
        <div className="mb-2 flex items-center gap-3">
          <button type="button" aria-label={r.playing ? tr`Detener` : tr`Reproducir`} onClick={() => control({ playing: !r.playing })} className="cut race-title w-16 bg-rojo py-2 text-xl">{r.playing ? '❚❚' : '►'}</button>
          <input
            type="range" aria-label={tr`Momento de la carrera`} min={0} max={r.duration} step={0.1} value={r.time}
            onChange={(e) => control({ time: Number(e.target.value) })}
            className="h-6 min-w-0 flex-1 accent-rojo"
          />
          <span className="race-label tabnum text-sm not-italic">{formatTime(r.time)} · {Math.round(speed)} km/h</span>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr`Cámara`}>
            {CAMERAS.map(([id, name]) => <button key={id} type="button" aria-pressed={r.camera === id} onClick={() => control({ camera: id })} className={chip(r.camera === id)}>{tr(name)}</button>)}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr`Velocidad`}>
            {SPEEDS.map((s) => <button key={s} type="button" aria-pressed={r.speed === s} onClick={() => control({ speed: s })} className={chip(r.speed === s)}>×{String(s).replace('.', ',')}</button>)}
          </div>
        </div>
      </div>
    </div>
  );
}
