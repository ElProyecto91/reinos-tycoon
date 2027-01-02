import { useCallback, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Button } from '../../components/ui';
import { errorText } from '../../systems/online/errors';
import { locale, tr } from '../../i18n';

/** Carga datos y permite repetir la carga tras un cambio. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key, data: null, error: '' });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then(
      (data) => alive && setState({ key, data, error: '' }),
      (e: unknown) => alive && setState((s) => ({ key, data: s.key === key ? s.data : null, error: errorText(e) })),
    );
    return () => { alive = false; };
    // "key" identifica lo que se carga; la función cambia en cada dibujado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn]);
  const reload = useCallback(() => setTurn((t) => t + 1), []);
  return { data: state.key === key ? state.data : null, error: state.key === key ? state.error : '', reload };
}

/**
 * Vuelve a cargar cada pocos segundos mientras la pantalla está a la vista: así la clasificación va en directo.
 * Con `mark` (un resumen de lo que hay en el servidor, o nulo si no se sabe) solo descarga cuando algo ha cambiado: la cuota gratuita es limitada.
 */
export function useLive(reload: () => void, seconds: number, on = true, mark?: () => Promise<string | null>) {
  const look = useRef(mark);
  const seen = useRef<string | null>(null);
  useEffect(() => { look.current = mark; });
  useEffect(() => {
    if (!on) return;
    const tick = async () => {
      if (document.hidden) return;
      const now = (await look.current?.().catch(() => null)) ?? null;
      if (now !== null && now === seen.current) return;
      seen.current = now;
      reload();
    };
    const timer = setInterval(tick, seconds * 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [reload, seconds, on]);
}

/** Ejecuta una acción mostrando que está en marcha y, si falla, por qué. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function Problem({ text, retry }: { text: string; retry?: () => void }) {
  if (!text) return null;
  return (
    <div role="alert" className="my-3 border-l-4 border-rojo bg-rojo/10 px-3 py-2 text-sm">
      {text} {retry && <button type="button" className="underline" onClick={retry}>{tr`Reintentar`}</button>}
    </div>
  );
}

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="mb-3 block">
      <span className="race-label mb-1 block text-sm text-white/60">{label}</span>
      <input {...props} className="w-full border border-line bg-carbon px-3 py-2 text-lg" />
      {hint && <span className="mt-1 block text-xs text-white/50">{hint}</span>}
    </label>
  );
}

export function Small({ children, danger, ...props }: { children: ReactNode; danger?: boolean; onClick: () => void; disabled?: boolean }) {
  return <button type="button" {...props} className={`race-label px-2.5 py-1.5 text-sm disabled:opacity-40 ${danger ? 'bg-rojo/20 text-rojo hover:bg-rojo/30' : 'bg-white/8 hover:bg-white/15'}`}>{children}</button>;
}

/** Se dice antes de crear la cuenta y en «Mi cuenta». */
export const SEEN = 'Quien lleva el juego ve cuándo te conectas y qué tramo corres.';

export const Loading = () => <p className="py-6 text-center text-white/50">{tr`Cargando…`}</p>;

export const linkTo = (page: string, code: string) => `${location.origin}${location.pathname}#${page}/${code}`;

/** Enlace para compartir. `message` acompaña al enlace al mandarlo; `once` avisa de que no se podrá volver a ver. */
export function ShareLink({ page, code, text, message = 'Rally Canarias', once = true, onClose }: { page: string; code: string; text: string; message?: string; once?: boolean; onClose?: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = linkTo(page, code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="my-3 border border-ambar/60 bg-ambar/10 p-3">
      <p className="mb-2 text-sm">{text} {once && <b>{tr`Cópialo ahora: no se puede volver a consultar.`}</b>}</p>
      <input readOnly aria-label={tr`Enlace`} value={url} onFocus={(e) => e.target.select()} className="mb-2 w-full border border-line bg-carbon px-2 py-1.5 text-sm" />
      <div className="flex flex-wrap gap-2">
        <a className="cut race-title bg-rojo px-7 py-2 text-xl hover:brightness-110" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${message}\n${url}`)}`}>{tr`WhatsApp`}</a>
        <Button tone="ghost" className="!py-2" onClick={() => void copy()}>{copied ? tr`Copiado` : tr`Copiar enlace`}</Button>
        {'share' in navigator && <Button tone="ghost" className="!py-2" onClick={() => void navigator.share({ title: 'Rally Canarias', text: message, url }).catch(() => {})}>{tr`Otra aplicación`}</Button>}
        {onClose && <Button tone="ghost" className="!py-2" onClick={onClose}>{tr`Cerrar`}</Button>}
      </div>
    </div>
  );
}

export const day = (iso: string) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
