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
      return listen(event, (e) => handler(e.payload));
    },
  };
}
