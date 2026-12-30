import type { StageDef } from '../../game/stages/types';

/**
 * Tramo inspirado en Valleseco – Artenara.
 * NO es una reproducción del trazado oficial: la geometría es original.
 * El paisaje sigue la progresión real de la zona (pueblo, monteverde, pinar, roca y cumbre).
 */
export const vallesecoArtenara: StageDef = {
  id: 'valleseco-artenara',
  name: 'Valleseco – Artenara',
  subtitle: 'De la laurisilva a las casas cueva',
  description:
    'Salida entre casas en Valleseco, enlazadas rápidas por el monteverde, horquillas de subida en el pinar y final expuesto junto al barranco hasta Artenara.',
  inspiredKm: 14,
  seed: 1101,
  startElevation: 950,
  segments: [
    // Sector 1: salida de Valleseco
    { len: 90, grade: 0, width: 7.2, left: 'llano', right: 'llano', zone: 'pueblo' },
    { radius: 90, angle: 35, grade: 2 },
    { len: 70 },
    { radius: 55, angle: -50 },
    { len: 50, grade: 4 },
    { radius: 38, angle: 70, flags: ['noCortar'] },
    { len: 45 },
    // Sector 2: monteverde
    { radius: 70, angle: -45, zone: 'laurisilva', left: 'pared', right: 'barranco', width: 6.6 },
    { len: 110, grade: 5 },
    { radius: 120, angle: 30 },
    { radius: 60, angle: -40 },
    { len: 40 },
    { radius: 45, angle: 80 },
    { radius: 32, angle: -65 },
    { len: 90, grade: 3 },
    { radius: 24, angle: 95, flags: ['noCortar'] },
    { len: 75, left: 'barranco', right: 'pared' },
    { radius: 65, angle: -75 },
    { len: 130, grade: -3 },
    { radius: 100, angle: 40 },
    { len: 60, grade: 1 },
    { radius: 42, angle: -90 },
    // Sector 3: pinar y horquillas
    { len: 120, grade: 7, zone: 'pinar', left: 'pared', right: 'barranco', width: 6.4 },
    { radius: 15, angle: -175, flags: ['noCortar'] },
    { len: 110, left: 'barranco', right: 'pared' },
    { radius: 15, angle: 175, flags: ['noCortar'] },
    { len: 120, left: 'pared', right: 'barranco' },
    { radius: 17, angle: -165 },
    { len: 90, left: 'barranco', right: 'pared' },
    { radius: 40, angle: 70 },
    { len: 80, grade: 4 },
    { radius: 85, angle: 55 },
    { len: 100 },
    { radius: 30, angle: -55 },
    { len: 35 },
    { radius: 35, angle: 60 },
    // Sector 4: roca volcánica
    { len: 140, grade: -4, zone: 'roca', left: 'pared', right: 'barranco', width: 6 },
    { radius: 75, angle: -35, flags: ['peligro'] },
    { len: 60 },
    { radius: 28, angle: 85 },
    { len: 45, width: 5.4, flags: ['estrecha'] },
    { radius: 22, angle: -90, flags: ['estrecha'] },
    { len: 90, grade: -6, width: 6 },
    { radius: 130, angle: 45 },
    { len: 150 },
    { radius: 48, angle: -75, flags: ['peligro'] },
    { len: 40, grade: 2 },
    { radius: 34, angle: 110 },
    { len: 100, grade: 6 },
    { radius: 90, angle: -60 },
    // Sector 5: cumbre y llegada a Artenara
    { len: 130, grade: 5, zone: 'cumbre', left: 'barranco', right: 'pared', width: 6.4 },
    { radius: 19, angle: 160, flags: ['noCortar'] },
    { len: 85, left: 'pared', right: 'barranco' },
    { radius: 58, angle: -55 },
    { len: 70, grade: 2 },
    { radius: 75, angle: 50 },
    { radius: 75, angle: -50 },
    { len: 80, grade: -2 },
    { radius: 46, angle: -70 },
    { len: 160, grade: 0, left: 'llano', right: 'barranco', width: 7 },
  ],
};
