import { registerSW } from 'virtual:pwa-register';
import { parseRoute } from './router';

/** Pantallas en las que recargar haría perder algo: una carrera (quizá oficial) o un formulario. */
const BUSY = ['carrera', 'invitacion', 'entrar', 'nuevo-campeonato', 'nueva-liga'];
const busy = () => BUSY.includes(parseRoute(location.hash).page);

/** Instala las versiones nuevas solas, pero espera a que no haya nada a medias para recargar. */
export function keepUpdated() {
  registerSW({
    immediate: true,
    onNeedReload() {
      if (!busy()) return location.reload();
      const later = () => {
        if (!busy()) location.reload();
      };
      window.addEventListener('hashchange', later);
    },
  });
}
