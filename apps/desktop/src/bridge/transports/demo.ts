import { makeError } from '../errors';
import {
  demoAppInfo,
  demoDevices,
  demoEvents,
  demoInterfaces,
  demoOverview,
  demoPreferences,
  demoRunResult,
  demoSnapshot,
  demoStages,
  demoTopology,
} from '../fixtures';
import type { Transport } from '../transport';
import {
  EVENT_CHANNELS,
  type DeviceTrustState,
  type DiagnosticProfile,
  type RunStatus,
} from '../types';

export interface DemoOptions {
  /** Delay between simulated progress stages. Tests use 0. */
  stepMs?: number;
}

interface DemoRun {
  profile: DiagnosticProfile;
  status: RunStatus;
  startedAt: string;
  timers: ReturnType<typeof setTimeout>[];
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : '00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');

/**
 * In-memory fake backend. Everything it returns is synthetic and must be rendered with a
 * "Demo data" label; the bridge tags every result from this transport with provenance "demo".
 */
export function createDemoTransport(options: DemoOptions = {}): Transport {
  const stepMs = options.stepMs ?? 700;
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const runs = new Map<string, DemoRun>();

  const emit = (channel: string, payload: unknown) =>
    listeners.get(channel)?.forEach((h) => h(payload));

  function finish(runId: string, status: 'completed' | 'cancelled') {
    const run = runs.get(runId);
    if (!run) return;
    run.status = status;
    emit(EVENT_CHANNELS.diagnosticCompleted, { runId, status });
  }

  function startRun(profile: DiagnosticProfile) {
    const runId = newId();
    const startedAt = new Date().toISOString();
    const run: DemoRun = { profile, status: 'running', startedAt, timers: [] };
    runs.set(runId, run);
    demoStages.forEach((s, i) => {
      run.timers.push(
        setTimeout(
          () => {
            if (run.status === 'cancelling' || run.status === 'cancelled') return;
            emit(EVENT_CHANNELS.diagnosticProgress, {
              runId,
              stage: s.stage,
              percent: Math.round(((i + 1) / demoStages.length) * 100) - 5,
              message: s.message,
            });
          },
          stepMs * (i + 1),
        ),
      );
    });
    run.timers.push(
      setTimeout(
        () => {
          if (run.status === 'running') finish(runId, 'completed');
        },
        stepMs * (demoStages.length + 1),
      ),
    );
    return { runId, status: 'queued' as RunStatus, startedAt };
  }

  async function handle(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (command) {
      case 'get_app_info':
        return demoAppInfo;
      case 'get_system_overview':
        return demoOverview;
      case 'list_network_interfaces':
        return demoInterfaces;
      case 'get_network_snapshot':
        return demoSnapshot;
      case 'run_diagnostic':
        if (args.authorised !== true) {
          throw makeError('permission_denied', 'Explicit network authorisation is required.');
        }
        if (typeof args.target === 'string' && args.target.length > 0) {
          throw makeError(
            'invalid_scope',
            'Demo backend cannot validate a target scope. Leave the target empty.',
          );
        }
        return startRun(args.profile as DiagnosticProfile);
      case 'cancel_diagnostic': {
        const run = runs.get(String(args.runId));
        if (!run) throw makeError('not_available', 'Unknown demo run.');
        if (run.status === 'running' || run.status === 'queued') {
          run.status = 'cancelling';
          run.timers.forEach(clearTimeout);
          run.timers = [setTimeout(() => finish(String(args.runId), 'cancelled'), stepMs)];
        }
        return { runId: args.runId, status: run.status };
      }
      case 'get_diagnostic_run': {
        const runId = String(args.runId);
        const run = runs.get(runId);
        if (!run) throw makeError('not_available', 'Unknown demo run.');
        if (run.status === 'completed')
          return demoRunResult(runId, run.profile, new Date().toISOString());
        return { runId, status: run.status, measurements: [], findings: [], evidence: [] };
      }
      case 'list_devices': {
        const trust = args.trustState as DeviceTrustState | null;
        const all = demoDevices.filter((d) => !trust || d.trustState === trust);
        const limit = Math.min(Math.max(Number(args.limit ?? 200), 1), 200);
        const start = args.cursor ? Number(args.cursor) : 0;
        const items = all.slice(start, start + limit);
        const next = start + limit < all.length ? String(start + limit) : null;
        return { items, nextCursor: next };
      }
      case 'get_topology':
        return demoTopology;
      case 'list_events':
        return demoEvents;
      case 'get_preferences':
        return demoPreferences;
      default:
        throw makeError('not_available', `Demo backend has no command "${command}".`);
    }
  }

  return {
    provenance: 'demo',
    invoke: (command, args) => handle(command, args),
    async listen(event, handler) {
      const set = listeners.get(event) ?? new Set();
      set.add(handler);
      listeners.set(event, set);
      return () => set.delete(handler);
    },
  };
}
