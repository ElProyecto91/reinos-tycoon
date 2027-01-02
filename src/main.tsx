import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import './app/install';
import { keepUpdated } from './app/update';
import { setLanguage, useLanguage } from './i18n';
import { useSettings } from './stores/settings';
import { startOnline } from './systems/online/session';
import './styles/index.css';

keepUpdated();
startOnline();

/** Al cambiar de idioma se monta todo de nuevo: así no queda ningún texto del anterior. */
function Root() {
  return <App key={useLanguage()} />;
}

// Sin el diccionario (primer arranque sin conexión) se sigue en español.
const speak = (language: 'es' | 'en') => setLanguage(language).catch((e: unknown) => console.warn('Idioma no disponible', e));
useSettings.subscribe((s, before) => { if (s.language !== before.language) void speak(s.language); });

void speak(useSettings.getState().language).then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
));
