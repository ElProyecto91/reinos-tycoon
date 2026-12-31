// Avisos en el móvil. Se despliega sin verificar JWT: la llama la propia base de datos y no acepta contenido de nadie.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { deliver, publicKey } from './reparto.ts';

const base = Deno.env.get('SUPABASE_URL')!;
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
const db = createClient(base, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as unknown;
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'metodo_no_valido' });
  try {
    const { action } = await req.json();
    if (action === 'clave') return reply(200, { key: await publicKey(rpc, `${base}/functions/v1/avisos`) });
    if (action === 'repartir') {
      await deliver(rpc, base);
      return reply(200, {});
    }
    return reply(400, { error: 'accion_no_valida' });
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'error');
    return reply(500, { error: 'error_del_servidor' });
  }
});
