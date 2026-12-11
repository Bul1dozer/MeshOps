import type { Transport } from '../transport';

/** Live transport. This is the ONLY module allowed to import @tauri-apps/* (enforced by ESLint). */
export function createTauriTransport(): Transport {
  return {
    provenance: 'live',
    async invoke(command, args) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke(command, args);
    },
    async listen(event, handler) {
      const { listen } = await import('@tauri-apps/api/event');
      const unlisten = await listen(event, (e) => handler(e.payload));
      // Tauri's unlisten is asynchronous and rejects if the runtime is already gone (for example
      // while a window closes). Unsubscribing is best-effort cleanup, so it must never surface as
      // an unhandled rejection.
      return () => {
        try {
          void Promise.resolve(unlisten()).catch(() => undefined);
        } catch {
          /* the listener is already gone */
        }
      };
    },
  };
}
