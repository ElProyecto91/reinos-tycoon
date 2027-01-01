import { useMemo, useState } from 'react';
import { wearColor } from '../../components/CarWear';
import { Button, Panel } from '../../components/ui';
import { getCar } from '../../data/cars';
import { carFigures, FIGURES } from '../../data/cars/figures';
import { getUpgrade, MAX_LEVEL, UPGRADES, upgraded, type Levels, type Upgrade } from '../../data/cars/upgrades';
import { fromPercent, PART_EFFECTS, PART_NAMES, PARTS, STAGE_NAMES, wearStage, type Part, type Wear } from '../../game/vehicles/damage';
import { crewLook, useSettings } from '../../stores/settings';
import * as api from '../../systems/online/league';
import { CarStage } from './CarStage';
import { day, Problem, Small, useAction, useLoad } from './kit';
import { decimal, tr } from '../../i18n';

export const EXTRAS: { id: string; name: string; cost: number; text: string }[] = [
  { id: 'faldillas', name: 'Faldillas de rally', cost: 50, text: 'Detrás de cada rueda, del color de los detalles.' },
  { id: 'faros', name: 'Faros amarillos', cost: 75, text: 'Como en los rallies de antes.' },
  { id: 'dorsal', name: 'Dorsal dorado', cost: 100, text: 'La placa de las puertas, en oro.' },
];
/** No se compran: se ganan completando jornadas. */
export const EARNED: Record<string, { name: string; text: string }> = {
  focos: { name: 'Parrilla de focos', text: 'Cuatro focos redondos sobre el morro.' },
  pinzas: { name: 'Pinzas amarillas', text: 'Se ven entre los radios.' },
  banderin: { name: 'Banderín canario', text: 'En la punta de la antena.' },
  capo: { name: 'Capó antirreflejos', text: 'Negro mate, como en los años setenta.' },
  parasol: { name: 'Parasol tricolor', text: 'Blanco, azul y amarillo en lo alto del parabrisas.' },
};
export const GOALS: Record<api.GoalId, { name: string; text: string }> = {
  limpia: { name: 'Vuelta limpia', text: 'Una vuelta válida sin penalizaciones.' },
  entero: { name: 'Coche entero', text: 'Que tu mejor vuelta no dañe ninguna pieza más de un 10 %.' },
  progreso: { name: 'Más cerca', text: 'Queda más cerca del líder que en tu última jornada, o gana.' },
};

/** Lo que se gana solo por correr: los objetivos de hoy y la próxima pieza. Cuenta igual para el primero que para el último. */
export function Progress({ state }: { state: api.LeagueState }) {
  const { data } = useLoad(() => (state.joined ? api.leagueGoals(state.league.id) : Promise.resolve(null)), `${state.league.id}:${state.now}`);
  const [kept, setKept] = useState<api.Goals | null>(null);
  if (data && data !== kept) setKept(data);
  const g = data ?? kept;
  const next = g?.milestones.find((m) => !state.extras.includes(m.item));
  const has = g?.milestones.filter((m) => state.extras.includes(m.item)) ?? [];
  if (!g || (!g.goals.length && !next && !has.length)) return null;
  return (
    <Panel>
      <div data-testid="objetivos">
        {g.goals.length > 0 && (
          <>
            <h2 className="race-title mb-2 flex items-baseline justify-between text-2xl">{tr`Objetivos de hoy`}<span className="race-label text-sm text-ambar">{tr`+${state.league.config.goals ?? 0} cada uno`}</span></h2>
            <ul className="mb-3">
              {g.goals.map(({ id, done }) => (
                <li key={id} className="flex items-center gap-3 border-b border-line py-2">
                  <span aria-hidden className={`grid h-6 w-6 shrink-0 -skew-x-6 place-items-center ${done ? 'bg-emerald-400 text-black' : 'bg-white/10'}`}>{done ? '✓' : ''}</span>
                  <span className="min-w-0 flex-1"><span className="race-label block">{tr(GOALS[id].name)}</span><span className="text-xs text-white/50">{tr(GOALS[id].text)}</span></span>
                  {done && <span className="text-xs text-emerald-400">{id === 'limpia' ? tr`Conseguido` : tr`De momento, sí`}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        {next ? (
          <>
            <div className="race-label flex justify-between text-sm"><span>{tr`Próxima pieza: ${tr(EARNED[next.item]?.name ?? next.item)}`}</span><span className="tabnum text-white/60">{Math.min(g.full_days, next.at)}/{next.at}</span></div>
            <div className="my-1.5 h-2.5 -skew-x-12 bg-white/10"><div className="h-full bg-ambar" style={{ width: `${Math.min(1, g.full_days / next.at) * 100}%` }} /></div>
            <p className="text-xs text-white/50">{tr`Se gana con ${next.at} jornadas de tres vueltas válidas, quedes como quedes.`}</p>
          </>
        ) : <p className="text-sm text-white/60">{tr`Ya tienes todas las piezas que se ganan corriendo.`}</p>}
      </div>
    </Panel>
  );
}

export const sum = (l: Levels) => Object.values(l).reduce((a, b) => a + b, 0);
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

export function useCarView(state: api.LeagueState, carId: string) {
  const looks = useSettings((s) => s.looks);
  const extras = state.extras.join();
  const car = state.cars.find((c) => c.car_id === carId)!;
  const key = JSON.stringify([car.wear, car.levels]);
  return useMemo(() => {
    const [wear, levels] = JSON.parse(key) as [Wear, Levels];
    const base = getCar(carId);
    return { car: base, spec: upgraded(base, levels), wear: fromPercent(wear), look: { ...crewLook({ ...useSettings.getState(), looks }, carId), extras: extras ? extras.split(',') : [] } };
  }, [carId, looks, extras, key]);
}

export function CarPicker({ state, value, onChange, now }: { state: api.LeagueState; value: string; onChange: (id: string) => void; now: number }) {
  return (
    <div className="mb-4 grid gap-2 sm:grid-cols-2" role="group" aria-label={tr`Coches`}>
      {state.cars.map((c) => {
        const worst = Math.max(...PARTS.map((p) => c.wear[p]));
        const left = c.repair_until ? Date.parse(c.repair_until) - now : 0;
        return (
          <button key={c.car_id} type="button" aria-pressed={c.car_id === value} onClick={() => onChange(c.car_id)} className={`flex items-center gap-3 border-l-4 px-4 py-3 text-left transition ${c.car_id === value ? 'border-ambar bg-white/12' : 'border-transparent bg-white/6 hover:bg-white/10'}`}>
            <span className="min-w-0 flex-1"><span className="race-title block truncate text-2xl">{getCar(c.car_id).name}</span><span className="race-label text-sm text-white/55">{sum(c.levels)} {sum(c.levels) === 1 ? tr`mejora` : tr`mejoras`}</span></span>
            <span className="race-label text-right text-sm" style={{ color: left > 0 ? '#ffb400' : wearColor(worst / 100) }}>{left > 0 ? tr`En el taller · ${clock(left)}` : worst <= 10 ? tr`Listo` : tr`Daño ${tr(STAGE_NAMES[wearStage(worst / 100)])}`}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Figures({ carId, levels, wear, next = null }: { carId: string; levels: Levels; wear?: Wear; next?: Upgrade | null }) {
  const base = getCar(carId);
  const now = carFigures(upgraded(base, levels), fromPercent(wear));
  const then = next ? carFigures(upgraded(base, { ...levels, [next]: (levels[next] ?? 0) + 1 }), fromPercent(wear)) : now;
  const fmt = (v: number, d: number) => decimal(v, d);
  return (
    <div data-testid="cifras">
      {FIGURES.map((f) => {
        const at = (v: number) => `${Math.min(100, Math.max(4, ((v - f.from) / (f.to - f.from)) * 100))}%`;
        const diff = then[f.id] - now[f.id];
        const better = f.up ? diff > 0 : diff < 0;
        const changed = Math.abs(diff) >= 0.5 * 10 ** -f.digits;
        return (
          <div key={f.id} className="race-label mb-1.5 text-sm">
            <div className="flex justify-between"><span className="text-white/65">{tr(f.name)}</span><span className="tabnum not-italic">{fmt(now[f.id], f.digits)}{changed && <span className={better ? 'text-emerald-400' : 'text-rojo'}> → {fmt(then[f.id], f.digits)}</span>} {tr(f.unit)}</span></div>
            <div className="relative mt-0.5 h-2 -skew-x-12 bg-white/10">
              {changed && <div className="absolute inset-y-0 left-0 bg-emerald-400/70 transition-all" style={{ width: at(then[f.id]) }} />}
              <div className="absolute inset-y-0 left-0 bg-rojo transition-all duration-500" style={{ width: at(now[f.id]) }} />
            </div>
          </div>
        );
      })}
      <p className="mt-1 text-xs text-white/45">{tr`Calculado en llano y sobre seco con los datos que usan las físicas${!wear ? '' : tr`, daños incluidos`}.`}</p>
    </div>
  );
}

const LOG = (e: api.LogEntry) =>
  e.kind === 'dano' ? tr`Jornada ${e.detail.day}: vuelve con daños en ${PARTS.filter((p) => (e.detail.wear?.[p] ?? 0) > 10).map((p) => tr(PART_NAMES[p]).toLowerCase()).join(', ') || tr`nada importante`}`
    : e.kind === 'taller' ? tr`Entra al taller ${e.detail.minutes} min: ${e.detail.parts!.map((p) => tr(PART_NAMES[p]).toLowerCase()).join(', ')}`
      : e.kind === 'reparado' ? tr`Sale del taller: ${e.detail.parts!.map((p) => tr(PART_NAMES[p]).toLowerCase()).join(', ')}`
        : tr`Mejora: ${tr(getUpgrade(e.detail.item!).name).toLowerCase()}, nivel ${e.detail.level}`;

export function Garage({ state, carId, reload, locked }: { state: api.LeagueState; carId: string; reload: () => void; locked: string }) {
  const car = state.cars.find((c) => c.car_id === carId)!;
  const view = useCarView(state, carId);
  const [picked, setPicked] = useState<Upgrade | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const { busy, error, run } = useAction();
  const { config } = state.league;
  const used = sum(car.levels);
  const list = UPGRADES.filter((u) => u.fits(view.car));
  const level = picked ? car.levels[picked] ?? 0 : 0;
  const cost = config.costs[level];
  const why = !picked ? '' : level >= MAX_LEVEL ? tr`Ya está al máximo.` : used >= state.level_cap ? tr`El tope de esta fase son ${state.level_cap} niveles por coche. Subirá con las jornadas, hasta ${config.max_levels}.` : state.credits < cost ? tr`Te faltan ${cost - state.credits} créditos.` : locked;
  const buy = () => void run(async () => { await api.leagueUpgrade(state.league.id, carId, picked!); reload(); });
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="grid gap-4">
        <Panel>
          <CarStage spec={view.spec} look={view.look} wear={view.wear} onPart={setPart} />
          {part && <p className="mt-2 text-sm"><b style={{ color: wearColor(view.wear[part]) }}>{tr`${tr(PART_NAMES[part])} al ${car.wear[part]} %, daño ${tr(STAGE_NAMES[wearStage(view.wear[part])])}.`}</b> {tr(PART_EFFECTS[part])}.</p>}
          <p className="mt-2 text-sm text-white/60">{tr(view.car.category)}. {tr(view.car.description)}</p>
        </Panel>
        <Panel>
          <h2 className="race-title mb-1 text-2xl">{tr`Mejoras`}{' '}<span className="text-white/40">{tr`${used} de ${state.level_cap}`}</span></h2>
          <p className="mb-3 text-sm text-white/60">{tr`Elige una para ver qué cambia antes de pagar.`}</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {list.map((u) => {
              const n = car.levels[u.id] ?? 0;
              return (
                <button key={u.id} type="button" aria-pressed={picked === u.id} onClick={() => setPicked(picked === u.id ? null : u.id)} className={`flex items-center gap-3 border px-3 py-2 text-left ${picked === u.id ? 'border-ambar bg-ambar/10' : 'border-line bg-white/4 hover:bg-white/8'}`}>
                  <span className="min-w-0 flex-1"><span className="race-label block">{tr(u.name)}</span><span className="block text-xs text-white/50">{tr(u.text)}</span></span>
                  <span className="flex gap-1" aria-label={tr`Nivel ${n} de ${MAX_LEVEL}`}>{[1, 2, 3].map((i) => <i key={i} className={`h-4 w-2 -skew-x-12 ${i <= n ? 'bg-ambar' : 'bg-white/15'}`} />)}</span>
                </button>
              );
            })}
          </div>
          {picked && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {level < MAX_LEVEL && <Button disabled={busy || !!why} onClick={buy}>{tr`${tr(getUpgrade(picked).name)} nivel ${level + 1} · ${cost}`}</Button>}
              {why && <span className="text-sm text-ambar">{why}</span>}
            </div>
          )}
          <Problem text={error} />
        </Panel>
      </div>
      <div className="grid gap-4">
        <Panel><h2 className="race-title mb-3 text-2xl">{view.car.name}</h2><Figures carId={carId} levels={car.levels} wear={car.wear} next={picked && level < MAX_LEVEL ? picked : null} /></Panel>
        <Panel>
          <h2 className="race-title mb-1 text-2xl">{tr`Estética`}</h2>
          <p className="mb-2 text-sm text-white/60">{tr`Se ve en todos tus coches y no cambia ningún tiempo. Color, llantas y decoración se eligen gratis en el garaje del menú.`}</p>
          <ul className="grid gap-2">
            {state.extras.filter((id) => EARNED[id]).map((id) => (
              <li key={id} className="flex items-center gap-3 border-b border-line pb-2"><span className="flex-1"><span className="race-label block">{tr(EARNED[id].name)}</span><span className="text-xs text-white/50">{tr(EARNED[id].text)}</span></span><span className="race-label text-sm text-ambar">{tr`Ganada`}</span></li>
            ))}
            {EXTRAS.map((x) => (
              <li key={x.id} className="flex items-center gap-3 border-b border-line pb-2"><span className="flex-1"><span className="race-label block">{tr(x.name)}</span><span className="text-xs text-white/50">{tr(x.text)}</span></span>
                {state.extras.includes(x.id) ? <span className="race-label text-sm text-emerald-400">{tr`Puesto`}</span> : <Small disabled={busy || state.credits < x.cost || state.league.status !== 'activa'} onClick={() => void run(async () => { await api.leagueExtra(state.league.id, x.id); reload(); })}>{tr`Comprar · ${x.cost}`}</Small>}</li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <h2 className="race-title mb-2 text-2xl">{tr`Historial`}</h2>
          <ul className="max-h-72 overflow-y-auto text-sm">
            {state.log.filter((e) => e.car_id === carId).map((e) => <li key={e.id} className="border-b border-line py-1.5"><span className="text-white/45">{day(e.created_at)}</span> · {LOG(e)}</li>)}
          </ul>
          {!state.log.some((e) => e.car_id === carId) && <p className="text-white/50">{tr`Aún no ha corrido.`}</p>}
        </Panel>
      </div>
    </div>
  );
}

export function Workshop({ state, carId, reload, now, locked }: { state: api.LeagueState; carId: string; reload: () => void; now: number; locked: string }) {
  const car = state.cars.find((c) => c.car_id === carId)!;
  const view = useCarView(state, carId);
  const { busy, error, run } = useAction();
  const hurt = PARTS.filter((p) => car.wear[p] > 0);
  const [off, setOff] = useState<Part[]>([]);
  const chosen = hurt.filter((p) => !off.includes(p));
  const minutes = Math.max(0, ...chosen.map((p) => car.minutes[p]));
  const inside = !!car.repair_until;
  const end = car.repair_until ? Date.parse(car.repair_until) : 0;
  const begin = car.repair_from ? Date.parse(car.repair_from) : 0;
  const done = inside ? Math.min(1, Math.max(0, (now - begin) / (end - begin))) : 0;
  const other = state.cars.find((c) => c.car_id !== carId && !c.repair_until);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <Panel><CarStage spec={view.spec} look={view.look} wear={view.wear} working={car.repair_parts} onPart={(p) => { if (!inside) setOff((o) => (o.includes(p) ? o.filter((x) => x !== p) : [...o, p])); }} /></Panel>
      <Panel>
        {inside ? (
          <div data-testid="reparacion">
            <h2 className="race-title text-2xl">{tr`Reparando`}</h2>
            <div className="race-title tabnum my-2 text-7xl text-ambar">{clock(end - now)}</div>
            <div className="h-3 -skew-x-12 bg-white/10"><div className="h-full bg-ambar transition-all duration-1000" style={{ width: `${done * 100}%` }} /></div>
            <p className="mt-2 text-sm">{tr`Estará listo ${day(car.repair_until!)}, hora de tu dispositivo.`}</p>
            <ul className="mt-3 grid gap-1">{car.repair_parts!.map((p) => <li key={p} className="race-label flex justify-between border-b border-line py-1 text-sm"><span>{tr(PART_NAMES[p])}</span><span style={{ color: wearColor(view.wear[p]) }}>{car.wear[p]} %</span></li>)}</ul>
            <p className="mt-3 text-sm text-white/60">{tr`Puedes cerrar el juego: el reloj es el del servidor.${other && tr` Mientras tanto, corre con el ${getCar(other.car_id).name}.`}`}</p>
          </div>
        ) : !hurt.length ? <><h2 className="race-title text-2xl">{tr`Taller`}</h2><p className="mt-1 text-white/60">{tr`Este coche está como nuevo.`}</p></> : (
          <>
            <h2 className="race-title text-2xl">{tr`Qué reparar`}</h2>
            <p className="mb-2 text-sm text-white/60">{tr`Reparar no cuesta créditos, cuesta tiempo. Las piezas se arreglan a la vez: cuenta la que más tarde.`}</p>
            <ul>
              {hurt.map((p) => (
                <li key={p}><label className="flex cursor-pointer items-center gap-3 border-b border-line py-2">
                  <input type="checkbox" className="h-5 w-5 accent-[#ffb400]" checked={!off.includes(p)} onChange={() => setOff((o) => (o.includes(p) ? o.filter((x) => x !== p) : [...o, p]))} />
                  <span className="min-w-0 flex-1"><span className="race-label block">{tr(PART_NAMES[p])} <span style={{ color: wearColor(view.wear[p]) }}>{car.wear[p]} %</span></span><span className="text-xs text-white/50">{wearStage(view.wear[p]) ? tr(PART_EFFECTS[p]) : tr`Desgaste sin importancia`}</span></span>
                  <span className="tabnum text-sm text-white/70">{car.minutes[p]} min</span>
                </label></li>
              ))}
            </ul>
            <Problem text={error} />
            <Button className="mt-3" disabled={busy || !chosen.length || !!locked} onClick={() => void run(async () => { await api.leagueRepair(state.league.id, carId, chosen); reload(); })}>{tr`Reparar · ${minutes} min`}</Button>
            <p className={`mt-2 text-sm ${locked ? 'text-ambar' : 'text-white/60'}`}>{locked || tr`Mientras esté en el taller no podrás correr con él.`}</p>
          </>
        )}
      </Panel>
    </div>
  );
}
