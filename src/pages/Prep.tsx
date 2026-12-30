import { go } from '../app/router';
import { Button, Choice, Panel, Screen } from '../components/ui';
import { CARS, getCar } from '../data/cars';
import { getStage } from '../data/stages';
import { useSettings } from '../stores/settings';

export default function Prep({ stageId }: { stageId: string }) {
  const s = useSettings();
  const stage = getStage(stageId);
  const car = getCar(s.carId);

  const start = () => {
    const touch = s.touch === 'si' || (s.touch === 'auto' && window.matchMedia('(pointer: coarse)').matches);
    // La pantalla completa solo se puede pedir desde un gesto del usuario.
    if (touch) void document.documentElement.requestFullscreen?.().catch(() => {});
    go(`carrera/${stageId}`);
  };

  return (
    <Screen title={stage.name} kicker="Preparación" back="mapa">
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <Choice label="Coche" value={s.carId} options={CARS.map((c) => [c.id, c.name])} onChange={(carId) => s.set({ carId })} />
          <p className="mb-3 text-sm text-white/70"><b className="race-label text-ambar">{car.category}</b> · {car.description}</p>
          <Button tone="ghost" onClick={() => go('garaje')}>Abrir garaje</Button>
        </Panel>
        <Panel>
          <Choice label="Estado de la carretera" value={s.condition} options={[['seco', 'Seco'], ['mojado', 'Mojado']]} onChange={(condition) => s.set({ condition })} />
          <Choice label="Neumáticos" value={s.tyre} options={[['asfalto', 'Asfalto'], ['mixto', 'Mixto'], ['lluvia', 'Lluvia']]} onChange={(tyre) => s.set({ tyre })} />
          <Choice label="Ayudas a la conducción" value={s.assist} options={[['altas', 'Altas'], ['medias', 'Medias'], ['ninguna', 'Ninguna']]} onChange={(assist) => s.set({ assist })} />
          <Choice label="Cambio" value={s.automatic ? 'auto' : 'manual'} options={[['auto', 'Automático'], ['manual', 'Manual']]} onChange={(v) => s.set({ automatic: v === 'auto' })} />
        </Panel>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <Button onClick={start} className="px-14 text-3xl">Salir a tramo</Button>
        <p className="max-w-md text-xs text-white/50">
          Teclado: flechas o WASD · Espacio freno de mano · Q/E marchas · R reiniciar · T volver a la carretera (+10 s) · C cámara · Esc pausa.
        </p>
      </div>
    </Screen>
  );
}
