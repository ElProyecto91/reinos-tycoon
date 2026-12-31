/** Hora del día: solo cambia la luz, el agarre es el mismo. */
export type Hour = 'dia' | 'tarde' | 'noche';

export const HOURS: [Hour, string][] = [['dia', 'Día'], ['tarde', 'Atardecer'], ['noche', 'Noche']];
