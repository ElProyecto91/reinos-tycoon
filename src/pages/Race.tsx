import { useEffect, useRef, useState } from 'react';
import { go } from '../app/router';
import { NoteIcon } from '../components/NoteIcon';
import { TouchControls } from '../components/TouchControls';
import { Button } from '../components/ui';
import { getStage } from '../data/stages';
import { Game } from '../game/engine/game';
import { hasWebGL } from '../game/engine/quality';
import { useHud } from '../stores/hud';
import { useSettings } from '../stores/settings';
import { FLAG_LABELS } from '../systems/anti-cheat/validate';
import { storage } from '../systems/persistence/storage';
import { formatDelta, formatTime } from '../utils/math';

function Gauge() {
  const { speed, gear, rpm } = useHud();
  return (
    <div className="hud-shadow text-right">
      <div className="flex items-end justify-end gap-2">
        <span className="race-title text-4xl text-ambar">{gear === -1 ? 'R' : gear}</span>
        <span className="race-title tabnum text-6xl">{Math.round(speed)}</span>
        <span className="race-label pb-1 text-sm">km/h</span>
      </div>
      <div className="mt-1 flex justify-end gap-0.5">
        {Array.from({ length: 16 }, (_, i) => (
          <i key={i} className={`h-2 w-2 -skew-x-12 ${i / 16 < rpm ? (i > 12 ? 'bg-rojo' : 'bg-white') : 'bg-white/20'}`} />
        ))}
      </div>
    </div>
  );
}

function Results({ onRestart }: { onRestart: () => void }) {
  const { result } = useHud();
  if (!result) return null;
  const { record, saved, best, demo } = result;
  const ranking = storage.ranking(record.stageId, record.condition);
  const position = ranking.findIndex((a) => a.id === record.id) + 1;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/65 p-3">
      <div className="max-h-full w-full max-w-md overflow-y-auto border-t-4 border-rojo bg-panel p-5">
        <div className="race-label text-sm text-ambar">Meta · {getStage(record.stageId).name}</div>
        <div className="race-title tabnum text-6xl">{formatTime(record.total)}</div>
        {best !== null && (
          <div className={`race-label text-lg ${record.total < best ? 'text-emerald-400' : 'text-rojo'}`}>
            {formatDelta(record.total - best)} frente a tu mejor{record.total < best ? ' · ¡récord personal!' : ''}
          </div>
        )}
        <dl className="race-label my-3 space-y-1 text-base">
          <div className="flex justify-between"><dt className="text-white/60">Conducción</dt><dd className="tabnum">{formatTime(record.driveTime)}</dd></div>
          {record.penalties.map((p, i) => (
            <div key={i} className="flex justify-between text-rojo"><dt>{p.reason === 'recorte' ? 'Recorte' : 'Recuperación'} (km {(p.s / 1000).toFixed(1)})</dt><dd>+{p.seconds} s</dd></div>
          ))}
          {record.splits.slice(0, -1).map((t, i) => (
            <div key={i} className="flex justify-between text-sm"><dt className="text-white/40">Parcial {i + 1}</dt><dd className="tabnum text-white/70">{formatTime(t)}</dd></div>
          ))}
        </dl>
        {demo ? (
          <p className="text-sm text-ambar">Demostración: este tiempo no se guarda.</p>
        ) : (
          <>
            {position > 0 && <p className="race-title text-2xl">Puesto {position} de {ranking.length} en este dispositivo</p>}
            <p className={`text-sm ${record.status === 'valido' ? 'text-emerald-400' : 'text-ambar'}`}>
              {record.status === 'valido' ? 'Resultado válido' : record.status === 'revision' ? 'Marcado para revisión' : 'Resultado no válido'}
              {record.flags.length > 0 && `: ${record.flags.map((f) => FLAG_LABELS[f] ?? f).join(', ')}`}
            </p>
            <p className="text-xs text-white/50">{saved ? 'Guardado en este dispositivo.' : 'No se ha podido guardar: el almacenamiento del navegador está lleno o bloqueado.'}</p>
          </>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={onRestart}>Repetir</Button>
          <Button tone="ghost" onClick={() => go('clasificacion')}>Tiempos</Button>
          <Button tone="ghost" onClick={() => go('inicio')}>Menú</Button>
        </div>
      </div>
    </div>
  );
}

export default function Race({ stageId, demo, skip }: { stageId: string; demo: boolean; skip: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [error, setError] = useState(() => (hasWebGL() ? '' : 'Este navegador no tiene WebGL 2 activado, necesario para dibujar el juego en 3D.'));
  const hud = useHud();
  const settings = useSettings();
  const touch = settings.touch === 'si' || (settings.touch === 'auto' && window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    if (!hasWebGL()) return;
    const g = new Game(canvas.current!, { stageId, demo, skip });
    game.current = g;
    g.start().catch((e: unknown) => {
      console.error(e);
      setError('No se ha podido cargar el tramo. Vuelve al menú e inténtalo con calidad gráfica baja.');
    });
    return () => {
      g.dispose();
      game.current = null;
    };
  }, [stageId, demo, skip]);

  const restart = () => game.current?.restart();
  const [main, after] = hud.notes;

  if (error) {
    return (
      <div className="carbon-bg flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="max-w-sm">{error}</p>
        <Button onClick={() => go('inicio')}>Volver al menú</Button>
      </div>
    );
  }

  return (
    <div className="no-select relative h-full overflow-hidden bg-black">
      <canvas ref={canvas} className="block h-full w-full" />

      {hud.phase === 'loading' && <div className="race-title carbon-bg absolute inset-0 flex items-center justify-center text-4xl">Cargando tramo…</div>}

      {hud.phase !== 'loading' && !hud.result && (
        <div className="safe pointer-events-none absolute inset-0">
          <div className="hud-shadow absolute top-2 left-3">
            <div className="race-title tabnum text-4xl sm:text-5xl">{formatTime(hud.time)}</div>
            {hud.penalty > 0 && <div className="race-title text-2xl text-rojo">+{hud.penalty} s</div>}
            {hud.delta !== null && <div className={`race-title text-2xl ${hud.delta <= 0 ? 'text-emerald-400' : 'text-rojo'}`}>{formatDelta(hud.delta)}</div>}
            {demo && <div className="race-label text-sm text-ambar">Demostración</div>}
          </div>

          <div className="absolute top-2 right-3 flex flex-col items-end gap-1">
            <button type="button" onClick={() => game.current?.action('pause')} className="cut race-title pointer-events-auto bg-black/50 px-4 py-2 text-xl" aria-label="Pausa">❚❚</button>
            <div className="hud-shadow race-label text-sm">{(hud.remaining / 1000).toFixed(2)} km</div>
            <div className="h-1.5 w-24 bg-white/25"><div className="h-full bg-rojo" style={{ width: `${hud.progress * 100}%` }} /></div>
          </div>

          {main && (
            <div className="absolute top-20 left-1/2 flex -translate-x-1/2 items-center gap-2 sm:top-3 landscape:top-2" data-testid="copiloto">
              <div className="flex items-center gap-2 border-b-4 border-rojo bg-black/55 px-3 py-1">
                <NoteIcon note={main.note} />
                <div className="whitespace-nowrap">
                  <div className="race-title text-2xl">{main.note.text}</div>
                  <div className="race-label tabnum text-sm text-ambar">
                    {main.distance > 4 ? `${Math.round(main.distance / 5) * 5} m` : 'ahora'}
                    {main.note.warnings.map((w) => (/^\d+$/.test(w) ? ` · luego ${w} m` : ` · ${w}`)).join('')}
                  </div>
                </div>
              </div>
              {after && <div className="bg-black/40 p-1 opacity-75"><NoteIcon note={after.note} size={34} /></div>}
            </div>
          )}

          {hud.message && <div className="race-title hud-shadow absolute top-[30%] w-full text-center text-4xl text-ambar">{hud.message}</div>}
          {hud.phase === 'countdown' && (
            <div className="race-title hud-shadow absolute top-[32%] w-full text-center text-9xl">{Math.ceil(hud.countdown)}</div>
          )}

          <div className={`absolute right-3 ${touch ? 'portrait:bottom-56 landscape:top-28' : 'bottom-3'}`}><Gauge /></div>
        </div>
      )}

      {touch && !hud.result && !hud.paused && hud.phase !== 'loading' && (
        <TouchControls press={(b, p) => game.current?.press(b, p)} swap={settings.touchSwap} scale={settings.touchScale} manual={!settings.automatic} />
      )}

      {hud.paused && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/75 p-4">
          <h2 className="race-title text-6xl">Pausa</h2>
          {hud.contextLost && <p className="max-w-sm text-center text-ambar">El dispositivo ha interrumpido los gráficos. Espera unos segundos; si no vuelve, sal al menú.</p>}
          <Button className="w-64" onClick={() => game.current?.setPaused(false)} disabled={hud.contextLost}>Continuar</Button>
          <Button className="w-64" tone="ghost" onClick={restart}>Reiniciar tramo</Button>
          <Button className="w-64" tone="ghost" onClick={() => { game.current?.setPaused(false); game.current?.action('recover'); }} disabled={hud.phase !== 'running'}>Volver a la carretera</Button>
          <Button className="w-64" tone="ghost" onClick={() => go('inicio')}>Abandonar</Button>
          <p className="text-xs text-white/50">Una carrera con pausas queda marcada para revisión.</p>
        </div>
      )}

      <Results onRestart={restart} />
    </div>
  );
}
