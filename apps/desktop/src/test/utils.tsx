import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App, AppProviders } from '../App';
import type { BackendProviderProps } from '../state/backend';

/** Renders the whole app at a route with a chosen runtime / transports. */
export function renderApp(
  route = '/',
  backend: Omit<BackendProviderProps, 'children'> = { runtime: 'tauri' },
) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppProviders {...backend}>
        <App />
      </AppProviders>
    </MemoryRouter>,
  );
}
