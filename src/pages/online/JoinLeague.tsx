import { useDeferredValue, useMemo, useState } from 'react';
import { CarPicker } from '../../components/CarPicker';
import { Button, Panel } from '../../components/ui';
import { DRIVES, getCar } from '../../data/cars';
import { fromPercent } from '../../game/vehicles/damage';
import { crewLook, useSettings } from '../../stores/settings';
import * as api from '../../systems/online/league';
import { CarStage } from './CarStage';
import { Problem, useAction } from './kit';
import { Figures } from './LeagueGarage';
import { tr } from '../../i18n';

const NEW = fromPercent(null);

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
      <h2 className="race-title text-3xl">{tr`Monta tu garaje`}</h2>
      <p className="mb-3 text-white/70">{tr`Elige ${need === 1 ? tr`tu coche` : tr`${need} coches`} para toda la liga. ${need > 1 && tr`Cuando uno esté en el taller podrás correr con otro.`}`}</p>
      <CarPicker label={tr`Coches`} value={seen} onChange={setSeen} marked={cars} mark={tr`Elegido`} wide={4} />
      <div className="grid items-start gap-x-5 gap-y-3 lg:grid-cols-[3fr_2fr]">
        <CarStage spec={shown} look={look} wear={NEW} />
        <div>
          <h3 className="race-title text-3xl">{spec.name}</h3>
          <p className="race-label mb-1 text-sm text-ambar">{tr(spec.category)} · {tr(DRIVES[spec.drive])} · {spec.mass} kg · {spec.turbo ? tr`Turbo` : tr`Atmosférico`}</p>
          <p className="mb-3 text-sm text-white/70">{tr(spec.description)}</p>
          <Figures carId={seen} levels={{}} />
          {spec.drive === 'rwd' && <p className="mt-2 text-sm text-ambar">{tr`En las ligas se corre sin ayudas. Con tracción trasera, en mojado es fácil hacer un trompo: es más difícil de llevar.`}</p>}
          <Button tone={mine ? 'ghost' : 'solid'} className="mt-3 w-full" disabled={!mine && full} onClick={toggle}>{mine ? tr`Quitar del garaje` : full ? tr`Garaje completo` : tr`Elegir este coche`}</Button>
        </div>
      </div>
      <div className="mt-4 border-t border-line pt-3">
        <p className="race-label mb-2 text-sm text-white/65">{tr`Tu garaje:`}{' '}{cars.length ? cars.map((id) => getCar(id).name).join(' y ') : tr`vacío`} <span className="text-white/45">{tr`· ${cars.length} de ${need}`}</span></p>
        <Problem text={error} />
        <Button disabled={busy || !full} onClick={() => void run(async () => { await api.joinLeague(state.league.id, cars); reload(); })}>{tr`Entrar en la liga`}</Button>
      </div>
    </Panel>
  );
}
