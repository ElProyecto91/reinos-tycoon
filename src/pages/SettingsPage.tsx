import { go } from '../app/router';
import { enterFullscreen } from '../app/fullscreen';
import { canInstall, install } from '../app/install';
import { Button, Choice, Panel, Screen, Toggle } from '../components/ui';
import { CAMERA_MODES, CAMERA_NAMES } from '../game/cameras/chaseCamera';
import { DEFAULT_PLAYER, useSettings } from '../stores/settings';
import { tr } from '../i18n';

export default function SettingsPage() {
  const s = useSettings();
  return (
    <Screen title={tr`Ajustes`} kicker={tr`Piloto y dispositivo`}>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="name">{tr`Nombre de piloto`}</label>
          <input id="name" value={s.player} maxLength={20} onChange={(e) => s.set({ player: e.target.value })} onBlur={() => !s.player.trim() && s.set({ player: DEFAULT_PLAYER })} className="mb-4 w-full border border-line bg-carbon px-3 py-2 text-lg" />
          <Choice label={tr`Idioma`} value={s.language} options={[['es', 'Español'], ['en', 'English']]} onChange={(language) => s.set({ language })} />
          <Choice label={tr`Calidad gráfica`} value={s.quality} options={[['auto', tr`Auto`], ['bajo', tr`Bajo`], ['medio', tr`Medio`], ['alto', tr`Alto`]]} onChange={(quality) => s.set({ quality })} />
          <Choice label={tr`Límite de FPS`} value={s.fpsCap} options={[[0, tr`Sin límite`], [60, '60'], [30, '30']]} onChange={(fpsCap) => s.set({ fpsCap })} />
          <div className="mb-4">
            <span className="race-label mb-1 block text-sm text-white/60">{tr`Probar el rendimiento de este dispositivo`}</span>
            <div className="flex flex-wrap gap-2">{[3, 15].map((m) => <Button key={m} tone="ghost" className="!px-5 !py-2" onClick={() => { enterFullscreen(); go(`carrera/valleseco-artenara?demo&medir=${m * 60}`); }}>{tr`${m} minutos`}</Button>)}</div>
            <p className="mt-1 text-xs text-white/50">{tr`Conduce solo y al final da un resultado para compartir. La de 15 minutos enseña si se calienta.`}</p>
          </div>
          <Choice label={tr`Cámara`} value={s.camera} options={CAMERA_MODES.map((m) => [m, tr(CAMERA_NAMES[m])])} onChange={(camera) => s.set({ camera })} />
          <Toggle label={tr`Vibración y efectos de velocidad (quítalo si te mareas)`} value={s.cameraShake} onChange={(cameraShake) => s.set({ cameraShake })} />
          {'vibrate' in navigator && <Toggle label={tr`El móvil vibra en los golpes y las penalizaciones`} value={s.vibration} onChange={(vibration) => s.set({ vibration })} />}
          <Toggle label={tr`Ver a la tripulación subir al coche en la primera salida`} value={s.boarding} onChange={(boarding) => s.set({ boarding })} />
          <Toggle label={tr`Coche fantasma (tu mejor tiempo)`} value={s.ghost} onChange={(ghost) => s.set({ ghost })} />
        </Panel>
        <Panel>
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="vol">{tr`Volumen del juego ${Math.round(s.volume * 100)} %`}</label>
          <input id="vol" type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => s.set({ volume: Number(e.target.value) })} className="mb-3 w-full accent-(--color-rojo)" />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="vol-voz">{tr`Volumen del copiloto ${Math.round(s.voiceVolume * 100)} %`}</label>
          <input id="vol-voz" type="range" min={0} max={1} step={0.05} value={s.voiceVolume} onChange={(e) => s.set({ voiceVolume: Number(e.target.value) })} className="mb-3 w-full accent-(--color-rojo)" />
          <Toggle label={tr`Silenciar todo`} value={s.muted} onChange={(muted) => s.set({ muted })} />
          <Toggle label={tr`Voz del copiloto`} value={s.voice} onChange={(voice) => s.set({ voice })} />
          <Toggle label={tr`El público grita y te llama por tu nombre`} value={s.crowd} onChange={(crowd) => s.set({ crowd })} />
          <Choice label={tr`Botones táctiles`} value={s.touch} options={[['auto', tr`Auto`], ['si', tr`Siempre`], ['no', tr`Nunca`]]} onChange={(touch) => s.set({ touch })} />
          <Choice label={tr`Mandos táctiles`} value={s.touchMode} options={[['botones', tr`Botones`], ['deslizar', tr`Deslizar`]]} onChange={(touchMode) => s.set({ touchMode })} />
          {s.touchMode === 'deslizar' && (
            <>
              <p className="-mt-3 mb-4 text-xs text-white/50">{tr`Apoya el pulgar en la franja y muévelo a los lados para girar. En los pedales, cuanto más arriba, más pisas.`}</p>
              <Choice label={tr`Sensibilidad del volante`} value={s.touchSens} options={[[0.7, tr`Suave`], [1, tr`Normal`], [1.4, tr`Rápida`]]} onChange={(touchSens) => s.set({ touchSens })} />
            </>
          )}
          <Choice label={tr`Lado del volante`} value={s.touchSwap ? 1 : 0} options={[[0, tr`Izquierda`], [1, tr`Derecha`]]} onChange={(v) => s.set({ touchSwap: v === 1 })} />
          <Choice label={tr`Tamaño de botones`} value={s.touchScale} options={[[0.85, tr`Pequeño`], [1, tr`Normal`], [1.2, tr`Grande`]]} onChange={(touchScale) => s.set({ touchScale })} />
          <Button tone="ghost" className="mb-4 !px-5 !py-2" onClick={() => go('botones')}>{tr`Colocar los botones`}</Button>
          <Button tone="ghost" className="mb-4 ml-2 !px-5 !py-2" onClick={() => go('mandos')}>{tr`Teclas, mando y volante`}</Button>
          {canInstall() && <Button onClick={() => void install()}>{tr`Instalar aplicación`}</Button>}
        </Panel>
      </div>
    </Screen>
  );
}
