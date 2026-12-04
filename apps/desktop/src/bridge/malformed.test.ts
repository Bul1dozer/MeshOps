import { describe, expect, it, vi } from 'vitest';
import { createBridge, type Bridge } from './client';
import type { Transport } from './transport';
import { EVENT_CHANNELS, type BridgeResult } from './types';

const RUN = '11111111-1111-4111-8111-111111111111';
const TS = '2026-01-01T09:00:00Z';

/** A transport that answers every command with the given payload. */
function answering(payload: unknown, listeners = new Map<string, (p: unknown) => void>()) {
  const transport: Transport = {
    provenance: 'live',
    invoke: () => Promise.resolve(payload),
    listen: (event, handler) => {
      listeners.set(event, handler);
      return Promise.resolve(() => undefined);
    },
  };
  return { transport, listeners };
}

type Call = (b: Bridge) => Promise<BridgeResult<unknown>>;
const iface = {
  id: 'en0',
  name: 'Wi-Fi',
  kind: 'wifi',
  macAddress: null,
  ipv4Addresses: [],
  isUp: true,
  isDefaultRoute: true,
  mtu: null,
};

/** One malformed-nested-entry payload per bridge method, with the problem it must report. */
const MALFORMED: [string, Call, unknown, string][] = [
  [
    'get_app_info',
    (b) => b.getAppInfo(),
    { name: 'M', version: '1', platform: 'beos', mode: 'local' },
    'platform',
  ],
  [
    'get_system_overview',
    (b) => b.getSystemOverview(),
    {
      hostname: 'h',
      platform: 'linux',
      osVersion: '1',
      architecture: 'x',
      activeInterfaceId: null,
      localIpv4: null,
      defaultGateway: null,
      networkPermission: 'maybe',
    },
    'networkPermission',
  ],
  [
    'list_network_interfaces',
    (b) => b.listNetworkInterfaces(),
    [iface, null],
    '[1]: expected object, got null',
  ],
  [
    'get_network_snapshot',
    (b) => b.getNetworkSnapshot(),
    { capturedAt: TS, interfaces: [42], defaultGateway: null, dnsServers: [], wifi: null },
    'interfaces[0]',
  ],
  [
    'run_diagnostic',
    (b) => b.runDiagnostic({ profile: 'quick', target: null, authorised: true }),
    { runId: 'x', status: 'queued', startedAt: TS },
    'runId',
  ],
  [
    'cancel_diagnostic',
    (b) => b.cancelDiagnostic(RUN),
    { runId: RUN, status: 'stopped' },
    'status',
  ],
  [
    'get_diagnostic_run',
    (b) => b.getDiagnosticRun(RUN),
    { runId: RUN, status: 'completed', measurements: [null], findings: [], evidence: [] },
    'measurements[0]: expected object, got null',
  ],
  [
    'list_devices',
    (b) => b.listDevices(),
    { items: [null], nextCursor: null },
    'items[0]: expected object, got null',
  ],
  [
    'get_topology',
    (b) => b.getTopology(),
    { nodes: [], edges: [{ sourceId: 'a', targetId: 'b' }], generatedAt: TS },
    'edges[0].evidenceType: missing required field',
  ],
  ['list_events', (b) => b.listEvents(), [null], '[0]: expected object, got null'],
  ['get_preferences', (b) => b.getPreferences(), { mode: 'cloud', theme: null }, 'mode'],
];

describe('malformed nested payloads become structured bridge errors', () => {
  it.each(MALFORMED)('%s', async (command, call, payload, problem) => {
    const result = await call(createBridge(answering(payload).transport));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.provenance).toBe('live');
    expect(result.error).toMatchObject({
      code: 'internal_error',
      message: `The backend returned an unexpected response for "${command}".`,
      retryable: false,
    });
    const details = result.error.details as { command: string; problem: string };
    expect(details.command).toBe(command);
    expect(details.problem).toContain(problem);
  });

  it('never throws, even when the payload cannot be inspected', async () => {
    const hostile = {
      get items(): unknown {
        throw new Error('boom');
      },
      nextCursor: null,
    };
    const result = await createBridge(answering(hostile).transport).listDevices();
    expect(result).toMatchObject({ ok: false, error: { code: 'internal_error' } });
    if (!result.ok) {
      expect(result.error.message).toMatch(/unexpected response/);
      expect((result.error.details as { problem: string }).problem).toBe(
        '$: could not be inspected',
      );
    }
  });

  it('does not echo payload values into the error (only paths and types)', async () => {
    const secret = 'SECRET-TOKEN-123';
    const result = await createBridge(
      answering({
        items: [{ deviceId: 'd', displayName: { leak: secret }, trustState: 'trusted' }],
        nextCursor: null,
      }).transport,
    ).listDevices();
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  // Labelled rows: it.each would otherwise spread array-valued rows into separate arguments.
  const JUNK: [string, unknown][] = [
    ['null', null],
    ['undefined', undefined],
    ['number', 0],
    ['empty string', ''],
    ['string', 'ok'],
    ['boolean', true],
    ['empty object', {}],
    ['array of nulls', [null]],
  ];
  it.each(JUNK)('rejects a %s payload from every command', async (_label, payload) => {
    const bridge = createBridge(answering(payload).transport);
    for (const [command, call] of MALFORMED) {
      expect((await call(bridge)).ok, command).toBe(false);
    }
  });

  it('accepts an empty array only where an empty list is a valid response', async () => {
    const bridge = createBridge(answering([]).transport);
    const accepted: string[] = [];
    for (const [command, call] of MALFORMED) if ((await call(bridge)).ok) accepted.push(command);
    expect(accepted.sort()).toEqual(['list_events', 'list_network_interfaces']);
  });

  it('passes valid payloads through untouched, including unknown extra fields', async () => {
    const payload = {
      items: [
        { deviceId: 'd1', displayName: 'Demo', trustState: 'trusted', futureField: { a: 1 } },
      ],
      nextCursor: 'c2',
      futureTopLevel: true,
    };
    const result = await createBridge(answering(payload).transport).listDevices();
    expect(result).toEqual({ ok: true, data: payload, provenance: 'live' });
  });
});

describe('fractional percentages (Rust u8 fields) are malformed', () => {
  const snapshot = (signalPercent: unknown) => ({
    capturedAt: TS,
    interfaces: [],
    defaultGateway: null,
    dnsServers: [],
    wifi: { ssid: 's', signalPercent, channel: 36 },
  });

  it('get_network_snapshot rejects signalPercent 72.5 and reports the failing path', async () => {
    const result = await createBridge(answering(snapshot(72.5)).transport).getNetworkSnapshot();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('internal_error');
    expect((result.error.details as { problem: string }).problem).toBe(
      'wifi.signalPercent: expected integer, got number',
    );
  });

  it.each([0, 72, 100])('get_network_snapshot accepts the integer signalPercent %d', async (v) => {
    expect((await createBridge(answering(snapshot(v)).transport).getNetworkSnapshot()).ok).toBe(
      true,
    );
  });

  it('get_network_snapshot still accepts signalPercent null (Option<u8>)', async () => {
    expect((await createBridge(answering(snapshot(null)).transport).getNetworkSnapshot()).ok).toBe(
      true,
    );
  });

  it('drops a progress event with percent 35.5 and delivers the integer 35', async () => {
    const { transport, listeners } = answering(null);
    const handler = vi.fn();
    await createBridge(transport).onDiagnosticProgress(handler);
    const fire = listeners.get(EVENT_CHANNELS.diagnosticProgress)!;
    fire({ runId: RUN, stage: 'dns', percent: 35.5, message: 'm' });
    expect(handler).not.toHaveBeenCalled();
    fire({ runId: RUN, stage: 'dns', percent: 35, message: 'm' });
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe('malformed event payloads are dropped, never delivered', () => {
  const channels: [
    string,
    (b: Bridge, h: (p: unknown) => void) => Promise<() => void>,
    unknown,
    unknown,
  ][] = [
    [
      EVENT_CHANNELS.diagnosticProgress,
      (b, h) => b.onDiagnosticProgress(h),
      { runId: RUN, stage: 'dns', percent: 35, message: 'm' },
      { runId: RUN, stage: 'dns', percent: 999, message: 'm' },
    ],
    [
      EVENT_CHANNELS.diagnosticCompleted,
      (b, h) => b.onDiagnosticCompleted(h),
      { runId: RUN, status: 'completed' },
      { runId: RUN, status: 'done' },
    ],
    [
      EVENT_CHANNELS.deviceObserved,
      (b, h) => b.onDeviceObserved(h),
      { deviceId: 'd1', observedAt: TS },
      { deviceId: null, observedAt: TS },
    ],
    [
      EVENT_CHANNELS.permissionChanged,
      (b, h) => b.onPermissionChanged(h),
      { permission: 'local_network', state: 'granted' },
      { permission: 'local_network', state: 'maybe' },
    ],
  ];

  it.each(channels)('%s', async (channel, subscribe, good, bad) => {
    const { transport, listeners } = answering(null);
    const handler = vi.fn();
    await subscribe(createBridge(transport), handler);
    const fire = listeners.get(channel)!;
    for (const junk of [bad, null, undefined, 42, 'x', [], {}]) fire(junk);
    expect(handler).not.toHaveBeenCalled();
    fire(good);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(good);
  });
});
