import { go } from '../app/router';
import { getCar } from '../data/cars';
import { useSettings } from '../stores/settings';

const ITEMS = [
  { to: 'mapa', title: 'Correr', text: 'Diez rallies y treinta tramos sobre carreteras reales', main: true },
  { to: 'sala', title: 'Campeonatos', text: 'Compite con tu sala privada' },
  { to: 'garaje', title: 'Garaje', text: 'Coche, colores y tripulación' },
  { to: 'clasificacion', title: 'Tiempos', text: 'Récords e historial' },
  { to: 'ajustes', title: 'Ajustes', text: 'Piloto, gráficos, sonido y controles' },
];

export default function Home() {
  const { player, carId } = useSettings();
  return (
    <div className="carbon-bg safe relative flex h-full flex-col overflow-y-auto">
      <div
        aria-hidden
        className="drift pointer-events-none fixed inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url(${import.meta.env.BASE_URL}portada.webp)` }}
      />
      <div aria-hidden className="pointer-events-none fixed inset-0" style={{ backgroundImage: 'linear-gradient(90deg, rgb(8 10 13 / 0.88) 0%, rgb(8 10 13 / 0.45) 55%, rgb(8 10 13 / 0.12) 100%), linear-gradient(0deg, rgb(8 10 13 / 0.85) 0%, transparent 45%)' }} />
      <div className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-6 px-5 py-6">
        <div className="slide-in">
          <div className="race-label text-sm text-ambar">Islas Canarias · competición privada</div>
          <h1 className="race-title text-6xl sm:text-8xl">
            Rally <span className="text-rojo">Canarias</span>
          </h1>
          <div className="grow-in mt-2 h-1.5 w-40 bg-rojo" />
        </div>
        <nav className="stagger grid gap-3 sm:grid-cols-4">
          {ITEMS.map((item) => (
            <button
              key={item.to}
              type="button"
              onClick={() => go(item.to)}
              className={`cut group px-6 py-5 text-left transition duration-200 hover:-translate-y-0.5 hover:brightness-125 ${item.main ? 'bg-rojo sm:col-span-4 sm:py-8' : 'bg-panel/85 backdrop-blur-sm'}`}
            >
              <span className={`race-title block ${item.main ? 'text-5xl' : 'text-3xl'}`}>{item.title} <span className="inline-block opacity-50 transition-transform duration-200 group-hover:translate-x-2">›</span></span>
              <span className="text-sm text-white/75">{item.text}</span>
            </button>
          ))}
        </nav>
        <p className="race-label text-sm text-white/50">{player} · {getCar(carId).name}</p>
      </div>
    </div>
  );
}
