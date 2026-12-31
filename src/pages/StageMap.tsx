import { useEffect, useState } from 'react';
import { go } from '../app/router';
import { Button, Panel, Screen } from '../components/ui';
import { CERTEZA, ISLAS, RALLIES, STAGES } from '../data/stages';
import trazados from '../data/stages/trazados.json';
import { stageUrl } from '../game/stages/files';
import { storage } from '../systems/persistence/storage';
import { downloadedStages, downloadStages, offlineReady } from '../systems/offline';
import { useSettings } from '../stores/settings';
import { formatTime } from '../utils/math';
import { decimal, tr } from '../i18n';

const ROUTES = trazados as unknown as Record<string, [number, number][]>;

/** Punto del mapa en una imagen de 1000 unidades de ancho. */
function projector(isla: string) {
  const [w, s, e, n] = ISLAS[isla].box;
  const aspect = (e - w) * Math.cos((((s + n) / 2) * Math.PI) / 180) / (n - s);
  const height = 1000 / aspect;
  return { height, point: ([lon, lat]: [number, number]) => [((lon - w) / (e - w)) * 1000, ((n - lat) / (n - s)) * height] as const };
}

function IslandMap({ rally, selected, onSelect }: { rally: string; selected: string; onSelect: (id: string) => void }) {
  const isla = RALLIES.find((r) => r.id === rally)!.isla;
  const { height, point } = projector(isla);
  const stages = STAGES.filter((s) => s.isla === isla);
  const path = (id: string) => ROUTES[id].map((p, i) => `${i ? 'L' : 'M'}${point(p).map((v) => v.toFixed(1)).join(' ')}`).join('');
  const own = stages.filter((s) => s.rally === rally);
  // Se acerca a los tramos del rally, sin perder de vista la isla.
  const pts = own.flatMap((s) => ROUTES[s.id].map(point));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const size = Math.max(420, (Math.max(...xs) - Math.min(...xs)) * 1.25, (Math.max(...ys) - Math.min(...ys)) * 1.25);
  const x = Math.max(0, Math.min(1000 - size, (Math.min(...xs) + Math.max(...xs) - size) / 2));
  const y = Math.max(0, Math.min(height - size, (Math.min(...ys) + Math.max(...ys) - size) / 2));
  const u = size / 420;
  const start = point(ROUTES[selected][0]);
  const end = point(ROUTES[selected].at(-1)!);

  return (
    <svg viewBox={`${x} ${y} ${Math.min(size, 1000)} ${Math.min(size, height)}`} className="block aspect-square w-full bg-[#0c1c2b]" role="img" aria-label={tr`Mapa de los tramos en ${ISLAS[isla].name}`}>
      <image href={stageUrl('islas', `${isla}.jpg`)} width="1000" height={height} preserveAspectRatio="none" />
      {stages.filter((s) => s.rally !== rally).map((s) => <path key={s.id} d={path(s.id)} fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth={1.4 * u} />)}
      {own.map((s) => (
        <g key={s.id} onClick={() => onSelect(s.id)} className="cursor-pointer">
          <path d={path(s.id)} fill="none" stroke="transparent" strokeWidth={18 * u} />
          <path d={path(s.id)} fill="none" stroke="#000" strokeOpacity="0.6" strokeWidth={(s.id === selected ? 6.4 : 4.6) * u} strokeLinejoin="round" />
          <path d={path(s.id)} fill="none" stroke={s.id === selected ? '#ffb400' : '#ff3b1f'} strokeWidth={(s.id === selected ? 3.8 : 2.6) * u} strokeLinejoin="round" />
        </g>
      ))}
      <circle cx={start[0]} cy={start[1]} r={5 * u} fill="#2fd06f" stroke="#000" strokeWidth={1.4 * u} />
      <circle cx={end[0]} cy={end[1]} r={5 * u} fill="#fff" stroke="#000" strokeWidth={1.4 * u} />
    </svg>
  );
}

export default function StageMap() {
  const stageId = useSettings((s) => s.stageId);
  const set = useSettings((s) => s.set);
  const stage = STAGES.find((s) => s.id === stageId) ?? STAGES[0];
  const rally = RALLIES.find((r) => r.id === stage.rally)!;
  const list = STAGES.filter((s) => s.rally === rally.id);
  const best = storage.ranking(stage.id)[0];
  const [offline, setOffline] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<string | null>(null);
  const select = (id: string) => set({ stageId: id });

  useEffect(() => {
    void downloadedStages(STAGES).then(setOffline).catch(() => {});
  }, []);

  useEffect(() => {
    document.querySelector('nav [aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [rally.id]);

  const pending = list.filter((s) => !offline.has(s.id));
  const download = async () => {
    try {
      await downloadStages(pending, (done, total) => setProgress(tr`Descargando ${done} de ${total}`));
      setOffline(await downloadedStages(STAGES));
      setProgress(null);
    } catch {
      setProgress(tr`No se ha podido completar la descarga. Comprueba la conexión y vuelve a intentarlo.`);
    }
  };

  return (
    <Screen title={rally.name} kicker={`${ISLAS[rally.isla].name} · ${tr(rally.date)}`}>
      <nav aria-label={tr`Rallies`} className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-2">
        {RALLIES.map((r) => (
          <button key={r.id} type="button" aria-pressed={r.id === rally.id} onClick={() => select(STAGES.find((s) => s.rally === r.id)!.id)} className={`cut race-label shrink-0 px-4 py-2 text-left ${r.id === rally.id ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>
            {r.name}
          </button>
        ))}
      </nav>
      <div className="grid items-start gap-4 md:grid-cols-[1.1fr_1fr]">
        <div className="order-2 border border-line md:order-1"><IslandMap rally={rally.id} selected={stage.id} onSelect={select} /></div>
        <div className="order-1 flex flex-col gap-4 md:order-2">
          <Panel>
            <div className="race-label text-sm text-ambar">{stage.road}</div>
            <h2 className="race-title text-3xl">{stage.name}</h2>
            <p className="race-label mt-1 text-lg">{decimal(stage.lengthM / 1000, 2)} km</p>
            <p className="mt-2 text-sm text-white/75">{tr(stage.description)}</p>
            <p className="race-label mt-3 text-lg">{tr`Récord:`}{' '}<span className="tabnum text-ambar">{best ? `${formatTime(best.total)} · ${best.player}` : tr`sin marcar`}</span></p>
            <Button className="mt-3 w-full" onClick={() => go(`preparacion/${stage.id}`)}>{tr`Preparar salida`}</Button>
            <p className="mt-3 text-xs text-white/50">{tr(CERTEZA[stage.certeza])}</p>
          </Panel>
          <ol className="grid gap-1">
            {list.map((s, i) => (
              <li key={s.id}>
                <button type="button" aria-pressed={s.id === stage.id} onClick={() => select(s.id)} className={`race-label flex w-full items-baseline gap-3 px-3 py-2 text-left ${s.id === stage.id ? 'bg-white/14' : 'hover:bg-white/6'}`}>
                  <span className="w-6 text-rojo">{i + 1}</span>
                  <span className="flex-1">{s.name}</span>
                  <span className="tabnum text-sm text-white/60">{decimal(s.lengthM / 1000, 1)} km</span>
                </button>
              </li>
            ))}
          </ol>
          {pending.length === 0 ? (
            <p className="px-3 text-sm text-white/60">{tr`Este rally ya se puede correr sin conexión.`}</p>
          ) : offlineReady() ? (
            <Button tone="ghost" onClick={download} disabled={progress?.startsWith(tr`Descargando`)}>{tr`Guardar rally sin conexión`}</Button>
          ) : null}
          {progress && <p role="status" className="px-3 text-sm text-ambar">{progress}</p>}
        </div>
      </div>
      <p className="mt-4 text-xs text-white/40">{tr`Imagen: contiene datos Copernicus Sentinel modificados (2026). Carreteras: © colaboradores de OpenStreetMap, Overture Maps Foundation.`}</p>
    </Screen>
  );
}
