import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { go } from '../app/router';
import { tr } from '../i18n';
import { useSettings } from '../stores/settings';

export function Button({ tone = 'solid', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'solid' | 'ghost' }) {
  const tones = tone === 'solid' ? 'bg-rojo text-white hover:brightness-110' : 'bg-white/8 text-white hover:bg-white/15';
  return <button type="button" {...props} className={`cut race-title px-7 py-3 text-xl transition active:translate-y-px disabled:opacity-40 ${tones} ${className}`} />;
}

export function Screen({ title, kicker, back = 'inicio', children }: { title: string; kicker: string; back?: string; children: ReactNode }) {
  return (
    <div className="carbon-bg safe h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pt-4 pb-10">
        <header className="slide-in mb-5 flex items-end gap-4 border-b border-line pb-3">
          <button type="button" aria-label={tr`Volver`} onClick={() => go(back)} className="cut race-title bg-white/8 px-4 py-2 text-2xl hover:bg-white/15">‹</button>
          <div>
            <div className="race-label text-sm text-rojo">{kicker}</div>
            <h1 className="race-title text-4xl sm:text-5xl">{title}</h1>
          </div>
        </header>
        <div className="stagger">{children}</div>
      </div>
    </div>
  );
}

export function Panel({ className = '', children }: { className?: string; children: ReactNode }) {
  return <section className={`min-w-0 border border-line bg-panel/90 p-4 ${className}`}>{children}</section>;
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="mb-3">
      <legend className="race-label mb-1 text-sm text-white/60">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`cut race-label px-4 py-2 text-base ${v === value ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}
          >
            {tr(text)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return <Choice label={label} value={value ? 1 : 0} options={[[1, tr`Sí`], [0, tr`No`]]} onChange={(v) => onChange(v === 1)} />;
}

/** Para quien no lee el idioma actual: se ofrece el otro, escrito en ese otro. */
export function LanguageLink() {
  const { language, set } = useSettings();
  const [next, text] = language === 'es' ? (['en', 'English'] as const) : (['es', 'Español'] as const);
  return <button type="button" lang={next} className="race-label pointer-events-auto mt-2 mb-1 border border-white/25 bg-black/40 px-3 py-1 text-sm text-white/80 hover:text-white" onClick={() => set({ language: next })}>{text}</button>;
}
