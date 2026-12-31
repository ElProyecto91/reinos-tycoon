import { lazy, Suspense, useState } from 'react';
import { Button, Choice, Panel, Screen } from '../components/ui';
import { getCar } from '../data/cars';
import { RALLIES, STAGES } from '../data/stages';
import type { Condition } from '../game/physics/surfaces';
import { FLAG_LABELS } from '../systems/anti-cheat/validate';
import { useSettings } from '../stores/settings';
import { storage, type AttemptRecord } from '../systems/persistence/storage';
import { activeGroup, useOnline } from '../systems/online/session';
import { downloadCsv } from '../utils/csv';
import { formatTime } from '../utils/math';

const GroupRecords = lazy(() => import('./GroupRecords').then((m) => ({ default: m.GroupRecords })));

const STATUS = { valido: ['Válido', 'text-emerald-400'], revision: ['En revisión', 'text-ambar'], no_valido: ['No válido', 'text-rojo'] } as const;

function Row({ a, pos }: { a: AttemptRecord; pos: number | string }) {
  const [label, color] = STATUS[a.status];
  return (
    <tr className="border-b border-line">
      <td className="race-title py-2 pr-2 text-xl text-rojo">{pos}</td>
      <td className="pr-2">
        <div className="race-label">{a.player}</div>
        <div className="text-xs text-white/50">{getCar(a.carId).name} · {a.condition} · intento {a.attempt} · {new Date(a.date).toLocaleDateString('es-ES')}</div>
      </td>
      <td className="text-right">
        <div className="race-title tabnum text-xl">{formatTime(a.total)}</div>
        <div className={`text-xs ${color}`} title={a.flags.map((f) => FLAG_LABELS[f] ?? f).join(', ')}>
          {label}{a.penalties.length > 0 && ` · +${a.penalties.reduce((s, p) => s + p.seconds, 0)} s`}
        </div>
      </td>
    </tr>
  );
}

export default function Records() {
  const group = activeGroup(useOnline());
  const [tab, setTab] = useState<'sala' | 'ranking' | 'historial'>(group ? 'sala' : 'ranking');
  const [condition, setCondition] = useState<Condition>('seco');
  const [stageId, setStage] = useState(useSettings.getState().stageId);
  const rows = tab === 'ranking' ? storage.ranking(stageId, condition) : storage.attempts().filter((a) => a.stageId === stageId).reverse();

  const exportCsv = () => {
    downloadCsv('rally-canarias-tiempos.csv', storage.exportCsv());
  };

  return (
    <Screen title="Tiempos" kicker={tab === 'sala' && group ? group.name : 'Guardados en este dispositivo'}>
      <Panel>
        <Choice label="Vista" value={tab} options={[...(group ? [['sala', 'Sala'] as ['sala', string]] : []), ['ranking', 'Este dispositivo'], ['historial', 'Historial']]} onChange={setTab} />
        <label className="race-label mb-1 block text-sm text-white/60" htmlFor="tramo">Tramo</label>
        <select id="tramo" value={stageId} onChange={(e) => setStage(e.target.value)} className="race-label mb-3 w-full border border-line bg-panel px-3 py-2 text-lg">
          {RALLIES.map((r) => (
            <optgroup key={r.id} label={r.name}>
              {STAGES.filter((s) => s.rally === r.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </optgroup>
          ))}
        </select>
        {tab !== 'historial' && <Choice label="Carretera" value={condition} options={[['seco', 'Seco'], ['mojado', 'Mojado']]} onChange={setCondition} />}
        {tab === 'sala' && group ? (
          <Suspense fallback={null}><GroupRecords groupId={group.id} stageId={stageId} condition={condition} /></Suspense>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-white/50">Aún no hay tiempos aquí. Termina un tramo para estrenar la tabla.</p>
        ) : (
          <table className="w-full">
            <tbody>{rows.slice(0, 50).map((a, i) => <Row key={a.id} a={a} pos={tab === 'ranking' ? i + 1 : '·'} />)}</tbody>
          </table>
        )}
        <Button tone="ghost" className="mt-4" onClick={exportCsv} disabled={storage.attempts().length === 0}>Exportar CSV</Button>
      </Panel>
    </Screen>
  );
}
