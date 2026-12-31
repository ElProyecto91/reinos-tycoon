import { useState } from 'react';
import { enterFullscreen } from '../../app/fullscreen';
import { go } from '../../app/router';
import { WearList } from '../../components/CarWear';
import { DrivingOptions } from '../../components/DrivingOptions';
import { CarPicker } from '../../components/CarPicker';
import { Button, Panel, Screen } from '../../components/ui';
import { getCar } from '../../data/cars';
import { getStage } from '../../data/stages';
import { DAMAGE_OPTIONS, fromPercent, PARTS, wearStage, type Part } from '../../game/vehicles/damage';
import { HOURS } from '../../game/world/hours';
import { useSettings } from '../../stores/settings';
import { FLAG_LABELS } from '../../systems/anti-cheat/validate';
import * as api from '../../systems/online/api';
import { challenge } from '../../systems/online/ghosts';
import { getOfficial, setOfficial } from '../../systems/online/official';
import { useOnline } from '../../systems/online/session';
import { useSync } from '../../systems/online/sync';
import { storage } from '../../systems/persistence/storage';
import { downloadCsv, toCsv } from '../../utils/csv';
import { formatTime } from '../../utils/math';
import { Door } from './Access';
import { Chat } from './Chat';
import { day, Loading, Problem, Small, useAction, useLive, useLoad } from './kit';
import { GhostButtons } from './Rival';
import { Sectors, type SectorRun } from './Sectors';
import { decimal, tr } from '../../i18n';

const time = (ms: number) => formatTime(ms / 1000);
const ATTEMPT = { en_curso: 'Sin terminar', valido: 'Válido', revision: 'En revisión', no_valido: 'No válido', anulado: 'Anulado' } as Record<string, string>;

function Standings({ data }: { data: api.ChampionshipData }) {
  const { standings, stages, champ } = data;
  const exportCsv = () => downloadCsv(`${champ.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`, toCsv([
    ['puesto', 'piloto', 'puntos', 'victorias', 'podios', 'tramos', 'tiempo_ms'],
    ...standings.map((s) => [s.pos, s.display_name, s.points, s.wins, s.podiums, s.stages_completed, s.total_ms]),
  ]));
  return (
    <Panel>
      <h2 className="race-title mb-2 flex items-center justify-between text-2xl">{tr`General`}{champ.status === 'publicado' && <span className="race-label flex items-center gap-1.5 text-xs text-emerald-400"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />{tr`En directo`}</span>}</h2>
      {!standings.length ? <p className="py-4 text-white/50">{tr`Aún no ha terminado nadie.`}</p> : (
        <>
          <table className="w-full">
            <thead><tr className="race-label text-left text-xs text-white/50"><th className="font-normal">{tr`Pos.`}</th><th className="font-normal">{tr`Piloto`}</th><th className="text-right font-normal">{tr`Puntos`}</th></tr></thead>
            <tbody>
              {standings.map((s) => (
                <tr key={s.user_id} className="border-b border-line">
                  <td className="race-title w-12 py-2 text-xl text-rojo">{s.pos}</td>
                  <td><div className="race-label">{s.display_name}</div><div className="tabnum text-xs text-white/50">{tr`${s.stages_completed} de ${stages.length} tramos · ${time(s.total_ms)}${s.wins > 0 && ` · ${s.wins} ${s.wins === 1 ? tr`victoria` : tr`victorias`}`}`}</div></td>
                  <td className="race-title tabnum text-right text-2xl">{s.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button tone="ghost" className="mt-3 !py-2" onClick={exportCsv}>{tr`Exportar CSV`}</Button>
        </>
      )}
    </Panel>
  );
}

/** Mejor intento de cada piloto en una prueba, que es el que cuenta. */
function bestRuns(attempts: api.Attempt[], csId: string) {
  const best = new Map<string, api.Attempt>();
  for (const a of attempts) {
    if (a.championship_stage_id !== csId || a.total_ms === null || !['valido', 'revision'].includes(a.status)) continue;
    const old = best.get(a.user_id);
    if (!old || a.total_ms < old.total_ms! || (a.total_ms === old.total_ms && a.submitted_at! < old.submitted_at!)) best.set(a.user_id, a);
  }
  return best;
}

const MINUTES: Record<Part, number> = {
  motor: 0.2, transmision: 0.16, suspension_del: 0.1, suspension_tra: 0.1, direccion: 0.12, frenos_del: 0.06, frenos_tra: 0.06, neumaticos: 0.04, radiador: 0.08, carroceria: 0.06,
};

/** Parque de asistencia: minutos contados para dejar el coche listo para el tramo siguiente. */
function Service({ data, entry, reload }: { data: api.ChampionshipData; entry: api.Entry; reload: () => void }) {
  const { busy, error, run } = useAction();
  const wear = fromPercent(entry.wear);
  const fine = PARTS.every((p) => entry.wear[p] === 0);
  return (
    <Panel>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="race-title text-2xl">{tr`Parque de asistencia`}</h2>
        <span className="race-title tabnum text-2xl text-ambar">{entry.service_min} min</span>
      </div>
      {fine ? <p className="text-white/60">{tr`El coche está listo para salir.`}</p> : (
        <>
          <WearList wear={wear}>
            {(p) => {
              const need = Math.ceil(entry.wear[p] * MINUTES[p]);
              const some = Math.floor(entry.service_min / MINUTES[p]) > 0;
              return <span className="w-28 text-right">{entry.wear[p] > 0 && <Small disabled={busy || !some} onClick={() => void run(async () => { await api.repair(data.champ.id, p); reload(); })}>{need <= entry.service_min || !some ? tr`Reparar · ${need}’` : tr`En parte · ${entry.service_min}’`}</Small>}</span>;
            }}
          </WearList>
          <Problem text={error} />
          <p className="mt-2 text-xs text-white/50">{tr`Lo que no repares sale así en tu próxima carrera del campeonato. Cada vez que terminas un tramo vuelves a tener 20 minutos.`}</p>
        </>
      )}
    </Panel>
  );
}

function StagePanel({ data, stage, reload }: { data: api.ChampionshipData; stage: api.ChampionshipStage; reload: () => void }) {
  const { userId } = useOnline();
  const outcomes = useSync((s) => s.outcomes);
  const ranking = useLoad(() => api.stageRanking(stage.id), `${stage.id}:${Object.keys(outcomes).length}:${data.attempts.map((a) => a.status).join()}`);
  const { busy, error, run } = useAction();
  const [now] = useState(() => Date.now());
  const entry = data.entries.find((e) => e.user_id === userId);
  const mine = data.attempts.filter((a) => a.championship_stage_id === stage.id && a.user_id === userId);
  const used = mine.filter((a) => a.status !== 'anulado').length;
  const left = stage.max_attempts - used;
  const saved = getOfficial();
  const waiting = saved && saved.csId === stage.id && saved.userId === userId && !saved.started && mine.some((a) => a.id === saved.attemptId && a.status === 'en_curso') ? saved : null;
  const best = bestRuns(data.attempts, stage.id);
  const runs: SectorRun[] = [...best.values()].filter((a) => a.splits_ms?.length).map((a) => ({ user_id: a.user_id, name: a.profiles.display_name, splits: a.splits_ms! }));
  const ids = [...best.values()].map((a) => a.id);
  const ghosts = useLoad(() => api.ghostIds(ids), ids.join());
  const withGhost = [...best.values()].filter((a) => ghosts.data?.includes(a.id)).sort((a, b) => a.total_ms! - b.total_ms!);
  const [chosen, setChosen] = useState('');
  const open = data.champ.status === 'publicado' && now >= Date.parse(stage.opens_at) && now <= Date.parse(stage.closes_at);
  const race = () => go(`carrera/${stage.stage_id}?oficial`);

  const start = () => {
    if (!entry) return;
    enterFullscreen(); // aún dentro del gesto
    if (waiting) return race();
    const { tyre } = useSettings.getState();
    void run(async () => {
      // El fantasma se descarga antes de gastar el intento.
      if (chosen) await challenge(chosen);
      else storage.setRival(null);
      const attemptId = await api.startAttempt(stage.id, tyre);
      // Si se corta justo aquí, vale lo que ya se sabía al abrir la pantalla.
      const as = await api.attemptStart(attemptId).catch(() => ({ hour: stage.hour, damage: data.champ.damage, wear_start: entry.wear }));
      const kept = setOfficial({
        attemptId, userId, groupId: data.champ.group_id, championshipId: data.champ.id, championship: data.champ.name, csId: stage.id,
        stageId: stage.stage_id, carId: entry.car_id, condition: stage.condition, tyre, started: false, hour: as.hour, damage: as.damage, wear: as.wear_start,
      });
      if (!kept) throw { message: 'estado_no_valido' };
      useSettings.getState().set({ lastCar: entry.car_id });
    }).then((ok) => (ok ? race() : reload()));
  };

  const hurt = entry && data.champ.damage !== 'no' && PARTS.some((p) => wearStage(entry.wear[p] / 100) > 0);
  return (
    <div className="grid gap-4">
    <Panel>
      <h2 className="race-title text-3xl">{getStage(stage.stage_id).name}</h2>
      <p className="race-label mb-3 text-sm text-white/60">{tr`${decimal(getStage(stage.stage_id).lengthM / 1000, 1)} km · ${tr(stage.condition)} · ${tr(HOURS.find(([h]) => h === stage.hour)![1]).toLowerCase()} · abre ${day(stage.opens_at)} · cierra ${day(stage.closes_at)}`}</p>
      {open && entry && (left > 0 || waiting) && (
        <div className="mb-4 border border-line p-3">
          {!waiting && <DrivingOptions condition={stage.condition} official />}
          {!waiting && withGhost.length > 0 && (
            <label className="mb-3 block">
              <span className="race-label mb-1 block text-sm text-white/60">{tr`Fantasma en pista`}</span>
              <select value={chosen} onChange={(e) => setChosen(e.target.value)} className="race-label w-full border border-line bg-carbon px-3 py-2">
                <option value="">{tr`El mío, si lo hay`}</option>
                {withGhost.map((a) => <option key={a.id} value={a.id}>{a.profiles.display_name} · {time(a.total_ms!)}</option>)}
              </select>
            </label>
          )}
          {!waiting && hurt && <p className="mb-2 text-sm text-ambar">{tr`El coche sale tocado. Pasa antes por la asistencia si quieres repararlo.`}</p>}
          {waiting && <p className="mb-2 text-sm text-ambar">{tr`Tienes un intento concedido que aún no ha tomado la salida.`}</p>}
          <Problem text={error} />
          <Button onClick={start} disabled={busy}>{waiting ? tr`Continuar intento` : tr`Correr intento oficial`}</Button>
          <p className="mt-2 text-xs text-white/55">
            {tr`${!waiting && (left === 1 ? tr`Te queda 1 intento. ` : tr`Te quedan ${left} intentos. `)}Cuenta desde que tomas la salida: abandonar, recargar o cerrar el juego lo gasta. Después ya puedes correr sin conexión; el tiempo se envía al recuperarla.`}
          </p>
        </div>
      )}
      {open && entry && left <= 0 && !waiting && <p className="mb-3 text-sm text-ambar">{tr`Has gastado todos tus intentos en este tramo.`}</p>}
      {!open && data.champ.status === 'publicado' && <p className="mb-3 text-sm text-ambar">{now < Date.parse(stage.opens_at) ? tr`Este tramo aún no está abierto.` : tr`Este tramo está cerrado.`}</p>}
      {mine.length > 0 && <p className="mb-3 text-sm text-white/60">{tr`Tus intentos:`}{' '}{mine.slice().reverse().map((a) => `${a.total_ms ? `${time(a.total_ms)} (${tr(ATTEMPT[a.status]).toLowerCase()})` : tr(ATTEMPT[a.status]).toLowerCase()}`).join(' · ')}</p>}
      <Problem text={ranking.error} retry={ranking.reload} />
      {!ranking.data && !ranking.error && <Loading />}
      {ranking.data?.length === 0 && <p className="py-3 text-white/50">{tr`Aún no hay tiempos en este tramo.`}</p>}
      <table className="w-full"><tbody>
        {ranking.data?.map((r) => (
          <tr key={r.user_id} className="border-b border-line">
            <td className="race-title w-10 py-2 text-xl text-rojo">{r.pos}</td>
            <td><div className="race-label">{r.display_name}</div><div className="text-xs text-white/50">{getCar(r.car_id).name}{r.penalty_ms > 0 && ` · +${r.penalty_ms / 1000} s`}{r.en_revision && <span className="text-ambar">{' '}{tr`· en revisión`}</span>}</div>{ghosts.data?.includes(best.get(r.user_id)?.id ?? '') && <GhostButtons attempt={best.get(r.user_id)!.id} mine={r.user_id === userId} />}</td>
            <td className="text-right"><div className="race-title tabnum text-xl">{time(r.total_ms)}</div><div className="text-xs text-white/50">{tr`${r.points} puntos`}</div></td>
          </tr>
        ))}
      </tbody></table>
    </Panel>
    <Sectors runs={runs} me={userId} />
    </div>
  );
}

function Review({ data, reload }: { data: api.ChampionshipData; reload: () => void }) {
  const { busy, error, run } = useAction();
  const list = data.attempts.filter((a) => ['revision', 'no_valido', 'en_curso'].includes(a.status));
  if (!list.length || data.champ.status !== 'publicado') return null;
  const decide = (id: string, status: 'valido' | 'no_valido' | 'anulado') => void run(async () => { await api.review(id, status); reload(); });
  return (
    <Panel>
      <h2 className="race-title mb-1 text-2xl">{tr`Incidencias`}</h2>
      <p className="mb-3 text-sm text-white/55">{tr`Los avisos no demuestran trampas: un móvil lento o una llamada también los provocan. «Devolver» anula el intento y permite repetirlo.`}</p>
      <Problem text={error} />
      <ul className="grid gap-3">
        {list.map((a) => {
          const stage = data.stages.find((s) => s.id === a.championship_stage_id)!;
          return (
            <li key={a.id} className="border-b border-line pb-3">
              <div className="race-label">{a.profiles.display_name} · {getStage(stage.stage_id).name}</div>
              <div className="mb-1.5 text-sm text-white/60">{tr(ATTEMPT[a.status])}{a.total_ms ? ` · ${time(a.total_ms)}` : tr` · salida ${day(a.started_at)}`}{a.flags.length > 0 && ` · ${a.flags.map((f) => tr(FLAG_LABELS[f] ?? f)).join(', ')}`}</div>
              <div className="flex flex-wrap gap-1.5">
                {a.total_ms && <Small disabled={busy} onClick={() => decide(a.id, 'valido')}>{tr`Dar por válido`}</Small>}
                {a.status === 'revision' && <Small danger disabled={busy} onClick={() => decide(a.id, 'no_valido')}>{tr`No válido`}</Small>}
                <Small disabled={busy} onClick={() => decide(a.id, 'anulado')}>{tr`Devolver intento`}</Small>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Enrol({ data, reload }: { data: api.ChampionshipData; reload: () => void }) {
  const [car, setCar] = useState(useSettings.getState().carId);
  const { busy, error, run } = useAction();
  return (
    <Panel className="mb-4 border-l-4 !border-l-ambar">
      <h2 className="race-title mb-2 text-2xl">{tr`Inscríbete`}</h2>
      <div className="race-label mb-1 text-sm text-white/60">{tr`Coche para todo el campeonato`}</div>
      <CarPicker label={tr`Coche para todo el campeonato`} value={car} onChange={setCar} />
      <Problem text={error} />
      <Button disabled={busy} onClick={() => void run(async () => { await api.enrol(data.champ.id, car); reload(); })}>{tr`Inscribirme`}</Button>
    </Panel>
  );
}

export default function ChampionshipPage({ id }: { id: string }) {
  const { status, userId, groups } = useOnline();
  const outcomes = useSync((s) => Object.keys(s.outcomes).length);
  const { data, error, reload } = useLoad(() => api.championship(id), `${id}:${userId}`);
  // Un envío que termina con la pantalla abierta debe verse en la tabla.
  const [seen, setSeen] = useState(outcomes);
  if (seen !== outcomes) {
    setSeen(outcomes);
    reload();
  }
  useLive(reload, 20, data?.champ.status === 'publicado');
  const [selected, setSelected] = useState('');
  const act = useAction();
  if (status === 'fuera') return <Door />;
  if (!data) return <Screen title={tr`Campeonato`} kicker={tr`Sala privada`} back="sala"><Problem text={error} retry={reload} />{!error && <Loading />}</Screen>;

  const { champ, stages, entries } = data;
  const admin = groups.find((g) => g.id === champ.group_id)?.role === 'admin';
  const entry = entries.find((e) => e.user_id === userId);
  const stage = stages.find((s) => s.id === selected) ?? stages[0];
  const pending = data.attempts.filter((a) => a.status === 'revision').length;
  const change = (question: string, fn: () => Promise<unknown>, after = reload) => {
    if (window.confirm(question)) void act.run(async () => { await fn(); after(); });
  };

  return (
    <Screen title={champ.name} kicker={champ.status === 'borrador' ? tr`Borrador` : champ.status === 'finalizado' ? tr`Campeonato finalizado` : tr`Campeonato en juego`} back="sala">
      <Problem text={error || act.error} retry={error ? reload : undefined} />
      {admin && champ.status !== 'finalizado' && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {champ.status === 'borrador' ? (
            <>
              <Button disabled={act.busy} onClick={() => change(tr`Al publicarlo lo verá toda la sala y se podrá correr. ¿Publicar?`, () => api.publish(id))}>{tr`Publicar`}</Button>
              <Button tone="ghost" disabled={act.busy} onClick={() => change(tr`¿Borrar este borrador?`, () => api.removeDraft(id), () => go('sala'))}>{tr`Borrar borrador`}</Button>
            </>
          ) : (
            <Button tone="ghost" disabled={act.busy} onClick={() => change(tr`Se cerrará la clasificación y no se podrá deshacer.${pending ? tr` Hay ${pending} tiempos en revisión que contarán tal como están.` : ''} ¿Finalizar?`, () => api.finalize(id))}>{tr`Finalizar campeonato`}</Button>
          )}
        </div>
      )}
      {champ.status === 'finalizado' && <Button className="mb-4" onClick={() => go(`podio/${id}`)}>{tr`Ver podio`}</Button>}
      {champ.status === 'publicado' && !entry && <Enrol data={data} reload={reload} />}
      {entry && <p className="race-label mb-4 text-white/70">{tr`Corres con ${getCar(entry.car_id).name} · ${entries.length} ${entries.length === 1 ? tr`inscripción` : tr`inscripciones`} · ${champ.damage === 'no' ? tr`sin daños` : tr`daños ${tr(DAMAGE_OPTIONS.find(([d]) => d === champ.damage)![1]).toLowerCase()}`}`}</p>}
      <nav aria-label={tr`Tramos`} className="mb-4 flex flex-wrap gap-1.5">
        {stages.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === stage?.id} onClick={() => setSelected(s.id)} className={`cut race-label px-4 py-2 ${s.id === stage?.id ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{s.position}. {getStage(s.stage_id).name}</button>
        ))}
      </nav>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {stage && <StagePanel key={stage.id} data={data} stage={stage} reload={reload} />}
        <div className="grid gap-4">
          {entry && champ.damage !== 'no' && champ.status === 'publicado' && <Service data={data} entry={entry} reload={reload} />}
          <Standings data={data} />
          {admin && <Review data={data} reload={reload} />}
          {champ.status !== 'borrador' && <Chat groupId={champ.group_id} champId={id} admin={admin} title={tr`Comentarios`} />}
        </div>
      </div>
    </Screen>
  );
}
