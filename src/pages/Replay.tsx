import { useEffect, useRef, useState } from 'react';
import { FieldBoard } from '../components/FieldBoard';
import { ReplayBar } from '../components/ReplayBar';
import { Button } from '../components/ui';
import { getStage } from '../data/stages';
import { Game, type GameOptions } from '../game/engine/game';
import { hasWebGL } from '../game/engine/quality';
import { useHud } from '../stores/hud';
import * as api from '../systems/online/api';
import { errorText } from '../systems/online/errors';
import { safeLook } from '../systems/online/ghosts';
import { leagueReplay } from '../systems/online/league';
import { useOnline } from '../systems/online/session';
import { formatTime } from '../utils/math';
import { tr } from '../i18n';

interface Film { title: string; kicker?: string; options: GameOptions; missing: string[] }

/** De otro piloto de la sala, con sus colores. */
async function single(attempt: string): Promise<Film> {
  const g = await api.ghost(attempt);
  const a = g.stage_attempts;
  return {
    title: `${a.profiles.display_name} · ${formatTime(a.total_ms / 1000)} · ${getStage(a.stage_id).name}`, missing: [],
    options: { stageId: a.stage_id, replay: { data: g.data, carId: a.car_id, look: safeLook(g.look, a.car_id), condition: a.condition, hour: a.hour } },
  };
}

/** De una jornada de liga, con todos los participantes a la vez. Empieza siguiendo a quien la mira, si corrió. */
async function together(day: string): Promise<Film> {
  const { day: d, runs, missing } = await leagueReplay(day);
  const field = runs.map((r) => ({ id: r.user_id, name: r.review ? tr`${r.name} (en revisión)` : r.name, carId: r.car_id, look: safeLook(r.look, r.car_id), data: r.data, total: r.total_ms === null ? null : r.total_ms / 1000 }));
  const first = field.find((r) => r.id === useOnline.getState().userId) ?? field[0];
  if (!first) throw { message: 'sin_repeticiones' };
  return {
    title: getStage(d.sprint_id).name, kicker: tr`Jornada ${d.n} · ${d.closed ? tr`todos a la vez` : tr`provisional`}`, missing,
    options: { stageId: d.sprint_id, replay: { ...first, condition: d.condition, hour: d.hour, field, follow: first.id } },
  };
}

/** Ver una carrera guardada en el servidor: la de un piloto o la de toda una jornada de liga. */
export default function Replay({ attempt, day }: { attempt?: string; day?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [film, setFilm] = useState<Film | null>(null);
  const [error, setError] = useState(() => (hasWebGL() ? '' : tr`Este navegador no tiene WebGL 2 activado, necesario para dibujar el juego en 3D.`));
  const loading = useHud((h) => !h.replay);
  useEffect(() => {
    if (!hasWebGL()) return;
    let gone = false;
    (day ? together(day) : single(attempt!)).then(async (f) => {
      if (gone) return;
      setFilm(f);
      const it = new Game(canvas.current!, f.options);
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
  }, [attempt, day]);
  const back = () => history.back();
  const control: Game['replayControl'] = (p) => game.current?.replayControl(p);
  if (error) {
    return (
      <div className="carbon-bg flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="max-w-sm">{error}</p>
        <Button onClick={back}>{tr`Volver`}</Button>
      </div>
    );
  }
  return (
    <div className="no-select relative h-full overflow-hidden bg-black">
      <canvas ref={canvas} className="block h-full w-full" />
      {loading && <div className="carbon-bg race-title absolute inset-0 flex items-center justify-center text-4xl">{tr`Cargando repetición…`}</div>}
      <ReplayBar title={film?.title ?? ''} kicker={film?.kicker} control={control} onExit={back} exit={tr`Volver`}>
        {day && <FieldBoard control={control} missing={film?.missing ?? []} />}
      </ReplayBar>
    </div>
  );
}
