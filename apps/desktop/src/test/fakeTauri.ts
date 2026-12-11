/**
 * Emulation of the Tauri 2 runtime contract, backed by the native command layer as it stands at
 * codex/native-shell @ d6b6942 (apps/desktop/src-tauri/src/lib.rs and crates/meshops-platform).
 *
 * Purpose: drive the app through the REAL `@tauri-apps/api` code (`invoke`, `listen`,
 * `transformCallback`), through `window.__TAURI_INTERNALS__`, rather than through this project's
 * own Transport seam. This is an EMULATION, not the native app: it cannot prove the Rust side
 * works, only that the frontend speaks the protocol correctly and handles the native behaviours.
 *
 * Native behaviours mirrored (feature names and messages are copied from the Rust source):
 *  - get_app_info, get_system_overview, list_network_interfaces and get_network_snapshot succeed
 *    through the live host adapter (netdev). Its observable quirks are reproduced: the permission
 *    is always `unsupported` (the adapter does not query it), `wifi` is always null, `capturedAt`
 *    has nanosecond precision, and interfaces may lack an IPv4 address, MAC or MTU.
 *  - every other command returns a typed `not_available` IpcError
 *  - run_diagnostic: unauthorised -> permission_denied; any target -> invalid_scope
 *  - list_devices: limit 0 or > 200 -> internal_error
 *  - Tauri's own argument-deserialisation failures reject with a bare STRING, not an IpcError
 *
 * The sample host below is SYNTHETIC (documentation address ranges). Pass
 * `overrides` to reproduce the earlier all-not_available behaviour (1b8daea) or any other case.
 *
 * When the native side gains real adapters, extend `NATIVE` and the integration tests together.
 */
import type { IpcError } from '../bridge';

type Args = Record<string, unknown>;
const ipcError = (code: IpcError['code'], message: string): IpcError => ({
  code,
  message,
  details: null,
  retryable: false,
});
const notAvailable = (feature: string) =>
  ipcError('not_available', `${feature} is not available yet.`);

// Rust parameter -> JS key (Tauri maps snake_case Rust arguments to camelCase). `required` is
// false for Option<T>. `check` mirrors serde deserialisation of the Rust type.
interface ArgSpec {
  required: boolean;
  rust: string;
  check: (v: unknown) => boolean;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown) => typeof v === 'string';
const oneOf =
  (...values: string[]) =>
  (v: unknown) =>
    typeof v === 'string' && values.includes(v);
const u16 = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 65535;

export const NATIVE_ARGS: Record<string, Record<string, ArgSpec>> = {
  get_app_info: {},
  get_system_overview: {},
  list_network_interfaces: {},
  get_network_snapshot: {},
  run_diagnostic: {
    profile: {
      required: true,
      rust: 'DiagnosticProfile',
      check: oneOf('quick', 'full', 'internet', 'lan'),
    },
    target: { required: false, rust: 'Option<String>', check: str },
    authorised: { required: true, rust: 'bool', check: (v) => typeof v === 'boolean' },
  },
  cancel_diagnostic: {
    runId: {
      required: true,
      rust: 'uuid::Uuid',
      check: (v) => typeof v === 'string' && UUID.test(v),
    },
  },
  get_diagnostic_run: {
    runId: {
      required: true,
      rust: 'uuid::Uuid',
      check: (v) => typeof v === 'string' && UUID.test(v),
    },
  },
  list_devices: {
    networkId: { required: false, rust: 'Option<String>', check: str },
    trustState: {
      required: false,
      rust: 'Option<DeviceTrustState>',
      check: oneOf('unknown', 'trusted', 'untrusted'),
    },
    limit: { required: false, rust: 'Option<u16>', check: u16 },
    cursor: { required: false, rust: 'Option<String>', check: str },
  },
  get_topology: {},
  list_events: {},
  get_preferences: {},
};

/** Reproduces Tauri's argument handling: missing/invalid args reject with a plain string. */
function deserialise(command: string, args: Args): Args {
  const spec = NATIVE_ARGS[command];
  if (!spec) throw `Command ${command} not found`;
  for (const [key, s] of Object.entries(spec)) {
    const v = args[key];
    if (v === undefined || v === null) {
      if (s.required)
        throw `invalid args \`${key}\` for command \`${command}\`: command ${command} missing required key ${key}`;
      continue;
    }
    if (!s.check(v))
      throw `invalid args \`${key}\` for command \`${command}\`: invalid value for ${s.rust}`;
  }
  return args;
}

export interface NativeOptions {
  platform?: 'macos' | 'windows' | 'linux' | 'other';
  version?: string;
  /** Replace specific handlers, e.g. to simulate a future adapter or a misbehaving backend. */
  overrides?: Record<string, (args: Args) => unknown>;
}

/** Synthetic host used by the emulated live adapter. Exported so tests assert against it. */
export const SAMPLE_INTERFACES = [
  {
    id: 'en0',
    name: 'Wi-Fi',
    kind: 'wifi',
    macAddress: '00:00:5e:00:53:01',
    ipv4Addresses: ['192.0.2.10/24'],
    isUp: true,
    isDefaultRoute: true,
    mtu: 1500,
  },
  {
    id: 'lo0',
    name: 'lo0',
    kind: 'loopback',
    macAddress: null,
    ipv4Addresses: ['127.0.0.1/8'],
    isUp: true,
    isDefaultRoute: false,
    mtu: 16384,
  },
  // IPv6-only tunnel: no IPv4 address, no MAC
  {
    id: 'utun3',
    name: 'utun3',
    kind: 'vpn',
    macAddress: null,
    ipv4Addresses: [],
    isUp: true,
    isDefaultRoute: false,
    mtu: 1380,
  },
  // down interface with an unknown MTU
  {
    id: 'bridge0',
    name: 'bridge0',
    kind: 'other',
    macAddress: '00:00:5e:00:53:02',
    ipv4Addresses: [],
    isUp: false,
    isDefaultRoute: false,
    mtu: null,
  },
];
export const SAMPLE_DNS = ['198.51.100.53', '2001:db8::53'];
export const SAMPLE_CAPTURED_AT = '2026-12-08T10:11:12.123456789Z'; // chrono emits nanoseconds

/** The command layer as implemented at d6b6942. A thrown value becomes a rejection. */
function nativeHandlers(opts: NativeOptions): Record<string, (a: Args) => unknown> {
  return {
    get_app_info: () => ({
      name: 'MeshOps',
      version: opts.version ?? '0.1.0-dev',
      platform: opts.platform ?? 'linux',
      mode: 'local',
    }),
    get_system_overview: () => ({
      hostname: 'synthetic-host',
      platform: opts.platform ?? 'linux',
      osVersion: '1.0 (synthetic)',
      architecture: 'aarch64',
      activeInterfaceId: 'en0',
      localIpv4: '192.0.2.10',
      defaultGateway: '192.0.2.1',
      networkPermission: 'unsupported', // the adapter does not query the OS permission
    }),
    list_network_interfaces: () => SAMPLE_INTERFACES,
    get_network_snapshot: () => ({
      capturedAt: SAMPLE_CAPTURED_AT,
      interfaces: SAMPLE_INTERFACES,
      defaultGateway: '192.0.2.1',
      dnsServers: SAMPLE_DNS,
      wifi: null, // SSID/radio need a permission-aware, OS-specific API
    }),
    run_diagnostic: (a) => {
      if (a.authorised !== true)
        throw ipcError('permission_denied', 'Explicit network authorisation is required.');
      if (a.target !== undefined && a.target !== null) {
        throw ipcError(
          'invalid_scope',
          'A target cannot be verified against a selected local interface yet.',
        );
      }
      throw notAvailable('Diagnostic probes');
    },
    cancel_diagnostic: () => {
      throw notAvailable('Diagnostic cancellation');
    },
    get_diagnostic_run: () => {
      throw notAvailable('Diagnostic run history');
    },
    list_devices: (a) => {
      const limit = a.limit;
      if (typeof limit === 'number' && (limit === 0 || limit > 200)) {
        throw ipcError('internal_error', 'Device page limit must be between 1 and 200.');
      }
      throw notAvailable('Device inventory');
    },
    get_topology: () => {
      throw notAvailable('Topology observations');
    },
    list_events: () => {
      throw notAvailable('Event history');
    },
    get_preferences: () => {
      throw notAvailable('Preference storage');
    },
  };
}

/** Handlers reproducing the earlier native layer (1b8daea), where the host adapters were stubs. */
export const NATIVE_1B8DAEA_STUBS: Record<string, () => never> = {
  get_system_overview: () => {
    throw notAvailable('System overview adapter');
  },
  list_network_interfaces: () => {
    throw notAvailable('Network interface enumeration');
  },
  get_network_snapshot: () => {
    throw notAvailable('Network snapshot adapter');
  },
};

export interface FakeTauri {
  /** Every `invoke` the page made, in order, including plugin calls. */
  calls: { cmd: string; args: Args }[];
  /** Calls to application commands only (no `plugin:*`). */
  appCalls: () => { cmd: string; args: Args }[];
  /** Deliver an event to every listener the page registered for it, as the native side would. */
  emit: (event: string, payload: unknown) => void;
  listenerCount: (event: string) => number;
  uninstall: () => void;
}

/** Installs `window.__TAURI_INTERNALS__` so `detectRuntime()` reports "tauri". */
export function installFakeTauri(opts: NativeOptions = {}): FakeTauri {
  const handlers = { ...nativeHandlers(opts), ...opts.overrides };
  const w = window as unknown as Record<string, unknown>;
  const callbacks = new Map<number, (data: unknown) => void>();
  const listeners = new Map<string, Map<number, number>>(); // event -> eventId -> callbackId
  const calls: FakeTauri['calls'] = [];
  let next = 1;

  w.__TAURI_INTERNALS__ = {
    transformCallback(cb: (d: unknown) => void, once = false) {
      const id = next++;
      callbacks.set(
        id,
        once
          ? (d) => {
              callbacks.delete(id);
              cb(d);
            }
          : cb,
      );
      return id;
    },
    unregisterCallback: (id: number) => void callbacks.delete(id),
    runCallback: (id: number, data: unknown) => callbacks.get(id)?.(data),
    convertFileSrc: (p: string) => p,
    async invoke(cmd: string, args: Args = {}) {
      calls.push({ cmd, args });
      if (cmd === 'plugin:event|listen') {
        const eventId = next++;
        const byEvent = listeners.get(args.event as string) ?? new Map<number, number>();
        byEvent.set(eventId, args.handler as number);
        listeners.set(args.event as string, byEvent);
        return eventId;
      }
      if (cmd === 'plugin:event|unlisten') {
        listeners.get(args.event as string)?.delete(args.eventId as number);
        return null;
      }
      const handler = handlers[cmd];
      deserialise(cmd, args); // throws a string for unknown commands / bad arguments
      if (!handler) throw `Command ${cmd} not found`;
      return handler(args); // a thrown IpcError becomes the rejection value, as in Tauri
    },
  };
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: (event: string, eventId: number) =>
      void listeners.get(event)?.delete(eventId),
  };

  return {
    calls,
    appCalls: () => calls.filter((c) => !c.cmd.startsWith('plugin:')),
    emit(event, payload) {
      for (const [eventId, cbId] of listeners.get(event) ?? [])
        callbacks.get(cbId)?.({ event, id: eventId, payload });
    },
    listenerCount: (event) => listeners.get(event)?.size ?? 0,
    uninstall() {
      delete w.__TAURI_INTERNALS__;
      delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
    },
  };
}
