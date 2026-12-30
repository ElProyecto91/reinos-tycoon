import type { StageDef } from '../../game/stages/types';

/**
 * Valleseco – Artenara por la GC-21. La geometría (carretera, relieve, edificios)
 * sale de datos abiertos: ver public/stages/valleseco-artenara y scripts/geo.
 * La longitud es la que anuncia la organización del Rally Islas Canarias 2026;
 * el punto exacto de salida y meta es una aproximación nuestra.
 */
export const vallesecoArtenara: StageDef = {
  id: 'valleseco-artenara',
  name: 'Valleseco – Artenara',
  subtitle: 'GC-21 · del monteverde a la cumbre',
  description:
    'La carretera real sobre el relieve real: salida entre las casas de Valleseco, enlazadas cerradas por el monteverde, pinar y un largo final en la cumbre camino de Artenara.',
  lengthM: 15270,
  seed: 1101,
};
