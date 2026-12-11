import { describe, expect, it } from 'vitest';
// The contract is read, never written, by this test (it is a shared document owned elsewhere).
import contract from '../../../../docs/contracts/desktop-ipc-v1.md?raw';
import { createBridge } from './client';
import type { Transport } from './transport';
import { EVENT_CHANNELS } from './types';

/**
 * Guards the bridge against drifting from docs/contracts/desktop-ipc-v1.md: same command names,
 * same input keys, same event channels. If the contract changes, this fails until the bridge is
 * updated in a coordinated change.
 */
const RUN = '77777777-7777-4777-8777-777777777777';

const sections = contract.split(/^### /m).slice(1);
const documented = new Map<string, string[] | null>();
for (const s of sections) {
  const name = /^(\w+)/.exec(s)?.[1];
  if (!name || !/^[a-z_]+$/.test(name)) continue;
  const after = s.slice(s.indexOf('Input:'));
  const json = s.includes('Input:')
    ? (/Input:\s*`(\{[^`]*\})`/.exec(after)?.[1] ??
      /Input:\s*\n```\w*\n([\s\S]*?)```/.exec(after)?.[1])
    : undefined;
  documented.set(name, json ? Object.keys(JSON.parse(json) as object).sort() : null);
}

/** Calls every bridge method once and records what reached the transport. */
async function observed() {
  const seen = new Map<string, string[] | null>();
  const transport: Transport = {
    provenance: 'live',
    invoke: (cmd, args) => {
      seen.set(cmd, args ? Object.keys(args).sort() : null);
      return Promise.reject(new Error('recording only'));
    },
    listen: () => Promise.resolve(() => undefined),
  };
  const b = createBridge(transport);
  await Promise.all([
    b.getAppInfo(),
    b.getSystemOverview(),
    b.listNetworkInterfaces(),
    b.getNetworkSnapshot(),
    b.runDiagnostic({ profile: 'quick', target: null, authorised: true }),
    b.cancelDiagnostic(RUN),
    b.getDiagnosticRun(RUN),
    b.listDevices(),
    b.getTopology(),
    b.listEvents(),
    b.getPreferences(),
  ]);
  return seen;
}

describe('bridge conforms to docs/contracts/desktop-ipc-v1.md', () => {
  it('the contract document was parsed (guards the parser itself)', () => {
    expect(documented.size).toBe(11);
    expect(documented.get('run_diagnostic')).toEqual(['authorised', 'profile', 'target']);
  });

  it('invokes exactly the documented commands, no more and no fewer', async () => {
    expect([...(await observed()).keys()].sort()).toEqual([...documented.keys()].sort());
  });

  it('sends exactly the documented input keys for every command', async () => {
    const seen = await observed();
    for (const [command, keys] of documented) {
      expect(seen.get(command), command).toEqual(keys);
    }
  });

  it('subscribes to exactly the documented event channels', () => {
    const channels = [...contract.matchAll(/^- `([a-z]+:\/\/[a-z-]+)`/gm)].map((m) => m[1]).sort();
    expect(channels).toEqual(Object.values(EVENT_CHANNELS).sort());
    expect(channels).toHaveLength(4);
  });
});
