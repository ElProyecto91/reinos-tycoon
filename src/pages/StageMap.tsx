import { useState } from 'react';
import { go } from '../app/router';
import { Button, Panel, Screen } from '../components/ui';
import { STAGES } from '../data/stages';
import { storage } from '../systems/persistence/storage';
import { formatTime } from '../utils/math';

// Contorno esquemático propio de Gran Canaria (no es cartografía).
const ISLAND = 'M37 9 L50 12 L66 14 L74 9 L84 6 L88 13 L82 21 L83 34 L87 46 L85 60 L78 72 L72 83 L63 92 L50 94 L38 89 L27 80 L18 70 L11 58 L8 46 L13 37 L22 27 L27 16 Z';

export default function StageMap() {
  const [selected, setSelected] = useState(STAGES[0].id);
  const stage = STAGES.find((s) => s.id === selected)!;
  const best = storage.ranking(stage.id)[0];

  return (
    <Screen title="Gran Canaria" kicker="Selección de tramo">
      <div className="grid gap-4 md:grid-cols-[1.1fr_1fr]">
        <Panel>
          <svg viewBox="0 0 100 100" className="mx-auto w-full max-w-md" role="img" aria-label="Mapa esquemático de Gran Canaria">
            <path d={ISLAND} fill="#1d2630" stroke="#4a5a6b" strokeWidth="0.8" />
            <circle cx="50" cy="48" r="17" fill="none" stroke="#2c3a48" strokeWidth="0.6" />
            <circle cx="50" cy="48" r="7" fill="#25313d" />
            {STAGES.map((s) => (
              <g key={s.id} onClick={() => setSelected(s.id)} className="cursor-pointer">
                <circle cx={s.map[0]} cy={s.map[1]} r="6" fill="transparent" />
                <circle cx={s.map[0]} cy={s.map[1]} r={s.id === selected ? 4 : 2.8} fill={s.def ? '#ff3b1f' : '#5d6773'} stroke={s.id === selected ? '#ffb400' : 'none'} strokeWidth="1" />
                <text x={s.map[0]} y={s.map[1] + 1.4} textAnchor="middle" fontSize="3.8" fill="#fff" className="race-title">{s.order}</text>
              </g>
            ))}
          </svg>
          <p className="text-center text-xs text-white/40">Mapa esquemático. Los trazados son originales, inspirados en la zona.</p>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel>
            <div className="race-label text-sm text-ambar">Tramo {stage.order}</div>
            <h2 className="race-title text-3xl">{stage.name}</h2>
            {stage.def ? (
              <>
                <p className="race-label mt-1 text-white/70">{stage.def.subtitle}</p>
                <p className="mt-2 text-sm text-white/70">{stage.def.description}</p>
                <p className="race-label mt-3 text-lg">Récord: <span className="tabnum text-ambar">{best ? `${formatTime(best.total)} · ${best.player}` : 'sin marcar'}</span></p>
                <Button className="mt-4 w-full" onClick={() => go(`preparacion/${stage.id}`)}>Preparar salida</Button>
              </>
            ) : (
              <p className="mt-2 text-sm text-white/60">Todavía no está construido. Llegará con la fase 5, con su propio trazado y paisaje.</p>
            )}
          </Panel>
          <ol className="grid grid-cols-1 gap-1">
            {STAGES.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setSelected(s.id)} className={`race-label flex w-full gap-3 px-3 py-1.5 text-left ${s.id === selected ? 'bg-white/12' : 'hover:bg-white/6'} ${s.def ? '' : 'text-white/40'}`}>
                  <span className="w-6 text-rojo">{s.order}</span>
                  <span className="flex-1">{s.name}</span>
                  {!s.def && <span className="text-xs">en obras</span>}
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Screen>
  );
}
