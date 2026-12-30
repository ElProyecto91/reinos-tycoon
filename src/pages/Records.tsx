import { useState } from 'react';
import { Button, Choice, Panel, Screen } from '../components/ui';
import { getCar } from '../data/cars';
import { STAGES } from '../data/stages';
import type { Condition } from '../game/physics/surfaces';
import { FLAG_LABELS } from '../systems/anti-cheat/validate';
import { storage, type AttemptRecord } from '../systems/persistence/storage';
import { formatTime } from '../utils/math';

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
  const [tab, setTab] = useState<'ranking' | 'historial'>('ranking');
  const [condition, setCondition] = useState<Condition>('seco');
  const built = STAGES.filter((s) => s.def);
  const [stageId, setStage] = useState(built[0].id);
  const rows = tab === 'ranking' ? storage.ranking(stageId, condition) : storage.attempts().filter((a) => a.stageId === stageId).reverse();

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([storage.exportCsv()], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rally-canarias-tiempos.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Screen title="Tiempos" kicker="Guardados en este dispositivo">
      <Panel>
        <Choice label="Vista" value={tab} options={[['ranking', 'Clasificación'], ['historial', 'Historial']]} onChange={setTab} />
        <Choice label="Tramo" value={stageId} options={built.map((s) => [s.id, s.name])} onChange={setStage} />
        {tab === 'ranking' && <Choice label="Carretera" value={condition} options={[['seco', 'Seco'], ['mojado', 'Mojado']]} onChange={setCondition} />}
        {rows.length === 0 ? (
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
