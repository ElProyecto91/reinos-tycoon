import { useDeferredValue, useMemo, useState } from 'react';
import { Button, Panel } from '../../components/ui';
import { CARS, DRIVES, getCar } from '../../data/cars';
import { fromPercent } from '../../game/vehicles/damage';
import { crewLook, useSettings } from '../../stores/settings';
import * as api from '../../systems/online/league';
import { CarStage } from './CarStage';
import { Problem, useAction } from './kit';
import { Figures } from './LeagueGarage';

const NEW = fromPercent(null);

export const CarPhoto = ({ id, className = '' }: { id: string; className?: string }) => <img src={`${import.meta.env.BASE_URL}coches/mini/${id}.webp`} alt="" width={480} height={240} loading="lazy" className={`aspect-2/1 object-contain ${className}`} />;

/** Elegir los coches para toda la liga, viéndolos en 3D y con sus cifras delante. */
export function JoinLeague({ state, reload }: { state: api.LeagueState; reload: () => void }) {
  const need = state.league.config.garage;
  const [cars, setCars] = useState<string[]>([]);
  const [seen, setSeen] = useState(() => useSettings.getState().carId);
  const { busy, error, run } = useAction();
  const looks = useSettings((s) => s.looks);
  const spec = getCar(seen);
  // Montar un coche en 3D cuesta: la ficha cambia al momento y el modelo llega después.
  const shown = useDeferredValue(spec);
  const look = useMemo(() => crewLook({ ...useSettings.getState(), looks }, shown.id), [looks, shown]);
  const mine = cars.includes(seen);
  const full = cars.length === need;
  const toggle = () => setCars((c) => (mine ? c.filter((x) => x !== seen) : [...c, seen]));
  return (
    <Panel className="mb-4 border-l-4 !border-l-ambar">
      <h2 className="race-title text-3xl">Monta tu garaje</h2>
      <p className="mb-3 text-white/70">Elige {need === 1 ? 'tu coche' : `${need} coches`} para toda la liga. {need > 1 && 'Cuando uno esté en el taller podrás correr con otro.'}</p>
      <div className="mb-4 flex snap-x gap-2 overflow-x-auto pb-2 sm:grid sm:grid-cols-4 sm:overflow-visible" role="group" aria-label="Coches">
        {CARS.map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === seen} onClick={() => setSeen(c.id)} className={`relative w-40 shrink-0 snap-start border-b-4 px-2 pt-1 pb-2 text-left transition sm:w-auto ${c.id === seen ? 'border-ambar bg-white/14' : 'border-transparent bg-white/6 hover:bg-white/10'}`}>
            <CarPhoto id={c.id} className="w-full" />
            <span className="race-label block truncate text-base leading-tight">{c.name}</span>
            <span className="block truncate text-xs text-white/55">{c.category}</span>
            {cars.includes(c.id) && <span className="race-label absolute top-1.5 right-1.5 bg-ambar px-1.5 text-xs text-black">Elegido</span>}
          </button>
        ))}
      </div>
      <div className="grid items-start gap-x-5 gap-y-3 lg:grid-cols-[3fr_2fr]">
        <CarStage spec={shown} look={look} wear={NEW} />
        <div>
          <h3 className="race-title text-3xl">{spec.name}</h3>
          <p className="race-label mb-1 text-sm text-ambar">{spec.category} · {DRIVES[spec.drive]} · {spec.mass} kg · {spec.turbo ? 'Turbo' : 'Atmosférico'}</p>
          <p className="mb-3 text-sm text-white/70">{spec.description}</p>
          <Figures carId={seen} levels={{}} />
          {spec.drive === 'rwd' && <p className="mt-2 text-sm text-ambar">En las ligas se corre sin ayudas. Con tracción trasera, en mojado es fácil hacer un trompo: es más difícil de llevar.</p>}
          <Button tone={mine ? 'ghost' : 'solid'} className="mt-3 w-full" disabled={!mine && full} onClick={toggle}>{mine ? 'Quitar del garaje' : full ? 'Garaje completo' : 'Elegir este coche'}</Button>
        </div>
      </div>
      <div className="mt-4 border-t border-line pt-3">
        <p className="race-label mb-2 text-sm text-white/65">Tu garaje: {cars.length ? cars.map((id) => getCar(id).name).join(' y ') : 'vacío'} <span className="text-white/45">· {cars.length} de {need}</span></p>
        <Problem text={error} />
        <Button disabled={busy || !full} onClick={() => void run(async () => { await api.joinLeague(state.league.id, cars); reload(); })}>Entrar en la liga</Button>
      </div>
    </Panel>
  );
}
