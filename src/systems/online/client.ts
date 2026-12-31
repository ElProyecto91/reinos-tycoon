import type { SupabaseClient } from '@supabase/supabase-js';

// Dirección y clave pública: van en el navegador por diseño. Lo que protege los datos son las
// políticas RLS y las funciones de supabase/migrations. La clave secreta nunca debe estar aquí.
const URL = import.meta.env.VITE_SUPABASE_URL ?? 'https://tkmfzydpgqtipknzqbdt.supabase.co';
const KEY = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_dqR8gmdXxBX7I0EmQU12Ng_2nAcoWKC';

export const SESSION_KEY = 'rc-auth';
let client: Promise<SupabaseClient> | null = null;

/** La biblioteca se descarga solo si hay sesión o se abre la parte online. */
export function supabase(): Promise<SupabaseClient> {
  client ??= import('@supabase/supabase-js')
    .then(({ createClient }) => createClient(URL, KEY, { auth: { storageKey: SESSION_KEY, detectSessionInUrl: false } }))
    .catch((e: unknown) => {
      client = null;
      throw e;
    });
  return client;
}

export function hasSavedSession() {
  try {
    return !!localStorage.getItem(SESSION_KEY);
  } catch {
    return false;
  }
}
