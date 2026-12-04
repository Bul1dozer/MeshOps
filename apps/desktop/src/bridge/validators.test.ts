import { describe, expect, it } from 'vitest';
import { validateEvent, validateResponse, type CommandName, type EventKind } from './validators';

const RUN = '11111111-1111-4111-8111-111111111111';
const TS = '2026-01-01T09:00:00Z';

const iface = {
  id: 'en0',
  name: 'Wi-Fi',
  kind: 'wifi',
  macAddress: '00:00:5e:00:53:01',
  ipv4Addresses: ['192.0.2.10/24'],
  isUp: true,
  isDefaultRoute: true,
  mtu: 1500,
};

/** One fully populated, valid payload per command (nullable fields hold real values). */
const VALID: Record<CommandName, unknown> = {
  get_app_info: { name: 'MeshOps', version: '0.1.0', platform: 'macos', mode: 'local' },
  get_system_overview: {
    hostname: 'demo-host',
    platform: 'linux',
    osVersion: 'v1',
    architecture: 'aarch64',
    activeInterfaceId: 'en0',
    localIpv4: '192.0.2.10',
    defaultGateway: '192.0.2.1',
    networkPermission: 'granted',
  },
  list_network_interfaces: [
    iface,
    { ...iface, id: 'lo0', kind: 'loopback', macAddress: null, mtu: null },
  ],
  get_network_snapshot: {
    capturedAt: TS,
    interfaces: [iface],
    defaultGateway: '192.0.2.1',
    dnsServers: ['198.51.100.53'],
    wifi: { ssid: 'demo', signalPercent: 72, channel: 36 },
  },
  run_diagnostic: { runId: RUN, status: 'queued', startedAt: TS },
  cancel_diagnostic: { runId: RUN, status: 'cancelling' },
  get_diagnostic_run: {
    runId: RUN,
    status: 'completed',
    measurements: [{ name: 'rtt', value: 2.5, unit: 'ms', observedAt: TS }],
    findings: [{ id: 'f1', title: 'T', description: 'D', confidence: 'low' }],
    evidence: [{ id: 'e1', evidenceType: 'icmp', source: 'probe' }],
  },
  list_devices: {
    items: [
      { deviceId: 'd1', displayName: 'Demo', trustState: 'trusted' },
      { deviceId: 'd2', displayName: null, trustState: 'unknown' },
    ],
    nextCursor: 'c2',
  },
  get_topology: {
    nodes: [{ id: 'n1', label: 'Gateway', nodeType: 'gateway' }],
    edges: [{ sourceId: 'n1', targetId: 'n2', evidenceType: 'arp', source: 'scan' }],
    generatedAt: TS,
  },
  list_events: [{ id: 'ev1', eventType: 'device.observed', occurredAt: TS, acknowledged: false }],
  get_preferences: { mode: 'local', theme: 'dark' },
};
const COMMANDS = Object.keys(VALID) as CommandName[];

const VALID_EVENTS: Record<EventKind, unknown> = {
  progress: { runId: RUN, stage: 'dns', percent: 35, message: 'Resolving' },
  completed: { runId: RUN, status: 'completed' },
  deviceObserved: { deviceId: 'd1', observedAt: TS },
  permission: { permission: 'local_network', state: 'granted' },
};

// ---- helpers --------------------------------------------------------------------------------

type Path = (string | number)[];
const clone = <T>(v: T): T => structuredClone(v);

function getAt(root: unknown, path: Path): unknown {
  return path.reduce<unknown>((o, k) => (o as Record<string | number, unknown>)[k], root);
}
/** Returns a modified deep copy. `value` replaces the node at `path`; DELETE removes the key. */
const DELETE = Symbol('delete');
function change(root: unknown, path: Path, value: unknown | typeof DELETE): unknown {
  if (path.length === 0) return value;
  const copy = clone(root) as Record<string | number, unknown>;
  const parent = getAt(copy, path.slice(0, -1)) as Record<string | number, unknown>;
  const key = path[path.length - 1] as string | number;
  if (value === DELETE) delete parent[key];
  else parent[key] = value;
  return copy;
}
/** Every node below the root, with its parent kind. */
function nodes(v: unknown, path: Path = []): { path: Path; value: unknown; inArray: boolean }[] {
  const out: { path: Path; value: unknown; inArray: boolean }[] = [];
  if (Array.isArray(v)) {
    v.forEach((x, i) => {
      out.push({ path: [...path, i], value: x, inArray: true }, ...nodes(x, [...path, i]));
    });
  } else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.push({ path: [...path, k], value: x, inArray: false }, ...nodes(x, [...path, k]));
    }
  }
  return out;
}
const fmt = (p: Path) =>
  p.map((k) => (typeof k === 'number' ? `[${k}]` : `.${k}`)).join('') || '(root)';

// ---- baseline -------------------------------------------------------------------------------

describe('valid payloads are accepted', () => {
  it.each(COMMANDS)('%s: a complete valid payload passes', (c) => {
    expect(validateResponse(c, VALID[c])).toBeNull();
  });

  it('accepts empty arrays and a null cursor / wifi / displayName / mtu', () => {
    expect(validateResponse('list_devices', { items: [], nextCursor: null })).toBeNull();
    expect(validateResponse('list_network_interfaces', [])).toBeNull();
    expect(validateResponse('list_events', [])).toBeNull();
    expect(validateResponse('get_topology', { nodes: [], edges: [], generatedAt: TS })).toBeNull();
    expect(
      validateResponse('get_diagnostic_run', {
        runId: RUN,
        status: 'queued',
        measurements: [],
        findings: [],
        evidence: [],
      }),
    ).toBeNull();
    const snap = {
      ...(VALID.get_network_snapshot as object),
      wifi: null,
      defaultGateway: null,
      dnsServers: [],
    };
    expect(validateResponse('get_network_snapshot', snap)).toBeNull();
  });

  it('accepts every documented enum value', () => {
    for (const platform of ['macos', 'windows', 'linux', 'other']) {
      expect(
        validateResponse('get_app_info', { ...(VALID.get_app_info as object), platform }),
      ).toBeNull();
    }
    for (const kind of ['wifi', 'ethernet', 'loopback', 'vpn', 'other']) {
      expect(validateResponse('list_network_interfaces', [{ ...iface, kind }])).toBeNull();
    }
    for (const networkPermission of [
      'granted',
      'denied',
      'not_determined',
      'restricted',
      'unsupported',
    ]) {
      expect(
        validateResponse('get_system_overview', {
          ...(VALID.get_system_overview as object),
          networkPermission,
        }),
      ).toBeNull();
    }
    for (const status of ['queued', 'running', 'cancelling', 'completed', 'failed', 'cancelled']) {
      expect(validateResponse('run_diagnostic', { runId: RUN, status, startedAt: TS })).toBeNull();
    }
    for (const trustState of ['unknown', 'trusted', 'untrusted']) {
      expect(
        validateResponse('list_devices', {
          items: [{ deviceId: 'd', displayName: null, trustState }],
          nextCursor: null,
        }),
      ).toBeNull();
    }
    for (const confidence of ['low', 'medium', 'high', 'confirmed']) {
      const run = clone(VALID.get_diagnostic_run) as { findings: { confidence: string }[] };
      run.findings[0]!.confidence = confidence;
      expect(validateResponse('get_diagnostic_run', run)).toBeNull();
    }
  });

  it('accepts RFC 3339 variants emitted by the Rust core (nanoseconds, offsets, leap day)', () => {
    for (const ts of [
      '2026-01-01T09:00:00Z',
      '2026-01-01T09:00:00.123456789Z',
      '2026-01-01T09:00:00.5+02:00',
      '2026-01-01T09:00:00-05:30',
      '2024-02-29T00:00:00Z',
      '2026-12-31T23:59:60Z',
    ]) {
      expect(
        validateResponse('run_diagnostic', { runId: RUN, status: 'queued', startedAt: ts }),
      ).toBeNull();
    }
  });

  it('ignores unknown extra fields at every level (additive contract evolution)', () => {
    for (const c of COMMANDS) {
      const payload = clone(VALID[c]);
      const targets: Path[] = [
        [],
        ...nodes(payload)
          .filter((n) => n.value !== null && typeof n.value === 'object' && !Array.isArray(n.value))
          .map((n) => n.path),
      ];
      for (const path of targets) {
        const host = getAt(payload, path);
        if (host !== null && typeof host === 'object' && !Array.isArray(host)) {
          (host as Record<string, unknown>).futureField = { anything: [1, 2, 3] };
        }
      }
      expect(validateResponse(c, payload), c).toBeNull();
    }
  });
});

// ---- explicit regression cases (Issue #5) -------------------------------------------------

describe('P2 regression: list_devices nested entries', () => {
  const devices = (items: unknown, nextCursor: unknown = null) => ({ items, nextCursor });
  const good = { deviceId: 'd1', displayName: 'Demo', trustState: 'trusted' };

  it('rejects the exact case from the review: { items: [null] }', () => {
    expect(validateResponse('list_devices', { items: [null], nextCursor: null })).toBe(
      'items[0]: expected object, got null',
    );
  });

  it.each([
    ['null entry', [good, null], 'items[1]: expected object, got null'],
    ['undefined entry', [undefined], 'items[0]: expected object, got undefined'],
    ['string entry', ['d1'], 'items[0]: expected object, got string'],
    ['number entry', [42], 'items[0]: expected object, got number'],
    ['boolean entry', [true], 'items[0]: expected object, got boolean'],
    ['array entry', [[good]], 'items[0]: expected object, got array'],
    ['empty object entry', [{}], 'items[0].deviceId: missing required field'],
    [
      'missing deviceId',
      [{ displayName: 'x', trustState: 'unknown' }],
      'items[0].deviceId: missing required field',
    ],
    [
      'missing displayName',
      [{ deviceId: 'd', trustState: 'unknown' }],
      'items[0].displayName: missing required field',
    ],
    [
      'missing trustState',
      [{ deviceId: 'd', displayName: null }],
      'items[0].trustState: missing required field',
    ],
    [
      'numeric deviceId',
      [{ ...good, deviceId: 7 }],
      'items[0].deviceId: expected string, got number',
    ],
    ['empty deviceId', [{ ...good, deviceId: '' }], 'items[0].deviceId: expected non-empty string'],
    [
      'numeric displayName',
      [{ ...good, displayName: 7 }],
      'items[0].displayName: expected string, got number',
    ],
    [
      'invalid trustState',
      [{ ...good, trustState: 'banana' }],
      'items[0].trustState: invalid device trust state "banana"',
    ],
    [
      'trustState wrong case',
      [{ ...good, trustState: 'Trusted' }],
      'items[0].trustState: invalid device trust state "Trusted"',
    ],
    [
      'trustState null',
      [{ ...good, trustState: null }],
      'items[0].trustState: expected device trust state, got null',
    ],
    [
      'bad entry deep in the list',
      [good, good, good, { ...good, trustState: 'x' }],
      'items[3].trustState: invalid device trust state "x"',
    ],
  ])('rejects %s', (_name, items, problem) => {
    expect(validateResponse('list_devices', devices(items))).toBe(problem);
  });

  it.each([
    ['items missing', { nextCursor: null }, 'items: missing required field'],
    ['items null', devices(null), 'items: expected array, got null'],
    ['items object', devices({}), 'items: expected array, got object'],
    ['items string', devices('d1'), 'items: expected array, got string'],
    ['nextCursor missing', { items: [] }, 'nextCursor: missing required field'],
    [
      'nextCursor undefined',
      { items: [], nextCursor: undefined },
      'nextCursor: expected string, got undefined',
    ],
    ['nextCursor number', devices([], 42), 'nextCursor: expected string, got number'],
    ['nextCursor object', devices([], { after: 'x' }), 'nextCursor: expected string, got object'],
    ['nextCursor array', devices([], ['x']), 'nextCursor: expected string, got array'],
    ['nextCursor boolean', devices([], false), 'nextCursor: expected string, got boolean'],
    ['nextCursor empty string', devices([], ''), 'nextCursor: expected non-empty string'],
  ])('rejects invalid pagination: %s', (_name, payload, problem) => {
    expect(validateResponse('list_devices', payload)).toBe(problem);
  });

  it.each([null, undefined, 42, 'x', true, [], [good]])(
    'rejects a non-object top level: %j',
    (payload) => {
      expect(validateResponse('list_devices', payload)).not.toBeNull();
    },
  );
});

describe('all other array-bearing responses reject malformed entries', () => {
  const entry = (command: CommandName, path: Path) => getAt(VALID[command], path);

  it.each<[CommandName, string, Path]>([
    ['list_network_interfaces', 'interface entries', [0]],
    ['get_network_snapshot', 'snapshot interface entries', ['interfaces', 0]],
    ['get_diagnostic_run', 'measurement entries', ['measurements', 0]],
    ['get_diagnostic_run', 'finding entries', ['findings', 0]],
    ['get_diagnostic_run', 'evidence entries', ['evidence', 0]],
    ['get_topology', 'node entries', ['nodes', 0]],
    ['get_topology', 'edge entries', ['edges', 0]],
    ['list_events', 'event entries', [0]],
  ])('%s: %s reject null, primitives, arrays and empty objects', (command, _what, path) => {
    expect(entry(command, path)).toBeTruthy();
    for (const bad of [null, undefined, 0, 'x', true, [], {}]) {
      expect(
        validateResponse(command, change(VALID[command], path, bad)),
        `${command} ${fmt(path)} = ${String(bad)}`,
      ).not.toBeNull();
    }
  });

  it('reports the path of the offending nested entry', () => {
    const events = VALID.list_events as unknown[];
    expect(validateResponse('list_events', [events[0], null])).toBe(
      '[1]: expected object, got null',
    );
    expect(
      validateResponse(
        'get_diagnostic_run',
        change(VALID.get_diagnostic_run, ['findings', 0], null),
      ),
    ).toBe('findings[0]: expected object, got null');
    expect(
      validateResponse('get_topology', change(VALID.get_topology, ['edges', 0, 'source'], DELETE)),
    ).toBe('edges[0].source: missing required field');
    expect(
      validateResponse(
        'get_network_snapshot',
        change(VALID.get_network_snapshot, ['interfaces', 0, 'kind'], 'x'),
      ),
    ).toBe('interfaces[0].kind: invalid interface kind "x"');
  });

  it.each([
    ['interface kind', 'list_network_interfaces', [0, 'kind'], 'bluetooth'],
    ['finding confidence', 'get_diagnostic_run', ['findings', 0, 'confidence'], 'critical'],
    ['run status', 'get_diagnostic_run', ['status'], 'done'],
    ['permission state', 'get_system_overview', ['networkPermission'], 'maybe'],
    ['platform', 'get_system_overview', ['platform'], 'beos'],
    ['backend mode', 'get_app_info', ['mode'], 'cloud'],
    ['preferences mode', 'get_preferences', ['mode'], 'hybrid'],
    ['run accepted status', 'run_diagnostic', ['status'], 'started'],
    ['cancel status', 'cancel_diagnostic', ['status'], 'stopped'],
  ] as [string, CommandName, Path, string][])(
    'rejects invalid enum value: %s',
    (_n, command, path, value) => {
      expect(validateResponse(command, change(VALID[command], path, value))).toMatch(
        /invalid .* "/,
      );
    },
  );

  it('rejects enum values that are the right words in the wrong case or type', () => {
    expect(
      validateResponse('get_app_info', change(VALID.get_app_info, ['platform'], 'MacOS')),
    ).toMatch(/invalid platform/);
    expect(validateResponse('get_app_info', change(VALID.get_app_info, ['platform'], 1))).toMatch(
      /expected platform, got number/,
    );
    expect(
      validateResponse('get_app_info', change(VALID.get_app_info, ['platform'], null)),
    ).toMatch(/expected platform, got null/);
  });

  it('enforces the contract rule that every edge carries an evidence type and a source', () => {
    for (const field of ['evidenceType', 'source']) {
      expect(
        validateResponse('get_topology', change(VALID.get_topology, ['edges', 0, field], DELETE)),
      ).toMatch(/missing required field/);
      expect(
        validateResponse('get_topology', change(VALID.get_topology, ['edges', 0, field], '')),
      ).toMatch(/non-empty/);
      expect(
        validateResponse('get_topology', change(VALID.get_topology, ['edges', 0, field], null)),
      ).toMatch(/got null/);
    }
  });

  it.each([
    ['value is a string', ['measurements', 0, 'value'], '2.5'],
    ['value is NaN', ['measurements', 0, 'value'], Number.NaN],
    ['value is Infinity', ['measurements', 0, 'value'], Number.POSITIVE_INFINITY],
    ['value is null', ['measurements', 0, 'value'], null],
    ['unit missing', ['measurements', 0, 'unit'], DELETE],
    ['observedAt not a timestamp', ['measurements', 0, 'observedAt'], 'yesterday'],
    ['runId not a UUID', ['runId'], 'run-1'],
  ] as [string, Path, unknown][])('get_diagnostic_run: %s', (_n, path, value) => {
    expect(
      validateResponse('get_diagnostic_run', change(VALID.get_diagnostic_run, path, value)),
    ).not.toBeNull();
  });

  it.each([
    ['signalPercent above 100', ['wifi', 'signalPercent'], 101],
    ['signalPercent negative', ['wifi', 'signalPercent'], -1],
    ['signalPercent not a number', ['wifi', 'signalPercent'], '72'],
    ['channel fractional', ['wifi', 'channel'], 36.5],
    ['wifi is an array', ['wifi'], []],
    ['wifi missing ssid', ['wifi', 'ssid'], DELETE],
    ['dnsServers has a null', ['dnsServers'], [null]],
    ['dnsServers has a number', ['dnsServers'], [53]],
    ['capturedAt invalid', ['capturedAt'], '2026-13-01T00:00:00Z'],
    ['interfaces not an array', ['interfaces'], {}],
  ] as [string, Path, unknown][])('get_network_snapshot: %s', (_n, path, value) => {
    expect(
      validateResponse('get_network_snapshot', change(VALID.get_network_snapshot, path, value)),
    ).not.toBeNull();
  });

  it.each([
    ['ipv4Addresses contains null', [0, 'ipv4Addresses'], [null]],
    ['ipv4Addresses is a string', [0, 'ipv4Addresses'], '192.0.2.10/24'],
    ['isUp missing', [0, 'isUp'], DELETE],
    ['isUp is a string', [0, 'isUp'], 'true'],
    ['isDefaultRoute is 1', [0, 'isDefaultRoute'], 1],
    ['mtu negative', [0, 'mtu'], -1],
    ['mtu fractional', [0, 'mtu'], 1500.5],
    ['mtu string', [0, 'mtu'], '1500'],
    ['macAddress missing', [0, 'macAddress'], DELETE],
    ['id empty', [0, 'id'], ''],
  ] as [string, Path, unknown][])('list_network_interfaces: %s', (_n, path, value) => {
    expect(
      validateResponse(
        'list_network_interfaces',
        change(VALID.list_network_interfaces, path, value),
      ),
    ).not.toBeNull();
  });

  it.each([
    ['acknowledged missing', [0, 'acknowledged'], DELETE],
    ['acknowledged is a string', [0, 'acknowledged'], 'yes'],
    ['occurredAt invalid', [0, 'occurredAt'], 'Dec 2'],
    ['occurredAt impossible date', [0, 'occurredAt'], '2026-02-30T00:00:00Z'],
    ['occurredAt without zone', [0, 'occurredAt'], '2026-01-01T09:00:00'],
    ['eventType null', [0, 'eventType'], null],
  ] as [string, Path, unknown][])('list_events: %s', (_n, path, value) => {
    expect(validateResponse('list_events', change(VALID.list_events, path, value))).not.toBeNull();
  });
});

// ---- event payloads -------------------------------------------------------------------------

describe('event payload validation', () => {
  it.each(Object.keys(VALID_EVENTS) as EventKind[])('%s: valid payload passes', (k) => {
    expect(validateEvent(k, VALID_EVENTS[k])).toBeNull();
  });

  it.each([
    ['progress', ['percent'], 101],
    ['progress', ['percent'], -5],
    ['progress', ['percent'], '35'],
    ['progress', ['percent'], Number.NaN],
    ['progress', ['runId'], 'not-a-uuid'],
    ['progress', ['stage'], DELETE],
    ['completed', ['status'], 'done'],
    ['completed', ['runId'], DELETE],
    ['deviceObserved', ['observedAt'], 'now'],
    ['deviceObserved', ['deviceId'], ''],
    ['permission', ['state'], 'maybe'],
    ['permission', ['permission'], 7],
  ] as [EventKind, Path, unknown][])('%s rejects a bad %j', (kind, path, value) => {
    expect(validateEvent(kind, change(VALID_EVENTS[kind], path, value))).not.toBeNull();
  });

  it.each([null, undefined, 1, 'x', [], true])('rejects non-object payload %j', (payload) => {
    for (const k of Object.keys(VALID_EVENTS) as EventKind[])
      expect(validateEvent(k, payload)).not.toBeNull();
  });
});

// ---- percentage fields are integers 0-100 (Rust u8) ----------------------------------------

describe('percentage fields are integers within 0-100 (Rust u8)', () => {
  interface Target {
    name: string;
    /** Validates the whole payload with `value` substituted for the percentage field. */
    check: (value: unknown) => string | null;
    /** Same as `check`, but with the key deleted entirely. */
    remove: () => string | null;
    /** Problem-path prefix the validator must report. */
    path: string;
    /** WifiSnapshot.signal_percent is Option<u8>, so null is a valid field value; progress is u8. */
    nullable: boolean;
  }
  const targets: Target[] = [
    {
      name: 'get_network_snapshot.wifi.signalPercent',
      check: (v) =>
        validateResponse(
          'get_network_snapshot',
          change(VALID.get_network_snapshot, ['wifi', 'signalPercent'], v),
        ),
      remove: () =>
        validateResponse(
          'get_network_snapshot',
          change(VALID.get_network_snapshot, ['wifi', 'signalPercent'], DELETE),
        ),
      path: 'wifi.signalPercent',
      nullable: true,
    },
    {
      name: 'progress.percent',
      check: (v) => validateEvent('progress', change(VALID_EVENTS.progress, ['percent'], v)),
      remove: () => validateEvent('progress', change(VALID_EVENTS.progress, ['percent'], DELETE)),
      path: 'percent',
      nullable: false,
    },
  ];

  describe.each(targets)('$name', ({ check, remove, path, nullable: allowsNull }) => {
    it.each([0, 1, 35, 72, 99, 100])(
      'accepts the integer %d (including both boundaries 0 and 100)',
      (v) => {
        expect(check(v)).toBeNull();
      },
    );

    it.each([72.5, 35.5, 0.5, 0.1, 99.9, 100.5, -0.5, 1e-9])('rejects the fraction %s', (v) => {
      expect(check(v)).toBe(`${path}: expected integer, got number`);
    });

    it.each([-1, -100, 101, 255, 256, 1000, Number.MAX_SAFE_INTEGER])(
      'rejects the out-of-range integer %d',
      (v) => {
        expect(check(v)).toBe(`${path}: integer out of range 0-100`);
      },
    );

    it.each([
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['-Infinity', Number.NEGATIVE_INFINITY],
    ])('rejects %s', (_label, v) => {
      expect(check(v)).toBe(`${path}: expected integer, got number`);
    });

    it.each([
      ['numeric string "35"', '35'],
      ['empty string', ''],
      ['boolean', true],
      ['array', [35]],
      ['object', { value: 35 }],
    ])('rejects a non-number: %s', (_label, v) => {
      expect(check(v)).toMatch(
        new RegExp(
          `^${path.replace('.', '\\.')}: expected integer, got (string|boolean|array|object)$`,
        ),
      );
    });

    it('rejects a missing field and an explicit undefined', () => {
      expect(remove()).toBe(`${path}: missing required field`);
      expect(check(undefined)).toBe(`${path}: expected integer, got undefined`);
    });

    it(
      allowsNull
        ? 'accepts null (the Rust field is Option<u8>)'
        : 'rejects null (the Rust field is a required u8)',
      () => {
        if (allowsNull) expect(check(null)).toBeNull();
        else expect(check(null)).toBe(`${path}: expected integer, got null`);
      },
    );
  });

  it('the old behaviour is gone: a fractional value is no longer silently accepted anywhere', () => {
    // Regression guard for the review finding: 72.5 / 35.5 used to pass the percentage check.
    const snapshot = change(VALID.get_network_snapshot, ['wifi', 'signalPercent'], 72.5);
    const progress = change(VALID_EVENTS.progress, ['percent'], 35.5);
    expect(validateResponse('get_network_snapshot', snapshot)).not.toBeNull();
    expect(validateEvent('progress', progress)).not.toBeNull();
  });

  it('an integer percentage in a snapshot whose wifi block is otherwise valid still passes', () => {
    expect(validateResponse('get_network_snapshot', VALID.get_network_snapshot)).toBeNull();
    expect(validateEvent('progress', VALID_EVENTS.progress)).toBeNull();
  });
});

// ---- exhaustive mutation sweep -------------------------------------------------------------

describe('mutation sweep: corrupting ANY field or array entry of ANY response is detected', () => {
  const TYPE_FLIP: Record<string, unknown> = { string: 42, number: '42', boolean: 'true' };
  const ELEMENT_JUNK = [null, undefined, 42, true, [], {}];

  it.each(COMMANDS)('%s', (command) => {
    const base = VALID[command];
    const escaped: string[] = [];
    let attempts = 0;
    const attempt = (label: string, payload: unknown) => {
      attempts += 1;
      if (validateResponse(command, payload) === null) escaped.push(label);
    };

    for (const { path, value, inArray } of nodes(base)) {
      if (!inArray) {
        attempt(`delete ${fmt(path)}`, change(base, path, DELETE));
        attempt(`undefined ${fmt(path)}`, change(base, path, undefined));
      }
      attempt(`object-injection ${fmt(path)}`, change(base, path, { injected: true }));
      attempt(`array-injection ${fmt(path)}`, change(base, path, [null]));
      const flip = TYPE_FLIP[typeof value];
      if (flip !== undefined) attempt(`type-flip ${fmt(path)}`, change(base, path, flip));
      if (inArray)
        for (const junk of ELEMENT_JUNK)
          attempt(`junk element ${fmt(path)} = ${String(junk)}`, change(base, path, junk));
    }

    // Sanity: the sweep really exercised every node (>= 3 mutations each), not a fixed count.
    expect(attempts).toBeGreaterThanOrEqual(nodes(base).length * 3);
    expect(escaped).toEqual([]);
  });

  it.each(COMMANDS)('%s rejects every non-matching top-level value', (command) => {
    const wantsArray = Array.isArray(VALID[command]);
    const junk = wantsArray
      ? [null, undefined, 0, 'x', true, {}, { items: [] }]
      : [null, undefined, 0, 'x', true, [], [VALID[command]]];
    for (const j of junk)
      expect(validateResponse(command, j), `${command} <- ${JSON.stringify(j)}`).not.toBeNull();
  });
});
