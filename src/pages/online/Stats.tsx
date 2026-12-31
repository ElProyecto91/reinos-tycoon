import { useState } from 'react';
import { go } from '../../app/router';
import { Panel } from '../../components/ui';
import { getStage, STAGES } from '../../data/stages';
import { useSettings } from '../../stores/settings';
import * as api from '../../systems/online/api';
import { useOnline } from '../../systems/online/session';
import { formatTime } from '../../utils/math';
import { Rival } from './Rival';
import { Loading, Problem, useLoad } from './kit';
import { locale, ordinal, tr } from '../../i18n';

const number = (v: number) => v.toLocaleString(locale());

function Pilot({ s }: { s: api.PilotStats }) {
  const facts: [string, string][] = [
    [tr`Títulos`, number(s.titles)], [tr`Podios`, number(s.podiums)], [tr`Tramos ganados`, number(s.stage_wins)], [tr`Récords de tramo`, number(s.records)],
    [tr`Campeonatos`, number(s.championships)], [tr`Carreras`, number(s.attempts)], [tr`Kilómetros`, number(Number(s.km))],
    [tr`Sin penalizar`, s.attempts ? `${Math.round((s.clean / s.attempts) * 100)} %` : '–'],
  ];
  return (
    <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {facts.map(([k, v]) => (
        <div key={k} className="bg-white/6 px-3 py-2">
          <dt className="race-label text-xs text-white/55">{k}</dt>
          <dd className="race-title tabnum text-2xl">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Duel({ groupId, pilots }: { groupId: string; pilots: api.PilotStats[] }) {
  const { userId } = useOnline();
  const others = pilots.filter((p) => p.user_id !== userId);
  const [picked, setPicked] = useState('');
  const rival = others.find((p) => p.user_id === picked) ?? others[0];
  const { data, error, reload } = useLoad(() => (rival ? api.duel(groupId, userId, rival.user_id) : Promise.resolve([])), `${groupId}:${rival?.user_id}`);
  if (!rival) return null;
  const known = data?.filter((r) => STAGES.some((s) => s.id === r.stage_id)) ?? [];
  const mine = known.filter((r) => r.a_ms < r.b_ms).length;
  const theirs = known.filter((r) => r.b_ms < r.a_ms).length;
  return (
    <Panel>
      <h2 className="race-title mb-2 text-2xl">{tr`Duelo`}</h2>
      <select aria-label={tr`Rival`} value={rival.user_id} onChange={(e) => setPicked(e.target.value)} className="race-label mb-3 w-full border border-line bg-carbon px-3 py-2">
        {others.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
      </select>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data && !known.length && <p className="text-white/50">{tr`Todavía no han corrido los dos el mismo tramo.`}</p>}
      {known.length > 0 && (
        <>
          <div className="mb-3 flex items-center justify-center gap-4">
            <span className="race-label flex-1 text-right">{tr`Tú`}</span>
            <span className="race-title tabnum text-5xl"><span className={mine > theirs ? 'text-ambar' : ''}>{mine}</span> – <span className={theirs > mine ? 'text-ambar' : ''}>{theirs}</span></span>
            <span className="race-label flex-1 truncate">{rival.display_name}</span>
          </div>
          <ul className="grid gap-1.5">
            {known.map((r) => (
              <li key={r.stage_id + r.condition} className="flex items-center gap-2 border-b border-line pb-1.5">
                <span className="race-label min-w-0 flex-1 truncate text-sm">{getStage(r.stage_id).name}{r.condition === 'mojado' && <span className="text-white/50">{' '}{tr`· mojado`}</span>}</span>
                <span className={`tabnum text-sm ${r.a_ms <= r.b_ms ? 'text-emerald-400' : 'text-white/60'}`}>{formatTime(r.a_ms / 1000)}</span>
                <span className={`tabnum text-sm ${r.b_ms <= r.a_ms ? 'text-emerald-400' : 'text-white/60'}`}>{formatTime(r.b_ms / 1000)}</span>
                <button type="button" onClick={() => { useSettings.getState().set({ condition: r.condition }); go(`preparacion/${r.stage_id}`); }} className="race-label bg-white/8 px-2 py-1 text-xs hover:bg-white/15">{tr`Correr`}</button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-white/50">{tr`Cuenta el mejor tiempo de cada uno, penalizaciones incluidas.`}</p>
        </>
      )}
    </Panel>
  );
}

function History({ groupId }: { groupId: string }) {
  const { data, error, reload } = useLoad(() => api.history(groupId), groupId);
  return (
    <Panel>
      <h2 className="race-title mb-2 text-2xl">{tr`Palmarés`}</h2>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="text-white/50">{tr`Aún no ha terminado ningún campeonato.`}</p>}
      <ul className="grid gap-2">
        {data?.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => go(`podio/${c.id}`)} className="w-full bg-white/6 px-3 py-2 text-left hover:bg-white/12">
              <span className="race-title block text-xl">{c.name}</span>
              <span className="text-sm text-white/65">{new Date(c.finished_at).toLocaleDateString(locale())} · {c.championship_results.slice().sort((a, b) => a.position - b.position).map((r) => `${ordinal(r.position)} ${r.profiles.display_name}`).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function Stats({ groupId }: { groupId: string }) {
  const { userId } = useOnline();
  const { data, error, reload } = useLoad(() => api.stats(groupId), groupId);
  const [open, setOpen] = useState('');
  if (!data) return error ? <Problem text={error} retry={reload} /> : <Loading />;
  const shown = open || userId;
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <Panel>
        <h2 className="race-title mb-2 text-2xl">{tr`Pilotos`}</h2>
        <ul>
          {data.map((s, i) => (
            <li key={s.user_id} className="border-b border-line py-2">
              <button type="button" aria-expanded={shown === s.user_id} onClick={() => setOpen(shown === s.user_id ? 'nadie' : s.user_id)} className="flex w-full items-center gap-3 text-left">
                <span className="race-title w-7 text-xl text-rojo">{i + 1}</span>
                <span className="race-label flex-1 truncate">{s.display_name}</span>
                <span className="race-label text-sm text-white/60">{s.titles > 0 ? `${s.titles} ${s.titles === 1 ? tr`título` : tr`títulos`}` : `${number(Number(s.km))} km`}</span>
              </button>
              {shown === s.user_id && <Pilot s={s} />}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-white/50">{tr`Cuentan las carreras compartidas con esta sala. Títulos y podios, de campeonatos finalizados.`}</p>
      </Panel>
      <div className="grid gap-4">
        <Rival />
        <Duel groupId={groupId} pilots={data} />
        <History groupId={groupId} />
      </div>
    </div>
  );
}
