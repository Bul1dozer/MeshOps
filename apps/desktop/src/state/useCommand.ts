import { useCallback, useEffect, useState } from 'react';
import type { Bridge, BridgeResult } from '../bridge';
import { useBackend } from './backend';

export type CommandState<T> =
  { status: 'loading' } | { status: 'blocked' } | { status: 'ready'; result: BridgeResult<T> };

/**
 * Runs one bridge call and reports loading / blocked / ready. "Blocked" means there is no
 * backend to ask (plain browser, demo off): no call is made and nothing is fabricated.
 * `depsKey` re-runs the call when it changes; `reload` forces a re-run.
 */
export function useCommand<T>(
  call: (bridge: Bridge) => Promise<BridgeResult<T>>,
  depsKey = '',
): { state: CommandState<T>; reload: () => void } {
  const { bridge, source } = useBackend();
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<{ key: string; result: BridgeResult<T> } | null>(null);
  const key = `${source}|${tick}|${depsKey}`;

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    void call(bridge).then((result) => {
      if (alive) setSettled({ key, result });
    });
    return () => {
      alive = false;
    };
    // `call` is intentionally excluded: callers pass inline closures; `depsKey` carries inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, key]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const state: CommandState<T> = !bridge
    ? { status: 'blocked' }
    : settled?.key === key
      ? { status: 'ready', result: settled.result }
      : { status: 'loading' };
  return { state, reload };
}
