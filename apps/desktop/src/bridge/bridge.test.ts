import { describe, expect, it, vi } from 'vitest';
import { createBridge } from './client';
import { normaliseError } from './errors';
import * as fixtures from './fixtures';
import type { Transport } from './transport';
import { createDemoTransport } from './transports/demo';
import { createUnavailableTransport } from './transports/unavailable';
import { ERROR_CODES, EVENT_CHANNELS } from './types';

const RUN_ID = '11111111-1111-4111-8111-111111111111';

/** A transport whose responses and calls are fully controlled by the test. */
function fakeTransport(responses: Record<string, unknown> = {}) {
  const calls: { command: string; args?: Record<string, unknown> }[] = [];
  const handlers = new Map<string, (p: unknown) => void>();
  const unlisten = vi.fn();
  const transport: Transport = {
    provenance: 'live',
    invoke: (command, args) => {
      calls.push({ command, args });
      const r = responses[command];
      return r instanceof Error ||
        (typeof r === 'object' && r !== null && 'code' in r && 'retryable' in r)
        ? Promise.reject(r)
        : Promise.resolve(r);
    },
    listen: (event, handler) => {
      handlers.set(event, handler);
      return Promise.resolve(unlisten);
    },
  };
  return { transport, calls, handlers, unlisten };
}

describe('command wrappers map 1:1 onto IPC v1 command names and arguments', () => {
  const run = { runId: RUN_ID, status: 'completed', measurements: [], findings: [], evidence: [] };
  const cases: [
    string,
    (b: ReturnType<typeof createBridge>) => Promise<unknown>,
    unknown,
    Record<string, unknown> | undefined,
  ][] = [
    ['get_app_info', (b) => b.getAppInfo(), fixtures.demoAppInfo, undefined],
    ['get_system_overview', (b) => b.getSystemOverview(), fixtures.demoOverview, undefined],
    [
      'list_network_interfaces',
      (b) => b.listNetworkInterfaces(),
      fixtures.demoInterfaces,
      undefined,
    ],
    ['get_network_snapshot', (b) => b.getNetworkSnapshot(), fixtures.demoSnapshot, undefined],
    [
      'run_diagnostic',
      (b) => b.runDiagnostic({ profile: 'lan', target: null, authorised: true }),
      { runId: RUN_ID, status: 'queued', startedAt: '2026-01-01T00:00:00Z' },
      { profile: 'lan', target: null, authorised: true },
    ],
    [
      'cancel_diagnostic',
      (b) => b.cancelDiagnostic(RUN_ID),
      { runId: RUN_ID, status: 'cancelling' },
      { runId: RUN_ID },
    ],
    ['get_diagnostic_run', (b) => b.getDiagnosticRun(RUN_ID), run, { runId: RUN_ID }],
    ['get_topology', (b) => b.getTopology(), fixtures.demoTopology, undefined],
    ['list_events', (b) => b.listEvents(), fixtures.demoEvents, undefined],
    ['get_preferences', (b) => b.getPreferences(), fixtures.demoPreferences, undefined],
  ];

  it.each(cases)('%s', async (command, invoke, payload, args) => {
    const { transport, calls } = fakeTransport({ [command]: payload });
    const result = (await invoke(createBridge(transport))) as { ok: boolean; data: unknown };
    expect(calls).toEqual([{ command, args }]);
    expect(result.ok).toBe(true);
    expect(result.data).toEqual(payload);
  });

  it('list_devices sends the contract defaults', async () => {
    const { transport, calls } = fakeTransport({ list_devices: { items: [], nextCursor: null } });
    await createBridge(transport).listDevices();
    expect(calls[0]).toEqual({
      command: 'list_devices',
      args: { networkId: null, trustState: null, limit: 200, cursor: null },
    });
  });

  it('list_devices forwards filters and cursor', async () => {
    const { transport, calls } = fakeTransport({ list_devices: { items: [], nextCursor: null } });
    await createBridge(transport).listDevices({ trustState: 'unknown', limit: 25, cursor: 'c1' });
    expect(calls[0]?.args).toEqual({
      networkId: null,
      trustState: 'unknown',
      limit: 25,
      cursor: 'c1',
    });
  });
});

describe('run_diagnostic safety', () => {
  it('never calls the backend without explicit authorisation', async () => {
    const { transport, calls } = fakeTransport();
    const result = await createBridge(transport).runDiagnostic({
      profile: 'quick',
      target: null,
      authorised: false,
    });
    expect(calls).toHaveLength(0);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('permission_denied');
  });
});

describe('error handling', () => {
  it.each(ERROR_CODES)('passes through the %s envelope unchanged', async (code) => {
    const envelope = {
      code,
      message: `m-${code}`,
      details: { a: 1 },
      retryable: code === 'timeout',
    };
    const { transport } = fakeTransport({ get_topology: envelope });
    const result = await createBridge(transport).getTopology();
    expect(result).toEqual({ ok: false, error: envelope, provenance: 'live' });
  });

  it('maps an unrecognised error code to internal_error without losing the message', () => {
    const e = normaliseError({ code: 'brand_new', message: 'hello', retryable: true });
    expect(e.code).toBe('internal_error');
    expect(e.message).toBe('hello');
    expect(e.retryable).toBe(false);
  });

  it('maps a Tauri "command not found" string to not_available', () => {
    expect(normaliseError('Command list_events not found').code).toBe('not_available');
  });

  it('handles strings, Error objects and junk', () => {
    expect(normaliseError('boom').code).toBe('internal_error');
    expect(normaliseError(new Error('x')).message).toBe('x');
    expect(normaliseError(undefined).code).toBe('internal_error');
    expect(normaliseError(42).code).toBe('internal_error');
  });

  it('rejects malformed success payloads instead of rendering them', async () => {
    const { transport } = fakeTransport({
      get_topology: { nodes: 'nope' },
      list_events: { not: 'an array' },
    });
    const bridge = createBridge(transport);
    for (const result of [await bridge.getTopology(), await bridge.listEvents()]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('internal_error');
    }
  });

  it('turns a rejected invoke into an error result and never throws', async () => {
    const { transport } = fakeTransport({ get_app_info: new Error('ipc down') });
    await expect(createBridge(transport).getAppInfo()).resolves.toMatchObject({ ok: false });
  });
});

describe('provenance', () => {
  it('tags live and demo results differently', async () => {
    const live = fakeTransport({ get_app_info: fixtures.demoAppInfo });
    expect((await createBridge(live.transport).getAppInfo()).provenance).toBe('live');
    const demo = createBridge(createDemoTransport({ stepMs: 0 }));
    expect((await demo.getAppInfo()).provenance).toBe('demo');
    expect(demo.provenance).toBe('demo');
  });

  it('tags errors with the transport provenance too', async () => {
    const result = await createBridge(createUnavailableTransport()).getSystemOverview();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not_available');
  });
});

describe('events', () => {
  it('subscribes to the four contract channels and returns the unlisten handle', async () => {
    const { transport, handlers, unlisten } = fakeTransport();
    const bridge = createBridge(transport);
    const off = [
      await bridge.onDiagnosticProgress(() => undefined),
      await bridge.onDiagnosticCompleted(() => undefined),
      await bridge.onDeviceObserved(() => undefined),
      await bridge.onPermissionChanged(() => undefined),
    ];
    expect([...handlers.keys()].sort()).toEqual(Object.values(EVENT_CHANNELS).sort());
    off.forEach((f) => f());
    expect(unlisten).toHaveBeenCalledTimes(4);
  });

  it('delivers well-formed payloads and drops malformed ones', async () => {
    const { transport, handlers } = fakeTransport();
    const seen: unknown[] = [];
    await createBridge(transport).onDiagnosticProgress((p) => seen.push(p));
    const handler = handlers.get('diagnostic://progress');
    handler?.({ runId: RUN_ID, stage: 'dns', percent: 35, message: 'Resolving test targets' });
    handler?.({ nonsense: true });
    expect(seen).toHaveLength(1);
  });

  it('survives a failing listen()', async () => {
    const transport: Transport = {
      provenance: 'live',
      invoke: () => Promise.resolve(null),
      listen: () => Promise.reject(new Error('no event capability')),
    };
    const off = await createBridge(transport).onDeviceObserved(() => undefined);
    expect(() => off()).not.toThrow();
  });
});

describe('demo transport', () => {
  it('uses only documentation-reserved address and MAC ranges in fixtures', () => {
    const text = JSON.stringify(fixtures);
    const ips = text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? [];
    const allowed = /^(192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|127\.0\.0\.1)/;
    expect(ips.filter((ip) => !allowed.test(ip))).toEqual([]);
    const macs = text.match(/\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi) ?? [];
    expect(macs.filter((m) => !m.toLowerCase().startsWith('00:00:5e:00:53:'))).toEqual([]);
  });

  it('runs a full lifecycle: accepted → progress → completed → results', async () => {
    vi.useFakeTimers();
    try {
      const bridge = createBridge(createDemoTransport({ stepMs: 10 }));
      const progress: number[] = [];
      const completed: string[] = [];
      await bridge.onDiagnosticProgress((p) => progress.push(p.percent));
      await bridge.onDiagnosticCompleted((c) => completed.push(c.status));
      const accepted = await bridge.runDiagnostic({
        profile: 'full',
        target: null,
        authorised: true,
      });
      expect(accepted.ok).toBe(true);
      if (!accepted.ok) return;
      const early = await bridge.getDiagnosticRun(accepted.data.runId);
      expect(early.ok && early.data.measurements).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(progress.length).toBeGreaterThan(1);
      expect(progress).toEqual([...progress].sort((a, b) => a - b));
      expect(completed).toEqual(['completed']);
      const done = await bridge.getDiagnosticRun(accepted.data.runId);
      expect(done.ok && done.data.measurements.length).toBeGreaterThan(0);
      expect(done.provenance).toBe('demo');
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports cancellation and reports cancelled', async () => {
    vi.useFakeTimers();
    try {
      const bridge = createBridge(createDemoTransport({ stepMs: 10 }));
      const completed: string[] = [];
      await bridge.onDiagnosticCompleted((c) => completed.push(c.status));
      const accepted = await bridge.runDiagnostic({
        profile: 'quick',
        target: null,
        authorised: true,
      });
      if (!accepted.ok) throw new Error('expected ok');
      const cancel = await bridge.cancelDiagnostic(accepted.data.runId);
      expect(cancel.ok && cancel.data.status).toBe('cancelling');
      await vi.advanceTimersByTimeAsync(200);
      expect(completed).toEqual(['cancelled']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a target it cannot validate rather than pretending', async () => {
    const bridge = createBridge(createDemoTransport({ stepMs: 0 }));
    const r = await bridge.runDiagnostic({
      profile: 'lan',
      target: '192.0.2.0/24',
      authorised: true,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('invalid_scope');
  });

  it('paginates and filters devices', async () => {
    const bridge = createBridge(createDemoTransport({ stepMs: 0 }));
    const first = await bridge.listDevices({ limit: 4 });
    expect(first.ok && first.data.items).toHaveLength(4);
    const next = first.ok ? first.data.nextCursor : null;
    expect(next).not.toBeNull();
    const second = await bridge.listDevices({ limit: 4, cursor: next });
    expect(second.ok && second.data.items[0]?.deviceId).toBe('demo-dev-05');
    const untrusted = await bridge.listDevices({ trustState: 'untrusted' });
    expect(untrusted.ok && untrusted.data.items.every((d) => d.trustState === 'untrusted')).toBe(
      true,
    );
  });
});
