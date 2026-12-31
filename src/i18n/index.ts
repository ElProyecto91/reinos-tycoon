import { useSyncExternalStore } from 'react';

/**
 * El español es el texto original y también la clave: tr`Faltan ${n} días` busca «Faltan {0} días» en el diccionario
 * del idioma elegido y, si no está, se queda en español. tr(texto) sirve para lo que viene de tablas de datos.
 */
export type Language = 'es' | 'en';
type Value = string | number | boolean | null | undefined;

const LOADERS: Record<Exclude<Language, 'es'>, () => Promise<{ default: Record<string, string> }>> = { en: () => import('./en') };

let language: Language = 'es';
let words: Record<string, string> | null = null;
const listeners = new Set<() => void>();

export function tr(text: string): string;
export function tr(text: TemplateStringsArray, ...values: Value[]): string;
export function tr(text: string | TemplateStringsArray, ...values: Value[]): string {
  if (typeof text === 'string') return words?.[text] ?? text;
  const key = text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  // Como en React: lo que no es texto ni número no se escribe.
  return (words?.[key] ?? key).replace(/\{(\d+)\}/g, (_, i: string) => {
    const v = values[Number(i)];
    return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  });
}

export const currentLanguage = () => language;
/** Para fechas y números: en inglés, con el orden europeo. */
export const locale = () => (language === 'en' ? 'en-GB' : 'es-ES');

/** Número con coma o punto decimal, según el idioma. */
export const decimal = (v: number, digits: number) => v.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });

export async function setLanguage(next: Language) {
  const loaded = next === 'es' ? null : (await LOADERS[next]()).default;
  words = loaded;
  language = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
  // El service worker lo mira para enseñar los avisos en el mismo idioma.
  if (typeof caches !== 'undefined') void caches.open('idioma').then((c) => c.put('idioma', new Response(next))).catch(() => {});
  listeners.forEach((f) => f());
}

/** Vuelve a dibujar cuando cambia el idioma. */
export const useLanguage = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, currentLanguage);

/** Traduce los textos de una lista de opciones [valor, texto]. */
export const trOptions = <T,>(options: readonly (readonly [T, string])[]) => options.map(([v, text]) => [v, tr(text)] as [T, string]);

/** 1.º, 2.º… en español; 1st, 2nd… en inglés. */
export function ordinal(n: number) {
  if (language === 'es') return `${n}.º`;
  const teen = n % 100 > 10 && n % 100 < 14;
  return `${n}${(!teen && ['', 'st', 'nd', 'rd'][n % 10]) || 'th'}`;
}
