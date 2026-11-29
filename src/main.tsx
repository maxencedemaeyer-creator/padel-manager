import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.jsx';
import {startAutoUpdate} from './lib/autoUpdate.js';
import {installReadOnlyMode} from './lib/readOnlyMode.js';
import './index.css';

// Mise à jour automatique : quand un joueur revient sur l'app et qu'une
// nouvelle version a été mise en ligne, la page se recharge toute seule
// (voir src/lib/autoUpdate.js — 0 lecture/écriture Firebase).
startAutoUpdate();

// Prévisualisation (branche test) : bloque les écritures + affiche un bandeau.
// Ne fait strictement rien sur le vrai site.
installReadOnlyMode();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
