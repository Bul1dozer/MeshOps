export type Runtime = 'tauri' | 'browser';

/** Tauri 2 injects `__TAURI_INTERNALS__` into its webview. */
export function detectRuntime(): Runtime {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window ? 'tauri' : 'browser';
}

/** Build-time switch: VITE_MESHOPS_DISABLE_DEMO=1 removes every demo affordance from the UI. */
export const DEMO_DISABLED_AT_BUILD = import.meta.env.VITE_MESHOPS_DISABLE_DEMO === '1';
