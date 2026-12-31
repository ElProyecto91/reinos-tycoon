// Altas por invitación y cambio de contraseña con enlace. Se despliega sin verificar JWT porque
// quien llama aún no tiene cuenta: la autorización es el código, largo, aleatorio y con caducidad.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
const db = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => reply(status, { error });
const text = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v.trim() : '');

async function signUp(body: Record<string, unknown>) {
  const code = text(body.code, 100);
  const email = text(body.email, 200).toLowerCase();
  const name = text(body.name, 20);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!name) return fail('nombre_no_valido');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('correo_no_valido');
  if (password.length < 8 || password.length > 72) return fail('contrasena_corta');
  const { data: ok, error } = await db.rpc('signup_code_ok', { p_code: code });
  if (error) throw error;
  if (!ok) return fail('invitacion_no_valida');
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: name } });
  if (created.error) {
    if (created.error.code === 'email_exists') return fail('correo_en_uso');
    if (created.error.code === 'weak_password') return fail('contrasena_debil');
    throw created.error;
  }
  const claim = await db.rpc('signup_claim', { p_code: code, p_user: created.data.user.id });
  if (claim.error) {
    // Otra persona gastó la última plaza entre medias: no se deja una cuenta suelta.
    await db.auth.admin.deleteUser(created.data.user.id);
    return fail(claim.error.message === 'grupo_completo' ? 'grupo_completo' : 'invitacion_no_valida');
  }
  return reply(200, { ok: true });
}

async function recover(body: Record<string, unknown>) {
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 72) return fail('contrasena_corta');
  const claim = await db.rpc('recovery_claim', { p_code: text(body.code, 100) });
  if (claim.error) return fail('enlace_no_valido');
  const updated = await db.auth.admin.updateUserById(claim.data, { password });
  if (updated.error) throw updated.error;
  return reply(200, { ok: true, email: updated.data.user.email });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return fail('metodo_no_valido', 405);
  try {
    const body = await req.json();
    if (body?.action === 'alta') return await signUp(body);
    if (body?.action === 'recuperar') return await recover(body);
    return fail('accion_no_valida');
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'error');
    return fail('error_del_servidor', 500);
  }
});
