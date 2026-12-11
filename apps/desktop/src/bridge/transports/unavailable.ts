import { makeError } from '../errors';
import type { Transport } from '../transport';

/** Used in a plain browser with demo mode off. Never fabricates data. */
export function createUnavailableTransport(): Transport {
  return {
    provenance: 'live',
    invoke: () =>
      Promise.reject(
        makeError('not_available', 'The MeshOps desktop backend is not available in this browser.'),
      ),
    listen: () => Promise.resolve(() => undefined),
  };
}
