import { useState } from 'react';
import { Choice, Panel } from '../../components/ui';
import { formatTime } from '../../utils/math';
import { tr } from '../../i18n';

export interface SectorRun { user_id: string; name: string; splits: number[] }

const COLORS = ['#ffb400', '#35a7d8'];
const select = 'race-label w-full min-w-0 border border-line bg-carbon px-2 py-2';

/** Tiempo de cada sector a partir de los parciales acumulados. */
export const sectors = (splits: number[]) => splits.map((t, i) => t - (splits[i - 1] ?? 0));

/** Compara dos pilotos sector a sector: dónde gana y dónde pierde cada uno. */
export function Sectors({ runs, me }: { runs: SectorRun[]; me: string }) {
  const [picked, setPicked] = useState<[string, string]>(['', '']);
  const [view, setView] = useState<'sector' | 'total'>('sector');
  if (runs.length < 2) return null;
  const find = (id: string) => runs.find((r) => r.user_id === id);
  const a = find(picked[0]) ?? find(me) ?? runs[0];
  const b = find(picked[1]) ?? runs.find((r) => r.user_id !== a.user_id)!;
  const n = Math.min(a.splits.length, b.splits.length);
  const [ta, tb] = [a, b].map((r) => (view === 'sector' ? sectors(r.splits) : r.splits));
  const gaps = Array.from({ length: n }, (_, i) => ta[i] - tb[i]);
  const top = Math.max(200, ...gaps.map(Math.abs));
  const won = gaps.filter((g) => g < 0).length;
  const pick = (slot: 0 | 1, id: string) => setPicked(slot ? [a.user_id, id] : [id, b.user_id]);
  return (
    <Panel>
      <h2 className="race-title mb-2 text-2xl">{tr`Sector a sector`}</h2>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {([a, b] as const).map((r, i) => (
          <label key={i} className="flex items-center gap-2">
            <span className="h-4 w-4 shrink-0 -skew-x-12" style={{ background: COLORS[i] }} />
            <select aria-label={i ? tr`Segundo piloto` : tr`Primer piloto`} value={r.user_id} onChange={(e) => pick(i as 0 | 1, e.target.value)} className={select}>
              {runs.filter((x) => x.user_id !== (i ? a : b).user_id).map((x) => <option key={x.user_id} value={x.user_id}>{x.name}</option>)}
            </select>
          </label>
        ))}
      </div>
      <Choice label={tr`Diferencia`} value={view} options={[['sector', tr`En cada sector`], ['total', tr`Acumulada`]]} onChange={setView} />
      <table className="w-full">
        <thead className="sr-only"><tr><th>{tr`Sector`}</th><th>{a.name}</th><th>{tr`Diferencia`}</th><th>{b.name}</th></tr></thead>
        <tbody>
          {gaps.map((g, i) => (
            <tr key={i} className="race-label text-sm not-italic">
              <td className="w-6 text-white/45">{i === n - 1 ? 'M' : i + 1}</td>
              <td className="tabnum w-16 text-right text-white/75">{formatTime(ta[i] / 1000)}</td>
              <td className="px-2">
                <div className="relative h-5 border-x border-transparent" title={`${g > 0 ? '+' : ''}${(g / 1000).toFixed(2)} s`}>
                  <div className="absolute inset-y-0 left-1/2 w-px bg-white/30" />
                  <div className="absolute inset-y-1" style={{ background: COLORS[g < 0 ? 0 : 1], width: `${(Math.abs(g) / top) * 48}%`, ...(g < 0 ? { right: '50%' } : { left: '50%' }) }} />
                  <span className="tabnum absolute inset-y-0 text-xs leading-5" style={g < 0 ? { left: 'calc(50% + 6px)' } : { right: 'calc(50% + 6px)' }}>{(Math.abs(g) / 1000).toFixed(2)}</span>
                </div>
              </td>
              <td className="tabnum w-16 text-white/75">{formatTime(tb[i] / 1000)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-white/50">{tr`La barra cae del lado de quien fue más rápido. ${view === 'sector' ? tr`${a.name} gana ${won} de ${n} sectores.` : ''} Sin penalizaciones.`}</p>
    </Panel>
  );
}
