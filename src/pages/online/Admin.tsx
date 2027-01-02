import { useState } from 'react';
import { Choice, Panel, Screen } from '../../components/ui';
import { CARS } from '../../data/cars';
import { SPRINTS, STAGES } from '../../data/stages';
import { adminOverview, type AdminPlayer } from '../../systems/online/api';
import { useOnline } from '../../systems/online/session';
import { formatTime } from '../../utils/math';
import { day, Loading, Problem, useLive, useLoad } from './kit';
import { tr } from '../../i18n';

const stageName = (id: string | null) => [...SPRINTS, ...STAGES].find((s) => s.id === id)?.name ?? '';
const carName = (id: string | null) => CARS.find((c) => c.id === id)?.name ?? '';

function doing(p: AdminPlayer) {
  const stage = stageName(p.stage_id);
  const car = carName(p.car_id);
  if (p.doing === 'carrera') return tr`Corriendo${stage && ` ${stage}`}${car && ` · ${car}`}`;
  if (p.doing === 'garaje') return tr`En el garaje${car && ` · ${car}`}`;
  return p.doing === 'repeticion' ? tr`Viendo una repetición` : tr`En los menús`;
}

function played(seconds: number) {
  const min = Math.round(seconds / 60);
  if (min < 1) return seconds ? tr`menos de 1 min` : '—';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

function ago(iso: string, now: string) {
  const min = Math.round((Date.parse(now) - Date.parse(iso)) / 60000);
  if (min < 60) return tr`hace ${Math.max(1, min)} min`;
  return min < 1440 ? tr`hace ${Math.floor(min / 60)} h` : day(iso);
}

const STATUS: Record<string, string> = { en_curso: 'Sin terminar', revision: 'En revisión', no_valido: 'No válido', no_terminado: 'No terminado', abandono: 'Abandono', anulado: 'Anulado' };
const LEAGUE = { activa: 'en juego', finalizada: 'finalizada', cancelada: 'cancelada' } as const;
const people = (n: number) => `${n} ${n === 1 ? tr`piloto` : tr`pilotos`}`;
const races = (n: number) => `${n} ${n === 1 ? tr`carrera` : tr`carreras`}`;

function Tile({ label, value, note }: { label: string; value: string | number; note: string }) {
  return (
    <Panel className="!p-3">
      <div className="race-label text-sm text-white/60">{label}</div>
      <div className="race-title tabnum text-4xl">{value}</div>
      <div className="text-xs text-white/60">{note}</div>
    </Panel>
  );
}

const Dot = () => <span aria-hidden className="mr-2 inline-block size-2.5 rounded-full bg-emerald-400" />;

type Tab = 'pilotos' | 'carreras' | 'salas';

function Overview() {
  const { data, error, reload } = useLoad(adminOverview, 'admin');
  const [tab, setTab] = useState<Tab>('pilotos');
  useLive(reload, 30);
  if (!data) return <Panel><Problem text={error} retry={reload} />{!error && <Loading />}</Panel>;
  const now = data.players.filter((p) => p.online);
  const today = data.players.filter((p) => p.online || p.seconds_today || p.runs_today);
  const week = data.players.filter((p) => p.online || p.seconds_week || p.runs_week);
  const sum = (list: AdminPlayer[], key: 'seconds_today' | 'runs_today' | 'seconds_week' | 'runs_week') => list.reduce((s, p) => s + p[key], 0);
  return (
    <>
      <Problem text={error} retry={reload} />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Tile label={tr`En línea ahora`} value={now.length} note={tr`${now.filter((p) => p.doing === 'carrera').length} en carrera`} />
        <Tile label={tr`Pilotos hoy`} value={today.length} note={`${races(sum(today, 'runs_today'))} · ${played(sum(today, 'seconds_today'))}`} />
        <Tile label={tr`Pilotos en 7 días`} value={week.length} note={`${races(sum(week, 'runs_week'))} · ${played(sum(week, 'seconds_week'))}`} />
        <Tile label={tr`Cuentas`} value={data.accounts} note={`${data.rooms.length} ${data.rooms.length === 1 ? tr`sala` : tr`salas`}`} />
      </div>

      <Panel className="mb-4">
        <h2 className="race-title mb-2 text-2xl">{tr`Jugando ahora`}</h2>
        {!now.length && <p className="text-white/60">{tr`Nadie en este momento. La lista se actualiza sola cada medio minuto.`}</p>}
        <ul className="grid gap-2" data-testid="ahora">
          {now.map((p) => (
            <li key={p.id} className="bg-white/6 px-3 py-2">
              <div className="race-label text-lg"><Dot />{p.name}</div>
              <div className="text-sm text-white/75">{doing(p)}</div>
            </li>
          ))}
        </ul>
      </Panel>

      <Choice label={tr`Ver`} value={tab} options={[['pilotos', tr`Pilotos`], ['carreras', tr`Últimas carreras`], ['salas', tr`Salas y ligas`]]} onChange={setTab} />
      {tab === 'pilotos' && (
        <Panel>
          <ul className="grid gap-2">
            {data.players.map((p) => (
              <li key={p.id} className="grid gap-x-4 border-b border-line pb-2 sm:grid-cols-[1fr_auto]">
                <div>
                  <div className="race-label text-lg">{p.online && <Dot />}{p.name}{p.owner && <span className="ml-2 text-sm text-ambar">{tr`Administra`}</span>}</div>
                  <div className="text-sm text-white/60">{tr`${p.rooms.join(', ') || tr`Sin sala`} · alta ${day(p.created_at)}`}</div>
                </div>
                <div className="text-sm text-white/75 sm:text-right">
                  <div>{p.online ? tr`En línea ahora` : p.seen_at ? tr`Última vez: ${ago(p.seen_at, data.now)}` : tr`Sin actividad registrada`}</div>
                  <div>{tr`7 días: ${races(p.runs_week)} · ${played(p.seconds_week)}`}</div>
                </div>
              </li>
            ))}
          </ul>
          {data.accounts > data.players.length && <p className="mt-3 text-xs text-white/50">{tr`Se enseñan los ${data.players.length} más recientes.`}</p>}
        </Panel>
      )}
      {tab === 'carreras' && (
        <Panel>
          <p className="mb-3 text-xs text-white/50">{tr`Las que llegan al servidor: ligas, campeonatos y entrenamientos de quien está en una sala.`}</p>
          {!data.results.length && <p className="py-4 text-center text-white/60">{tr`Todavía no hay ninguna.`}</p>}
          <ul className="grid gap-2">
            {data.results.map((r) => (
              <li key={r.id} className="flex items-start gap-3 border-b border-line pb-2">
                <div className="flex-1">
                  <div className="race-label text-lg">{r.name}</div>
                  <div className="text-sm text-white/75">{stageName(r.stage_id) || r.stage_id} · {carName(r.car_id) || r.car_id}</div>
                  <div className="text-xs text-white/50">{r.kind === 'entrenamiento' ? tr`Entrenamiento en ${r.place}` : r.place} · {day(r.at)}</div>
                </div>
                <div className="text-right">
                  {r.total_ms && <div className="race-title tabnum text-2xl">{formatTime(r.total_ms / 1000)}</div>}
                  {STATUS[r.status] && <div className="race-label text-sm text-ambar">{tr(STATUS[r.status])}</div>}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {tab === 'salas' && (
        <Panel>
          {!data.rooms.length && <p className="py-4 text-center text-white/60">{tr`Todavía no hay ninguna sala.`}</p>}
          <ul className="grid gap-2">
            {data.rooms.map((g) => (
              <li key={g.id} className="border-b border-line pb-2">
                <div className="race-label text-lg">{g.name}</div>
                <div className="text-sm text-white/75">{tr`${people(g.members)} de ${g.max_members} · creada por ${g.host} · ${day(g.created_at)}`}</div>
                <div className="text-xs text-white/50">{g.leagues.map((l) => `${l.name} (${tr(LEAGUE[l.status])})`).join(', ') || tr`Sin ligas`}{g.championships > 0 && tr` · campeonatos: ${g.championships}`}</div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

/** #admin. El servidor comprueba el permiso en cada consulta; aquí solo se evita enseñar una pantalla vacía. */
export default function Admin() {
  const { status, owner } = useOnline();
  return (
    <Screen title={tr`Administración`} kicker={tr`Solo para quien lleva el juego`}>
      {status === 'cargando' ? <Loading /> : owner ? <Overview /> : <Panel><Problem text={tr`Esta pantalla es solo para quien lleva el juego. Si es tu caso, abre aquí tu enlace de dueño.`} /></Panel>}
    </Screen>
  );
}
