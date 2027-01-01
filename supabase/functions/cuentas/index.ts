// Altas y entradas sin correo ni contraseña. Se despliega sin verificar JWT porque quien llama aún no tiene cuenta:
// la autorización es el código del enlace (largo, aleatorio, con caducidad) o, para crear una liga, un tope diario por origen y otro general.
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

/** Pase de un solo uso que el navegador cambia por su sesión. No se envía ningún mensaje. */
async function pass(email: string) {
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  return reply(200, { token: link.data.properties.hashed_token });
}

/** Con código (invitación o dueño) entra en su sala; sin él, cuenta nueva para crear una liga. */
async function signUp(body: Record<string, unknown>, origin: string) {
  const code = text(body.code, 100);
  const name = text(body.name, 20);
  if (!name) return fail('nombre_no_valido');
  if (body.code !== undefined) {
    const { data: ok, error } = await db.rpc('signup_code_ok', { p_code: code });
    if (error) throw error;
    if (!ok) return fail('invitacion_no_valida');
  } else {
    const { error } = await db.rpc('open_signup', { p_origin: origin });
    if (error?.message === 'demasiadas_altas') return fail('demasiadas_altas');
    if (error) throw error;
  }
  // Supabase exige un identificador con forma de correo: este es interno, no existe ni recibe nada.
  const email = `${crypto.randomUUID()}@piloto.rally-canarias.invalid`;
  const created = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: name } });
  if (created.error) throw created.error;
  if (body.code !== undefined) {
    const claim = await db.rpc('signup_claim', { p_code: code, p_user: created.data.user.id });
    if (claim.error) {
      // Otra persona gastó la última plaza entre medias: no se deja una cuenta suelta.
      await db.auth.admin.deleteUser(created.data.user.id);
      return fail(claim.error.message === 'grupo_completo' ? 'grupo_completo' : 'invitacion_no_valida');
    }
  }
  return await pass(email);
}

/** Enlace de entrada: la misma cuenta en otro dispositivo. */
async function enter(body: Record<string, unknown>) {
  const claim = await db.rpc('recovery_claim', { p_code: text(body.code, 100) });
  if (claim.error) return fail('enlace_no_valido');
  const { data, error } = await db.auth.admin.getUserById(claim.data);
  if (error) throw error;
  return await pass(data.user.email!);
}

async function preview(body: Record<string, unknown>) {
  const { data, error } = await db.rpc('signup_preview', { p_code: text(body.code, 100) });
  if (error) throw error;
  return data ? reply(200, data) : fail('invitacion_no_valida');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return fail('metodo_no_valido', 405);
  try {
    const body = await req.json();
    // Una versión antigua de la aplicación, que aún pedía correo: se rechaza sin gastar la invitación.
    if (body?.email !== undefined || body?.password !== undefined) return fail('version_antigua');
    if (body?.action === 'alta') return await signUp(body, req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? '');
    if (body?.action === 'entrar') return await enter(body);
    if (body?.action === 'mirar') return await preview(body);
    return fail('accion_no_valida');
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'error');
    return fail('error_del_servidor', 500);
  }
});
