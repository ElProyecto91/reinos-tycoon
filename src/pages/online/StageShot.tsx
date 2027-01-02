import { useEffect, useState } from 'react';
import type { StageDef, StageMeta } from '../../game/stages/types';
import { stageUrl } from '../../game/stages/files';

/** Vista aérea real de la zona, con la carretera completa y el trozo que se corre hoy. */
export function StageShot({ stage }: { stage: StageDef }) {
  const [meta, setMeta] = useState<StageMeta | null>(null);
  const base = stage.base ?? stage.id;
  useEffect(() => {
    let alive = true;
    fetch(stageUrl(base, 'tramo.json')).then((r) => r.json()).then((m: StageMeta) => alive && setMeta(m)).catch(() => {});
    return () => { alive = false; };
  }, [base]);
  if (!meta) return null;
  // Un punto cada 2 m.
  const first = (meta.runIn + (stage.from ?? 0)) / 2;
  const part = meta.road.slice(first, first + stage.lengthM / 2);
  if (!part.length) return null;
  const line = (list: StageMeta['road']) => list.filter((_, i) => i % 6 === 0 || i === list.length - 1).map((p) => `${p[0].toFixed(0)},${p[1].toFixed(0)}`).join(' ');
  const mid = (axis: 0 | 1) => (Math.min(...part.map((p) => p[axis])) + Math.max(...part.map((p) => p[axis]))) / 2;
  const { x0, z0, x1, z1 } = meta.satelite;
  const w = 2800;
  const h = 1150;
  const x = Math.max(x0, Math.min(x1 - w, mid(0) - w * 0.62));
  const y = Math.max(z0, Math.min(z1 - h, mid(1) - h * 0.36));
  const [a, b] = [part[0], part.at(-1)!];
  return (
    <div aria-hidden className="absolute inset-0">
      <svg viewBox={`${x} ${y} ${w} ${h}`} preserveAspectRatio="xMidYMid slice" className="size-full">
        <image href={stageUrl(base, 'satelite.jpg')} x={x0} y={z0} width={x1 - x0} height={z1 - z0} preserveAspectRatio="none" />
        <polyline points={line(meta.road)} fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="9" />
        <polyline points={line(part)} fill="none" stroke="#000" strokeOpacity="0.6" strokeWidth="38" strokeLinejoin="round" />
        <polyline points={line(part)} fill="none" stroke="#ffb400" strokeWidth="20" strokeLinejoin="round" />
        <circle cx={a[0]} cy={a[1]} r="26" fill="#2fd06f" stroke="#000" strokeWidth="8" />
        <circle cx={b[0]} cy={b[1]} r="26" fill="#fff" stroke="#000" strokeWidth="8" />
      </svg>
      <div className="absolute inset-0" style={{ background: 'linear-gradient(0deg, rgb(11 13 16 / .95), rgb(11 13 16 / .55) 42%, transparent 75%)' }} />
    </div>
  );
}
