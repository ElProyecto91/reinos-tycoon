import { useEffect, useRef, useState } from 'react';
import type { Recheck } from '../../systems/anti-cheat/recheck';
import * as api from '../../systems/online/league';
import { storage } from '../../systems/persistence/storage';
import { formatTime } from '../../utils/math';
import { Problem, Small, useAction } from './kit';
import { tr } from '../../i18n';

interface Row { id: string; name: string; total: number; check: Recheck | null }

const KEY = 'comprobados';
const KEEP = 20;

function outcome({ verdict, ms }: Recheck): string {
  if (verdict === 'cuadra') return tr`Repetido: sale el mismo tiempo`;
  if (verdict === 'no_cuadra') return ms === null ? tr`Al repetirlo no llega a la meta` : tr`Al repetirlo salen ${formatTime(ms / 1000)}`;
  return verdict === 'otra_version' ? tr`Corrido con otra versión del juego: no se puede comprobar` : tr`Sin grabación de los mandos: no se puede comprobar`;
}

/**
 * Vuelve a correr en este dispositivo los mejores tiempos de la jornada con los mandos grabados.
 * Nadie más interviene en el veredicto, así que nadie lo puede falsear. `auto`: se hace solo, una vez por jornada.
 */
export function Checks({ day, auto = false, onOdd }: { day: string; auto?: boolean; onOdd: (ids: string[]) => void }) {
  const [rows, setRows] = useState<Row[]>(() => storage.load<Record<string, Row[]>>(KEY, {})[day] ?? []);
  const { busy, error, run } = useAction();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { onOdd(rows.filter((r) => r.check?.verdict === 'no_cuadra').map((r) => r.id)); }, [rows, onOdd]);
  const start = () => void run(async () => {
    const [tapes, { recheck }] = await Promise.all([api.leagueTapes(day), import('../../systems/anti-cheat/recheck')]);
    let list: Row[] = tapes.runs.map((r) => ({ id: r.id, name: r.name, total: r.total_ms, check: null }));
    setRows(list);
    for (const r of tapes.runs) {
      const check = await recheck(tapes, r);
      if (!alive.current) return;
      list = list.map((x) => (x.id === r.id ? { ...x, check } : x));
      setRows(list);
    }
    const saved = Object.entries(storage.load<Record<string, Row[]>>(KEY, {})).filter(([id]) => id !== day);
    storage.save(KEY, Object.fromEntries([...saved, [day, list]].slice(-KEEP)));
  });
  const begun = useRef(false);
  useEffect(() => {
    if (!auto || begun.current || rows.length) return;
    begun.current = true;
    start();
  });
  return (
    <div className="mt-4 border-t border-line pt-3" data-testid="comprobacion">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="race-label">{tr`Comprobación de tiempos`}</h3>
        <Small disabled={busy} onClick={start}>{busy ? tr`Comprobando…` : rows.length ? tr`Repetir` : tr`Comprobar`}</Small>
      </div>
      <p className="mb-2 text-xs text-white/55">{tr`Tu dispositivo vuelve a correr los cinco mejores y los dudosos con los mandos que grabó cada piloto. Es un aviso: decide quien administra la liga.`}</p>
      <Problem text={error} />
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="flex items-baseline gap-3 border-t border-line/60 py-1.5 text-sm">
            <span className="race-label min-w-0 flex-1 truncate">{r.name}</span>
            <span className="tabnum text-white/65">{formatTime(r.total / 1000)}</span>
            <span className={`w-1/2 text-right text-xs ${r.check?.verdict === 'cuadra' ? 'text-emerald-400' : r.check?.verdict === 'no_cuadra' ? 'text-rojo' : 'text-white/55'}`}>{r.check ? outcome(r.check) : tr`En espera…`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
