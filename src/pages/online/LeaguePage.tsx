import { useEffect, useState } from 'react';
import { enterFullscreen } from '../../app/fullscreen';
import { go } from '../../app/router';
import { DrivingOptions } from '../../components/DrivingOptions';
import { CarPhoto } from '../../components/CarPicker';
import { Button, Panel, Screen } from '../../components/ui';
import { getCar } from '../../data/cars';
import { getUpgrade, type Upgrade } from '../../data/cars/upgrades';
import { ISLAS, getStage } from '../../data/stages';
import { DAMAGE_OPTIONS, RETIRE, RETIRE_OPTIONS, RETIRE_TEXTS, VITAL } from '../../game/vehicles/damage';
import { HOURS } from '../../game/world/hours';
import { useSettings } from '../../stores/settings';
import { FLAG_LABELS } from '../../systems/anti-cheat/validate';
import * as api from '../../systems/online/league';
import { getOfficial, setOfficial } from '../../systems/online/official';
import { pushOff, pushOn, pushState, type PushState } from '../../systems/online/push';
import { useOnline } from '../../systems/online/session';
import { useSync } from '../../systems/online/sync';
import { storage } from '../../systems/persistence/storage';
import { formatDelta, formatTime } from '../../utils/math';
import { Door } from './Access';
import { Chat } from './Chat';
import { Checks } from './Checks';
import { day, Loading, Problem, ShareLink, Small, useAction, useLive, useLoad } from './kit';
import { CarPicker, clock, EXTRAS, Garage, GOALS, Progress, Workshop } from './LeagueGarage';
import { JoinLeague } from './JoinLeague';
import { sectors, Sectors } from './Sectors';
import { StageShot } from './StageShot';
import { locale, ordinal, tr, trOptions } from '../../i18n';

const time = (ms: number) => formatTime(ms / 1000);
const ATTEMPT = { en_curso: 'Sin terminar', valido: 'Válido', revision: 'En revisión', no_valido: 'No válido', no_terminado: 'No terminado', abandono: 'Abandono', anulado: 'Devuelto' } as Record<string, string>;
const TABS = [['hoy', 'Hoy'], ['general', 'General'], ['garaje', 'Garaje'], ['taller', 'Taller de Maxi'], ['premios', 'Premios'], ['calendario', 'Calendario']] as const;
type Tab = (typeof TABS)[number][0];

/** Hora del servidor, segundo a segundo: la del dispositivo puede estar mal puesta. */
function useServerNow(server: string | undefined) {
  const [now, setNow] = useState(() => (server ? Date.parse(server) : 0));
  useEffect(() => {
    if (!server) return;
    const start = performance.now();
    const tick = () => setNow(Date.parse(server) + performance.now() - start);
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [server]);
  return now;
}

const dateOf = (d: api.LeagueDay) => new Date(`${d.on_date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
const facts = (d: api.LeagueDay) => {
  const s = getStage(d.sprint_id);
  return `${s.lengthM} m · ${tr(d.condition)} · ${tr(HOURS.find(([h]) => h === d.hour)![1]).toLowerCase()}`;
};

/** El enlace para el grupo de WhatsApp. Lo ve quien administra; se abre solo mientras no haya nadie más. */
function Invite({ league, onClose }: { league: api.League; onClose: () => void }) {
  const [turn, setTurn] = useState(0);
  const { data, error, reload } = useLoad(() => api.inviteLink(league.group_id, turn > 0), `${league.id}:${turn}`);
  return (
    <Panel className="mb-4 border-l-4 !border-l-rojo">
      <h2 className="race-title text-3xl">{tr`Invita a tu gente`}</h2>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data && <ShareLink page="invitacion" code={data} once={false} message={tr`Te invito a «${league.name}», mi liga de Rally Canarias. Solo tienes que poner tu nombre de piloto:`} text={tr`Mándalo al grupo. Quien lo abra pone su nombre y ya está dentro. Vale para 50 personas y 30 días.`} onClose={onClose} />}
      {data && <button type="button" className="text-sm text-white/60 underline" onClick={() => setTurn((t) => t + 1)}>{tr`Crear otro enlace`}</button>}
    </Panel>
  );
}

/** Los tres intentos de hoy con sus sectores; el mejor de cada columna, en verde. */
function Attempts({ list, waiting, best }: { list: api.LeagueAttempt[]; waiting: boolean; best: number | null }) {
  const valid = list.filter((a) => a.status === 'valido' && a.splits_ms);
  const fastest = [0, 1, 2].map((i) => Math.min(...valid.map((a) => sectors(a.splits_ms!)[i])));
  const slots = list.filter((a) => a.status !== 'anulado');
  return (
    <table className="mb-3 w-full" data-testid="intentos">
      <thead><tr className="race-label text-xs text-white/45"><th className="text-left font-normal">{tr`Intento`}</th>{[1, 2, 3].map((n) => <th key={n} className="text-right font-normal">S{n}</th>)}<th className="text-right font-normal">{tr`Total`}</th></tr></thead>
      <tbody>
        {[0, 1, 2].map((i) => {
          const a = slots[i];
          const s = a?.splits_ms ? sectors(a.splits_ms) : [];
          const counts = a && a.total_ms !== null && a.status === 'valido';
          return (
            <tr key={i} className="border-b border-line">
              <td className="race-label py-2">{i + 1}{a && a.status !== 'valido' && <span className="ml-2 text-xs text-ambar">{a.status === 'en_curso' && waiting ? tr`Pendiente de envío` : tr(ATTEMPT[a.status])}{a.cause && ` · ${tr(RETIRE_TEXTS[a.cause] ?? '').toLowerCase()}`}</span>}{counts && a.penalty_ms! > 0 && <span className="ml-2 text-xs text-rojo">+{a.penalty_ms! / 1000} s</span>}</td>
              {[0, 1, 2].map((k) => <td key={k} className={`tabnum text-right text-sm ${counts && s[k] === fastest[k] ? 'text-emerald-400' : 'text-white/65'}`}>{s[k] ? (s[k] / 1000).toFixed(2) : '–'}</td>)}
              <td className={`race-title tabnum text-right text-xl ${counts && a.total_ms === best ? 'text-ambar' : ''}`}>{a?.total_ms ? time(a.total_ms) : '–'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Ranking({ rows, final, me }: { rows: api.DayRow[]; final: boolean; me: string }) {
  if (!rows.length) return <p className="py-3 text-white/50">{tr`Aún no hay tiempos.`}</p>;
  return (
    <table className="w-full" data-testid="clasificacion-dia"><tbody>
      {rows.map((r) => (
        <tr key={r.user_id} className={`border-b border-line ${r.user_id === me ? 'bg-ambar/8' : ''}`}>
          <td className="race-title w-10 py-2 pl-1 text-xl text-rojo">{r.pos}{r.tied > 1 && <span className="text-sm">=</span>}</td>
          <td><div className="race-label">{r.name}</div><div className="text-xs text-white/50">{getCar(r.car_id).name}{r.en_revision && <span className="text-ambar">{' '}{tr`· otro tiempo en revisión`}</span>}{final && tr` · ${r.points} puntos · ${r.credits} créditos`}</div></td>
          <td className="text-right"><div className="race-title tabnum text-xl">{time(r.best_ms)}</div><div className="tabnum text-xs text-white/50">{r.best_ms > rows[0].best_ms ? formatDelta((r.best_ms - rows[0].best_ms) / 1000) : tr`líder`}</div></td>
        </tr>
      ))}
    </tbody></table>
  );
}

function Vote({ state, today, now, reload }: { state: api.LeagueState; today: api.LeagueDay; now: number; reload: () => void }) {
  const { userId } = useOnline();
  const { busy, error, run } = useAction();
  const players = state.today!.players;
  const mine = players.find((p) => p.user_id === userId);
  const pending = players.filter((p) => !p.done);
  const yes = players.filter((p) => p.vote).length;
  const most = state.league.config.vote === 'mayoria';
  const needed = most ? Math.floor(players.length / 2) + 1 : players.length;
  const early = most && now < Date.parse(today.closes_at) - 12 * 3600_000;
  const ready = most ? !!mine?.done : !pending.length;
  const send = (v: boolean) => void run(async () => { await api.leagueVote(today.id, v); reload(); });
  return (
    <Panel>
      <h2 className="race-title mb-1 text-2xl">{tr`Adelantar la jornada`}{' '}<span className="text-white/40">{tr`${yes} de ${needed}`}</span></h2>
      <p className="mb-3 text-sm text-white/60">{most ? tr`Basta con el sí de más de la mitad, desde el mediodía de Madrid y con nadie en el tramo. Quien no haya corrido pierde sus intentos de hoy.` : pending.length ? tr`Se podrá votar cuando acaben todos. ${pending.length === 1 ? tr`Falta 1 piloto` : tr`Faltan ${pending.length} pilotos`}.` : tr`Hace falta el sí de todo el mundo. Con un solo no, o si falta un voto, se espera a medianoche.`}</p>
      <ul className="mb-3 grid gap-1">
        {players.map((p) => (
          <li key={p.user_id} className="race-label flex items-center gap-2 text-sm">
            <span className={`h-2.5 w-2.5 rounded-full ${p.vote ? 'bg-emerald-400' : p.vote === false ? 'bg-rojo' : 'bg-white/20'}`} />
            <span className="flex-1">{p.name}</span>
            <span className="text-white/55">{p.vote ? tr`Sí` : p.vote === false ? tr`No` : p.done ? tr`Sin votar` : tr`${p.used} de 3 intentos`}</span>
          </li>
        ))}
      </ul>
      <Problem text={error} />
      {most && early && yes >= needed && <p className="mb-3 text-sm text-ambar">{tr`Ya hay mayoría: se adelantará sola a mediodía.`}</p>}
      {mine && ready && (
        <div className="flex gap-2" role="group" aria-label={tr`Tu voto`}>
          <Button className="!py-2" tone={mine.vote ? 'solid' : 'ghost'} aria-pressed={mine.vote === true} disabled={busy} onClick={() => send(true)}>{tr`Sí, siguiente`}</Button>
          <Button className="!py-2" tone={mine.vote === false ? 'solid' : 'ghost'} aria-pressed={mine.vote === false} disabled={busy} onClick={() => send(false)}>{tr`No, esperar`}</Button>
        </div>
      )}
    </Panel>
  );
}

/** Aviso en el móvil cuando todo el mundo ha gastado sus intentos. */
function Notices() {
  const { userId } = useOnline();
  const [state, setState] = useState<PushState | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    let live = true;
    pushState(userId).then((s) => live && setState(s), () => live && setState('inactivo'));
    return () => { live = false; };
  }, [userId]);
  if (!state || state === 'no') return null;
  const set = (change: () => Promise<PushState>) => void run(async () => setState(await change()));
  return (
    <Panel>
      <h2 className="race-title mb-1 text-2xl">{tr`Avisos en este dispositivo`}</h2>
      <p className="mb-3 text-sm text-white/60">
        {state === 'activo' ? tr`Te llegará un aviso cuando todos completen sus tres intentos, aunque el juego esté cerrado.`
          : state === 'bloqueado' ? tr`Los avisos están bloqueados para este juego. Se permiten en los ajustes del navegador, en los permisos del sitio.`
            : state === 'instalar' ? tr`En iPhone y iPad, añade antes el juego a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y ábrelo desde ahí.`
              : tr`Entérate en cuanto todos hayan completado sus tres intentos y ya se pueda ver la repetición conjunta.`}
      </p>
      <Problem text={error} />
      {state === 'inactivo' && <Button className="!py-2" disabled={busy} onClick={() => set(() => pushOn(userId))}>{tr`Avisarme`}</Button>}
      {state === 'activo' && <Button className="!py-2" tone="ghost" disabled={busy} onClick={() => set(pushOff)}>{tr`Quitar avisos`}</Button>}
    </Panel>
  );
}

/** Repetición con todos los participantes. Solo aparece cuando ya no se puede sacar ventaja de ella. */
function Together({ day, waiting }: { day: string; waiting: number }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
      <Button className="!py-2" onClick={() => { enterFullscreen(); go(`jornada/${day}`); }}>{tr`Ver a todos a la vez`}</Button>
      {waiting > 0 && <p className="text-xs text-white/55">{tr`${waiting === 1 ? tr`Falta 1 piloto por acabar` : tr`Faltan ${waiting} pilotos por acabar`}: saldrá con lo que lleve corrido. No cuentes por dónde pasan los demás.`}</p>}
    </div>
  );
}

function Today({ state, today, now, reload, openWorkshop }: { state: api.LeagueState; today: api.LeagueDay; now: number; reload: () => void; openWorkshop: () => void }) {
  const { userId } = useOnline();
  const { league } = state;
  const entry = state.today?.players.find((p) => p.user_id === userId);
  const { data, error, reload: again } = useLoad(() => api.leagueDay(today.id), `${today.id}:${state.now}`);
  const [kept, setKept] = useState<api.DayResult | null>(null);
  const [odd, setOdd] = useState<string[]>([]);
  if (data && data !== kept) setKept(data);
  const result = data ?? kept;
  const act = useAction();
  const mine = (result?.attempts ?? []).filter((a) => a.user_id === userId);
  const open = mine.find((a) => a.status === 'en_curso');
  const saved = getOfficial();
  const waiting = saved && saved.csId === today.id && saved.userId === userId && !saved.started && open?.id === saved.attemptId ? saved : null;
  // Ya corrido en este dispositivo, pero sin llegar al servidor.
  const unsent = !!open && storage.attempts().some((a) => a.pendingSync && a.online?.attemptId === open.id);
  const left = 3 - (entry?.used ?? 0);
  const free = state.cars.filter((c) => !c.repair_until);
  const [pick, setPick] = useState('');
  const carId = entry?.car_id ?? (free.some((c) => c.car_id === pick) ? pick : free[0]?.car_id ?? '');
  const car = state.cars.find((c) => c.car_id === carId);
  const limit = RETIRE[league.config.retire]?.limit;
  const unfit = !!car && !entry?.used && limit !== undefined && VITAL.some((p) => car.wear[p] >= limit);
  const best = result?.ranking.find((r) => r.user_id === userId)?.best_ms ?? null;
  const stage = getStage(today.sprint_id);
  const race = () => go(`carrera/${today.sprint_id}?oficial`);

  const start = () => {
    enterFullscreen(); // aún dentro del gesto
    if (waiting) return race();
    const { tyre } = useSettings.getState();
    void act.run(async () => {
      storage.setRival(null);
      const g = await api.leagueStart(today.id, carId, tyre);
      const ok = setOfficial({
        attemptId: g.id, userId, groupId: league.group_id, league: league.id, championship: league.name, csId: today.id, stageId: g.sprint_id, carId: g.car_id,
        condition: g.condition, tyre, hour: g.hour, damage: g.damage, retire: g.retire, wear: g.wear, upgrades: g.levels, extras: state.extras, started: false,
      });
      if (!ok) throw { message: 'estado_no_valido' };
      useSettings.getState().set({ lastCar: g.car_id });
    }).then((ok) => (ok ? race() : reload()));
  };
  const drop = () => {
    if (window.confirm(tr`Ese intento contará como no terminado. ¿Seguro?`)) void act.run(async () => { await api.leagueDrop(today.id); reload(); });
  };
  const runs = (result?.ranking ?? []).flatMap((r) => {
    const a = result!.attempts.find((x) => x.user_id === r.user_id && x.total_ms === r.best_ms && x.splits_ms);
    return a ? [{ user_id: r.user_id, name: r.name, splits: a.splits_ms! }] : [];
  });
  const remaining = Date.parse(today.closes_at) - now;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="grid gap-4">
        <Panel className="!p-0 overflow-hidden">
          <div className="relative flex min-h-60 flex-col overflow-hidden justify-end bg-cover bg-center p-4" style={{ backgroundImage: `linear-gradient(0deg, rgb(11 13 16 / .92), rgb(11 13 16 / .25)), url(${import.meta.env.BASE_URL}portada.webp)` }}>
            <StageShot key={stage.id} stage={stage} />
            <div className="relative race-label pr-32 text-sm text-ambar">{tr`Jornada ${today.n} de ${state.days.length} · ${dateOf(today)}`}</div>
            <h2 className="relative race-title text-4xl sm:text-5xl">{stage.name.split(' · ')[0]}</h2>
            <p className="relative race-label text-sm text-white/85">{tr`${ISLAS[stage.isla]?.name} · desde el ${stage.name.split(' · ')[1]} · ${facts(today)}`}</p>
            <div className="absolute top-3 right-3 bg-black/65 px-3 py-1.5 text-right"><div className="race-label text-[11px] text-white/60">{tr`Cierra en`}</div><div className="race-title tabnum text-2xl" data-testid="cierre">{clock(remaining)}</div></div>
          </div>
          <div className="p-4">
            {state.joined && !entry && <p className="mb-3 text-sm text-ambar">{tr`No participas en esta jornada. Entrarás en la siguiente.`}</p>}
            {entry && <Attempts list={mine} waiting={unsent} best={best} />}
            {entry && open && !waiting && (
              <p className="mb-3 text-sm text-ambar">{unsent ? tr`Tu último tiempo está guardado y se enviará en cuanto haya conexión.` : tr`Tienes un intento a medias. Si lo corriste en otro dispositivo, su tiempo llegará cuando tenga conexión; si no, dalo por perdido para seguir.`} {!unsent && <Small danger disabled={act.busy} onClick={drop}>{tr`Darlo por perdido`}</Small>}</p>
            )}
            {entry && (waiting || (!open && left > 0)) && (
              <>
                {!entry.car_id && state.cars.length > 1 && (
                  <fieldset className="mb-3"><legend className="race-label mb-1 text-sm text-white/60">{tr`Coche para los tres intentos`}</legend>
                    <div className="flex flex-wrap gap-1.5">{state.cars.map((c) => <button key={c.car_id} type="button" disabled={!!c.repair_until} aria-pressed={c.car_id === carId} onClick={() => setPick(c.car_id)} className={`race-label w-40 border-b-4 px-2 pt-1 pb-2 text-left leading-tight disabled:opacity-45 ${c.car_id === carId ? 'border-ambar bg-white/14' : 'border-transparent bg-white/6 hover:bg-white/10'}`}><CarPhoto id={c.car_id} className="w-full" />{getCar(c.car_id).name}{c.repair_until && tr` · taller`}</button>)}</div>
                  </fieldset>
                )}
                {!waiting && <DrivingOptions condition={today.condition} official />}
                {car && !entry.used && !unfit && league.config.damage !== 'no' && Object.values(car.wear).some((v) => v > 10) && <p className="mb-2 text-sm text-ambar">{tr`Este coche sale tocado.`}{' '}<button type="button" className="underline" onClick={openWorkshop}>{tr`Ir al taller`}</button></p>}
                {unfit && <p className="mb-2 text-sm text-rojo">{tr`Con ese daño este coche no puede tomar la salida.`}{' '}<button type="button" className="underline" onClick={openWorkshop}>{tr`Ir al taller`}</button></p>}
                <Problem text={act.error} />
                {!carId ? <p className="text-sm text-ambar">{tr`Todos tus coches están en el taller.`}</p> : <Button onClick={start} disabled={act.busy || unfit}>{waiting ? tr`Continuar intento` : tr`Correr intento ${4 - left} de 3`}</Button>}
                <p className="mt-2 text-xs text-white/55">{tr`Los tres salen con el coche en el mismo estado. Solo cuentan el mejor tiempo y sus daños. Abandonar, recargar o cerrar el juego gasta el intento.`}</p>
              </>
            )}
            {entry && left <= 0 && !open && <p className="text-sm text-emerald-400">{tr`Has completado tus tres intentos. ${best !== null && tr`Tu mejor tiempo es ${time(best)}.`}`}</p>}
            {entry?.done && <Together day={today.id} waiting={state.today!.players.filter((p) => !p.done).length} />}
            {entry?.done && !!result?.ranking.length && <Checks day={today.id} onOdd={setOdd} />}
          </div>
        </Panel>
        <Sectors runs={runs} me={userId} />
      </div>
      <div className="grid gap-4">
        <Panel>
          <h2 className="race-title mb-2 flex items-center justify-between text-2xl">{tr`Provisional`}<span className="race-label flex items-center gap-1.5 text-xs text-emerald-400"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />{tr`En directo`}</span></h2>
          <Problem text={error} retry={again} />
          {!result && !error ? <Loading /> : <Ranking rows={result?.ranking ?? []} final={false} me={userId} />}
        </Panel>
        <Progress state={state} />
        {state.today && <Vote state={state} today={today} now={now} reload={reload} />}
        {state.joined && <Notices />}
        {state.admin && result && <Review list={result.attempts} odd={odd} reload={reload} />}
      </div>
    </div>
  );
}

/** `odd`: tiempos que al repetirlos en este dispositivo no han salido. */
function Review({ list, odd: failed, reload, closed = false }: { list: api.LeagueAttempt[]; odd: string[]; reload: () => void; closed?: boolean }) {
  const { busy, error, run } = useAction();
  const odd = list.filter((a) => failed.includes(a.id) || (closed ? a.total_ms !== null && (a.status === 'no_valido' || a.flags.length > 0) : ['revision', 'no_valido', 'no_terminado', 'abandono'].includes(a.status)));
  if (!odd.length) return null;
  const decide = (id: string, s: 'valido' | 'no_valido' | 'anulado') => void run(async () => { await api.reviewLeague(id, s); reload(); });
  return (
    <Panel>
      <h2 className="race-title mb-1 text-2xl">{tr`Incidencias`}</h2>
      <p className="mb-3 text-sm text-white/55">{closed ? tr`Se puede corregir hasta siete días después del cierre. Los puestos y los créditos se ajustan solos.` : tr`Un tiempo en revisión no puntúa hasta que lo des por válido. Un aviso no demuestra trampas.`}</p>
      <Problem text={error} />
      {odd.map((a) => (
        <div key={a.id} className="border-b border-line py-2">
          <div className="race-label">{tr`${a.name} · intento ${a.n}`}</div>
          <div className="mb-1.5 text-sm text-white/60">{tr(ATTEMPT[a.status])}{a.cause && ` · ${tr(RETIRE_TEXTS[a.cause] ?? '').toLowerCase()}`}{a.total_ms && ` · ${time(a.total_ms)}`}{a.flags.length > 0 && ` · ${a.flags.map((f) => tr(FLAG_LABELS[f] ?? f)).join(', ')}`}{failed.includes(a.id) && ` · ${tr`no cuadra al repetirlo`}`}</div>
          <div className="flex flex-wrap gap-1.5">
            {a.total_ms && a.status !== 'valido' && <Small disabled={busy} onClick={() => decide(a.id, 'valido')}>{tr`Dar por válido`}</Small>}
            {(a.status === 'revision' || ((closed || failed.includes(a.id)) && a.status === 'valido')) && <Small danger disabled={busy} onClick={() => decide(a.id, 'no_valido')}>{tr`No válido`}</Small>}
            {!closed && <Small disabled={busy} onClick={() => decide(a.id, 'anulado')}>{tr`Devolver intento`}</Small>}
          </div>
        </div>
      ))}
    </Panel>
  );
}

function General({ state, reload }: { state: api.LeagueState; reload: () => void }) {
  const { userId } = useOnline();
  const { busy, error, run } = useAction();
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <Panel>
        <h2 className="race-title mb-2 text-2xl">{tr`Clasificación general`}</h2>
        <Problem text={error} />
        <table className="w-full"><tbody>
          {state.standings.map((s) => (
            <tr key={s.user_id} className={`border-b border-line ${s.user_id === userId ? 'bg-ambar/8' : ''}`}>
              <td className="race-title w-12 py-2 pl-1 text-xl text-rojo">{s.pos}</td>
              <td><div className="race-label">{s.name}{!s.active && <span className="text-sm text-white/45">{' '}{tr`· inactivo`}</span>}</div><div className="text-xs text-white/50">{s.days} {s.days === 1 ? tr`jornada` : tr`jornadas`} · {s.wins} {s.wins === 1 ? tr`victoria` : tr`victorias`} · {s.podiums} {s.podiums === 1 ? tr`podio` : tr`podios`}</div>
                {state.admin && state.league.status === 'activa' && <div className="mt-1"><Small disabled={busy} onClick={() => void run(async () => { await api.setActive(state.league.id, s.user_id, !s.active); reload(); })}>{s.active ? tr`Marcar inactivo` : tr`Volver a activar`}</Small></div>}</td>
              <td className="race-title tabnum text-right text-2xl">{s.points}</td>
            </tr>
          ))}
        </tbody></table>
        {!state.standings.length && <p className="text-white/50">{tr`Aún no se ha apuntado nadie.`}</p>}
        {state.admin && <p className="mt-3 text-xs text-white/50">{tr`Quien esté inactivo deja de contar en la votación desde la próxima jornada, nunca en la de hoy.`}</p>}
      </Panel>
      <Chat groupId={state.league.group_id} admin={state.admin} title={tr`Charla`} />
    </div>
  );
}

function Prizes({ state }: { state: api.LeagueState }) {
  const { config } = state.league;
  const what = (m: api.Movement) => {
    const { detail: d } = m;
    if (d.fix) return tr`Jornada ${d.day}: ajuste tras revisar un tiempo`;
    if (m.kind === 'puesto') return tr`Jornada ${d.day}: ${ordinal(d.pos!)} puesto${d.tied! > 1 ? tr` (empate entre ${d.tied})` : ''}`;
    if (m.kind === 'objetivo') return tr`Jornada ${d.day}: ${tr(GOALS[d.goal!]?.name ?? '').toLowerCase()}`;
    if (m.kind === 'participacion') return tr`Jornada ${d.day}: tres intentos completados`;
    if (m.kind === 'mejora') return tr`${tr(getUpgrade(d.item as Upgrade).name)}, nivel ${d.level} · ${getCar(d.car!).name}`;
    return tr(EXTRAS.find((x) => x.id === d.item)?.name ?? '');
  };
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <Panel>
        <div className="race-label text-sm text-white/60">{tr`Tu saldo`}</div>
        <div className="race-title tabnum text-7xl text-ambar" data-testid="saldo">{state.credits}</div>
        <h2 className="race-title mt-4 mb-2 text-2xl">{tr`Movimientos`}</h2>
        {!state.ledger.length && <p className="text-white/50">{tr`Los premios se reparten al cerrar cada jornada.`}</p>}
        <ul>{state.ledger.map((m) => (
          <li key={m.id} className="flex items-center gap-3 border-b border-line py-2"><span className="flex-1"><span className="block">{what(m)}</span><span className="text-xs text-white/45">{day(m.created_at)}</span></span><span className={`race-title tabnum text-2xl ${m.amount > 0 ? 'text-emerald-400' : 'text-rojo'}`}>{m.amount > 0 ? '+' : ''}{m.amount}</span></li>
        ))}</ul>
      </Panel>
      <Panel>
        <h2 className="race-title mb-2 text-2xl">{tr`Premios de cada día`}</h2>
        <ol className="mb-3">{config.prizes.map((p, i) => <li key={i} className="flex items-baseline justify-between border-b border-line py-1.5"><span className={`race-title text-2xl ${i ? 'text-white/70' : 'text-ambar'}`}>{ordinal(i + 1)}</span><span className="race-title tabnum text-xl">{p}</span></li>)}</ol>
        {!!config.rest && <p className="mb-2 flex items-baseline justify-between border-b border-line pb-1.5"><span className="race-label text-white/70">{tr`Del ${ordinal(config.prizes.length + 1)} en adelante`}</span><span className="race-title tabnum text-xl">{config.rest}</span></p>}
        {!!config.goals && <p className="mb-2 text-sm text-white/65">{tr`${config.goals} más por cada objetivo personal: vuelta limpia, coche entero y quedar más cerca del líder que la última vez.`}</p>}
        <p className="text-sm text-white/65">{tr`${config.bonus > 0 && tr`${config.bonus} más por acabar los tres intentos. `}Los créditos solo sirven para mejoras y estética: reparar es gratis.`}</p>
      </Panel>
    </div>
  );
}

function Calendar({ state, reload: refresh, start }: { state: api.LeagueState; reload: () => void; start?: string }) {
  const { userId } = useOnline();
  const last = state.days.filter((d) => d.status === 'cerrada').at(-1);
  const [picked, setPicked] = useState(start ?? last?.id ?? '');
  const chosen = state.days.find((d) => d.id === picked && d.status === 'cerrada');
  const { data, error, reload } = useLoad(() => (chosen ? api.leagueDay(chosen.id) : Promise.resolve(null)), chosen?.id ?? '');
  const { config: c } = state.league;
  const [odd, setOdd] = useState<string[]>([]);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <Panel>
        <h2 className="race-title mb-2 text-2xl">{tr`Calendario`}</h2>
        <ol className="grid gap-1.5">
          {state.days.map((d) => (
            <li key={d.id} className="min-w-0"><button type="button" disabled={d.status !== 'cerrada'} aria-pressed={d.id === picked} onClick={() => setPicked(d.id)} className={`flex w-full items-center gap-3 border-l-4 px-3 py-2 text-left ${d.status === 'abierta' ? 'border-emerald-400 bg-emerald-400/10' : d.id === picked && chosen ? 'border-ambar bg-white/12' : 'border-transparent bg-white/5'} ${d.status === 'pendiente' ? 'opacity-55' : ''}`}>
              <span className="race-title w-8 text-2xl text-rojo">{d.n}</span>
              <span className="min-w-0 flex-1"><span className="race-label block truncate">{getStage(d.sprint_id).name}</span><span className="text-xs text-white/50">{dateOf(d)} · {facts(d)}</span></span>
              <span className="race-label text-right text-xs text-white/60">{d.status === 'abierta' ? tr`Hoy` : d.status === 'pendiente' ? '' : d.closed_by === 'votacion' ? tr`Adelantada` : tr`Cerrada`}</span>
            </button></li>
          ))}
        </ol>
      </Panel>
      <div className="grid gap-4">
        {chosen && <Panel><h2 className="race-title mb-2 text-2xl">{tr`Final · jornada ${chosen.n}`}</h2><Problem text={error} retry={reload} />{!data && !error ? <Loading /> : <Ranking rows={data?.ranking ?? []} final me={userId} />}{!!data?.attempts.length && <Together day={chosen.id} waiting={0} />}{!!data?.ranking.length && Date.parse(state.now) < Date.parse(chosen.closed_at!) + 28 * 86400_000 && <Checks key={chosen.id} day={chosen.id} auto={state.admin} onOdd={setOdd} />}</Panel>}
        {state.admin && state.league.status !== 'cancelada' && chosen && data && Date.parse(state.now) < Date.parse(chosen.closed_at!) + 7 * 86400_000 && <Review key={chosen.id} list={data.attempts} odd={odd} closed reload={() => { reload(); refresh(); }} />}
        <Panel>
          <h2 className="race-title mb-2 text-2xl">{tr`Reglas`}</h2>
          <ul className="grid list-disc gap-1.5 pl-5 text-sm text-white/75">
            <li>{tr`Cada jornada cierra a medianoche de Madrid, esté quien esté. Si alguien va por el tramo, se le esperan cinco minutos.`}</li>
            <li>{tr`Tres intentos con el mismo coche. Cuenta el mejor tiempo válido.`}</li>
            <li>{tr`A igualdad, desempatan el segundo y el tercer intento. Si sigue el empate se comparte puesto y sus premios se reparten a partes iguales.`}</li>
            <li>{tr`Puntos: ${c.points.join(', ')}. En la general desempatan victorias, jornadas corridas y suma de tiempos.`}</li>
            <li>{tr`Daños: ${tr(DAMAGE_OPTIONS.find(([d]) => d === c.damage)![1]).toLowerCase()}. Solo quedan los del mejor intento.`}</li>
            {RETIRE[c.retire] && <li>{tr`Abandono: ${tr(RETIRE_OPTIONS.find(([r]) => r === c.retire)![1]).toLowerCase()}. El intento se pierde. Si ese día no terminas ninguna vuelta válida, el coche se queda con los daños del último abandono. Con esos daños no toma la salida hasta repararse.`}</li>}
            <li>{tr`Taller: leve ${c.repair.leve} min, moderado ${c.repair.moderado}, importante ${c.repair.importante}, grave ${c.repair.grave} y crítico ${c.repair.critico}.`}</li>
            <li>{tr`Mejoras: ${c.start_levels} niveles por coche al empezar y uno más cada ${c.level_days} jornadas, hasta ${c.max_levels}.`}</li>
            <li>{c.vote === 'mayoria' ? tr`Para adelantar jornada basta con el sí de más de la mitad, desde el mediodía de Madrid. Quien no haya corrido pierde sus intentos de ese día. La siguiente se abre antes, pero conserva su fecha de cierre.` : tr`Para adelantar jornada hace falta que todos acaben y voten que sí. La siguiente se abre antes, pero conserva su fecha de cierre.`}</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

export default function LeaguePage({ id }: { id: string }) {
  const { status, userId } = useOnline();
  const outcomes = useSync((s) => Object.keys(s.outcomes).length);
  const { data: state, error, reload } = useLoad(() => api.leagueState(id), `${id}:${userId}`);
  const [seen, setSeen] = useState(outcomes);
  if (seen !== outcomes) {
    setSeen(outcomes);
    reload();
  }
  useLive(reload, 20, state?.league.status === 'activa', () => api.leagueMark(id));
  const now = useServerNow(state?.now);
  const [tab, setTab] = useState<Tab>('hoy');
  const [picked, setPicked] = useState('');
  const [goto, setGoto] = useState('');
  const pending = useLoad(() => (state?.admin ? api.leaguePending(id) : Promise.resolve([])), `${id}:${state?.now ?? ''}:${!!state?.admin}`);
  const [kept, setKept] = useState(pending.data);
  if (pending.data && pending.data !== kept) setKept(pending.data);
  const act = useAction();
  const [inviting, setInviting] = useState<boolean | null>(null);
  const today = state?.days.find((d) => d.status === 'abierta');
  // En cuanto vence un plazo se pide el estado nuevo, sin esperar al siguiente repaso.
  const due = state ? Math.min(...[today?.closes_at, ...state.cars.map((c) => c.repair_until), state.days.find((d) => d.status === 'pendiente' && !today)?.starts_at].filter((x): x is string => !!x).map((x) => Date.parse(x)).filter((x) => x > Date.parse(state.now))) : Infinity;
  const late = now >= due + 1000;
  useEffect(() => { if (late) reload(); }, [late, reload]);
  if (status === 'fuera') return <Door />;
  if (!state) return <Screen title={tr`Liga`} kicker={tr`Con tu gente`} back="sala"><Problem text={error} retry={reload} />{!error && <Loading />}</Screen>;

  const { league } = state;
  const entry = state.today?.players.find((p) => p.user_id === userId);
  // Si no se ha elegido, el que corre hoy; si aún no hay, el que más atención pide.
  const worst = [...state.cars].sort((a, b) => Math.max(...Object.values(b.wear)) - Math.max(...Object.values(a.wear)))[0]?.car_id ?? '';
  const carId = state.cars.some((c) => c.car_id === picked) ? picked : entry?.car_id ?? worst;
  const car = state.cars.find((c) => c.car_id === carId);
  const locked = league.status !== 'activa' ? tr`La liga ha terminado.` : entry?.car_id === carId && !entry.settled ? tr`Está corriendo la jornada de hoy: podrás tocarlo al completar tus tres intentos.` : car?.repair_until ? tr`Está en el taller.` : '';
  const next = state.days.find((d) => d.status === 'pendiente');
  const tabs = TABS.filter(([t]) => state.joined || !['garaje', 'taller', 'premios'].includes(t));
  const canInvite = state.admin && league.status === 'activa';
  const invite = canInvite && (inviting ?? !state.standings.some((s) => s.user_id !== userId));
  return (
    <Screen title={league.name} kicker={league.status === 'activa' ? tr`Liga en juego` : league.status === 'finalizada' ? tr`Liga finalizada` : tr`Liga cancelada`} back="sala" wide={tab === 'garaje' || tab === 'taller'}>
      <Problem text={error || act.error} retry={error ? reload : undefined} />
      {invite && <Invite league={league} onClose={() => setInviting(false)} />}
      {!state.joined && league.status === 'activa' && <JoinLeague state={state} reload={reload} />}
      {!!kept?.length && (
        <Panel className="mb-4 border-l-4 !border-l-ambar">
          <p className="mb-2">{tr`Hay tiempos en revisión que no puntúan hasta que decidas:`}</p>
          <div className="flex flex-wrap gap-1.5">{kept.map((d) => <Small key={d.day_id} onClick={() => { if (d.day_id === today?.id) setTab('hoy'); else { setGoto(d.day_id); setTab('calendario'); } }}>{tr`Jornada ${d.n} (${d.count})`}</Small>)}</div>
        </Panel>
      )}
      <nav aria-label={tr`Secciones`} className="mb-4 flex flex-wrap items-center gap-1.5">
        {trOptions(tabs).map(([t, text]) => <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)} className={`cut race-label px-4 py-2 ${t === tab ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{text}</button>)}
        <span className="ml-auto flex items-center gap-3">
          {state.joined && <span className="race-label text-ambar">{tr`${state.credits} créditos`}</span>}
          {canInvite && !invite && <button type="button" className="cut race-label bg-rojo px-4 py-2 hover:brightness-110" onClick={() => setInviting(true)}>{tr`Invitar`}</button>}
        </span>
      </nav>
      {tab === 'hoy' && (today ? <Today key={today.id} state={state} today={today} now={now} reload={reload} openWorkshop={() => setTab('taller')} /> : (
        <Panel>{league.status === 'activa' && next ? <><div className="race-label text-sm text-ambar">{tr`Empieza en`}</div><div className="race-title tabnum text-6xl">{clock(Date.parse(next.starts_at) - now)}</div><p className="mt-2 text-white/70">{tr`Primera jornada: ${getStage(next.sprint_id).name}, ${dateOf(next)}.`}</p></> : <><h2 className="race-title text-3xl">{league.status === 'cancelada' ? tr`Esta liga se canceló` : tr`Ha ganado ${state.standings.filter((s) => s.pos === 1).map((s) => s.name).join(tr` y `) || tr`nadie`}`}</h2><p className="mt-2 text-white/65">{tr`Los resultados siguen en General y en Calendario.`}</p></>}</Panel>
      ))}
      {tab === 'general' && <General state={state} reload={reload} />}
      {(tab === 'garaje' || tab === 'taller') && car && <CarPicker state={state} value={carId} onChange={setPicked} now={now} />}
      {tab === 'garaje' && car && <Garage key={carId} state={state} carId={carId} reload={reload} locked={locked} />}
      {tab === 'taller' && car && <Workshop key={carId} state={state} carId={carId} reload={reload} now={now} locked={locked} openGarage={() => setTab('garaje')} />}
      {tab === 'premios' && <Prizes state={state} />}
      {tab === 'calendario' && <Calendar key={goto} state={state} reload={reload} start={goto || undefined} />}
      {(tab === 'calendario' || (tab === 'hoy' && league.status !== 'activa')) && (
        <div className="mt-6 flex flex-wrap gap-2">
          {state.admin && league.status === 'activa' && <Button tone="ghost" className="!py-2" disabled={act.busy} onClick={() => { if (window.confirm(tr`La liga se dará por cancelada y no se podrá deshacer. ¿Seguro?`)) void act.run(async () => { await api.cancelLeague(id); reload(); }); }}>{tr`Cancelar la liga`}</Button>}
          {league.created_by === userId && <Button tone="ghost" className="!py-2 !text-rojo" disabled={act.busy} onClick={() => { if (window.confirm(tr`Vas a eliminar «${league.name}» para todos: se borran los tiempos, las repeticiones, los coches y los créditos de cada piloto. No se puede deshacer. ¿Eliminarla?`)) void act.run(async () => { await api.deleteLeague(id); go('sala'); }); }}>{tr`Eliminar la liga`}</Button>}
        </div>
      )}
    </Screen>
  );
}
