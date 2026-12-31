import { useEffect, useRef, useState } from 'react';
import { ReplayBar } from '../components/ReplayBar';
import { Button } from '../components/ui';
import { getStage } from '../data/stages';
import { Game } from '../game/engine/game';
import { hasWebGL } from '../game/engine/quality';
import { useHud } from '../stores/hud';
import * as api from '../systems/online/api';
import { errorText } from '../systems/online/errors';
import { safeLook } from '../systems/online/ghosts';
import { formatTime } from '../utils/math';

/** Repetición de otro piloto de la sala, con sus colores. */
export default function Replay({ attempt }: { attempt: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState(() => (hasWebGL() ? '' : 'Este navegador no tiene WebGL 2 activado, necesario para dibujar el juego en 3D.'));
  const loading = useHud((h) => !h.replay);
  useEffect(() => {
    if (!hasWebGL()) return;
    let gone = false;
    api.ghost(attempt).then(async (g) => {
      if (gone) return;
      const a = g.stage_attempts;
      setTitle(`${a.profiles.display_name} · ${formatTime(a.total_ms / 1000)} · ${getStage(a.stage_id).name}`);
      const it = new Game(canvas.current!, { stageId: a.stage_id, replay: { data: g.data, carId: a.car_id, look: safeLook(g.look, a.car_id), condition: a.condition, hour: a.hour } });
      game.current = it;
      await it.start();
    }).catch((e: unknown) => {
      if (!gone) setError(errorText(e));
    });
    return () => {
      gone = true;
      game.current?.dispose();
      game.current = null;
    };
  }, [attempt]);
  const back = () => history.back();
  if (error) {
    return (
      <div className="carbon-bg flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="max-w-sm">{error}</p>
        <Button onClick={back}>Volver</Button>
      </div>
    );
  }
  return (
    <div className="no-select relative h-full overflow-hidden bg-black">
      <canvas ref={canvas} className="block h-full w-full" />
      {loading && <div className="carbon-bg race-title absolute inset-0 flex items-center justify-center text-4xl">Cargando repetición…</div>}
      <ReplayBar title={title} control={(p) => game.current?.replayControl(p)} onExit={back} exit="Volver" />
    </div>
  );
}
