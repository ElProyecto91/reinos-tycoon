import { useState } from 'react';
import { go } from '../../app/router';
import { Button, Choice, Panel, Screen } from '../../components/ui';
import { CARS } from '../../data/cars';
import { SPRINTS } from '../../data/stages';
import { DAMAGE_OPTIONS, RETIRE_OPTIONS, type DamageLevel, type RetireRule } from '../../game/vehicles/damage';
import { signUp } from '../../systems/online/api';
import { createLeague, madridHour, madridToday, newLeague, type Severity } from '../../systems/online/league';
import { enter, refreshIdentity, useOnline } from '../../systems/online/session';
import { usePilotName } from './Access';
import { Field, Problem, SEEN, useAction } from './kit';
import { tr, trOptions } from '../../i18n';

const REPAIRS: [Severity, string, number][] = [['leve', 'Leve (hasta 30 %)', 5], ['moderado', 'Moderado (31-50 %)', 15], ['importante', 'Importante (51-62 %)', 30], ['grave', 'Grave (63-75 %)', 45], ['critico', 'Crítico (más de 75 %)', 60]];

const RETIRE_HELP: Record<RetireRule, string> = {
  no: 'El coche tocado corre peor, pero siempre puede llegar a meta.',
  roto: 'El coche se para si el motor, la transmisión, la suspensión, la dirección o el radiador llegan al 100 % de daño, o tras un choque brutal (unos 70 km/h de golpe). El intento se pierde.',
  critico: 'Se para en cuanto una de esas piezas pasa del 75 %, o tras un choque muy fuerte (unos 45 km/h de golpe). El intento se pierde y con ese daño no se puede salir sin reparar.',
};

const numbers = (text: string) => text.split(/[\s,;]+/).filter(Boolean).map(Number);

const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** Lo justo a la vista: nombre, días y qué pasa con los golpes. El resto de reglas va plegado; el servidor las comprueba todas. */
export default function NewLeague() {
  const online = useOnline();
  const inside = online.status === 'dentro';
  const rooms = online.groups.filter((g) => g.role === 'admin');
  const [pilot, setPilot] = usePilotName();
  const [name, setName] = useState('');
  // Con sala propia, lo normal es repetir con la misma gente.
  const [group, setGroup] = useState(() => (rooms.find((g) => g.id === online.groupId) ?? rooms[0])?.id ?? '');
  const [days, setDays] = useState(14);
  const [today] = useState(() => madridToday());
  // La jornada cierra a medianoche: por la tarde ya no da tiempo a que entre todo el mundo.
  const [start, setStart] = useState(() => (madridHour() < 17 ? today : plusDays(today, 1)));
  const [garage, setGarage] = useState(2);
  const [damage, setDamage] = useState<DamageLevel>('reales');
  const [retire, setRetire] = useState<RetireRule>('no');
  const [wet, setWet] = useState(25);
  const [cap, setCap] = useState(10);
  const [prizes, setPrizes] = useState('500, 350, 250, 150, 100, 95, 90, 85, 80, 75');
  // Con esto, hasta quien queda último puede pagar su primera mejora al segundo día.
  const [rest, setRest] = useState(75);
  const [goals, setGoals] = useState(20);
  const [vote, setVote] = useState<'todos' | 'mayoria'>('todos');
  const [bonus, setBonus] = useState(25);
  const [points, setPoints] = useState('25, 18, 15, 12, 10, 8, 6, 4, 2, 1');
  const [repair, setRepair] = useState(() => Object.fromEntries(REPAIRS.map(([k, , m]) => [k, m])) as Record<Severity, number>);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState('');
  const { busy, error, run } = useAction();

  const save = () => {
    const lists = [numbers(prizes), numbers(points)];
    if (lists.some((l) => !l.length || l.length > 50 || l.some((v) => !Number.isInteger(v) || v < 0 || v > 100000))) return setProblem(tr`Premios y puntos deben ser números enteros separados por comas.`);
    setProblem('');
    const rules = { garage, damage, retire: damage === 'no' ? 'no' as const : retire, wet, max_levels: cap, prizes: lists[0], bonus, points: lists[1], repair, rest, goals, vote };
    let id = '';
    void run(async () => {
      if (!inside) await enter(await signUp(pilot.trim()));
      id = group ? await createLeague(group, name.trim(), days, start, rules) : await newLeague(name.trim(), days, start, rules);
      if (!group) await refreshIdentity();
    }).then((ok) => ok && go(`liga/${id}`));
  };

  const soon = [today, plusDays(today, 1)];
  return (
    <Screen title={tr`Nueva liga`} kicker={tr`Después, el enlace para invitar`} back="sala">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Panel className="mb-4 max-w-2xl">
          {!inside && <Field label={tr`Tu nombre de piloto`} required maxLength={20} autoComplete="nickname" value={pilot} onChange={(e) => setPilot(e.target.value)} hint={tr(SEEN)} />}
          <Field label={tr`Nombre de la liga`} required minLength={3} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          {rooms.length > 0 && <Choice label={tr`Con quién`} value={group} options={[...rooms.map((g) => [g.id, g.name] as [string, string]), ['', tr`Gente nueva`]]} onChange={setGroup} />}
          <Choice label={tr`Duración`} value={days} options={[[7, tr`7 días`], [14, tr`14 días`], [21, tr`21 días`], [30, tr`30 días`]]} onChange={setDays} />
          <Choice label={tr`Empieza`} value={soon.includes(start) ? start : ''} options={[[soon[0], tr`Hoy`], [soon[1], tr`Mañana`], ['', tr`Otro día`]]} onChange={(v) => setStart(v || plusDays(today, 2))} />
          {!soon.includes(start) && <Field label={tr`Primer día`} type="date" required min={today} value={start} onChange={(e) => setStart(e.target.value)} />}
          {damage !== 'no' && (
            <>
              <Choice label={tr`Si el coche se rompe`} value={retire} options={trOptions(RETIRE_OPTIONS)} onChange={setRetire} />
              <p className="-mt-2 mb-3 text-xs text-white/50">{tr(RETIRE_HELP[retire])}</p>
            </>
          )}
          <Problem text={problem || error} />
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={busy}>{busy ? tr`Creando…` : tr`Crear liga`}</Button>
            <button type="button" aria-expanded={more} className="text-sm underline" onClick={() => setMore(!more)}>{more ? tr`Ocultar las demás reglas` : tr`Cambiar más reglas`}</button>
          </div>
          <p className="mt-3 text-xs text-white/50">{tr`${garage === 1 ? tr`Un coche` : tr`${garage} coches`} por piloto, tres intentos al día y un tramo distinto en cada jornada, de medianoche a medianoche de Madrid (en Canarias, de 23:00 a 23:00). Una vez creada, las reglas no se cambian.`}</p>
        </Panel>
        {more && (
          <div className="grid items-start gap-4 md:grid-cols-2">
            <Panel>
              <Choice label={tr`Coches por piloto`} value={garage} options={[1, 2, 3].map((n) => [n, String(n)] as [number, string])} onChange={setGarage} />
              <p className="-mt-2 mb-3 text-xs text-white/50">{tr`Con dos o más, se puede correr con uno mientras el otro está en el taller. Hay ${CARS.length} coches.`}</p>
              <Choice label={tr`Daños`} value={damage} options={trOptions(DAMAGE_OPTIONS)} onChange={setDamage} />
              <Choice label={tr`Días de lluvia`} value={wet} options={[[0, tr`Ninguno`], [25, tr`Uno de cada cuatro`], [50, tr`La mitad`]]} onChange={setWet} />
              <Choice label={tr`Adelantar la jornada`} value={vote} options={[['todos', tr`Si votan todos`], ['mayoria', tr`Por mayoría`]]} onChange={setVote} />
              <p className="-mt-2 mb-3 text-xs text-white/50">{vote === 'todos' ? tr`Nadie se queda sin correr, pero una sola ausencia obliga a esperar a medianoche.` : tr`Basta más de la mitad, desde el mediodía de Madrid. Quien no haya corrido pierde ese día.`}</p>
              <Choice label={tr`Tope de mejoras por coche`} value={cap} options={[[0, tr`Sin mejoras`], [6, tr`6 niveles`], [10, tr`10 niveles`], [16, tr`16 niveles`]]} onChange={setCap} />
              <p className="-mt-2 text-xs text-white/50">{tr`Se abre poco a poco: dos niveles al empezar y uno más cada dos jornadas, igual para todos. Los tramos se sortean entre ${SPRINTS.length}, sin repetir.`}</p>
            </Panel>
            <Panel>
              <Field label={tr`Créditos por puesto`} required value={prizes} onChange={(e) => setPrizes(e.target.value)} hint={tr`Del primero en adelante, cada día. Si hay empate total se suman los premios de los puestos empatados y se reparten a partes iguales.`} />
              <Field label={tr`Créditos del resto de puestos`} type="number" min={0} max={100000} required value={rest} onChange={(e) => setRest(Number(e.target.value))} hint={tr`Para quien se clasifica por detrás de la lista. Con 75 todo el mundo compra algo al segundo día.`} />
              <Choice label={tr`Objetivos personales`} value={goals} options={[[0, tr`No`], [20, tr`20 créditos`], [40, tr`40 créditos`]]} onChange={setGoals} />
              <p className="-mt-2 mb-3 text-xs text-white/50">{tr`Cada día: una vuelta limpia, el coche entero y acercarse al líder. Hasta tres premios que no dependen del puesto.`}</p>
              <Field label={tr`Créditos por completar los tres intentos`} type="number" min={0} max={100000} required value={bonus} onChange={(e) => setBonus(Number(e.target.value))} />
              <Field label={tr`Puntos por puesto`} required value={points} onChange={(e) => setPoints(e.target.value)} hint={tr`Para la clasificación general.`} />
              <fieldset className="grid grid-cols-2 gap-x-3">
                <legend className="race-label mb-1 text-sm text-white/60">{tr`Minutos de taller`}</legend>
                {REPAIRS.map(([k, text]) => <Field key={k} label={tr(text)} type="number" min={1} max={1440} required value={repair[k]} onChange={(e) => setRepair((r) => ({ ...r, [k]: Number(e.target.value) }))} />)}
              </fieldset>
            </Panel>
          </div>
        )}
      </form>
    </Screen>
  );
}
