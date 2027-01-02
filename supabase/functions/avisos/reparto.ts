// Qué se avisa y a quién. Aparte de index.ts para poder probarlo fuera de Supabase.
import { newKeys, send, type Device, type Keys } from './push.ts';

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<unknown>;
interface Notice { day_id: string; n: number; sprint_id: string; league: string; devices: Device[] }

/** La clave pública que necesita el navegador para apuntarse. La primera vez crea el par y recuerda dónde está esta función. */
export async function publicKey(rpc: Rpc, url: string) {
  const known = (await rpc('push_keys')) as Keys | null;
  if (known) return known.public;
  const fresh = await newKeys();
  return ((await rpc('push_keys', { p_public: fresh.public, p_private: fresh.private, p_url: url })) as Keys).public;
}

export const message = (n: Notice) => ({
  title: `${n.league}: habéis corrido todos`,
  body: `Jornada ${n.n} completa. Toca para ver la repetición con todos los coches a la vez.`,
  en: { title: `${n.league}: everyone has raced`, body: `Day ${n.n} complete. Tap to watch the replay with every car at once.` },
  url: `#jornada/${n.day_id}`,
  tag: `jornada-${n.day_id}`,
});

/** Reparte lo pendiente. No recibe nada de quien llama: llamarla de más no envía nada de más. */
export async function deliver(rpc: Rpc, subject: string, post: typeof fetch = fetch, wait = 1500) {
  const keys = (await rpc('push_keys')) as Keys | null;
  if (!keys) return 0;
  let sent = 0;
  for (const notice of (await rpc('push_claim')) as Notice[]) {
    let left = notice.devices;
    const gone: string[] = [];
    let arrived = 0;
    for (let round = 0; round < 3 && left.length; round++) {
      if (round) await new Promise((r) => setTimeout(r, wait * round));
      const results = await Promise.all(left.map((d) => send(d, message(notice), keys, subject, post)));
      arrived += results.filter((r) => r === 'ok').length;
      gone.push(...left.filter((_, i) => results[i] === 'adios').map((d) => d.endpoint));
      left = left.filter((_, i) => results[i] === 'fallo');
    }
    // Si no ha llegado a nadie, queda pendiente para la próxima vez; si ha llegado a alguien, no se repite.
    if (arrived || !left.length) await rpc('push_done', { p_day: notice.day_id, p_gone: gone });
    sent += arrived;
  }
  return sent;
}
