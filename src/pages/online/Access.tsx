import { useState, type FormEvent } from 'react';
import { go } from '../../app/router';
import { Button, Panel, Screen } from '../../components/ui';
import { redeem, resetPassword, signUp } from '../../systems/online/api';
import { refreshIdentity, signIn, useOnline } from '../../systems/online/session';
import { Field, Problem, useAction } from './kit';

const send = (fn: () => void) => (e: FormEvent) => {
  e.preventDefault();
  fn();
};

export function SignIn({ onDone }: { onDone?: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  return (
    <form onSubmit={send(() => void run(() => signIn(email, password)).then((ok) => ok && onDone?.()))}>
      <Field label="Correo" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label="Contraseña" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      <Problem text={error} />
      <Button type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</Button>
    </form>
  );
}

/** Pantalla sin sesión: entrar, o explicar que hace falta una invitación. */
export function Door() {
  return (
    <Screen title="Campeonatos" kicker="Sala privada">
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <h2 className="race-title mb-3 text-3xl">Entrar</h2>
          <SignIn />
        </Panel>
        <Panel>
          <h2 className="race-title mb-3 text-3xl">¿Aún no tienes cuenta?</h2>
          <p className="mb-3 text-white/75">Solo se entra con invitación. Pide el enlace a quien administra tu sala y ábrelo en este dispositivo: ahí mismo creas la cuenta.</p>
          <p className="text-sm text-white/50">Si has olvidado la contraseña, esa misma persona puede pedir un enlace para cambiarla. Todo lo demás del juego funciona sin cuenta.</p>
        </Panel>
      </div>
    </Screen>
  );
}

/** #invitacion/<código> */
export function Invitation({ code }: { code: string }) {
  const { status, name: me } = useOnline();
  const [existing, setExisting] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  const enter = () => void run(async () => refreshIdentity(await redeem(code))).then((ok) => ok && go('sala'));
  const create = () => void run(async () => {
    await signUp(code, name, email, password);
    await signIn(email, password);
  }).then((ok) => ok && go('sala'));

  return (
    <Screen title="Invitación" kicker="Sala privada">
      <Panel className="max-w-lg">
        {status === 'dentro' ? (
          <>
            <p className="mb-3">Has entrado como <b>{me}</b>.</p>
            <Problem text={error} />
            <Button onClick={enter} disabled={busy}>Unirme a la sala</Button>
          </>
        ) : existing ? (
          <>
            <SignIn />
            <button type="button" className="mt-4 text-sm underline" onClick={() => setExisting(false)}>Prefiero crear una cuenta</button>
          </>
        ) : (
          <form onSubmit={send(create)}>
            <h2 className="race-title mb-3 text-3xl">Crea tu cuenta</h2>
            <Field label="Nombre de piloto" required maxLength={20} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} hint="Lo verá el resto de la sala." />
            <Field label="Correo" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} hint="Solo sirve para entrar. No se envían mensajes ni lo ve nadie de la sala." />
            <Field label="Contraseña" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="Mínimo 8 caracteres. No reutilices la de otra web." />
            <Problem text={error} />
            <Button type="submit" disabled={busy}>{busy ? 'Creando…' : 'Crear cuenta y entrar'}</Button>
            <button type="button" className="mt-4 block text-sm underline" onClick={() => setExisting(true)}>Ya tengo cuenta</button>
          </form>
        )}
      </Panel>
    </Screen>
  );
}

/** #recuperar/<código> */
export function Recover({ code }: { code: string }) {
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  const save = () => void run(async () => {
    const { email } = await resetPassword(code, password);
    await signIn(email!, password);
  }).then((ok) => ok && go('sala'));
  return (
    <Screen title="Contraseña nueva" kicker="Sala privada">
      <Panel className="max-w-lg">
        <form onSubmit={send(save)}>
          <Field label="Contraseña nueva" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="Mínimo 8 caracteres." />
          <Problem text={error} />
          <Button type="submit" disabled={busy}>Guardar y entrar</Button>
        </form>
      </Panel>
    </Screen>
  );
}
