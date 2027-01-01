import { lazy, Suspense, useMemo } from 'react';
import { go } from '../app/router';
import { getCar } from '../data/cars';
import { crewLook, DEFAULT_PLAYER, homeCar, useSettings } from '../stores/settings';
import { useOnline } from '../systems/online/session';
import { tr } from '../i18n';

// El menú se puede tocar mientras llega el motor 3D, que solo lo necesita el coche. Si no llega, la portada se queda sin él.
const Empty: typeof import('./HomeCar').default = () => <></>;
const HomeCar = lazy(() => import('./HomeCar').catch(() => ({ default: Empty })));

const ITEMS = [
  { to: 'sala', title: 'Ligas', text: 'Crea la tuya e invita con un enlace' },
  { to: 'garaje', title: 'Garaje', text: 'Coche, colores y tripulación' },
  { to: 'clasificacion', title: 'Tiempos', text: 'Récords e historial' },
  { to: 'logros', title: 'Logros', text: 'Lo conseguido y lo que desbloquea' },
  { to: 'ajustes', title: 'Ajustes', text: 'Piloto, gráficos, sonido y controles' },
];

export default function Home() {
  const s = useSettings();
  const owner = useOnline((o) => o.owner);
  const { carId, why } = homeCar(s);
  const car = getCar(carId);
  const { player, codriver, suit, helmet, looks } = s;
  const look = useMemo(() => crewLook({ ...useSettings.getState(), player, codriver, suit, helmet, looks }, carId), [player, codriver, suit, helmet, looks, carId]);
  const start = () => {
    // Se sale con el coche que se está viendo.
    if (s.carId !== carId) s.set({ carId });
    go('mapa');
  };
  return (
    <div className="relative h-full overflow-hidden bg-carbon">
      <div className="home-stage">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}portada.webp)` }} />
        <Suspense fallback={null}><HomeCar carId={carId} look={look} /></Suspense>
      </div>
      <div aria-hidden className="home-shade pointer-events-none fixed inset-0" />
      <div className="safe pointer-events-none relative flex h-full flex-col overflow-y-auto">
        <div className="home-grid mx-auto w-full max-w-[1500px] flex-1 px-5 py-5 sm:px-10">
          <header className="slide-in">
            <div className="race-label text-sm text-ambar">{tr`Islas Canarias · competición privada`}</div>
            <h1 className="race-title home-title">{tr`Rally`}{' '}<span className="text-rojo">{tr`Canarias`}</span></h1>
            <div className="grow-in mt-2 h-1.5 w-40 bg-rojo" />
          </header>
          <nav className="stagger pointer-events-auto grid grid-cols-2 gap-2 landscape:grid-cols-1 landscape:gap-1.5" aria-label={tr`Menú principal`}>
            <button type="button" onClick={start} className="cut group col-span-full bg-rojo px-6 py-4 text-left transition duration-200 hover:brightness-110">
              <span className="race-title block text-4xl sm:text-5xl">{tr`Correr`}{' '}<span className="inline-block opacity-60 transition-transform duration-200 group-hover:translate-x-2">›</span></span>
              <span className="text-sm text-white/85">{tr`Trece rallies y 61 tramos en las siete islas`}</span>
            </button>
            {ITEMS.map((item) => (
              <button key={item.to} type="button" onClick={() => go(item.to)} className="home-item group px-5 py-2.5 text-left">
                <span className="race-title block text-2xl">{tr(item.title)}</span>
                <span className="block text-xs text-white/65">{tr(item.text)}</span>
              </button>
            ))}
            {owner && (
              <button type="button" onClick={() => go('admin')} className="home-item group col-span-full px-5 py-2.5 text-left">
                <span className="race-title block text-2xl text-ambar">{tr`Administración`}</span>
                <span className="block text-xs text-white/65">{tr`Quién está jugando, pilotos y salas`}</span>
              </button>
            )}
          </nav>
          <button type="button" onClick={() => go('garaje')} className="home-card rise-in pointer-events-auto flex items-stretch text-left" aria-label={tr`${car.name}, abrir garaje`}>
            <span className="race-title flex w-16 items-center justify-center bg-ambar text-4xl text-black">{look.number}</span>
            <span className="bg-carbon/80 px-4 py-2 backdrop-blur-sm">
              <span className="race-label block text-xs text-ambar">{why === 'favorito' ? tr`★ Tu favorito` : tr`Tu último coche`} · {tr(car.category)}</span>
              <span className="race-title block text-2xl" data-testid="nombre-coche">{car.name}</span>
              <span className="race-label block text-xs text-white/60">{player === DEFAULT_PLAYER ? tr`Piloto` : player}{codriver && ` / ${codriver}`}</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
