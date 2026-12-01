/** Lightweight structural guards: they reject payloads that cannot be rendered safely. */
const rec = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (v: unknown) => Array.isArray(v);
const has = (v: unknown, ...keys: string[]) => rec(v) && keys.every((k) => k in v);

export const validators = {
  get_app_info: (v: unknown) => has(v, 'name', 'version', 'platform', 'mode'),
  get_system_overview: (v: unknown) => has(v, 'hostname', 'platform', 'networkPermission'),
  list_network_interfaces: (v: unknown) =>
    arr(v) && (v as unknown[]).every((i) => has(i, 'id', 'name', 'kind', 'ipv4Addresses')),
  get_network_snapshot: (v: unknown) => has(v, 'capturedAt', 'interfaces', 'dnsServers'),
  run_diagnostic: (v: unknown) => has(v, 'runId', 'status', 'startedAt'),
  cancel_diagnostic: (v: unknown) => has(v, 'runId', 'status'),
  get_diagnostic_run: (v: unknown) =>
    has(v, 'runId', 'status', 'measurements', 'findings', 'evidence') &&
    arr((v as Record<string, unknown>).measurements) &&
    arr((v as Record<string, unknown>).findings) &&
    arr((v as Record<string, unknown>).evidence),
  list_devices: (v: unknown) => has(v, 'items') && arr((v as Record<string, unknown>).items),
  get_topology: (v: unknown) =>
    has(v, 'nodes', 'edges', 'generatedAt') &&
    arr((v as Record<string, unknown>).nodes) &&
    arr((v as Record<string, unknown>).edges),
  list_events: (v: unknown) => arr(v) && (v as unknown[]).every((e) => has(e, 'id', 'eventType')),
  get_preferences: (v: unknown) => has(v, 'mode'),
} as const;

export const eventValidators = {
  progress: (v: unknown) => has(v, 'runId', 'stage', 'percent', 'message'),
  completed: (v: unknown) => has(v, 'runId', 'status'),
  deviceObserved: (v: unknown) => has(v, 'deviceId', 'observedAt'),
  permission: (v: unknown) => has(v, 'permission', 'state'),
} as const;

export type CommandName = keyof typeof validators;
