import { useState } from 'react';
import type { Game } from '../game/engine/game';
import { useHud } from '../stores/hud';
import { formatTime } from '../utils/math';
import { tr } from '../i18n';

/** Cómo van todos en este instante de la repetición. Tocar un nombre lleva la cámara a su coche. */
export function FieldBoard({ control, missing }: { control: Game['replayControl']; missing: string[] }) {
  const { field } = useHud();
  const [open, setOpen] = useState(true);
  if (!field) return null;
  const { rows, followed } = field;
  return (
    <div className="pointer-events-auto flex min-h-0 w-60 max-w-[62vw] flex-col bg-black/60">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="race-label flex shrink-0 items-center justify-between px-3 py-1.5 text-xs text-ambar">
        {tr`${rows.length} ${rows.length === 1 ? tr`coche` : tr`coches`} en pista`}<span aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <ol className="min-h-0 overflow-y-auto" aria-label={tr`Seguir a`}>
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" aria-pressed={r.id === followed} onClick={() => control({ follow: r.id })} className={`race-label flex w-full items-center gap-2 px-2 py-1 text-left text-sm ${r.id === followed ? 'bg-ambar text-black' : 'hover:bg-white/15'}`}>
                <span className="w-5 text-right opacity-70">{r.pos}</span>
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <span className="tabnum text-xs not-italic">{r.state === 'fuera' ? tr`Abandono` : r.state === 'meta' && (r.pos === 1 || r.gap === 0) ? formatTime(r.total!) : r.pos === 1 ? tr`Líder` : `+${r.gap.toFixed(1).replace('.', ',')}`}</span>
              </button>
            </li>
          ))}
          {missing.length > 0 && <li className="px-3 py-1.5 text-xs text-white/60">{tr`Sin repetición: ${missing.join(', ')}`}</li>}
        </ol>
      )}
    </div>
  );
}
