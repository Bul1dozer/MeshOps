/**
 * SYNTHETIC DEMO FIXTURES. None of these values were measured or observed.
 * Addresses use documentation-only ranges (RFC 5737: 192.0.2.0/24, 198.51.100.0/24,
 * 203.0.113.0/24) and MACs use the documentation block 00:00:5e:00:53:xx (RFC 7042).
 * Never replace these with values from a real machine or network.
 */
import type {
  AppInfo,
  DeviceSummary,
  DiagnosticProfile,
  DiagnosticRun,
  MeshEvent,
  NetworkInterface,
  NetworkSnapshot,
  Preferences,
  SystemOverview,
  Topology,
} from './types';

const T0 = '2026-01-01T09:00:00Z';

export const demoAppInfo: AppInfo = {
  name: 'MeshOps',
  version: '0.1.0-demo',
  platform: 'macos',
  mode: 'local',
};

export const demoOverview: SystemOverview = {
  hostname: 'demo-host.example',
  platform: 'macos',
  osVersion: 'demo-os 0.0',
  architecture: 'aarch64',
  activeInterfaceId: 'en0',
  localIpv4: '192.0.2.10',
  defaultGateway: '192.0.2.1',
  networkPermission: 'granted',
};

export const demoInterfaces: NetworkInterface[] = [
  {
    id: 'en0',
    name: 'Wi-Fi (demo)',
    kind: 'wifi',
    macAddress: '00:00:5e:00:53:01',
    ipv4Addresses: ['192.0.2.10/24'],
    isUp: true,
    isDefaultRoute: true,
    mtu: 1500,
  },
  {
    id: 'lo0',
    name: 'Loopback (demo)',
    kind: 'loopback',
    macAddress: null,
    ipv4Addresses: ['127.0.0.1/8'],
    isUp: true,
    isDefaultRoute: false,
    mtu: 16384,
  },
];

export const demoSnapshot: NetworkSnapshot = {
  capturedAt: T0,
  interfaces: demoInterfaces,
  defaultGateway: '192.0.2.1',
  dnsServers: ['198.51.100.53'],
  wifi: { ssid: 'demo-network', signalPercent: 72, channel: 36 },
};

export const demoDevices: DeviceSummary[] = [
  { deviceId: 'demo-dev-01', displayName: 'Demo gateway', trustState: 'trusted' },
  { deviceId: 'demo-dev-02', displayName: 'Demo laptop', trustState: 'trusted' },
  { deviceId: 'demo-dev-03', displayName: 'Demo phone', trustState: 'trusted' },
  { deviceId: 'demo-dev-04', displayName: 'Demo printer', trustState: 'unknown' },
  { deviceId: 'demo-dev-05', displayName: null, trustState: 'unknown' },
  { deviceId: 'demo-dev-06', displayName: 'Demo media player', trustState: 'unknown' },
  { deviceId: 'demo-dev-07', displayName: 'Demo camera', trustState: 'untrusted' },
  { deviceId: 'demo-dev-08', displayName: 'Demo tablet', trustState: 'trusted' },
  { deviceId: 'demo-dev-09', displayName: null, trustState: 'unknown' },
];

export const demoTopology: Topology = {
  generatedAt: T0,
  nodes: [
    { id: 'demo-dev-01', label: 'Demo gateway', nodeType: 'gateway' },
    { id: 'demo-dev-02', label: 'Demo laptop', nodeType: 'client' },
    { id: 'demo-dev-03', label: 'Demo phone', nodeType: 'client' },
    { id: 'demo-dev-04', label: 'Demo printer', nodeType: 'client' },
  ],
  edges: [
    {
      sourceId: 'demo-dev-02',
      targetId: 'demo-dev-01',
      evidenceType: 'demo_fixture',
      source: 'demo',
    },
    {
      sourceId: 'demo-dev-03',
      targetId: 'demo-dev-01',
      evidenceType: 'demo_fixture',
      source: 'demo',
    },
    {
      sourceId: 'demo-dev-04',
      targetId: 'demo-dev-01',
      evidenceType: 'demo_fixture',
      source: 'demo',
    },
  ],
};

export const demoEvents: MeshEvent[] = [
  {
    id: 'demo-evt-3',
    eventType: 'diagnostic.completed',
    occurredAt: '2026-01-01T08:40:00Z',
    acknowledged: false,
  },
  {
    id: 'demo-evt-2',
    eventType: 'device.observed',
    occurredAt: '2026-01-01T08:12:00Z',
    acknowledged: true,
  },
  {
    id: 'demo-evt-1',
    eventType: 'permission.changed',
    occurredAt: '2026-01-01T07:55:00Z',
    acknowledged: true,
  },
];

export const demoPreferences: Preferences = { mode: 'local', theme: null };

/** Stages emitted (in order) while a demo run "executes". */
export const demoStages: { stage: string; message: string }[] = [
  { stage: 'gateway', message: 'Reaching the default gateway (demo)' },
  { stage: 'dns', message: 'Resolving test targets (demo)' },
  { stage: 'latency', message: 'Sampling round-trip time (demo)' },
  { stage: 'summary', message: 'Summarising results (demo)' },
];

/** Synthetic results by profile. Values are invented for UI development only. */
export function demoRunResult(
  runId: string,
  profile: DiagnosticProfile,
  at: string,
): DiagnosticRun {
  const m = (name: string, value: number, unit: string) => ({ name, value, unit, observedAt: at });
  const measurements =
    profile === 'internet'
      ? [
          m('download_throughput', 182.4, 'Mbit/s'),
          m('upload_throughput', 21.7, 'Mbit/s'),
          m('idle_latency_median', 18.2, 'ms'),
          m('jitter', 2.4, 'ms'),
          m('packet_loss', 0, '%'),
        ]
      : profile === 'lan'
        ? [
            m('lan_throughput', 612.9, 'Mbit/s'),
            m('gateway_rtt_median', 1.8, 'ms'),
            m('packet_loss', 0, '%'),
          ]
        : [
            m('gateway_rtt_median', 2.1, 'ms'),
            m('dns_resolution_time', 14.6, 'ms'),
            m('packet_loss', 0.4, '%'),
          ];
  const withFinding = profile === 'full' || profile === 'quick';
  return {
    runId,
    status: 'completed',
    measurements,
    findings: withFinding
      ? [
          {
            id: 'demo-finding-1',
            title: 'Example finding: slightly elevated packet loss',
            description:
              'Synthetic example showing how a finding is displayed. It does not describe a real network.',
            confidence: 'low',
          },
        ]
      : [],
    evidence: withFinding
      ? [{ id: 'demo-evidence-1', evidenceType: 'demo_fixture', source: 'demo' }]
      : [],
  };
}
