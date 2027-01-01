import { useEffect, useRef, useState } from 'react';
import { go } from '../app/router';
import { CarWear, LiveWear, WearList } from '../components/CarWear';
import { MiniMap } from '../components/MiniMap';
import { NoteIcon } from '../components/NoteIcon';
import { ReplayBar } from '../components/ReplayBar';
import { TouchControls } from '../components/TouchControls';
import { Button } from '../components/ui';
import { getStage } from '../data/stages';
import { Game } from '../game/engine/game';
import { PENALTY_RECOVER } from '../game/engine/session';
import { PARTS, RETIRE, RETIRE_TEXTS, wearStage } from '../game/vehicles/damage';
import { hasWebGL } from '../game/engine/quality';
import { useHud, type Hud } from '../stores/hud';
import { useSettings } from '../stores/settings';
import { FLAG_LABELS } from '../systems/anti-cheat/validate';
import { getOfficial } from '../systems/online/official';
import { useOnline } from '../systems/online/session';
import { useSync } from '../systems/online/sync';
import { storage } from '../systems/persistence/storage';
import { formatDelta, formatTime } from '../utils/math';
import { tr } from '../i18n';

/** Reloj: arco de vueltas, marcha en grande y velocidad. */
function Gauge() {
  const { speed, gear, rpm, boost, phase } = useHud();
  const arc = (from: number, to: number, r = 52) => {
    const point = (t: number) => {
      const a = (150 + t * 240) * (Math.PI / 180);
      return `${60 + Math.cos(a) * r} ${60 + Math.sin(a) * r}`;
    };
    return `M${point(from)} A${r} ${r} 0 ${to - from > 0.75 ? 1 : 0} 1 ${point(to)}`;
  };
  const level = Math.min(1, Math.max(0.002, rpm));
  const hot = level > 0.93;
  return (
    <div className="relative h-32 w-32 sm:h-44 sm:w-44" data-testid="reloj">
      <svg viewBox="0 0 120 120" className="h-full w-full">
        <defs>
          <radialGradient id="esfera"><stop offset="0.55" stopColor="#0b1016" stopOpacity="0.72" /><stop offset="1" stopColor="#0b1016" stopOpacity="0.4" /></radialGradient>
        </defs>
        <circle cx="60" cy="60" r="58" fill="url(#esfera)" />
        <path d={arc(0, 1)} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="5" />
        <path d={arc(0.9, 1)} fill="none" stroke="#ff3b1f" strokeOpacity="0.6" strokeWidth="5" />
        <path d={arc(0, level)} fill="none" stroke={hot ? '#ff3b1f' : '#fff'} strokeWidth="5" />
        <path d={arc(0, Math.max(0.002, boost), 46)} fill="none" stroke="#ffb400" strokeOpacity="0.85" strokeWidth="2" />
        <path d="M24 67 H96" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
      </svg>
      <div className="absolute inset-0 text-center">
        <div className={`race-title absolute inset-x-0 top-[17%] text-6xl not-italic sm:text-7xl ${hot && phase === 'running' ? 'text-rojo' : ''}`}>{gear === -1 ? 'R' : phase === 'countdown' ? 'N' : gear}</div>
        <div className="race-title tabnum absolute inset-x-0 top-[59%] text-3xl not-italic sm:text-4xl">{Math.round(speed)}</div>
        <div className="race-label absolute inset-x-0 top-[81%] text-[10px] text-white/60 not-italic">km/h</div>
      </div>
    </div>
  );
}

/** Desde dentro el salpicadero ya lleva los relojes: aquí basta una línea que no lo tape. */
function MiniGauge() {
  const { speed, gear, rpm } = useHud();
  return (
    <div className="race-title tabnum flex items-baseline gap-2 border-r-4 border-rojo bg-black/65 px-3 py-1 text-3xl not-italic" data-testid="reloj">
      <span className={rpm > 0.93 ? 'text-rojo' : ''}>{gear === -1 ? 'R' : gear}</span>
      <span>{Math.round(speed)}</span>
      <span className="race-label text-xs text-white/60 not-italic">km/h</span>
    </div>
  );
}

/** Avance por el tramo, de la salida (abajo) a la meta (arriba). */
function StageBar() {
  const { progress, splitMarks, remaining } = useHud();
  return (
    <div className="hud-shadow flex h-full items-stretch gap-1.5">
      <div className="relative w-1.5 bg-black/45">
        <div className="absolute inset-x-0 bottom-0 bg-white" style={{ height: `${progress * 100}%` }} />
        {splitMarks.map((m) => <div key={m} className="absolute -left-0.5 h-px w-2.5 bg-white/80" style={{ bottom: `${m * 100}%` }} />)}
        <div className="absolute left-2.5 h-0 w-0 -translate-y-1/2 border-y-[5px] border-r-8 border-y-transparent border-r-rojo" style={{ top: `${(1 - progress) * 100}%` }} />
        <svg viewBox="0 0 12 9" className="absolute -top-4 -left-1 w-3.5" aria-hidden="true">{[0, 1, 2].flatMap((y) => [0, 1, 2, 3].map((x) => <rect key={`${x}${y}`} x={x * 3} y={y * 3} width="3" height="3" fill={(x + y) % 2 ? '#111' : '#fff'} />))}</svg>
      </div>
      <div className="race-label tabnum self-end pl-3 text-sm not-italic">{(remaining / 1000).toFixed(1)} km</div>
    </div>
  );
}

const noteColor = (grade: number, icon: string) =>
  grade === 0 ? (icon.startsWith('horquilla') ? '#ff3b1f' : '#ffffff') : grade <= 2 ? '#ff3b1f' : grade <= 4 ? '#ffb400' : '#4ade80';

/** Más lejos no es un aviso, es ruido (m). */
const NOTICE = 400;

/** Notas del copiloto: la que toca, grande; las siguientes, en espera. En pantallas pequeñas, una menos: la tercera chocaba con el reloj. */
function Notes({ notes }: { notes: ReturnType<typeof useHud.getState>['notes'] }) {
  return (
    <div className="flex items-start gap-1.5" data-testid="copiloto">
      {notes.filter((n) => n.distance <= NOTICE).map(({ note, distance }, i) => {
        const color = noteColor(note.grade, note.icon);
        return (
          <div key={note.s} className={`${i ? 'opacity-80' : ''} ${i === 2 ? 'max-[720px]:hidden' : ''}`}>
            <div className="relative bg-black/60" style={{ borderBottom: `4px solid ${color}` }}>
              <NoteIcon note={note} size={i ? 46 : 68} />
              {note.grade > 0 && <span className="race-title absolute right-1 bottom-0.5 text-2xl not-italic" style={{ color }}>{note.grade}</span>}
            </div>
            {i === 0 && (
              <div className="hud-shadow race-label absolute mt-1 bg-black/50 px-1.5 py-0.5 whitespace-nowrap text-base leading-tight">
                {tr(note.text)}
                <span className="tabnum text-ambar"> · {distance > 4 ? `${Math.round(distance / 5) * 5} m` : tr`ahora`}{note.warnings.map((w) => (/^\d+$/.test(w) ? tr` · luego ${w} m` : ` · ${tr(w)}`)).join('')}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Lo medido en este dispositivo, listo para mandarlo. */
function Measured({ report: r }: { report: NonNullable<Hud['meter']> }) {
  const [copied, setCopied] = useState(false);
  const nav = navigator as Navigator & { deviceMemory?: number };
  const n = (x: number) => Math.round(x);
  const drop = r.end < r.start * 0.85;
  const rows: [string, string][] = [
    [tr`FPS medios`, `${n(r.fps)}`], [tr`FPS en los peores momentos`, `${n(r.low)}`], [tr`Del principio al final`, `${n(r.start)} → ${n(r.end)}`],
    [tr`Calidad y nitidez`, `${tr(r.quality[0].toUpperCase() + r.quality.slice(1))} · ${r.width}×${r.height}`], [tr`Peor tirón`, `${n(r.worst)} ms`],
  ];
  const text = ['Rally Canarias · rendimiento', ...rows.map(([k, v]) => `${k}: ${v}`), `CPU ${r.cpu.toFixed(1)} ms · ${r.calls} draw · ${n(r.triangles / 1000)}k tri · ratio ${r.ratio} · alcance ${r.reach}`,
    `${n(r.seconds)} s · ${r.heap ? `${n(r.heap)} MB · ` : ''}${nav.hardwareConcurrency ?? '?'} núcleos · ${nav.deviceMemory ?? '?'} GB · ${r.gpu}`, nav.userAgent].join('\n');
  const send = async () => {
    if (navigator.share) return navigator.share({ text }).catch(() => {});
    await navigator.clipboard.writeText(text).then(() => setCopied(true), () => {});
  };
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/70 p-3">
      <div className="w-full max-w-md border-t-4 border-ambar bg-panel/95 p-5" data-testid="medida">
        <h2 className="race-title text-4xl">{r.low >= 28 && !drop ? tr`Va fluido` : r.fps >= 28 ? tr`Se puede jugar, con tirones` : tr`Va justo`}</h2>
        {drop && <p className="text-sm text-ambar">{tr`Pierde fuerza con el tiempo: el dispositivo se calienta.`}</p>}
        <dl className="race-label my-3 grid gap-1">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-white/60">{k}</dt><dd className="tabnum text-right">{v}</dd></div>)}</dl>
        <p className="mb-3 text-xs text-white/50">{tr`Nada se envía solo. Al compartirlo verás el texto, con el modelo de gráfica y el navegador.`}</p>
        <div className="flex flex-wrap gap-2"><Button onClick={() => void send()}>{copied ? tr`Copiado` : tr`Compartir resultado`}</Button><Button tone="ghost" onClick={() => go('ajustes')}>{tr`Volver`}</Button></div>
      </div>
    </div>
  );
}

/** Qué ha pasado con el tiempo en el servidor. */
function Upload({ id, official }: { id: string; official: boolean }) {
  const outcome = useSync((s) => s.outcomes[id]);
  if (!outcome) return <p className="text-sm text-ambar">{tr`${official ? tr`Resultado oficial pendiente de envío` : tr`Pendiente de compartir con la sala`}: se enviará en cuanto haya conexión.`}</p>;
  if (outcome.error) return <p className="text-sm text-rojo">{tr`El servidor no lo ha aceptado. ${outcome.error}`}</p>;
  const text = outcome.status === 'valido' ? tr`tiempo válido` : outcome.status === 'revision' ? tr`no puntúa hasta que lo apruebe quien administra la sala` : outcome.status === 'abandono' ? tr`abandono anotado, intento gastado` : tr`no válido`;
  return <p className={`text-sm ${outcome.status === 'valido' ? 'text-emerald-400' : 'text-ambar'}`}>{official ? tr`Resultado oficial recibido` : tr`Compartido con la sala`}: {text}.</p>;
}

function Results({ onRestart, onReplay, home }: { onRestart: () => void; onReplay: () => void; home?: string }) {
  const { result, wear } = useHud();
  if (!result) return null;
  const { record, saved, best, demo, won } = result;
  const ranking = storage.ranking(record.stageId, record.condition);
  const position = ranking.findIndex((a) => a.id === record.id) + 1;
  return (
    <div className="fade-in absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/45 p-3 md:justify-start md:pl-[6vw]">
      <div className="slide-in max-h-full w-full max-w-md overflow-y-auto border-t-4 border-rojo bg-panel/95 p-5">
        <div className="race-label text-sm text-ambar">{record.retired ? tr`Fuera de carrera` : tr`Meta`} · {getStage(record.stageId).name}</div>
        <div className={`race-title tabnum text-6xl ${record.retired ? 'text-rojo' : ''}`}>{record.retired ? tr`Abandono` : formatTime(record.total)}</div>
        {record.retired && <p className="race-label text-lg">{tr(RETIRE_TEXTS[record.retired] ?? '')}<span className="block text-ambar">{tr`La grúa viene en camino…`}</span></p>}
        {!record.retired && best !== null && (
          <div className={`race-label text-lg ${record.total < best ? 'text-emerald-400' : 'text-rojo'}`}>
            {tr`${formatDelta(record.total - best)} frente a tu mejor${record.total < best ? tr` · ¡récord personal!` : ''}`}
          </div>
        )}
        {won.map((a) => (
          <button key={a.id} type="button" onClick={() => go('logros')} className="rise-in mt-2 flex w-full items-center gap-3 bg-ambar px-3 py-2 text-left text-black">
            <span aria-hidden className="race-title text-3xl">★</span>
            <span><span className="race-title block text-xl">{tr`Logro: ${tr(a.name)}`}</span>{a.reward && <span className="race-label block text-sm">{tr`Desbloqueas: ${tr(a.reward.name)}`}</span>}</span>
          </button>
        ))}
        <dl className="race-label my-3 space-y-1 text-base">
          <div className="flex justify-between"><dt className="text-white/60">{tr`Conducción`}</dt><dd className="tabnum">{formatTime(record.driveTime)}</dd></div>
          {record.penalties.map((p, i) => (
            <div key={i} className="flex justify-between text-rojo"><dt>{tr`${p.reason === 'recorte' ? tr`Recorte` : tr`Recuperación`} (km ${(p.s / 1000).toFixed(1)})`}</dt><dd>+{p.seconds} s</dd></div>
          ))}
          {(record.retired ? record.splits : record.splits.slice(0, -1)).map((t, i) => (
            <div key={i} className="flex justify-between text-sm"><dt className="text-white/40">{tr`Parcial ${i + 1}`}</dt><dd className="tabnum text-white/70">{formatTime(t)}</dd></div>
          ))}
        </dl>
        {wear && PARTS.some((p) => wearStage(wear[p]) > 0) && (
          <div className="mb-3 border border-line p-3">
            <div className="race-label mb-1.5 text-sm text-white/60">{tr`Daños del coche`}</div>
            <div className="flex items-center gap-3"><CarWear wear={wear} className="hidden h-40 shrink-0 min-[400px]:block" /><div className="min-w-0 flex-1"><WearList wear={wear} /></div></div>
          </div>
        )}
        {demo ? (
          <p className="text-sm text-ambar">{tr`Demostración: este tiempo no se guarda.`}</p>
        ) : (
          <>
            {position > 0 && <p className="race-title text-2xl">{tr`Puesto ${position} de ${ranking.length} en este dispositivo`}</p>}
            {!record.retired && <p className={`text-sm ${record.status === 'valido' ? 'text-emerald-400' : 'text-ambar'}`}>
              {record.status === 'valido' ? tr`Resultado válido` : record.status === 'revision' ? tr`Marcado para revisión` : tr`Resultado no válido`}
              {record.flags.length > 0 && `: ${record.flags.map((f) => tr(FLAG_LABELS[f] ?? f)).join(', ')}`}
            </p>}
            <p className="text-xs text-white/50">{saved ? tr`Guardado en este dispositivo.` : tr`No se ha podido guardar: el almacenamiento del navegador está lleno o bloqueado.`}</p>
          </>
        )}
        {!demo && record.online && (home || record.status !== 'no_valido') && <Upload id={record.id} official={!!home} />}
        <div className="mt-4 flex flex-wrap gap-2">
          {home ? <Button onClick={() => go(home)}>{home.startsWith('liga') ? tr`Volver a la liga` : tr`Ver campeonato`}</Button> : <Button onClick={onRestart}>{tr`Repetir`}</Button>}
          <Button tone="ghost" onClick={onReplay}>{tr`Ver repetición`}</Button>
          <Button tone="ghost" onClick={() => go('clasificacion')}>{tr`Tiempos`}</Button>
          <Button tone="ghost" onClick={() => go('inicio')}>{tr`Menú`}</Button>
        </div>
      </div>
    </div>
  );
}

export default function Race({ stageId, demo, skip, measure, official: wantsOfficial }: { stageId: string; demo: boolean; skip: number; measure: number; official: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  // Se lee una sola vez: al tomar la salida queda marcado como empezado y ya no se puede recargar.
  const [official] = useState(() => {
    const o = wantsOfficial ? getOfficial() : null;
    return o && !o.started && o.stageId === stageId && o.userId === useOnline.getState().userId ? o : null;
  });
  const home = official ? (official.league ? `liga/${official.league}` : `campeonato/${official.championshipId}`) : undefined;
  const blocked = wantsOfficial && !official;
  const [error, setError] = useState(() => (blocked ? tr`Este intento oficial ya tomó la salida o no es de tu cuenta, así que no se puede repetir. Si fue un corte, quien administra la sala puede devolvértelo.`
    : hasWebGL() ? '' : tr`Este navegador no tiene WebGL 2 activado, necesario para dibujar el juego en 3D.`));
  const hud = useHud();
  const settings = useSettings();
  const touch = settings.touch === 'si' || (settings.touch === 'auto' && window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    if (blocked || !hasWebGL()) return;
    const g = new Game(canvas.current!, { stageId, demo: demo && !official, skip, measure, official });
    game.current = g;
    g.start().catch((e: unknown) => {
      console.error(e);
      setError(tr`No se ha podido cargar el tramo. Vuelve al menú e inténtalo con calidad gráfica baja.`);
    });
    return () => {
      g.dispose();
      game.current = null;
    };
  }, [stageId, demo, skip, measure, official, blocked]);

  const restart = () => game.current?.restart();

  if (error) {
    return (
      <div className="carbon-bg flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="max-w-sm">{error}</p>
        <Button onClick={() => go('inicio')}>{tr`Volver al menú`}</Button>
      </div>
    );
  }

  return (
    <div className="no-select relative h-full overflow-hidden bg-black">
      <canvas ref={canvas} className="block h-full w-full" />

      {hud.phase === 'loading' && (
        <div className="carbon-bg absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
          <div className="race-title text-4xl">{tr`Cargando tramo…`}</div>
          <div className="race-label text-sm text-white/50">{tr`Relieve, carretera y edificios reales`}</div>
        </div>
      )}

      {hud.boarding && !hud.paused && (
        <button type="button" onClick={() => game.current?.endBoarding()} className="safe absolute inset-0 flex items-end justify-end p-4">
          <span className="race-label bg-black/65 px-4 py-2.5 text-sm">{tr`Saltar ▸▸`}</span>
        </button>
      )}

      {hud.phase !== 'loading' && hud.phase !== 'finished' && !hud.boarding && !hud.replay && !hud.result && (
        <div className="safe pointer-events-none absolute inset-0">
          <div className="hud-shadow absolute top-3 right-3 flex items-start gap-2">
            <div className="flex flex-col items-end">
              <div className="race-title tabnum border-r-4 border-rojo bg-black/65 px-3 py-1 text-3xl not-italic sm:text-4xl">{formatTime(hud.time)}</div>
              {hud.penalty > 0 && <div className="race-title text-2xl text-rojo">+{hud.penalty} s</div>}
              {hud.rival && <div className="race-label max-w-40 truncate text-sm text-white/80">vs {hud.rival}</div>}
              {hud.delta !== null && <div className={`race-title text-2xl ${hud.delta <= 0 ? 'text-emerald-400' : 'text-rojo'}`}>{formatDelta(hud.delta)}</div>}
              {official && <div className="race-label text-sm text-ambar">{tr`Oficial`}</div>}
              {demo && <div className="race-label text-sm text-ambar">{tr`Demostración`}</div>}
            </div>
            <button type="button" onClick={() => game.current?.action('pause')} className="race-title pointer-events-auto bg-black/65 px-3 py-2 text-xl" aria-label={tr`Pausa`}>❚❚</button>
          </div>

          <div className="absolute top-8 bottom-[38%] left-4"><StageBar /></div>
          {!touch && <div className="absolute bottom-4 left-4"><MiniMap stageId={stageId} /></div>}

          {hud.notes.length > 0 && <div className="absolute top-20 left-1/2 -translate-x-1/2 sm:top-4 landscape:top-3"><Notes notes={hud.notes} /></div>}

          {hud.missed && (
            <div role="alert" className="absolute top-[26%] w-full px-4 text-center">
              <div className="race-title hud-shadow text-4xl text-rojo">{tr`Meta no válida`}</div>
              <p className="hud-shadow mx-auto mb-3 max-w-md text-lg">{tr`Has pasado por fuera del arco y el tiempo sigue corriendo. Da la vuelta y crúzalo por debajo.`}</p>
              <button type="button" onClick={() => game.current?.action('recover')} className="cut race-label pointer-events-auto bg-ambar px-4 py-2 text-black">{tr`Volver antes de la meta · +${PENALTY_RECOVER} s`}</button>
            </div>
          )}
          {hud.message && !hud.missed && <div className="race-title hud-shadow absolute top-[30%] w-full text-center text-4xl text-ambar">{hud.message}</div>}
          {hud.phase === 'countdown' && (
            <div className="race-title hud-shadow absolute top-[32%] w-full text-center text-9xl">{Math.ceil(hud.countdown)}</div>
          )}

          <div className={`absolute right-3 ${touch ? 'top-20 portrait:top-48 origin-top-right scale-[0.68]' : hud.inside ? 'top-20 origin-top-right scale-75' : 'bottom-4'} flex gap-2 ${hud.inside ? 'items-start' : 'items-end'}`}>
            {hud.wear && <LiveWear wear={hud.wear} limit={RETIRE[official?.retire ?? 'no']?.limit} />}
            {hud.inside ? <MiniGauge /> : <Gauge />}
          </div>
        </div>
      )}

      {touch && !hud.boarding && !hud.result && !hud.replay && !hud.paused && hud.phase !== 'loading' && hud.phase !== 'finished' && (
        <TouchControls press={(b, p) => game.current?.press(b, p)} slide={(a, v) => game.current?.slide(a, v)} mode={settings.touchMode} sens={settings.touchSens} swap={settings.touchSwap} scale={settings.touchScale} manual={!settings.automatic} />
      )}

      {hud.paused && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/75 p-4">
          <h2 className="race-title text-6xl">{tr`Pausa`}</h2>
          {hud.contextLost && <p className="max-w-sm text-center text-ambar">{tr`El dispositivo ha interrumpido los gráficos. Espera unos segundos; si no vuelve, sal al menú.`}</p>}
          <Button className="w-64" onClick={() => game.current?.setPaused(false)} disabled={hud.contextLost}>{tr`Continuar`}</Button>
          {!official && <Button className="w-64" tone="ghost" onClick={restart}>{tr`Reiniciar tramo`}</Button>}
          <Button className="w-64" tone="ghost" onClick={() => { game.current?.setPaused(false); game.current?.action('recover'); }} disabled={hud.phase !== 'running'}>{tr`Volver a la carretera`}</Button>
          <Button className="w-64" tone="ghost" onClick={() => { if (!official || hud.phase !== 'running' || window.confirm(tr`Abandonar gasta este intento oficial. ¿Seguro?`)) go(home ?? 'inicio'); }}>{tr`Abandonar`}</Button>
          <p className="text-xs text-white/50">{tr`Pausar deja el tiempo en revisión. Una llamada o un cambio de aplicación se perdonan una vez, si vuelves enseguida.`}</p>
        </div>
      )}

      {hud.phase === 'finished' && !hud.result && !hud.replay && <div className={`race-title hud-shadow pop-in pointer-events-none absolute inset-x-0 top-[12%] text-center text-8xl ${hud.retired ? 'text-rojo' : 'text-ambar'}`}>{hud.retired ? tr`Abandono` : tr`Meta`}{hud.retired && <div className="text-3xl text-white">{tr(RETIRE_TEXTS[hud.retired] ?? '')}<div className="mt-2 animate-pulse text-4xl text-ambar">{tr`La grúa viene en camino…`}</div></div>}</div>}
      {hud.replay && <ReplayBar title={getStage(stageId).name} control={(p) => game.current?.replayControl(p)} onExit={() => game.current?.endReplay()} exit={tr`Volver a los resultados`} />}
      {hud.meter && <Measured report={hud.meter} />}
      {!hud.replay && <Results onRestart={restart} onReplay={() => game.current?.playReplay()} home={home} />}
    </div>
  );
}
