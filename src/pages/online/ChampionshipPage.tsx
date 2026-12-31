import { useState } from 'react';
import { enterFullscreen } from '../../app/fullscreen';
import { go } from '../../app/router';
import { DrivingOptions } from '../../components/DrivingOptions';
import { Button, Choice, Panel, Screen } from '../../components/ui';
import { CARS, getCar } from '../../data/cars';
import { getStage } from '../../data/stages';
import { useSettings } from '../../stores/settings';
import { FLAG_LABELS } from '../../systems/anti-cheat/validate';
import * as api from '../../systems/online/api';
import { getOfficial, setOfficial } from '../../systems/online/official';
import { useOnline } from '../../systems/online/session';
import { useSync } from '../../systems/online/sync';
import { downloadCsv, toCsv } from '../../utils/csv';
import { formatTime } from '../../utils/math';
import { Door } from './Access';
import { day, Loading, Problem, Small, useAction, useLoad } from './kit';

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
      <h2 className="race-title mb-2 text-2xl">General</h2>
      {!standings.length ? <p className="py-4 text-white/50">Aún no ha terminado nadie.</p> : (
        <>
          <table className="w-full">
            <thead><tr className="race-label text-left text-xs text-white/50"><th className="font-normal">Pos.</th><th className="font-normal">Piloto</th><th className="text-right font-normal">Puntos</th></tr></thead>
            <tbody>
              {standings.map((s) => (
                <tr key={s.user_id} className="border-b border-line">
                  <td className="race-title w-12 py-2 text-xl text-rojo">{s.pos}</td>
                  <td><div className="race-label">{s.display_name}</div><div className="tabnum text-xs text-white/50">{s.stages_completed} de {stages.length} tramos · {time(s.total_ms)}{s.wins > 0 && ` · ${s.wins} ${s.wins === 1 ? 'victoria' : 'victorias'}`}</div></td>
                  <td className="race-title tabnum text-right text-2xl">{s.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button tone="ghost" className="mt-3 !py-2" onClick={exportCsv}>Exportar CSV</Button>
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
  const open = data.champ.status === 'publicado' && now >= Date.parse(stage.opens_at) && now <= Date.parse(stage.closes_at);
  const race = () => go(`carrera/${stage.stage_id}?oficial`);

  const start = () => {
    if (!entry) return;
    enterFullscreen(); // aún dentro del gesto
    if (waiting) return race();
    const { tyre } = useSettings.getState();
    void run(async () => {
      const attemptId = await api.startAttempt(stage.id, tyre);
      const kept = setOfficial({
        attemptId, userId, groupId: data.champ.group_id, championshipId: data.champ.id, championship: data.champ.name, csId: stage.id,
        stageId: stage.stage_id, carId: entry.car_id, condition: stage.condition, tyre, started: false,
      });
      if (!kept) throw { message: 'estado_no_valido' };
    }).then((ok) => (ok ? race() : reload()));
  };

  return (
    <Panel>
      <h2 className="race-title text-3xl">{getStage(stage.stage_id).name}</h2>
      <p className="race-label mb-3 text-sm text-white/60">{(getStage(stage.stage_id).lengthM / 1000).toFixed(1).replace('.', ',')} km · {stage.condition} · abre {day(stage.opens_at)} · cierra {day(stage.closes_at)}</p>
      {open && entry && (left > 0 || waiting) && (
        <div className="mb-4 border border-line p-3">
          {!waiting && <DrivingOptions />}
          {waiting && <p className="mb-2 text-sm text-ambar">Tienes un intento concedido que aún no ha tomado la salida.</p>}
          <Problem text={error} />
          <Button onClick={start} disabled={busy}>{waiting ? 'Continuar intento' : 'Correr intento oficial'}</Button>
          <p className="mt-2 text-xs text-white/55">
            {!waiting && `Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}. `}Cuenta desde que tomas la salida: abandonar, recargar o cerrar el juego lo gasta. Después ya puedes correr sin conexión; el tiempo se envía al recuperarla.
          </p>
        </div>
      )}
      {open && entry && left <= 0 && !waiting && <p className="mb-3 text-sm text-ambar">Has gastado todos tus intentos en este tramo.</p>}
      {!open && data.champ.status === 'publicado' && <p className="mb-3 text-sm text-ambar">{now < Date.parse(stage.opens_at) ? 'Este tramo aún no está abierto.' : 'Este tramo está cerrado.'}</p>}
      {mine.length > 0 && <p className="mb-3 text-sm text-white/60">Tus intentos: {mine.slice().reverse().map((a) => `${a.total_ms ? `${time(a.total_ms)} (${ATTEMPT[a.status].toLowerCase()})` : ATTEMPT[a.status].toLowerCase()}`).join(' · ')}</p>}
      <Problem text={ranking.error} retry={ranking.reload} />
      {!ranking.data && !ranking.error && <Loading />}
      {ranking.data?.length === 0 && <p className="py-3 text-white/50">Aún no hay tiempos en este tramo.</p>}
      <table className="w-full"><tbody>
        {ranking.data?.map((r) => (
          <tr key={r.user_id} className="border-b border-line">
            <td className="race-title w-10 py-2 text-xl text-rojo">{r.pos}</td>
            <td><div className="race-label">{r.display_name}</div><div className="text-xs text-white/50">{getCar(r.car_id).name}{r.penalty_ms > 0 && ` · +${r.penalty_ms / 1000} s`}{r.en_revision && <span className="text-ambar"> · en revisión</span>}</div></td>
            <td className="text-right"><div className="race-title tabnum text-xl">{time(r.total_ms)}</div><div className="text-xs text-white/50">{r.points} puntos</div></td>
          </tr>
        ))}
      </tbody></table>
    </Panel>
  );
}

function Review({ data, reload }: { data: api.ChampionshipData; reload: () => void }) {
  const { busy, error, run } = useAction();
  const list = data.attempts.filter((a) => ['revision', 'no_valido', 'en_curso'].includes(a.status));
  if (!list.length || data.champ.status !== 'publicado') return null;
  const decide = (id: string, status: 'valido' | 'no_valido' | 'anulado') => void run(async () => { await api.review(id, status); reload(); });
  return (
    <Panel>
      <h2 className="race-title mb-1 text-2xl">Incidencias</h2>
      <p className="mb-3 text-sm text-white/55">Los avisos no demuestran trampas: un móvil lento o una llamada también los provocan. «Devolver» anula el intento y permite repetirlo.</p>
      <Problem text={error} />
      <ul className="grid gap-3">
        {list.map((a) => {
          const stage = data.stages.find((s) => s.id === a.championship_stage_id)!;
          return (
            <li key={a.id} className="border-b border-line pb-3">
              <div className="race-label">{a.profiles.display_name} · {getStage(stage.stage_id).name}</div>
              <div className="mb-1.5 text-sm text-white/60">{ATTEMPT[a.status]}{a.total_ms ? ` · ${time(a.total_ms)}` : ` · salida ${day(a.started_at)}`}{a.flags.length > 0 && ` · ${a.flags.map((f) => FLAG_LABELS[f] ?? f).join(', ')}`}</div>
              <div className="flex flex-wrap gap-1.5">
                {a.total_ms && <Small disabled={busy} onClick={() => decide(a.id, 'valido')}>Dar por válido</Small>}
                {a.status === 'revision' && <Small danger disabled={busy} onClick={() => decide(a.id, 'no_valido')}>No válido</Small>}
                <Small disabled={busy} onClick={() => decide(a.id, 'anulado')}>Devolver intento</Small>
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
      <h2 className="race-title mb-2 text-2xl">Inscríbete</h2>
      <Choice label="Coche para todo el campeonato" value={car} options={CARS.map((c) => [c.id, c.name])} onChange={setCar} />
      <Problem text={error} />
      <Button disabled={busy} onClick={() => void run(async () => { await api.enrol(data.champ.id, car); reload(); })}>Inscribirme</Button>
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
  const [selected, setSelected] = useState('');
  const act = useAction();
  if (status === 'fuera') return <Door />;
  if (!data) return <Screen title="Campeonato" kicker="Sala privada" back="sala"><Problem text={error} retry={reload} />{!error && <Loading />}</Screen>;

  const { champ, stages, entries } = data;
  const admin = groups.find((g) => g.id === champ.group_id)?.role === 'admin';
  const entry = entries.find((e) => e.user_id === userId);
  const stage = stages.find((s) => s.id === selected) ?? stages[0];
  const pending = data.attempts.filter((a) => a.status === 'revision').length;
  const change = (question: string, fn: () => Promise<unknown>, after = reload) => {
    if (window.confirm(question)) void act.run(async () => { await fn(); after(); });
  };

  return (
    <Screen title={champ.name} kicker={champ.status === 'borrador' ? 'Borrador' : champ.status === 'finalizado' ? 'Campeonato finalizado' : 'Campeonato en juego'} back="sala">
      <Problem text={error || act.error} retry={error ? reload : undefined} />
      {admin && champ.status !== 'finalizado' && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {champ.status === 'borrador' ? (
            <>
              <Button disabled={act.busy} onClick={() => change('Al publicarlo lo verá toda la sala y se podrá correr. ¿Publicar?', () => api.publish(id))}>Publicar</Button>
              <Button tone="ghost" disabled={act.busy} onClick={() => change('¿Borrar este borrador?', () => api.removeDraft(id), () => go('sala'))}>Borrar borrador</Button>
            </>
          ) : (
            <Button tone="ghost" disabled={act.busy} onClick={() => change(`Se cerrará la clasificación y no se podrá deshacer.${pending ? ` Hay ${pending} tiempos en revisión que contarán tal como están.` : ''} ¿Finalizar?`, () => api.finalize(id))}>Finalizar campeonato</Button>
          )}
        </div>
      )}
      {champ.status === 'publicado' && !entry && <Enrol data={data} reload={reload} />}
      {entry && <p className="race-label mb-4 text-white/70">Corres con {getCar(entry.car_id).name} · {entries.length} {entries.length === 1 ? 'inscripción' : 'inscripciones'}</p>}
      <nav aria-label="Tramos" className="mb-4 flex flex-wrap gap-1.5">
        {stages.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === stage?.id} onClick={() => setSelected(s.id)} className={`cut race-label px-4 py-2 ${s.id === stage?.id ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{s.position}. {getStage(s.stage_id).name}</button>
        ))}
      </nav>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {stage && <StagePanel key={stage.id} data={data} stage={stage} reload={reload} />}
        <div className="grid gap-4">
          <Standings data={data} />
          {admin && <Review data={data} reload={reload} />}
        </div>
      </div>
    </Screen>
  );
}
