import { makeError, malformed, normaliseError } from './errors';
import type { Transport } from './transport';
import {
  EVENT_CHANNELS,
  type AppInfo,
  type BridgeResult,
  type CancelDiagnosticResponse,
  type DeviceObserved,
  type DeviceSummary,
  type DiagnosticCompleted,
  type DiagnosticRun,
  type DiagnosticRunAccepted,
  type ListDevicesRequest,
  type MeshEvent,
  type NetworkInterface,
  type NetworkSnapshot,
  type Page,
  type PermissionChanged,
  type Preferences,
  type ProbeProgress,
  type RunDiagnosticRequest,
  type SystemOverview,
  type Topology,
  type Uuid,
} from './types';
import { validateEvent, validateResponse, type CommandName, type EventKind } from './validators';

export type Unsubscribe = () => void;

/** One typed method per IPC v1 command, plus the four event channels. */
export interface Bridge {
  readonly provenance: Transport['provenance'];
  getAppInfo(): Promise<BridgeResult<AppInfo>>;
  getSystemOverview(): Promise<BridgeResult<SystemOverview>>;
  listNetworkInterfaces(): Promise<BridgeResult<NetworkInterface[]>>;
  getNetworkSnapshot(): Promise<BridgeResult<NetworkSnapshot>>;
  runDiagnostic(request: RunDiagnosticRequest): Promise<BridgeResult<DiagnosticRunAccepted>>;
  cancelDiagnostic(runId: Uuid): Promise<BridgeResult<CancelDiagnosticResponse>>;
  getDiagnosticRun(runId: Uuid): Promise<BridgeResult<DiagnosticRun>>;
  listDevices(request?: Partial<ListDevicesRequest>): Promise<BridgeResult<Page<DeviceSummary>>>;
  getTopology(): Promise<BridgeResult<Topology>>;
  listEvents(): Promise<BridgeResult<MeshEvent[]>>;
  getPreferences(): Promise<BridgeResult<Preferences>>;
  onDiagnosticProgress(handler: (p: ProbeProgress) => void): Promise<Unsubscribe>;
  onDiagnosticCompleted(handler: (p: DiagnosticCompleted) => void): Promise<Unsubscribe>;
  onDeviceObserved(handler: (p: DeviceObserved) => void): Promise<Unsubscribe>;
  onPermissionChanged(handler: (p: PermissionChanged) => void): Promise<Unsubscribe>;
}

export function createBridge(transport: Transport): Bridge {
  const provenance = transport.provenance;

  async function call<T>(
    command: CommandName,
    args?: Record<string, unknown>,
  ): Promise<BridgeResult<T>> {
    try {
      const data = await transport.invoke(command, args);
      const problem = validateResponse(command, data);
      if (problem !== null) {
        return { ok: false, error: malformed(command, problem), provenance };
      }
      return { ok: true, data: data as T, provenance };
    } catch (e) {
      return { ok: false, error: normaliseError(e), provenance };
    }
  }

  async function subscribe<T>(
    channel: string,
    kind: EventKind,
    handler: (p: T) => void,
  ): Promise<Unsubscribe> {
    try {
      return await transport.listen(channel, (payload) => {
        if (validateEvent(kind, payload) === null) handler(payload as T); // malformed events are dropped, never rendered
      });
    } catch {
      return () => undefined;
    }
  }

  return {
    provenance,
    getAppInfo: () => call('get_app_info'),
    getSystemOverview: () => call('get_system_overview'),
    listNetworkInterfaces: () => call('list_network_interfaces'),
    getNetworkSnapshot: () => call('get_network_snapshot'),
    runDiagnostic: (request) => {
      // Defence in depth only: the backend validates authorisation independently.
      if (!request.authorised) {
        return Promise.resolve({
          ok: false as const,
          error: makeError('permission_denied', 'Explicit network authorisation is required.'),
          provenance,
        });
      }
      return call('run_diagnostic', {
        profile: request.profile,
        target: request.target,
        authorised: request.authorised,
      });
    },
    cancelDiagnostic: (runId) => call('cancel_diagnostic', { runId }),
    getDiagnosticRun: (runId) => call('get_diagnostic_run', { runId }),
    listDevices: (request = {}) =>
      call('list_devices', {
        networkId: request.networkId ?? null,
        trustState: request.trustState ?? null,
        limit: request.limit ?? 200,
        cursor: request.cursor ?? null,
      }),
    getTopology: () => call('get_topology'),
    listEvents: () => call('list_events'),
    getPreferences: () => call('get_preferences'),
    onDiagnosticProgress: (h) => subscribe(EVENT_CHANNELS.diagnosticProgress, 'progress', h),
    onDiagnosticCompleted: (h) => subscribe(EVENT_CHANNELS.diagnosticCompleted, 'completed', h),
    onDeviceObserved: (h) => subscribe(EVENT_CHANNELS.deviceObserved, 'deviceObserved', h),
    onPermissionChanged: (h) => subscribe(EVENT_CHANNELS.permissionChanged, 'permission', h),
  };
}
