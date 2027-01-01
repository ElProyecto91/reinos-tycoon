import { useState } from 'react';
import { Button, Panel } from '../../components/ui';
import * as api from '../../systems/online/api';
import { useOnline } from '../../systems/online/session';
import { day, Loading, Problem, useAction, useLive, useLoad } from './kit';
import { tr } from '../../i18n';

/** Conversación de la sala o de un campeonato. */
export function Chat({ groupId, champId = null, admin, title }: { groupId: string; champId?: string | null; admin: boolean; title: string }) {
  const { userId } = useOnline();
  const { data, error, reload } = useLoad(() => api.comments(groupId, champId), `${groupId}:${champId}`);
  useLive(reload, 12, true, () => api.commentsMark(groupId, champId));
  const { busy, error: failed, run } = useAction();
  const [draft, setDraft] = useState('');
  const send = () => void run(async () => {
    await api.postComment(groupId, champId, draft);
    setDraft('');
    reload();
  });
  return (
    <Panel>
      <h2 className="race-title mb-3 text-2xl">{title}</h2>
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input aria-label={tr`Mensaje`} maxLength={300} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={tr`Escribe a tu gente…`} className="min-w-0 flex-1 border border-line bg-carbon px-3 py-2" />
        <Button type="submit" className="!px-5 !py-2" disabled={busy || !draft.trim()}>{tr`Enviar`}</Button>
      </form>
      <Problem text={failed || error} retry={error ? reload : undefined} />
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="py-4 text-center text-white/50">{tr`Nadie ha escrito todavía.`}</p>}
      <ul className="grid max-h-96 gap-2 overflow-y-auto">
        {data?.map((c) => (
          <li key={c.id} className={`px-3 py-2 ${c.user_id === userId ? 'ml-8 bg-rojo/15' : 'mr-8 bg-white/6'}`}>
            <div className="flex items-baseline gap-2 text-xs text-white/50">
              <span className="race-label text-sm text-white">{c.profiles.display_name}</span>{day(c.created_at)}
              {(admin || c.user_id === userId) && <button type="button" disabled={busy} className="ml-auto underline" onClick={() => void run(async () => { await api.deleteComment(c.id); reload(); })}>{tr`Borrar`}</button>}
            </div>
            <p className="break-words whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
