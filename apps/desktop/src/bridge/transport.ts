import type { Provenance } from './types';

/**
 * The only seam between the bridge and the outside world. Implementations:
 *  - transports/tauri.ts   live backend (the sole importer of @tauri-apps/*)
 *  - transports/demo.ts    synthetic fixtures, always provenance "demo"
 *  - transports/unavailable.ts  used when no backend can be reached
 */
export interface Transport {
  readonly provenance: Provenance;
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  listen(event: string, handler: (payload: unknown) => void): Promise<() => void>;
}
