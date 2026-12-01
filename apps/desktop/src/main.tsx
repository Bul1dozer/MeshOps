import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App, AppProviders } from './App';
import './styles/tokens.css';
import './styles/global.css';
import './styles/components.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {/* Hash routing: works under Tauri's custom protocol without server-side rewrites. */}
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppProviders>
        <App />
      </AppProviders>
    </HashRouter>
  </React.StrictMode>,
);
