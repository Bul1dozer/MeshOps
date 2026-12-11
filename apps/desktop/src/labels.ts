import type {
  DeviceTrustState,
  DiagnosticProfile,
  FindingConfidence,
  InterfaceKind,
  PermissionState,
  RunStatus,
} from './bridge';
import type { Tone } from './components/primitives';

export const PERMISSION_LABEL: Record<PermissionState, string> = {
  granted: 'Granted',
  denied: 'Denied',
  not_determined: 'Not yet asked',
  restricted: 'Restricted by system policy',
  unsupported: 'Status unavailable',
};
export const PERMISSION_TONE: Record<PermissionState, Tone> = {
  granted: 'ok',
  denied: 'danger',
  not_determined: 'warn',
  restricted: 'warn',
  unsupported: 'neutral',
};
/** Guided-mode explanation of each permission state (static text, no inference). */
export const PERMISSION_PLAIN: Record<PermissionState, string> = {
  granted: 'MeshOps is allowed to look at devices on your local network.',
  denied:
    'MeshOps has not been allowed to access the local network, so discovery and some diagnostics cannot run.',
  not_determined:
    'Your system has not asked for, or recorded, a decision about local network access yet.',
  restricted: 'A system or administrator policy limits local network access for MeshOps.',
  // The native adapter reports `unsupported` when it does not check the OS permission at all, so
  // this must not claim the permission is irrelevant or that access is (or is not) allowed.
  unsupported:
    'MeshOps cannot report local network permission here, so it makes no claim about whether access is allowed.',
};

export const INTERFACE_KIND_LABEL: Record<InterfaceKind, string> = {
  wifi: 'Wi-Fi',
  ethernet: 'Ethernet',
  loopback: 'Loopback',
  vpn: 'VPN',
  other: 'Other',
};

export const TRUST_LABEL: Record<DeviceTrustState, string> = {
  unknown: 'Unreviewed',
  trusted: 'Trusted',
  untrusted: 'Marked untrusted',
};
export const TRUST_TONE: Record<DeviceTrustState, Tone> = {
  unknown: 'neutral',
  trusted: 'ok',
  untrusted: 'warn',
};

export const PROFILE_LABEL: Record<DiagnosticProfile, string> = {
  quick: 'Quick check',
  full: 'Full check',
  internet: 'Internet',
  lan: 'Local network',
};
export const PROFILE_PLAIN: Record<DiagnosticProfile, string> = {
  quick: 'A short, general health check.',
  full: 'A broader check that takes longer.',
  internet:
    'Checks the connection to the wider internet. This contacts a remote measurement endpoint.',
  lan: 'Checks the local network only. Nothing leaves your network.',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  cancelling: 'Cancelling',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};
export const RUN_STATUS_TONE: Record<RunStatus, Tone> = {
  queued: 'info',
  running: 'info',
  cancelling: 'warn',
  completed: 'ok',
  failed: 'danger',
  cancelled: 'neutral',
};
export const isTerminal = (s: RunStatus) =>
  s === 'completed' || s === 'failed' || s === 'cancelled';

export const CONFIDENCE_LABEL: Record<FindingConfidence, string> = {
  low: 'Low confidence',
  medium: 'Medium confidence',
  high: 'High confidence',
  confirmed: 'Confirmed',
};
export const CONFIDENCE_TONE: Record<FindingConfidence, Tone> = {
  low: 'neutral',
  medium: 'info',
  high: 'warn',
  confirmed: 'warn',
};
/** Guided-mode reading of a confidence level. Describes certainty, not severity. */
export const CONFIDENCE_PLAIN: Record<FindingConfidence, string> = {
  low: 'This is a lead worth checking, not a conclusion.',
  medium: 'There is some supporting evidence, but it is not certain.',
  high: 'The evidence points strongly this way, though it is not fully confirmed.',
  confirmed: 'This has been confirmed by the evidence listed.',
};
