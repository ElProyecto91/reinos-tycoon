import { useState } from 'react';
import { go } from '../../app/router';
import { Button, Choice, Panel, Screen } from '../../components/ui';
import { RALLIES, STAGES, getStage } from '../../data/stages';
import type { Condition } from '../../game/physics/surfaces';
import { DAMAGE_OPTIONS, type DamageLevel } from '../../game/vehicles/damage';
import { HOURS, type Hour } from '../../game/world/hours';
import { createChampionship } from '../../systems/online/api';
import { activeGroup, useOnline } from '../../systems/online/session';
import { Field, Problem, Small, useAction } from './kit';

/** Valor para un campo datetime-local: hora local, sin segundos. */
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const inDays = (n: number, h: number, m: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(h, m, 0, 0);
  return d;
};

interface Draft { stage: string; condition: Condition; hour: Hour; attempts: number }

export default function NewChampionship() {
  const group = activeGroup(useOnline());
  const [name, setName] = useState('');
  const [points, setPoints] = useState('25, 18, 15, 12, 10, 8, 6, 4, 2, 1');
  const [opens, setOpens] = useState(() => local(new Date()));
  const [closes, setCloses] = useState(() => local(inDays(7, 23, 59)));
  const [damage, setDamage] = useState<DamageLevel>('leves');
  const [list, setList] = useState<Draft[]>([]);
  const [pick, setPick] = useState(STAGES[0].id);
  const { busy, error, run } = useAction();
  const [problem, setProblem] = useState('');

  if (group?.role !== 'admin') return <Screen title="Nuevo campeonato" kicker="Sala privada" back="sala"><Problem text="Solo quien administra la sala puede crear campeonatos." /></Screen>;

  const edit = (i: number, patch: Partial<Draft>) => setList((l) => l.map((d, n) => (n === i ? { ...d, ...patch } : d)));
  const save = () => {
    const scale = points.split(/[\s,;]+/).filter(Boolean).map(Number);
    if (!scale.length || scale.length > 50 || scale.some((p) => !Number.isInteger(p) || p < 0 || p > 1000)) return setProblem('Los puntos deben ser números enteros separados por comas.');
    if (!list.length) return setProblem('Añade al menos un tramo.');
    if (!(new Date(closes) > new Date(opens)) || new Date(closes) < new Date()) return setProblem('El cierre debe ser posterior a la apertura y a este momento.');
    setProblem('');
    const dates = { opens_at: new Date(opens).toISOString(), closes_at: new Date(closes).toISOString() };
    let id = '';
    void run(async () => {
      id = await createChampionship(group.id, name.trim(), scale, damage, list.map((d) => ({ stage_id: d.stage, condition: d.condition, hour: d.hour, max_attempts: d.attempts, ...dates })));
    }).then((ok) => ok && go(`campeonato/${id}`));
  };

  return (
    <Screen title="Nuevo campeonato" kicker={group.name} back="sala">
      <form className="grid items-start gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Panel>
          <Field label="Nombre" required minLength={3} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="Se abre" type="datetime-local" required value={opens} onChange={(e) => setOpens(e.target.value)} />
          <Field label="Se cierra" type="datetime-local" required value={closes} onChange={(e) => setCloses(e.target.value)} hint="Hora de este dispositivo. Vale para todos los tramos." />
          <Field label="Puntos por puesto" required value={points} onChange={(e) => setPoints(e.target.value)} hint="Del primero en adelante, en cada tramo." />
          <Choice label="Daños mecánicos" value={damage} options={DAMAGE_OPTIONS} onChange={setDamage} />
          <p className="text-xs text-white/50">{damage === 'no' ? 'Los golpes solo cuestan tiempo.' : 'Los daños pasan de un tramo a otro. Tras cada tramo hay 20 minutos de asistencia para reparar.'} No se puede cambiar después.</p>
        </Panel>
        <Panel>
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="anadir">Tramo</label>
          <div className="mb-4 flex gap-2">
            <select id="anadir" value={pick} onChange={(e) => setPick(e.target.value)} className="race-label min-w-0 flex-1 border border-line bg-carbon px-3 py-2">
              {RALLIES.map((r) => (
                <optgroup key={r.id} label={r.name}>
                  {STAGES.filter((s) => s.rally === r.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
            <Button tone="ghost" className="!px-5 !py-2" onClick={() => setList((l) => [...l, { stage: pick, condition: 'seco', hour: 'dia', attempts: 1 }])}>Añadir</Button>
          </div>
          <ol className="grid gap-3">
            {list.map((d, i) => (
              <li key={i} className="border border-line p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="race-title text-xl text-rojo">{i + 1}</span>
                  <span className="race-label flex-1">{getStage(d.stage).name}</span>
                  <Small danger onClick={() => setList((l) => l.filter((_, n) => n !== i))}>Quitar</Small>
                </div>
                <Choice label="Carretera" value={d.condition} options={[['seco', 'Seco'], ['mojado', 'Mojado']]} onChange={(condition) => edit(i, { condition })} />
                <Choice label="Luz y cielo" value={d.hour} options={HOURS} onChange={(hour) => edit(i, { hour })} />
                <Choice label="Intentos por piloto" value={d.attempts} options={[[1, '1'], [2, '2'], [3, '3'], [5, '5']]} onChange={(attempts) => edit(i, { attempts })} />
              </li>
            ))}
          </ol>
          {!list.length && <p className="text-white/50">Aún no hay tramos.</p>}
        </Panel>
        <div className="md:col-span-2">
          <Problem text={problem || error} />
          <Button type="submit" disabled={busy}>Guardar borrador</Button>
          <p className="mt-2 text-sm text-white/50">Nadie más lo verá hasta que lo publiques.</p>
        </div>
      </form>
    </Screen>
  );
}
