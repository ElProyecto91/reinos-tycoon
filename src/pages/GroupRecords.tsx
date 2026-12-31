import { getCar } from '../data/cars';
import type { Condition } from '../game/physics/surfaces';
import { stageRecords } from '../systems/online/api';
import { formatTime } from '../utils/math';
import { useOnline } from '../systems/online/session';
import { GhostButtons } from './online/Rival';
import { Sectors } from './online/Sectors';
import { Loading, Problem, useLoad } from './online/kit';
import { locale, tr } from '../i18n';

/** Mejor tiempo de cada piloto de la sala en un tramo. */
export function GroupRecords({ groupId, stageId, condition }: { groupId: string; stageId: string; condition: Condition }) {
  const { userId } = useOnline();
  const { data, error, reload } = useLoad(() => stageRecords(groupId, stageId, condition), `${groupId}:${stageId}:${condition}`);
  if (error) return <Problem text={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.length) return <p className="py-6 text-center text-white/50">{tr`Nadie de la sala ha marcado tiempo aquí. Los que hagas con la sesión iniciada se comparten solos.`}</p>;
  return (
    <>
    <table className="w-full"><tbody>
      {data.map((r, i) => (
        <tr key={r.user_id} className="border-b border-line">
          <td className="race-title w-10 py-2 text-xl text-rojo">{i + 1}</td>
          <td><div className="race-label">{r.display_name}</div><div className="text-xs text-white/50">{getCar(r.car_id).name} · {new Date(r.set_at).toLocaleDateString(locale())}</div>{r.has_ghost && <GhostButtons attempt={r.attempt_id} mine={r.user_id === userId} />}</td>
          <td className="race-title tabnum text-right text-xl">{formatTime(r.total_ms / 1000)}</td>
        </tr>
      ))}
    </tbody></table>
    <div className="mt-4"><Sectors runs={data.map((r) => ({ user_id: r.user_id, name: r.display_name, splits: r.splits_ms }))} me={userId} /></div>
    </>
  );
}
