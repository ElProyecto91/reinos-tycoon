import { useState } from 'react';
import { go } from '../../app/router';
import { Button, Choice, Panel, Screen } from '../../components/ui';
import * as api from '../../systems/online/api';
import { leagues } from '../../systems/online/league';
import { activeGroup, refreshIdentity, rename, selectGroup, signOut, useOnline, type Group } from '../../systems/online/session';
import { Chat } from './Chat';
import { Stats } from './Stats';
import { Door } from './Access';
import { day, Field, Loading, Problem, SEEN, ShareLink, Small, useAction, useLoad } from './kit';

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

function Leagues() {
  const { groups, userId } = useOnline();
  const { data, error, reload } = useLoad(leagues, userId);
  const room = (l: { group_id: string; name: string }) => groups.find((g) => g.id === l.group_id)?.name;
  return (
    <Panel>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="py-6 text-center text-white/50">Todavía no estás en ninguna liga. Crea una y manda el enlace, o abre el que te hayan pasado.</p>}
      <ul className="grid gap-2">
        {data?.map((l) => (
          <li key={l.id}>
            <button type="button" onClick={() => go(`liga/${l.id}`)} className="flex w-full items-center gap-3 bg-white/6 px-4 py-3 text-left hover:bg-white/12">
              <span className="flex-1"><span className="race-title block text-2xl">{l.name}</span>{room(l) && !l.name.startsWith(room(l)!) && <span className="text-xs text-white/50">{room(l)}</span>}</span>
              <span className={`race-label text-sm ${LEAGUE[l.status][1]}`}>{LEAGUE[l.status][0]}</span>
            </button>
          </li>
        ))}
      </ul>
      <Button className="mt-4" onClick={() => go('nueva-liga')}>Crear liga</Button>
    </Panel>
  );
}

function Invite({ group }: { group: Group }) {
  const [uses, setUses] = useState(10);
  const [hours, setHours] = useState(168);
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
      {code && <ShareLink page="invitacion" code={code} message={`Te invito a «${group.name}» en Rally Canarias`} text="Quien tenga este enlace puede entrar en la sala." onClose={() => setCode('')} />}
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
  const { userId } = useOnline();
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
        {recovery && <ShareLink page="entrar" code={recovery.code} message={`${recovery.name}, con este enlace vuelves a entrar en Rally Canarias`} text={`Mándaselo solo a ${recovery.name}: quien lo abra entra con su cuenta. Vale 24 horas y un solo uso, y queda anunciado en la charla.`} onClose={() => setRecovery(null)} />}
        <ul className="grid gap-2">
          {data?.map((m) => (
            <li key={m.user_id} className="border-b border-line pb-2">
              <div className="race-label text-lg">{m.profiles.display_name}{m.user_id === userId && <span className="text-white/40"> (tú)</span>}{m.role === 'admin' && <span className="ml-2 text-sm text-ambar">Admin</span>}</div>
              {admin && m.user_id !== userId && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Small disabled={act.busy} onClick={() => change(() => api.setRole(group.id, m.user_id, m.role === 'admin' ? 'jugador' : 'admin'))}>{m.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</Small>
                  <Small disabled={act.busy} onClick={() => void act.run(async () => setRecovery({ code: await api.entryLink(m.user_id), name: m.profiles.display_name }))}>Ha perdido el acceso</Small>
                  <Small danger disabled={act.busy} onClick={() => { if (window.confirm(`¿Expulsar a ${m.profiles.display_name}? Dejará de ver el grupo y sus ligas; sus tiempos se conservan.`)) change(() => api.expel(group.id, m.user_id)); }}>Expulsar</Small>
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
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  const leave = () => {
    if (window.confirm('Tu cuenta solo está en este dispositivo. Si sales sin haber guardado un enlace personal, perderás tu garaje y tus créditos. ¿Salir?')) void run(signOut);
  };
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <Panel>
        <form onSubmit={(e) => { e.preventDefault(); void run(() => rename(draft)); }}>
          <Field label="Nombre de piloto" required maxLength={20} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <Problem text={error} />
          <Button type="submit" disabled={busy || !draft.trim() || draft.trim() === name}>Guardar</Button>
        </form>
        {owner ? <Button tone="ghost" className="mt-4 !py-2" onClick={() => go('admin')}>Administración</Button> : <p className="mt-4 text-xs text-white/50">{SEEN}</p>}
        <button type="button" className="mt-6 block text-sm underline" disabled={busy} onClick={leave}>Salir de este dispositivo</button>
      </Panel>
      <Panel>
        <h2 className="race-title mb-1 text-2xl">Tu enlace personal</h2>
        <p className="mb-3 text-white/75">No hay contraseña: tu cuenta está en este dispositivo. Con este enlace entras también en otro móvil, en el ordenador o en el juego instalado, y la recuperas si se borran los datos.</p>
        {code ? <ShareLink page="entrar" code={code} message="Mi enlace personal de Rally Canarias (no reenviar)" text="Es solo tuyo: quien lo abra entra como tú. Vale 30 días y un solo uso." onClose={() => setCode('')} />
          : <Button disabled={busy} onClick={() => void run(async () => setCode(await api.entryLink()))}>Crear mi enlace</Button>}
      </Panel>
      {owner && <Panel><h2 className="race-title mb-3 text-2xl">Sala sin liga</h2><NewRoom /></Panel>}
    </div>
  );
}

type Tab = 'ligas' | 'campeonatos' | 'charla' | 'marcas' | 'pilotos' | 'cuenta';

export default function Room() {
  const online = useOnline();
  const group = activeGroup(online);
  const [tab, setTab] = useState<Tab>('ligas');
  if (online.status === 'cargando') return <Screen title="Ligas" kicker="Con tu gente"><Loading /></Screen>;
  if (online.status === 'fuera') return <Door />;
  const tabs: [Tab, string][] = [['ligas', 'Ligas'], ...(group ? [['campeonatos', 'Campeonatos'], ['charla', 'Charla'], ['marcas', 'Estadísticas'], ['pilotos', 'Pilotos']] as [Tab, string][] : []), ['cuenta', 'Mi cuenta']];
  const inRoom = group && tab !== 'ligas' && tab !== 'cuenta';
  return (
    <Screen title={inRoom ? group.name : tab === 'cuenta' ? 'Mi cuenta' : 'Ligas'} kicker={`Hola, ${online.name}`}>
      <Choice label="Ver" value={tab} options={tabs} onChange={setTab} />
      {inRoom && online.groups.length > 1 && <Choice label="Grupo" value={group.id} options={online.groups.map((g) => [g.id, g.name])} onChange={selectGroup} />}
      {tab === 'cuenta' ? <Account /> : !inRoom ? <Leagues /> : tab === 'campeonatos' ? <Championships key={group.id} group={group} /> : tab === 'charla' ? <Chat key={group.id} groupId={group.id} admin={group.role === 'admin'} title="Charla" /> : tab === 'marcas' ? <Stats key={group.id} groupId={group.id} /> : <Members key={group.id} group={group} />}
    </Screen>
  );
}
