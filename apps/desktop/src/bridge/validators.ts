/**
 * Deep structural validation of every IPC v1 response and event payload.
 *
 * Why this exists: the bridge promises that anything it hands to a component conforms to the
 * TypeScript types in ./types.ts. A shallow guard ("is it an array?") breaks that promise: a
 * response such as `{ items: [null] }` would reach the UI and crash it when a component reads
 * `d.deviceId`. Every nested entry is therefore checked here, and a failure becomes the bridge's
 * normal malformed-response error instead of a rendering exception.
 *
 * Rules (all derived from docs/contracts/desktop-ipc-v1.md and the serialised Rust types):
 *  - Required fields must be present with the right type. The Rust core never skips `None`, so a
 *    nullable field is always present as `null`; "missing" is therefore malformed, not optional.
 *  - Enum values must belong to the closed sets in the contract.
 *  - Identifiers are non-empty; run IDs are UUIDs; timestamps are RFC 3339.
 *  - Numbers must be finite; percentages are integers within 0-100 (the Rust fields are `u8`).
 *  - Unknown *extra* fields are ignored, so additive contract evolution never breaks the UI.
 *  - No field is invented: nothing here is required that IPC v1 does not already define.
 *
 * Failures are reported as a path plus a reason (e.g. `items[0].deviceId: missing required
 * field`). Values are deliberately not echoed, apart from short enum strings, so the detail is
 * safe to log.
 */
import type {
  AppModeBackend,
  FindingConfidence,
  InterfaceKind,
  PermissionState,
  Platform,
  RunStatus,
  DeviceTrustState,
} from './types';

/** Returns a description of the first problem found, or null when the value is valid. */
type Check = (value: unknown, path: string) => string | null;

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const kindOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const expected = (path: string, what: string, v: unknown) =>
  `${path}: expected ${what}, got ${kindOf(v)}`;

// ---- Primitives -----------------------------------------------------------------------------

const string: Check = (v, p) => (typeof v === 'string' ? null : expected(p, 'string', v));
const boolean: Check = (v, p) => (typeof v === 'boolean' ? null : expected(p, 'boolean', v));

/** Identifiers (run, device, node, event IDs...) must be non-empty strings. */
const id: Check = (v, p) =>
  typeof v !== 'string'
    ? expected(p, 'string', v)
    : v.length === 0
      ? `${p}: expected non-empty string`
      : null;

const finite: Check = (v, p) =>
  typeof v === 'number' && Number.isFinite(v) ? null : expected(p, 'finite number', v);

const integer =
  (min: number, max: number): Check =>
  (v, p) =>
    typeof v !== 'number' || !Number.isInteger(v)
      ? expected(p, 'integer', v)
      : v < min || v > max
        ? `${p}: integer out of range ${min}-${max}`
        : null;

/**
 * Percentages are whole numbers 0-100. The Rust core defines both `WifiSnapshot.signal_percent`
 * (`Option<u8>`) and `ProbeProgress.percent` (`u8`) as integers, so a fraction such as 72.5 is
 * malformed. (`u8` itself would allow up to 255; values above 100 are not a valid percentage.)
 */
const percent = integer(0, 100);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid: Check = (v, p) =>
  typeof v !== 'string'
    ? expected(p, 'UUID string', v)
    : UUID.test(v)
      ? null
      : `${p}: not a valid UUID`;

const RFC3339 =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/;
const daysIn = (y: number, m: number) =>
  m === 2
    ? y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(m)
      ? 30
      : 31;
/**
 * Calendar-aware RFC 3339 check. Deliberately not `Date.parse`: engines differ on long
 * fractional seconds (the Rust core emits nanoseconds), and WKWebView must not reject valid data.
 */
const timestamp: Check = (v, p) => {
  if (typeof v !== 'string') return expected(p, 'RFC 3339 timestamp string', v);
  const m = RFC3339.exec(v);
  if (!m) return `${p}: not an RFC 3339 timestamp`;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const oh = m[7] === undefined ? 0 : Number(m[7]);
  const om = m[8] === undefined ? 0 : Number(m[8]);
  const ok =
    mo >= 1 &&
    mo <= 12 &&
    d >= 1 &&
    d <= daysIn(y, mo) &&
    h <= 23 &&
    mi <= 59 &&
    s <= 60 &&
    oh <= 23 &&
    om <= 59;
  return ok ? null : `${p}: not a valid calendar date/time`;
};

const oneOf =
  (name: string, values: readonly string[]): Check =>
  (v, p) =>
    typeof v !== 'string'
      ? expected(p, name, v)
      : values.includes(v)
        ? null
        : `${p}: invalid ${name} ${JSON.stringify(v.slice(0, 40))}`;

// ---- Combinators ----------------------------------------------------------------------------

/** `null` is allowed; `undefined` (a missing field) is not: the core always sends the key. */
const nullable =
  (check: Check): Check =>
  (v, p) =>
    v === null ? null : check(v, p);

const arrayOf =
  (item: Check): Check =>
  (v, p) => {
    if (!Array.isArray(v)) return expected(p, 'array', v);
    for (let i = 0; i < v.length; i += 1) {
      const problem = item(v[i], p === '$' ? `[${i}]` : `${p}[${i}]`);
      if (problem) return problem;
    }
    return null;
  };

const object =
  (shape: Record<string, Check>): Check =>
  (v, p) => {
    if (!isRecord(v)) return expected(p, 'object', v);
    for (const [key, check] of Object.entries(shape)) {
      const at = p === '$' ? key : `${p}.${key}`;
      if (!hasOwn(v, key)) return `${at}: missing required field`;
      const problem = check(v[key], at);
      if (problem) return problem;
    }
    return null;
  };

// ---- Closed enum sets -----------------------------------------------------------------------
// Declared as Record<Union, true> so the compiler fails if types.ts and these sets ever drift.

const PLATFORM: Record<Platform, true> = { macos: true, windows: true, linux: true, other: true };
const APP_MODE: Record<AppModeBackend, true> = { local: true };
const INTERFACE_KIND: Record<InterfaceKind, true> = {
  wifi: true,
  ethernet: true,
  loopback: true,
  vpn: true,
  other: true,
};
const PERMISSION_STATE: Record<PermissionState, true> = {
  granted: true,
  denied: true,
  not_determined: true,
  restricted: true,
  unsupported: true,
};
const RUN_STATUS: Record<RunStatus, true> = {
  queued: true,
  running: true,
  cancelling: true,
  completed: true,
  failed: true,
  cancelled: true,
};
const CONFIDENCE: Record<FindingConfidence, true> = {
  low: true,
  medium: true,
  high: true,
  confirmed: true,
};
const TRUST: Record<DeviceTrustState, true> = { unknown: true, trusted: true, untrusted: true };

const platform = oneOf('platform', Object.keys(PLATFORM));
const appMode = oneOf('app mode', Object.keys(APP_MODE));
const interfaceKind = oneOf('interface kind', Object.keys(INTERFACE_KIND));
const permissionState = oneOf('permission state', Object.keys(PERMISSION_STATE));
const runStatus = oneOf('run status', Object.keys(RUN_STATUS));
const confidence = oneOf('finding confidence', Object.keys(CONFIDENCE));
const trustState = oneOf('device trust state', Object.keys(TRUST));

// ---- Shared entry shapes --------------------------------------------------------------------

const networkInterface = object({
  id,
  name: string,
  kind: interfaceKind,
  macAddress: nullable(string),
  ipv4Addresses: arrayOf(string),
  isUp: boolean,
  isDefaultRoute: boolean,
  mtu: nullable(integer(0, 4_294_967_295)),
});

const measurement = object({ name: string, value: finite, unit: string, observedAt: timestamp });
const finding = object({ id, title: string, description: string, confidence });
const evidence = object({ id, evidenceType: string, source: string });
const deviceSummary = object({ deviceId: id, displayName: nullable(string), trustState });
const topologyNode = object({ id, label: string, nodeType: string });
// Contract: "Every edge must include an evidence type and source" -> both must be non-empty.
const topologyEdge = object({ sourceId: id, targetId: id, evidenceType: id, source: id });
const meshEvent = object({ id, eventType: string, occurredAt: timestamp, acknowledged: boolean });

/** Cursor pagination: `nextCursor` is always present; an empty string would read as "no more". */
const page = (item: Check): Check => object({ items: arrayOf(item), nextCursor: nullable(id) });

// ---- Command responses ----------------------------------------------------------------------

const RESPONSE_SCHEMAS = {
  get_app_info: object({ name: string, version: string, platform, mode: appMode }),
  get_system_overview: object({
    hostname: string,
    platform,
    osVersion: string,
    architecture: string,
    activeInterfaceId: nullable(string),
    localIpv4: nullable(string),
    defaultGateway: nullable(string),
    networkPermission: permissionState,
  }),
  list_network_interfaces: arrayOf(networkInterface),
  get_network_snapshot: object({
    capturedAt: timestamp,
    interfaces: arrayOf(networkInterface),
    defaultGateway: nullable(string),
    dnsServers: arrayOf(string),
    wifi: nullable(
      object({
        ssid: nullable(string),
        signalPercent: nullable(percent),
        channel: nullable(integer(0, 65_535)),
      }),
    ),
  }),
  run_diagnostic: object({ runId: uuid, status: runStatus, startedAt: timestamp }),
  cancel_diagnostic: object({ runId: uuid, status: runStatus }),
  get_diagnostic_run: object({
    runId: uuid,
    status: runStatus,
    measurements: arrayOf(measurement),
    findings: arrayOf(finding),
    evidence: arrayOf(evidence),
  }),
  list_devices: page(deviceSummary),
  get_topology: object({
    nodes: arrayOf(topologyNode),
    edges: arrayOf(topologyEdge),
    generatedAt: timestamp,
  }),
  list_events: arrayOf(meshEvent),
  get_preferences: object({ mode: appMode, theme: nullable(string) }),
} satisfies Record<string, Check>;

export type CommandName = keyof typeof RESPONSE_SCHEMAS;

// ---- Event payloads -------------------------------------------------------------------------

const EVENT_SCHEMAS = {
  progress: object({ runId: uuid, stage: string, percent, message: string }),
  completed: object({ runId: uuid, status: runStatus }),
  deviceObserved: object({ deviceId: id, observedAt: timestamp }),
  permission: object({ permission: string, state: permissionState }),
} satisfies Record<string, Check>;

export type EventKind = keyof typeof EVENT_SCHEMAS;

// ---- Public API -----------------------------------------------------------------------------

/**
 * Runs a schema and guarantees it never throws: a payload that cannot even be inspected (for
 * example an object with a throwing getter) is reported as malformed like any other.
 */
function run(check: Check, value: unknown): string | null {
  try {
    return check(value, '$');
  } catch {
    return '$: could not be inspected';
  }
}

/** Null when `data` is a valid response for `command`; otherwise the first problem found. */
export function validateResponse(command: CommandName, data: unknown): string | null {
  return run(RESPONSE_SCHEMAS[command], data);
}

/** Null when `payload` is a valid event payload; otherwise the first problem found. */
export function validateEvent(kind: EventKind, payload: unknown): string | null {
  return run(EVENT_SCHEMAS[kind], payload);
}
