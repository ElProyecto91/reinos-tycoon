import type { Condition } from '../game/physics/surfaces';
import { useSettings } from '../stores/settings';
import { Choice } from './ui';
import { tr } from '../i18n';

/** Lo que cada piloto elige siempre, también en campeonato. En las ligas no hay ayudas que elegir. */
export function DrivingOptions({ condition, league = false }: { condition: Condition; league?: boolean }) {
  const s = useSettings();
  return (
    <>
      <Choice label={tr`Neumáticos`} value={s.tyre} options={[['asfalto', tr`Asfalto`], ['mixto', tr`Mixto`], ['lluvia', tr`Lluvia`]]} onChange={(tyre) => s.set({ tyre })} />
      {condition === 'mojado' && s.tyre === 'asfalto' && <p className="-mt-1 mb-3 text-sm text-ambar">{tr`Con neumático de asfalto en mojado el coche apenas agarra. Pon lluvia o mixto.`}</p>}
      {condition === 'seco' && s.tyre === 'lluvia' && <p className="-mt-1 mb-3 text-sm text-ambar">{tr`En seco el neumático de lluvia pierde agarre. Mejor asfalto.`}</p>}
      {!league && <Choice label={tr`Ayudas a la conducción`} value={s.assist} options={[['altas', tr`Altas`], ['medias', tr`Medias`], ['ninguna', tr`Ninguna`]]} onChange={(assist) => s.set({ assist })} />}
      <Choice label={tr`Cambio`} value={s.automatic ? 'auto' : 'manual'} options={[['auto', tr`Automático`], ['manual', tr`Manual`]]} onChange={(v) => s.set({ automatic: v === 'auto' })} />
      {league && <p className="-mt-1 mb-3 text-sm text-white/65">{tr`En las ligas todos corren sin ayudas: ni control de tracción, ni antibloqueo, ni estabilidad.`}</p>}
    </>
  );
}
