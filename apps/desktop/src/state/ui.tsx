import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type UxMode = 'guided' | 'analyst';
export type ThemeChoice = 'system' | 'light' | 'dark';

interface UiValue {
  mode: UxMode;
  setMode: (m: UxMode) => void;
  theme: ThemeChoice;
  setTheme: (t: ThemeChoice) => void;
}

const KEY = 'meshops.ui.v1';
const UiContext = createContext<UiValue | null>(null);

/**
 * Frontend-only presentation preferences. The IPC contract has no write command for
 * preferences and its `mode` field means the backend operating mode, so these stay local.
 * They contain no secrets and no network data.
 */
function load(): { mode: UxMode; theme: ThemeChoice } {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return {
      mode: raw.mode === 'analyst' ? 'analyst' : 'guided',
      theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
    };
  } catch {
    return { mode: 'guided', theme: 'system' };
  }
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(load);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage may be unavailable; presentation prefs are optional */
    }
    const root = document.documentElement;
    if (state.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', state.theme);
  }, [state]);

  const value = useMemo<UiValue>(
    () => ({
      mode: state.mode,
      theme: state.theme,
      setMode: (mode) => setState((s) => ({ ...s, mode })),
      setTheme: (theme) => setState((s) => ({ ...s, theme })),
    }),
    [state],
  );
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi(): UiValue {
  const v = useContext(UiContext);
  if (!v) throw new Error('useUi must be used inside <UiProvider>');
  return v;
}
