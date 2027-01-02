import { registerSW } from 'virtual:pwa-register';
import { parseRoute } from './router';

/** Pantallas en las que recargar haría perder algo: una carrera (quizá oficial) o un formulario. */
const BUSY = ['carrera', 'invitacion', 'entrar', 'nuevo-campeonato', 'nueva-liga'];
const busy = () => BUSY.includes(parseRoute(location.hash).page) || !!document.activeElement?.matches('input, textarea');

/** Lo hace ya o, si hay algo a medias, al cambiar de pantalla. */
function whenFree(action: () => void) {
  if (!busy()) return action();
  const later = () => {
    if (busy()) return;
    window.removeEventListener('hashchange', later);
    action();
  };
  window.addEventListener('hashchange', later);
}

/** Instala las versiones nuevas solas, pero espera a que no haya nada a medias para buscarlas y para recargar. */
export function keepUpdated() {
  registerSW({
    immediate: true,
    onNeedReload: () => whenFree(() => location.reload()),
    onRegisteredSW(_url, registration) {
      // El navegador solo las busca al abrir la página. Una aplicación instalada puede pasar días en segundo plano sin cerrarse.
      let waiting = false;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || waiting) return;
        waiting = true;
        whenFree(() => {
          waiting = false;
          registration?.update().catch(() => {}); // sin red: a la próxima
        });
      });
    },
  });
}
