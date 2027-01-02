import { useSyncExternalStore } from 'react';
import { enterFullscreen } from '../app/fullscreen';
import { go } from '../app/router';
import { TouchControls } from '../components/TouchControls';
import { Button } from '../components/ui';
import { useSettings } from '../stores/settings';
import { tr } from '../i18n';

const wide = window.matchMedia('(orientation: landscape)');
const onTurn = (fn: () => void) => {
  wide.addEventListener('change', fn);
  return () => wide.removeEventListener('change', fn);
};

/** Colocar los botones táctiles arrastrándolos, sobre la misma pantalla en la que se corre. */
export default function TouchEditor() {
  const s = useSettings();
  const key = useSyncExternalStore(onTurn, () => (wide.matches ? 'h' : 'v'));
  const moved = Object.keys(s.touchLayout[key]).length > 0;
  return (
    <div className="relative h-full overflow-hidden bg-cover bg-center" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}portada.webp)` }}>
      <div className="safe absolute inset-x-0 top-0 bg-black/70">
        <div className="px-4 py-3">
        <h1 className="race-title text-3xl">{tr`Coloca los botones`}</h1>
        <p className="mb-3 max-w-xl text-sm text-white/75">{tr`Arrastra cada uno a donde te llegue el pulgar. Se guarda al soltarlo. En ${key === 'h' ? tr`horizontal` : tr`vertical`} tienes esta colocación; al girar el móvil, otra aparte.`}</p>
        <div className="flex flex-wrap gap-2">
          <Button className="!px-5 !py-2" onClick={() => go('ajustes')}>{tr`Hecho`}</Button>
          <Button className="!px-5 !py-2" tone="ghost" disabled={!moved} onClick={() => s.set({ touchLayout: { ...s.touchLayout, [key]: {} } })}>{tr`Volver a su sitio`}</Button>
          {!document.fullscreenElement && <Button className="!px-5 !py-2" tone="ghost" onClick={enterFullscreen}>{tr`Pantalla completa`}</Button>}
        </div>
        </div>
      </div>
      <TouchControls edit press={() => {}} slide={() => {}} mode={s.touchMode} sens={s.touchSens} swap={s.touchSwap} scale={s.touchScale} manual={!s.automatic} />
    </div>
  );
}
