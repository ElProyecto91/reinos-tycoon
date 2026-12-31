import { enterFullscreen } from '../app/fullscreen';
import { go } from '../app/router';
import { DrivingOptions } from '../components/DrivingOptions';
import { Button, Choice, Panel, Screen } from '../components/ui';
import { CARS, getCar } from '../data/cars';
import { getStage } from '../data/stages';
import { DAMAGE_OPTIONS } from '../game/vehicles/damage';
import { HOURS } from '../game/world/hours';
import { Rival } from './online/Rival';
import { useSettings } from '../stores/settings';

export default function Prep({ stageId }: { stageId: string }) {
  const s = useSettings();
  const stage = getStage(stageId);
  const car = getCar(s.carId);

  const start = () => {
    enterFullscreen();
    go(`carrera/${stageId}`);
  };

  return (
    <Screen title={stage.name} kicker="Preparación" back="mapa">
      <div className="mb-4 empty:hidden"><Rival stageId={stageId} /></div>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <Choice label="Coche" value={s.carId} options={CARS.map((c) => [c.id, c.name])} onChange={(carId) => s.set({ carId })} />
          <p className="mb-3 text-sm text-white/70"><b className="race-label text-ambar">{car.category}</b> · {car.description}</p>
          <Button tone="ghost" onClick={() => go('garaje')}>Abrir garaje</Button>
        </Panel>
        <Panel>
          <Choice label="Estado de la carretera" value={s.condition} options={[['seco', 'Seco'], ['mojado', 'Mojado']]} onChange={(condition) => s.set({ condition, tyre: condition === 'mojado' ? 'lluvia' : 'asfalto' })} />
          <Choice label="Luz y cielo" value={s.hour} options={HOURS} onChange={(hour) => s.set({ hour })} />
          <Choice label="Daños mecánicos" value={s.damage} options={DAMAGE_OPTIONS} onChange={(damage) => s.set({ damage })} />
          <DrivingOptions condition={s.condition} />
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
