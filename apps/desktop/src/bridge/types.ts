/**
 * Types mirroring docs/contracts/desktop-ipc-v1.md (and, where that document leaves a payload
 * unspecified, the shapes serialised by crates/meshops-domain on the Rust side).
 *
 * Rules:
 *  - Field names are camelCase and exactly as serialised. Do not add fields here that the
 *    backend does not send. Additive backend fields must be handled as optional.
 *  - Timestamps are RFC 3339 strings; run IDs are UUID strings.
 */

export type Rfc3339 = string;
export type Uuid = string;

export const IPC_VERSION = 1;

// ---- Errors ---------------------------------------------------------------------------------

export const ERROR_CODES = [
  'permission_denied',
  'invalid_scope',
  'unsupported_platform',
  'not_available',
  'cancelled',
  'timeout',
  'network_error',
  'storage_error',
  'internal_error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface IpcError {
  code: ErrorCode;
  message: string;
  details: unknown | null;
  retryable: boolean;
}

// ---- Enums ----------------------------------------------------------------------------------

export type Platform = 'macos' | 'windows' | 'linux' | 'other';
export type AppModeBackend = 'local';
export type InterfaceKind = 'wifi' | 'ethernet' | 'loopback' | 'vpn' | 'other';
export type PermissionState =
  'granted' | 'denied' | 'not_determined' | 'restricted' | 'unsupported';
export type DiagnosticProfile = 'quick' | 'full' | 'internet' | 'lan';
export type RunStatus = 'queued' | 'running' | 'cancelling' | 'completed' | 'failed' | 'cancelled';
export type FindingConfidence = 'low' | 'medium' | 'high' | 'confirmed';
export type DeviceTrustState = 'unknown' | 'trusted' | 'untrusted';

// ---- Payloads -------------------------------------------------------------------------------

export interface AppInfo {
  name: string;
  version: string;
  platform: Platform;
  mode: AppModeBackend;
}

export interface SystemOverview {
  hostname: string;
  platform: Platform;
  osVersion: string;
  architecture: string;
  activeInterfaceId: string | null;
  localIpv4: string | null;
  defaultGateway: string | null;
  networkPermission: PermissionState;
}

export interface NetworkInterface {
  id: string;
  name: string;
  kind: InterfaceKind;
  macAddress: string | null;
  ipv4Addresses: string[];
  isUp: boolean;
  isDefaultRoute: boolean;
  mtu: number | null;
}

export interface WifiSnapshot {
  ssid: string | null;
  signalPercent: number | null;
  channel: number | null;
}

export interface NetworkSnapshot {
  capturedAt: Rfc3339;
  interfaces: NetworkInterface[];
  defaultGateway: string | null;
  dnsServers: string[];
  wifi: WifiSnapshot | null;
}

export interface RunDiagnosticRequest {
  profile: DiagnosticProfile;
  target: string | null;
  authorised: boolean;
}

export interface DiagnosticRunAccepted {
  runId: Uuid;
  status: RunStatus;
  startedAt: Rfc3339;
}

export interface CancelDiagnosticResponse {
  runId: Uuid;
  status: RunStatus;
}

export interface Measurement {
  name: string;
  value: number;
  unit: string;
  observedAt: Rfc3339;
}

export interface Finding {
  id: string;
  title: string;
  description: string;
  confidence: FindingConfidence;
}

export interface EvidenceReference {
  id: string;
  evidenceType: string;
  source: string;
}

export interface DiagnosticRun {
  runId: Uuid;
  status: RunStatus;
  measurements: Measurement[];
  findings: Finding[];
  evidence: EvidenceReference[];
}

export interface ListDevicesRequest {
  networkId: string | null;
  trustState: DeviceTrustState | null;
  limit: number;
  cursor: string | null;
}

export interface DeviceSummary {
  deviceId: string;
  displayName: string | null;
  trustState: DeviceTrustState;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface TopologyNode {
  id: string;
  label: string;
  nodeType: string;
}

export interface TopologyEdge {
  sourceId: string;
  targetId: string;
  evidenceType: string;
  source: string;
}

export interface Topology {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  generatedAt: Rfc3339;
}

export interface MeshEvent {
  id: string;
  eventType: string;
  occurredAt: Rfc3339;
  acknowledged: boolean;
}

/** Backend preferences. `mode` is the backend operating mode, NOT the Guided/Analyst UX level. */
export interface Preferences {
  mode: AppModeBackend;
  theme: string | null;
}

// ---- Events ---------------------------------------------------------------------------------

export interface ProbeProgress {
  runId: Uuid;
  stage: string;
  percent: number;
  message: string;
}
export interface DiagnosticCompleted {
  runId: Uuid;
  status: RunStatus;
}
export interface DeviceObserved {
  deviceId: string;
  observedAt: Rfc3339;
}
export interface PermissionChanged {
  permission: string;
  state: PermissionState;
}

export const EVENT_CHANNELS = {
  diagnosticProgress: 'diagnostic://progress',
  diagnosticCompleted: 'diagnostic://completed',
  deviceObserved: 'device://observed',
  permissionChanged: 'network://permission-changed',
} as const;

// ---- Result wrapper (frontend-only) ---------------------------------------------------------

/** Where a payload came from. UI components must surface this; demo data is never "live". */
export type Provenance = 'live' | 'demo';

export type BridgeResult<T> =
  | { ok: true; data: T; provenance: Provenance }
  | { ok: false; error: IpcError; provenance: Provenance };
