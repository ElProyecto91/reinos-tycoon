import { go } from '../app/router';
import { canInstall, install } from '../app/install';
import { Button, Choice, Panel, Screen, Toggle } from '../components/ui';
import { CAMERA_MODES, CAMERA_NAMES } from '../game/cameras/chaseCamera';
import { useSettings } from '../stores/settings';

export default function SettingsPage() {
  const s = useSettings();
  return (
    <Screen title="Ajustes" kicker="Piloto y dispositivo">
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="name">Nombre de piloto</label>
          <input id="name" value={s.player} maxLength={20} onChange={(e) => s.set({ player: e.target.value })} onBlur={() => !s.player.trim() && s.set({ player: 'Piloto' })} className="mb-4 w-full border border-line bg-carbon px-3 py-2 text-lg" />
          <Choice label="Calidad gráfica" value={s.quality} options={[['auto', 'Auto'], ['bajo', 'Bajo'], ['medio', 'Medio'], ['alto', 'Alto']]} onChange={(quality) => s.set({ quality })} />
          <Choice label="Límite de FPS" value={s.fpsCap} options={[[0, 'Sin límite'], [60, '60'], [30, '30']]} onChange={(fpsCap) => s.set({ fpsCap })} />
          <Choice label="Cámara" value={s.camera} options={CAMERA_MODES.map((m) => [m, CAMERA_NAMES[m]])} onChange={(camera) => s.set({ camera })} />
          <Toggle label="Vibración y efectos de velocidad (quítalo si te mareas)" value={s.cameraShake} onChange={(cameraShake) => s.set({ cameraShake })} />
          <Toggle label="Ver a la tripulación subir al coche en la primera salida" value={s.boarding} onChange={(boarding) => s.set({ boarding })} />
          <Toggle label="Coche fantasma (tu mejor tiempo)" value={s.ghost} onChange={(ghost) => s.set({ ghost })} />
        </Panel>
        <Panel>
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="vol">Volumen del juego {Math.round(s.volume * 100)} %</label>
          <input id="vol" type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => s.set({ volume: Number(e.target.value) })} className="mb-3 w-full accent-(--color-rojo)" />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="vol-voz">Volumen del copiloto {Math.round(s.voiceVolume * 100)} %</label>
          <input id="vol-voz" type="range" min={0} max={1} step={0.05} value={s.voiceVolume} onChange={(e) => s.set({ voiceVolume: Number(e.target.value) })} className="mb-3 w-full accent-(--color-rojo)" />
          <Toggle label="Silenciar todo" value={s.muted} onChange={(muted) => s.set({ muted })} />
          <Toggle label="Voz del copiloto" value={s.voice} onChange={(voice) => s.set({ voice })} />
          <Toggle label="El público grita y te llama por tu nombre" value={s.crowd} onChange={(crowd) => s.set({ crowd })} />
          <Choice label="Botones táctiles" value={s.touch} options={[['auto', 'Auto'], ['si', 'Siempre'], ['no', 'Nunca']]} onChange={(touch) => s.set({ touch })} />
          <Choice label="Lado del volante" value={s.touchSwap ? 1 : 0} options={[[0, 'Izquierda'], [1, 'Derecha']]} onChange={(v) => s.set({ touchSwap: v === 1 })} />
          <Choice label="Tamaño de botones" value={s.touchScale} options={[[0.85, 'Pequeño'], [1, 'Normal'], [1.2, 'Grande']]} onChange={(touchScale) => s.set({ touchScale })} />
          <Button tone="ghost" className="mb-4 !px-5 !py-2" onClick={() => go('botones')}>Colocar los botones</Button>
          {canInstall() && <Button onClick={() => void install()}>Instalar aplicación</Button>}
        </Panel>
      </div>
    </Screen>
  );
}
