import { useEffect, useState } from 'react';
import { Panel, Screen } from '../components/ui';
import { ACHIEVEMENTS, loadProgress } from '../systems/progress/achievements';
import { useOnline } from '../systems/online/session';
import { locale, tr } from '../i18n';

const KIND = { livery: 'Decoración', extra: 'Detalle' } as const;
const day = (iso: string) => new Date(iso).toLocaleDateString(locale());

/** Campeonatos ganados: los anota el servidor al cerrar cada campeonato. */
function Titles({ userId }: { userId: string }) {
  const [titles, setTitles] = useState<{ name: string; date: string }[] | null>(null);
  useEffect(() => {
    let gone = false;
    void import('../systems/online/api').then((api) => api.titles(userId)).then((t) => { if (!gone) setTitles(t); }, () => {});
    return () => { gone = true; };
  }, [userId]);
  if (!titles?.length) return null;
  return (
    <Panel className="mb-4 border-l-4 !border-l-ambar">
      <h2 className="race-title mb-2 text-2xl">{tr`Campeonatos ganados`}</h2>
      <ul>{titles.map((t) => <li key={t.name + t.date} className="race-label flex justify-between border-b border-line py-1.5"><span>★ {t.name}</span><span className="text-white/55">{day(t.date)}</span></li>)}</ul>
    </Panel>
  );
}

export default function Achievements() {
  const [p] = useState(loadProgress);
  const { status, userId } = useOnline();
  const done = ACHIEVEMENTS.filter((a) => p.earned[a.id]).length;
  return (
    <Screen title={tr`Logros`} kicker={tr`${done} de ${ACHIEVEMENTS.length} conseguidos`}>
      {status === 'dentro' && userId && <Titles userId={userId} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {ACHIEVEMENTS.map((a) => {
          const at = p.earned[a.id];
          const [n, all] = a.count(p);
          return (
            <li key={a.id} className={`flex gap-4 border border-line border-l-4 bg-panel/90 p-4 ${at ? 'border-l-ambar' : ''}`}>
              <span aria-hidden className={`flex h-14 w-14 shrink-0 -skew-x-6 items-center justify-center text-3xl ${at ? 'bg-ambar text-black' : 'bg-white/8 text-white/35'}`}>★</span>
              <div className="min-w-0 flex-1">
                <h2 className={`race-title text-2xl ${at ? '' : 'text-white/75'}`}>{tr(a.name)}</h2>
                <p className="text-sm text-white/65">{tr(a.text)}</p>
                {a.reward && <p className={`race-label mt-1 text-sm ${at ? 'text-emerald-400' : 'text-ambar'}`}>{tr(KIND[a.reward.kind])}: {tr(a.reward.name)}</p>}
                {at ? <p className="mt-1 text-xs text-white/50">{tr`Conseguido el ${day(at)}`}</p> : all > 1 && (
                  <div className="mt-2 flex items-center gap-3">
                    <div className="h-2 flex-1 -skew-x-12 bg-white/10"><div className="h-full bg-rojo" style={{ width: `${(n / all) * 100}%` }} /></div>
                    <span className="race-label tabnum text-sm text-white/65">{tr`${n} de ${all}`}</span>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-white/50">{tr`Se guardan en este dispositivo. Los tramos de liga cuentan para todo menos para «acabar un tramo completo».`}</p>
    </Screen>
  );
}
