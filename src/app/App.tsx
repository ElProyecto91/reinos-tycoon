import { Component, Suspense, type ReactNode } from 'react';
import { SPRINTS, STAGES } from '../data/stages';
import Home from '../pages/Home';
import Records from '../pages/Records';
import SettingsPage from '../pages/SettingsPage';
import Achievements from '../pages/Achievements';
import Controls from '../pages/Controls';
import TouchEditor from '../pages/TouchEditor';
import { lazyPage } from './lazyPage';
import { go, useRoute } from './router';
import { tr } from '../i18n';

// Lo pesado se descarga al abrirlo: el motor 3D y las físicas, y los trazados del mapa.
const StageMap = lazyPage(() => import('../pages/StageMap'));
const Garage = lazyPage(() => import('../pages/Garage'));
const Race = lazyPage(() => import('../pages/Race'));
const Replay = lazyPage(() => import('../pages/Replay'));
const Prep = lazyPage(() => import('../pages/Prep'));
const OnlinePages = lazyPage(() => import('../pages/online'));
const ONLINE = ['sala', 'invitacion', 'entrar', 'campeonato', 'nuevo-campeonato', 'podio', 'liga', 'nueva-liga', 'admin'];

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="carbon-bg flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p>{tr`Algo ha fallado. Tus tiempos guardados no se han perdido.`}</p>
        <button type="button" className="cut race-title bg-rojo px-6 py-3 text-xl" onClick={() => { go('inicio'); location.reload(); }}>{tr`Recargar`}</button>
      </div>
    );
  }
}

export default function App() {
  const { page, arg, query } = useRoute();
  const playable = STAGES.some((s) => s.id === arg);
  let view: ReactNode;
  if (page === 'mapa') view = <StageMap />;
  else if (page === 'garaje') view = <Garage />;
  else if (page === 'preparacion' && playable) view = <Prep stageId={arg} />;
  else if (page === 'carrera' && (playable || (query.has('oficial') && SPRINTS.some((s) => s.id === arg)))) view = <Race stageId={arg} official={query.has('oficial')} demo={query.has('demo')} skip={Number(query.get('skip')) || 0} measure={Number(query.get('medir')) || 0} />;
  else if (page === 'repeticion' && arg) view = <Replay key={arg} attempt={arg} />;
  else if (page === 'jornada' && arg) view = <Replay key={arg} day={arg} />;
  else if (page === 'clasificacion') view = <Records />;
  else if (ONLINE.includes(page)) view = <OnlinePages page={page} arg={arg} />;
  else if (page === 'logros') view = <Achievements />;
  else if (page === 'botones') view = <TouchEditor />;
  else if (page === 'mandos') view = <Controls />;
  else if (page === 'ajustes') view = <SettingsPage />;
  else view = <Home />;
  return (
    <Boundary>
      {/* Barrido rojo al cambiar de pantalla: la clave nueva reinicia la animación. */}
      <div aria-hidden key={`${page}/${arg}`} className="pointer-events-none fixed inset-0 z-50 overflow-hidden"><div className="wipe absolute inset-y-0 -left-[60%] w-[55%] bg-rojo" /></div>
      <Suspense fallback={<div className="race-title carbon-bg flex h-full items-center justify-center text-3xl">{tr`Cargando…`}</div>}>{view}</Suspense>
    </Boundary>
  );
}
