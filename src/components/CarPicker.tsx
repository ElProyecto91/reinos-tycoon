import { useEffect, useRef } from 'react';
import { CARS } from '../data/cars';
import { tr } from '../i18n';

export const CarPhoto = ({ id, className = '' }: { id: string; className?: string }) => <img src={`${import.meta.env.BASE_URL}coches/mini/${id}.webp`} alt="" width={480} height={240} loading="lazy" className={`aspect-2/1 object-contain ${className}`} />;

const GRID = {
  4: ['sm:grid sm:grid-cols-4 sm:overflow-visible', 'sm:w-auto'],
  // Al lado del coche, a media pantalla.
  lado: ['md:grid md:grid-cols-3 md:overflow-visible lg:grid-cols-4', 'md:w-auto'],
};

/** Los coches con su foto: una tira que se desliza con el dedo y, con `wide`, una parrilla de tantas columnas cuando hay sitio. */
export function CarPicker({ label, value, onChange, marked = [], mark = '', wide }: {
  label: string; value: string; onChange: (id: string) => void; /** Los que llevan la etiqueta `mark`. */ marked?: string[]; mark?: string; wide?: keyof typeof GRID;
}) {
  const strip = useRef<HTMLDivElement>(null);
  // Al abrir, el coche elegido tiene que estar a la vista. Solo se mueve la tira, no la página.
  useEffect(() => {
    const box = strip.current!;
    const on = box.querySelector<HTMLElement>('[aria-pressed=true]');
    if (on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, []);
  return (
    <div ref={strip} className={`relative mb-4 flex snap-x gap-2 overflow-x-auto pb-2 ${wide ? GRID[wide][0] : ''}`} role="group" aria-label={label}>
      {CARS.map((c) => (
        <button key={c.id} type="button" aria-pressed={c.id === value} onClick={() => onChange(c.id)} className={`relative w-40 min-w-0 shrink-0 snap-start border-b-4 px-2 pt-1 pb-2 text-left transition ${wide ? GRID[wide][1] : ''} ${c.id === value ? 'border-ambar bg-white/14' : 'border-transparent bg-white/6 hover:bg-white/10'}`}>
          <CarPhoto id={c.id} className="w-full" />
          <span className="race-label block text-base leading-tight">{c.name}</span>
          <span className="block truncate text-xs text-white/55">{tr(c.category)}</span>
          {marked.includes(c.id) && <span className="race-label absolute top-1.5 right-1.5 bg-ambar px-1.5 text-xs text-black">{mark}</span>}
        </button>
      ))}
    </div>
  );
}
