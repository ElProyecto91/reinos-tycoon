/** Luz y cielo del tramo. No cambia el agarre: eso lo decide si la carretera está seca o mojada. */
export type Hour = 'dia' | 'amanecer' | 'nublado' | 'niebla' | 'tarde' | 'noche';

export const HOURS: [Hour, string][] = [['dia', 'Día'], ['amanecer', 'Amanecer'], ['nublado', 'Nublado'], ['niebla', 'Niebla'], ['tarde', 'Atardecer'], ['noche', 'Noche']];

/** Cuánta luz recibe lo que flota en el aire (polvo, gotas), de 0 a 1. */
export const AIR_LIGHT: Record<Hour, number> = { dia: 1, amanecer: 0.75, nublado: 0.8, niebla: 0.75, tarde: 0.7, noche: 0.07 };
