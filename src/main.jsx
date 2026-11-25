import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './shared/components/ErrorBoundary.jsx';
import * as serviceWorkerRegistration from './shared/services/serviceWorkerRegistration.js';
import './shared/styles/index.css';

const rootElement = document.getElementById('root');

if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );

  // Safe Service Worker registration strategy (production and localhost supported)
  serviceWorkerRegistration.register();
}
