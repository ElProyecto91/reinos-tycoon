import { useState } from 'react';
import { go } from '../../app/router';
import { Button, Choice, Panel, Screen } from '../../components/ui';
import * as api from '../../systems/online/api';
import { leagues } from '../../systems/online/league';
import { activeGroup, refreshIdentity, rename, selectGroup, signOut, useOnline, type Group } from '../../systems/online/session';
import { Chat } from './Chat';
import { Stats } from './Stats';
import { Door } from './Access';
import { day, Field, Loading, Problem, ShareLink, Small, useAction, useLoad } from './kit';

const STATUS = { borrador: ['Borrador', 'text-white/50'], publicado: ['En juego', 'text-emerald-400'], finalizado: ['Finalizado', 'text-ambar'] } as const;

function Championships({ group }: { group: Group }) {
  const { data, error, reload } = useLoad(() => api.championships(group.id), group.id);
  return (
    <Panel>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="py-6 text-center text-white/50">{group.role === 'admin' ? 'Todavía no hay campeonatos. Crea el primero.' : 'Todavía no hay ningún campeonato publicado.'}</p>}
      <ul className="grid gap-2">
        {data?.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => go(`campeonato/${c.id}`)} className="flex w-full items-center gap-3 bg-white/6 px-4 py-3 text-left hover:bg-white/12">
              <span className="race-title flex-1 text-2xl">{c.name}</span>
              <span className={`race-label text-sm ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span>
            </button>
          </li>
        ))}
      </ul>
      {group.role === 'admin' && <Button className="mt-4" onClick={() => go('nuevo-campeonato')}>Crear campeonato</Button>}
    </Panel>
  );
}

const LEAGUE = { activa: ['En juego', 'text-emerald-400'], finalizada: ['Finalizada', 'text-ambar'], cancelada: ['Cancelada', 'text-white/50'] } as const;

function Leagues({ group }: { group: Group }) {
  const { data, error, reload } = useLoad(() => leagues(group.id), group.id);
  return (
    <Panel>
      <p className="mb-3 text-sm text-white/65">Un tramo corto distinto cada día, tres intentos por piloto, taller en tiempo real y premios para mejorar el coche.</p>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="py-6 text-center text-white/50">{group.role === 'admin' ? 'Todavía no hay ligas. Crea la primera.' : 'Todavía no hay ninguna liga.'}</p>}
      <ul className="grid gap-2">
        {data?.map((l) => (
          <li key={l.id}>
            <button type="button" onClick={() => go(`liga/${l.id}`)} className="flex w-full items-center gap-3 bg-white/6 px-4 py-3 text-left hover:bg-white/12">
              <span className="race-title flex-1 text-2xl">{l.name}</span>
              <span className={`race-label text-sm ${LEAGUE[l.status][1]}`}>{LEAGUE[l.status][0]}</span>
            </button>
          </li>
        ))}
      </ul>
      {group.role === 'admin' && <Button className="mt-4" onClick={() => go('nueva-liga')}>Crear liga</Button>}
    </Panel>
  );
}

function Invite({ group }: { group: Group }) {
  const [uses, setUses] = useState(1);
  const [hours, setHours] = useState(72);
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  const { data, error: loadError, reload } = useLoad(() => api.invitations(group.id), group.id);
  return (
    <Panel>
      <h2 className="race-title mb-3 text-2xl">Invitar</h2>
      <Choice label="Personas que podrán usar el enlace" value={uses} options={[[1, '1'], [5, '5'], [10, '10'], [25, '25']]} onChange={setUses} />
      <Choice label="Caduca en" value={hours} options={[[24, '1 día'], [72, '3 días'], [168, '1 semana']]} onChange={setHours} />
      <Problem text={error || loadError} />
      <Button disabled={busy} onClick={() => void run(async () => { setCode(await api.createInvitation(group.id, uses, hours)); reload(); })}>Crear enlace</Button>
      {code && <ShareLink page="invitacion" code={code} text="Quien tenga este enlace puede entrar en la sala." onClose={() => setCode('')} />}
      {!!data?.length && (
        <ul className="mt-4 grid gap-1.5">
          {data.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">{i.uses} de {i.max_uses} usos · caduca {day(i.expires_at)}</span>
              <Small danger disabled={busy} onClick={() => void run(async () => { await api.revokeInvitation(i.id); reload(); })}>Revocar</Small>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Members({ group }: { group: Group }) {
  const { userId, owner } = useOnline();
  const { data, error, reload } = useLoad(() => api.members(group.id), group.id);
  const act = useAction();
  const [recovery, setRecovery] = useState<{ code: string; name: string } | null>(null);
  const admin = group.role === 'admin';
  const change = (fn: () => Promise<unknown>) => void act.run(async () => { await fn(); reload(); });
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <Panel>
        <h2 className="race-title mb-3 text-2xl">Pilotos {data && <span className="text-white/40">{data.length} de 50</span>}</h2>
        <Problem text={error || act.error} retry={error ? reload : undefined} />
        {!data && !error && <Loading />}
        {recovery && <ShareLink page="recuperar" code={recovery.code} text={`Enlace para que ${recovery.name} ponga una contraseña nueva. Vale 24 horas y un solo uso.`} onClose={() => setRecovery(null)} />}
        <ul className="grid gap-2">
          {data?.map((m) => (
            <li key={m.user_id} className="border-b border-line pb-2">
              <div className="race-label text-lg">{m.profiles.display_name}{m.user_id === userId && <span className="text-white/40"> (tú)</span>}{m.role === 'admin' && <span className="ml-2 text-sm text-ambar">Admin</span>}</div>
              {admin && m.user_id !== userId && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Small disabled={act.busy} onClick={() => change(() => api.setRole(group.id, m.user_id, m.role === 'admin' ? 'jugador' : 'admin'))}>{m.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</Small>
                  {owner && <Small disabled={act.busy} onClick={() => void act.run(async () => setRecovery({ code: await api.createRecovery(m.user_id), name: m.profiles.display_name }))}>Contraseña nueva</Small>}
                  <Small danger disabled={act.busy} onClick={() => { if (window.confirm(`¿Expulsar a ${m.profiles.display_name}? Dejará de ver la sala; sus tiempos se conservan.`)) change(() => api.expel(group.id, m.user_id)); }}>Expulsar</Small>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      {admin && <Invite group={group} />}
    </div>
  );
}

function NewRoom() {
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run(async () => refreshIdentity(await api.createGroup(name))).then((ok) => ok && setName('')); }}>
      <Field label="Nombre de la sala" required minLength={3} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <Problem text={error} />
      <Button type="submit" disabled={busy}>Crear sala</Button>
    </form>
  );
}

function Account() {
  const { name, owner } = useOnline();
  const [draft, setDraft] = useState(name);
  const { busy, error, run } = useAction();
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <Panel>
        <form onSubmit={(e) => { e.preventDefault(); void run(() => rename(draft)); }}>
          <Field label="Nombre de piloto" required maxLength={20} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <Problem text={error} />
          <Button type="submit" disabled={busy || !draft.trim() || draft.trim() === name}>Guardar</Button>
        </form>
        <Button tone="ghost" className="mt-6" disabled={busy} onClick={() => void run(signOut)}>Cerrar sesión</Button>
      </Panel>
      {owner && <Panel><h2 className="race-title mb-3 text-2xl">Otra sala</h2><NewRoom /></Panel>}
    </div>
  );
}

export default function Room() {
  const online = useOnline();
  const group = activeGroup(online);
  const [tab, setTab] = useState<'ligas' | 'campeonatos' | 'charla' | 'marcas' | 'pilotos' | 'cuenta'>('ligas');
  if (online.status === 'cargando') return <Screen title="Campeonatos" kicker="Sala privada"><Loading /></Screen>;
  if (online.status === 'fuera') return <Door />;
  if (!group) {
    return (
      <Screen title="Campeonatos" kicker={`Hola, ${online.name}`}>
        <Panel className="max-w-lg">
          {online.owner ? <><p className="mb-4 text-white/75">Crea tu sala. Después podrás invitar a tu grupo.</p><NewRoom /></> : <p>No estás en ninguna sala. Pide una invitación y ábrela en este dispositivo.</p>}
          <button type="button" className="mt-6 text-sm underline" onClick={() => void signOut()}>Cerrar sesión</button>
        </Panel>
      </Screen>
    );
  }
  return (
    <Screen title={group.name} kicker={`Sala privada · ${online.name}`}>
      {online.groups.length > 1 && <Choice label="Sala" value={group.id} options={online.groups.map((g) => [g.id, g.name])} onChange={selectGroup} />}
      <Choice label="Ver" value={tab} options={[['ligas', 'Ligas'], ['campeonatos', 'Campeonatos'], ['charla', 'Charla'], ['marcas', 'Estadísticas'], ['pilotos', 'Pilotos'], ['cuenta', 'Mi cuenta']]} onChange={setTab} />
      {tab === 'ligas' ? <Leagues key={group.id} group={group} /> : tab === 'campeonatos' ? <Championships key={group.id} group={group} /> : tab === 'charla' ? <Chat key={group.id} groupId={group.id} admin={group.role === 'admin'} title="Charla de la sala" /> : tab === 'marcas' ? <Stats key={group.id} groupId={group.id} /> : tab === 'pilotos' ? <Members key={group.id} group={group} /> : <Account />}
    </Screen>
  );
}
