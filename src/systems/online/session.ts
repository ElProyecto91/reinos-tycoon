import { create } from 'zustand';
import { useSettings } from '../../stores/settings';
import { storage } from '../persistence/storage';
import { hasSavedSession, supabase } from './client';
import { isNetworkError } from './errors';
import { startPresence } from './presence';
import { listenNotices, pushOff } from './push';
import { syncPending } from './sync';

export interface Group {
  id: string;
  name: string;
  role: 'admin' | 'jugador';
}

interface Identity {
  userId: string;
  name: string;
  groups: Group[];
  groupId: string | null;
  /** Dueño del juego: ve el panel de administración y puede crear salas sueltas, sin liga. */
  owner: boolean;
}

interface Online extends Identity {
  status: 'cargando' | 'fuera' | 'dentro';
}

const NOBODY: Identity = { userId: '', name: '', groups: [], groupId: null, owner: false };
const KEY = 'online';

// La última identidad conocida permite correr sin conexión y dejar el tiempo a nombre de quien toca.
const cached = hasSavedSession() ? storage.load<Identity | null>(KEY, null) : null;

export const useOnline = create<Online>(() => ({
  ...NOBODY,
  ...cached,
  status: cached ? 'dentro' : hasSavedSession() ? 'cargando' : 'fuera',
}));

export const activeGroup = (s: Online) => s.groups.find((g) => g.id === s.groupId) ?? null;

function setIdentity(i: Identity) {
  storage.save(KEY, i);
  useOnline.setState({ ...i, status: 'dentro' });
}

export function selectGroup(groupId: string) {
  const { userId, name, groups, owner } = useOnline.getState();
  setIdentity({ userId, name, groups, owner, groupId });
}

function forget() {
  storage.save(KEY, null);
  useOnline.setState({ ...NOBODY, status: 'fuera' });
}

/** Vuelve a leer del servidor quién soy y en qué salas estoy. */
export async function refreshIdentity(preferred?: string | null) {
  const db = await supabase();
  const { data, error } = await db.auth.getSession();
  const user = data.session?.user;
  if (!user) {
    // Sin red no se puede renovar la sesión, pero sigue guardada.
    if (error && isNetworkError(error) && hasSavedSession()) throw error;
    forget();
    return;
  }
  const [profile, members, owner] = await Promise.all([
    db.from('profiles').select('display_name').eq('id', user.id).single(),
    db.from('group_members').select('role, private_groups(id, name)').eq('user_id', user.id).order('joined_at'),
    db.rpc('can_create_group'),
  ]);
  const failed = profile.error ?? members.error ?? owner.error;
  if (failed) throw failed;
  const rows = members.data as unknown as { role: Group['role']; private_groups: { id: string; name: string } }[];
  const groups = rows.map((r) => ({ ...r.private_groups, role: r.role }));
  const wanted = preferred ?? useOnline.getState().groupId;
  const name = profile.data!.display_name as string;
  setIdentity({ userId: user.id, name, groups, owner: owner.data as boolean, groupId: groups.find((g) => g.id === wanted)?.id ?? groups[0]?.id ?? null });
  if (useSettings.getState().player !== name) useSettings.getState().set({ player: name });
}

/** Cambia el pase de un solo uso por la sesión de este dispositivo. */
export async function enter(token: string) {
  const db = await supabase();
  const { error } = await db.auth.verifyOtp({ type: 'magiclink', token_hash: token });
  if (error) throw error;
  // La cuenta vive aquí: se pide al navegador que no la borre para hacer sitio.
  void navigator.storage?.persist?.().catch(() => {});
  await refreshIdentity();
  void syncPending();
}

export async function signOut() {
  const db = await supabase();
  // Quien se va deja de recibir avisos aquí; si no hay red, que no le impida salir.
  await pushOff().catch(() => {});
  await db.auth.signOut({ scope: 'local' });
  forget();
}

export async function rename(name: string) {
  const db = await supabase();
  const { error } = await db.from('profiles').update({ display_name: name.trim(), updated_at: new Date().toISOString() }).eq('id', useOnline.getState().userId);
  if (error) throw error;
  await refreshIdentity();
}

/** Al arrancar: recupera la sesión y envía lo que quedó pendiente. Sin sesión no toca la red. */
export function startOnline() {
  if (hasSavedSession()) {
    void refreshIdentity()
      .catch(() => {
        if (useOnline.getState().status === 'cargando') useOnline.setState({ status: 'fuera' });
      })
      .then(() => syncPending());
  }
  listenNotices();
  startPresence(() => useOnline.getState().status === 'dentro');
  window.addEventListener('online', () => void syncPending());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void syncPending();
  });
}
