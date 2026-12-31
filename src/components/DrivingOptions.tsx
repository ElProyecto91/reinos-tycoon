import type { Condition } from '../game/physics/surfaces';
import { useSettings } from '../stores/settings';
import { Choice } from './ui';

/** Lo que cada piloto elige siempre, también en campeonato. En las ligas no hay ayudas que elegir. */
export function DrivingOptions({ condition, league = false }: { condition: Condition; league?: boolean }) {
  const s = useSettings();
  return (
    <>
      <Choice label="Neumáticos" value={s.tyre} options={[['asfalto', 'Asfalto'], ['mixto', 'Mixto'], ['lluvia', 'Lluvia']]} onChange={(tyre) => s.set({ tyre })} />
      {condition === 'mojado' && s.tyre === 'asfalto' && <p className="-mt-1 mb-3 text-sm text-ambar">Con neumático de asfalto en mojado el coche apenas agarra. Pon lluvia o mixto.</p>}
      {condition === 'seco' && s.tyre === 'lluvia' && <p className="-mt-1 mb-3 text-sm text-ambar">En seco el neumático de lluvia pierde agarre. Mejor asfalto.</p>}
      {!league && <Choice label="Ayudas a la conducción" value={s.assist} options={[['altas', 'Altas'], ['medias', 'Medias'], ['ninguna', 'Ninguna']]} onChange={(assist) => s.set({ assist })} />}
      <Choice label="Cambio" value={s.automatic ? 'auto' : 'manual'} options={[['auto', 'Automático'], ['manual', 'Manual']]} onChange={(v) => s.set({ automatic: v === 'auto' })} />
      {league && <p className="-mt-1 mb-3 text-sm text-white/65">En las ligas todos corren sin ayudas: ni control de tracción, ni antibloqueo, ni estabilidad.</p>}
    </>
  );
}
