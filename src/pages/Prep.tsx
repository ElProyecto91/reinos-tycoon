import { enterFullscreen } from '../app/fullscreen';
import { go } from '../app/router';
import { DrivingOptions } from '../components/DrivingOptions';
import { CarPicker } from '../components/CarPicker';
import { Button, Choice, Panel, Screen } from '../components/ui';
import { getCar } from '../data/cars';
import { getStage } from '../data/stages';
import { DAMAGE_OPTIONS } from '../game/vehicles/damage';
import { HOURS } from '../game/world/hours';
import { Rival } from './online/Rival';
import { useSettings } from '../stores/settings';
import { tr, trOptions } from '../i18n';

export default function Prep({ stageId }: { stageId: string }) {
  const s = useSettings();
  const stage = getStage(stageId);
  const car = getCar(s.carId);

  const start = () => {
    enterFullscreen();
    go(`carrera/${stageId}`);
  };

  return (
    <Screen title={stage.name} kicker={tr`Preparación`} back="mapa">
      <div className="mb-4 empty:hidden"><Rival stageId={stageId} /></div>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <CarPicker label={tr`Coche`} value={s.carId} onChange={(carId) => s.set({ carId })} wide={4} />
          <p className="mb-3 text-sm text-white/70"><b className="race-label text-ambar">{car.name} · {tr(car.category)}</b> · {tr(car.description)}</p>
          <Button tone="ghost" onClick={() => go('garaje')}>{tr`Abrir garaje`}</Button>
        </Panel>
        <Panel>
          <Choice label={tr`Estado de la carretera`} value={s.condition} options={[['seco', tr`Seco`], ['mojado', tr`Mojado`]]} onChange={(condition) => s.set({ condition, tyre: condition === 'mojado' ? 'lluvia' : 'asfalto' })} />
          <Choice label={tr`Luz y cielo`} value={s.hour} options={trOptions(HOURS)} onChange={(hour) => s.set({ hour })} />
          <Choice label={tr`Daños mecánicos`} value={s.damage} options={trOptions(DAMAGE_OPTIONS)} onChange={(damage) => s.set({ damage })} />
          <DrivingOptions condition={s.condition} />
        </Panel>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <Button onClick={start} className="px-14 text-3xl">{tr`Salir a tramo`}</Button>
        <p className="max-w-md text-xs text-white/50">
          {Object.keys(s.binds.keys).length ? tr`Has cambiado las teclas: las tienes en Ajustes, en «Teclas, mando y volante».` : tr`Teclado: flechas o WASD · Espacio freno de mano · Q/E marchas · R reiniciar · T volver a la carretera (+10 s) · C cámara · Esc pausa.`}
        </p>
      </div>
    </Screen>
  );
}
