import { useState, type FormEvent } from 'react';
import { go } from '../../app/router';
import { Button, LanguageLink, Panel, Screen } from '../../components/ui';
import { DEFAULT_PLAYER, useSettings } from '../../stores/settings';
import { claimEntry, preview, redeem, signUp } from '../../systems/online/api';
import { leagues } from '../../systems/online/league';
import { enter, refreshIdentity, useOnline } from '../../systems/online/session';
import { Field, Loading, Problem, SEEN, useAction, useLoad } from './kit';
import { tr } from '../../i18n';

const send = (fn: () => void) => (e: FormEvent) => {
  e.preventDefault();
  fn();
};

/** El nombre que ya se usa en el juego, si se ha cambiado el de serie. */
export function usePilotName() {
  const player = useSettings((s) => s.player);
  return useState(player === DEFAULT_PLAYER ? '' : player);
}

/** Tras entrar en una sala, directo a su liga si solo hay una en juego. */
async function landing(group: string) {
  const open = (await leagues()).filter((l) => l.group_id === group && l.status === 'activa');
  return open.length === 1 ? `liga/${open[0].id}` : 'sala';
}

/** Para quien abre el juego instalado, que en iPhone no comparte sesión con el navegador. */
function PasteLink() {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const open = () => {
    const found = /#((?:invitacion|entrar)\/[0-9A-Za-z_-]+)/.exec(text);
    setBad(!found);
    if (found) go(found[1]);
  };
  return (
    <form onSubmit={send(open)}>
      <Field label={tr`Pega aquí el enlace`} required value={text} onChange={(e) => setText(e.target.value)} />
      <Problem text={bad ? tr`Eso no parece un enlace de Rally Canarias.` : ''} />
      <Button type="submit" tone="ghost" className="!py-2">{tr`Abrir`}</Button>
    </form>
  );
}

/** Pantalla sin sesión: crear una liga o entrar con un enlace. */
export function Door() {
  return (
    <Screen title={tr`Ligas`} kicker={tr`Con tu gente`}>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <h2 className="race-title mb-1 text-3xl">{tr`Crea la tuya`}</h2>
          <p className="mb-4 text-white/75">{tr`Un tramo corto distinto cada día y tres intentos por piloto. Pones un nombre, eliges los días y mandas el enlace. Sin correo ni contraseña.`}</p>
          <Button onClick={() => go('nueva-liga')}>{tr`Crear liga`}</Button>
        </Panel>
        <Panel>
          <h2 className="race-title mb-1 text-3xl">{tr`¿Te han invitado?`}</h2>
          <p className="mb-3 text-white/75">{tr`Abre el enlace en este dispositivo. Si ya corrías en otro, crea allí tu enlace personal, en «Mi cuenta», y ábrelo aquí.`}</p>
          <PasteLink />
        </Panel>
      </div>
    </Screen>
  );
}

/** #invitacion/<código> */
export function Invitation({ code }: { code: string }) {
  const { status, name: me } = useOnline();
  const inside = status === 'dentro';
  const [name, setName] = usePilotName();
  const { data, error: closed, reload } = useLoad(() => preview(code), code);
  const { busy, error, run } = useAction();

  const join = () => {
    let to = 'sala';
    void run(async () => {
      const wasOwner = useOnline.getState().owner;
      if (inside) await refreshIdentity(await redeem(code));
      else await enter(await signUp(name.trim(), code));
      const { groupId, owner } = useOnline.getState();
      if (owner && !wasOwner) to = 'admin';
      else if (groupId) to = await landing(groupId).catch(() => 'sala');
    }).then((ok) => ok && go(to));
  };

  const title = data?.name ?? tr`Invitación`;
  return (
    <Screen title={title} kicker={data?.host ? tr`${data.host} te invita` : 'Rally Canarias'}>
      <Panel className="max-w-lg">
        <LanguageLink />
        {!data && !closed && <Loading />}
        {data?.name && (
          <p className="mb-4 text-white/75">{data.league ? tr`Liga de ${data.days} días: un tramo corto cada día, tres intentos y gana el mejor tiempo.` : tr`Sala privada con campeonatos y ligas.`} {data.players === 1 ? tr`Ya hay una persona dentro.` : tr`Ya hay ${data.players} personas dentro.`}</p>
        )}
        {inside ? (
          <>
            {/* Quien ya está dentro puede volver con un enlace agotado. */}
            <Problem text={error || (data ? '' : closed)} />
            {(data || closed) && <Button onClick={join} disabled={busy}>{busy ? tr`Entrando…` : tr`Entrar como ${me}`}</Button>}
          </>
        ) : data ? (
          <form onSubmit={send(join)}>
            <Field label={tr`Tu nombre de piloto`} required maxLength={20} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} hint={tr`Es lo único que hace falta. Lo verá el resto. ${tr(SEEN)}`} />
            <Problem text={error} />
            <Button type="submit" disabled={busy || !name.trim()}>{busy ? tr`Entrando…` : tr`Entrar`}</Button>
          </form>
        ) : <Problem text={closed} retry={reload} />}
      </Panel>
    </Screen>
  );
}

/** #entrar/<código>: la misma cuenta en otro dispositivo. Espera al botón para no gastar el enlace al previsualizarlo. */
export function Enter({ code }: { code: string }) {
  const { status, name } = useOnline();
  const { busy, error, run } = useAction();
  return (
    <Screen title={tr`Entrar aquí`} kicker={tr`Enlace personal`}>
      <Panel className="max-w-lg">
        <p className="mb-3 text-white/75">{tr`Este dispositivo quedará con tu cuenta: tus ligas, tu garaje y tus créditos. El enlace vale una sola vez; el otro dispositivo sigue como estaba.`}</p>
        {status === 'dentro' && <p className="mb-3 text-ambar">{tr`Ahora mismo aquí está`}{' '}<b>{name}</b>{tr`. Al seguir, dejará de estarlo.`}</p>}
        <Problem text={error} />
        <Button disabled={busy} onClick={() => void run(async () => enter(await claimEntry(code))).then((ok) => ok && go('sala'))}>{busy ? tr`Entrando…` : tr`Entrar en este dispositivo`}</Button>
      </Panel>
    </Screen>
  );
}
