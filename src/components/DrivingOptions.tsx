import { useSettings } from '../stores/settings';
import { Choice } from './ui';

/** Lo que cada piloto elige siempre, también en campeonato. */
export function DrivingOptions() {
  const s = useSettings();
  return (
    <>
      <Choice label="Neumáticos" value={s.tyre} options={[['asfalto', 'Asfalto'], ['mixto', 'Mixto'], ['lluvia', 'Lluvia']]} onChange={(tyre) => s.set({ tyre })} />
      <Choice label="Ayudas a la conducción" value={s.assist} options={[['altas', 'Altas'], ['medias', 'Medias'], ['ninguna', 'Ninguna']]} onChange={(assist) => s.set({ assist })} />
      <Choice label="Cambio" value={s.automatic ? 'auto' : 'manual'} options={[['auto', 'Automático'], ['manual', 'Manual']]} onChange={(v) => s.set({ automatic: v === 'auto' })} />
    </>
  );
}
