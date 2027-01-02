import { useMemo } from 'react';
import { cachedStage } from '../game/engine/world';
import { useHud } from '../stores/hud';

/** Plano del tramo real con la posición del coche, centrado en el coche. */
export function MiniMap({ stageId }: { stageId: string }) {
  const x = useHud((s) => s.x);
  const z = useHud((s) => s.z);
  const path = useMemo(() => {
    const track = cachedStage(stageId)?.track;
    if (!track) return null;
    let d = '';
    for (let i = 0; i < track.samples.length; i += 8) d += `${i ? 'L' : 'M'}${track.samples[i].x.toFixed(0)} ${track.samples[i].z.toFixed(0)}`;
    return { d, finish: track.at(track.finishS) };
  }, [stageId]);
  if (!path) return null;
  const R = 420;
  return (
    <svg viewBox={`${x - R} ${z - R} ${R * 2} ${R * 2}`} className="h-24 w-24 rounded-full border border-white/25 bg-black/45 sm:h-32 sm:w-32" aria-hidden="true">
      <path d={path.d} fill="none" stroke="#000" strokeWidth="42" strokeLinejoin="round" strokeLinecap="round" opacity="0.6" />
      <path d={path.d} fill="none" stroke="#fff" strokeWidth="22" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={path.finish.x} cy={path.finish.z} r="36" fill="#111" stroke="#fff" strokeWidth="12" />
      <circle cx={x} cy={z} r="34" fill="#ff3b1f" stroke="#fff" strokeWidth="12" />
    </svg>
  );
}
