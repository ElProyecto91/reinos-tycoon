import { useState } from 'react';
import { go } from '../../app/router';
import { useSettings } from '../../stores/settings';
import { challenge } from '../../systems/online/ghosts';
import { storage, type Rival as RivalGhost } from '../../systems/persistence/storage';
import { getStage } from '../../data/stages';
import { formatTime } from '../../utils/math';
import { Problem, Small, useAction } from './kit';
import { tr } from '../../i18n';

/** Aviso de contra quién se está corriendo, con la opción de dejarlo. Si se da un tramo, solo sale en ese. */
export function Rival({ stageId }: { stageId?: string }) {
  const condition = useSettings((s) => s.condition);
  const [rival, setRival] = useState(() => storage.load<RivalGhost | null>('rival', null));
  if (!rival || (stageId && (rival.stageId !== stageId || rival.condition !== condition))) return null;
  return (
    <div className="flex items-center gap-3 border-l-4 border-ambar bg-ambar/10 px-3 py-2">
      <p className="flex-1 text-sm">{tr`Corres contra el fantasma de`}{' '}<b>{rival.name}</b> · {formatTime(rival.ghost.total)}{!stageId && ` · ${getStage(rival.stageId).name}`}</p>
      <Small onClick={() => { storage.setRival(null); setRival(null); }}>{tr`Quitar`}</Small>
    </div>
  );
}

/** Ver la carrera de otro piloto o salir a batirla. */
export function GhostButtons({ attempt, mine }: { attempt: string; mine: boolean }) {
  const { busy, error, run } = useAction();
  const race = () => void run(async () => {
    const a = await challenge(attempt);
    useSettings.getState().set({ condition: a.condition, stageId: a.stage_id });
    go(`preparacion/${a.stage_id}`);
  });
  return (
    <>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <Small onClick={() => go(`repeticion/${attempt}`)}>{tr`Ver repetición`}</Small>
        {!mine && <Small disabled={busy} onClick={race}>{tr`Retar`}</Small>}
      </div>
      <Problem text={error} />
    </>
  );
}
