import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import './app/install';
import { keepUpdated } from './app/update';
import { startOnline } from './systems/online/session';
import './styles/index.css';

keepUpdated();
startOnline();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
