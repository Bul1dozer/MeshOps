import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  DEMO_DISABLED_AT_BUILD,
  createBridge,
  createDemoTransport,
  createTauriTransport,
  detectRuntime,
  type Bridge,
  type Runtime,
  type Transport,
} from '../bridge';

export type DataSource = 'live' | 'demo' | 'none';

interface BackendValue {
  /** Null when no backend can be reached and demo mode is off. */
  bridge: Bridge | null;
  source: DataSource;
  runtime: Runtime;
  /** False when demo affordances are compiled out (VITE_MESHOPS_DISABLE_DEMO=1). */
  demoAllowed: boolean;
  demoEnabled: boolean;
  setDemoEnabled: (on: boolean) => void;
}

const BackendContext = createContext<BackendValue | null>(null);

export interface BackendProviderProps {
  children: ReactNode;
  /** Test seams. In the app these are derived from the environment. */
  runtime?: Runtime;
  liveTransport?: Transport;
  demoTransport?: Transport;
  demoAllowed?: boolean;
  initialDemo?: boolean;
}

/**
 * Chooses the data source. Demo mode is OFF by default everywhere and is never persisted, so a
 * restart always begins with live data (or an honest "unavailable" state). Turning demo off
 * discards the fake backend's in-memory state.
 */
export function BackendProvider({
  children,
  runtime = detectRuntime(),
  liveTransport,
  demoTransport,
  demoAllowed = !DEMO_DISABLED_AT_BUILD,
  initialDemo = false,
}: BackendProviderProps) {
  const [demoRequested, setDemoRequested] = useState(initialDemo);
  // Held in state so that switching demo off can discard the fake backend's in-memory runs.
  const [demo, setDemo] = useState<Transport>(() => demoTransport ?? createDemoTransport());
  const demoEnabled = demoAllowed && demoRequested;

  const live = useMemo(
    () => liveTransport ?? (runtime === 'tauri' ? createTauriTransport() : null),
    [liveTransport, runtime],
  );

  const { bridge, source } = useMemo((): { bridge: Bridge | null; source: DataSource } => {
    if (demoEnabled) return { bridge: createBridge(demo), source: 'demo' };
    if (live) return { bridge: createBridge(live), source: 'live' };
    return { bridge: null, source: 'none' };
  }, [demoEnabled, demo, live]);

  const setDemoEnabled = useCallback(
    (on: boolean) => {
      if (!on) setDemo(demoTransport ?? createDemoTransport());
      setDemoRequested(on);
    },
    [demoTransport],
  );

  const value = useMemo(
    () => ({ bridge, source, runtime, demoAllowed, demoEnabled, setDemoEnabled }),
    [bridge, source, runtime, demoAllowed, demoEnabled, setDemoEnabled],
  );
  return <BackendContext.Provider value={value}>{children}</BackendContext.Provider>;
}

export function useBackend(): BackendValue {
  const v = useContext(BackendContext);
  if (!v) throw new Error('useBackend must be used inside <BackendProvider>');
  return v;
}
