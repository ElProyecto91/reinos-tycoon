import { useCallback, useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Button } from '../../components/ui';
import { errorText } from '../../systems/online/errors';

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

/** Vuelve a cargar cada pocos segundos mientras la pantalla está a la vista: así la clasificación va en directo. */
export function useLive(reload: () => void, seconds: number, on = true) {
  useEffect(() => {
    if (!on) return;
    const tick = () => { if (!document.hidden) reload(); };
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
      {text} {retry && <button type="button" className="underline" onClick={retry}>Reintentar</button>}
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

export const Loading = () => <p className="py-6 text-center text-white/50">Cargando…</p>;

/** Enlace que solo se puede ver una vez: en la base de datos queda únicamente su resumen. */
export function ShareLink({ page, code, text, onClose }: { page: string; code: string; text: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}${location.pathname}#${page}/${code}`;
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
      <p className="mb-2 text-sm">{text} <b>Cópialo ahora: no se puede volver a consultar.</b></p>
      <input readOnly aria-label="Enlace" value={url} onFocus={(e) => e.target.select()} className="mb-2 w-full border border-line bg-carbon px-2 py-1.5 text-sm" />
      <div className="flex flex-wrap gap-2">
        <Button className="!py-2" onClick={() => void copy()}>{copied ? 'Copiado' : 'Copiar enlace'}</Button>
        {'share' in navigator && <Button tone="ghost" className="!py-2" onClick={() => void navigator.share({ title: 'Rally Canarias', url }).catch(() => {})}>Compartir</Button>}
        <Button tone="ghost" className="!py-2" onClick={onClose}>Cerrar</Button>
      </div>
    </div>
  );
}

export const day = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
