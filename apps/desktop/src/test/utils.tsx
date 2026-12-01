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
    <MemoryRouter
      initialEntries={[route]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AppProviders {...backend}>
        <App />
      </AppProviders>
    </MemoryRouter>,
  );
}

import type { IpcError, Transport } from '../bridge';
import { makeError } from '../bridge';
import * as fx from '../bridge/fixtures';

/** Marker: make a scripted command reject with an IPC error envelope. */
export const fail = (code: IpcError['code'], message: string, retryable = false) => ({
  __fail: makeError(code, message, retryable),
});
type Failure = ReturnType<typeof fail>;
export type Responder =
  unknown | Failure | ((args: Record<string, unknown> | undefined) => unknown);

const OK: Record<string, unknown> = {
  get_app_info: fx.demoAppInfo,
  get_system_overview: fx.demoOverview,
  list_network_interfaces: fx.demoInterfaces,
  get_network_snapshot: fx.demoSnapshot,
  list_devices: { items: fx.demoDevices, nextCursor: null },
  get_topology: fx.demoTopology,
  list_events: fx.demoEvents,
  get_preferences: fx.demoPreferences,
};

/**
 * A fully scripted LIVE transport (these fixtures stand in for a backend; they are test data,
 * not product data). Unlisted commands answer with sensible success payloads.
 */
export function scriptedTransport(responses: Record<string, Responder> = {}) {
  const calls: { command: string; args?: Record<string, unknown> }[] = [];
  const handlers = new Map<string, Set<(p: unknown) => void>>();
  const transport: Transport = {
    provenance: 'live',
    async invoke(command, args) {
      calls.push({ command, args });
      const r = command in responses ? responses[command] : OK[command];
      const value =
        typeof r === 'function' ? await (r as (a?: Record<string, unknown>) => unknown)(args) : r;
      if (value && typeof value === 'object' && '__fail' in value) throw (value as Failure).__fail;
      if (value === undefined) throw makeError('not_available', `${command} is not scripted`);
      return value;
    },
    async listen(event, handler) {
      const set = handlers.get(event) ?? new Set();
      set.add(handler);
      handlers.set(event, set);
      return () => set.delete(handler);
    },
  };
  const emit = (event: string, payload: unknown) => handlers.get(event)?.forEach((h) => h(payload));
  return { transport, calls, emit };
}
