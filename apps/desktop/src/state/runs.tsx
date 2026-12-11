import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import type {
  BridgeResult,
  CancelDiagnosticResponse,
  DiagnosticProfile,
  DiagnosticRun,
  DiagnosticRunAccepted,
  IpcError,
  ProbeProgress,
  Provenance,
  RunStatus,
} from '../bridge';
import { isTerminal } from '../labels';
import { useBackend, type DataSource } from './backend';

/** A diagnostic run started from this window. Held in memory only; never persisted. */
export interface SessionRun {
  runId: string;
  profile: DiagnosticProfile;
  target: string | null;
  startedAt: string;
  provenance: Provenance;
  status: RunStatus;
  progress: Pick<ProbeProgress, 'stage' | 'percent' | 'message'> | null;
  result: DiagnosticRun | null;
  resultError: IpcError | null;
  cancelRequested: boolean;
}

interface State {
  source: DataSource;
  runs: SessionRun[];
}
type Action =
  | { type: 'add'; source: DataSource; run: SessionRun }
  | { type: 'patch'; source: DataSource; runId: string; patch: Partial<SessionRun> };

function reducer(state: State, action: Action): State {
  // Switching data source (live <-> demo) discards the session's runs: they cannot be
  // refreshed against a different backend and must never be mixed.
  const base: State = state.source === action.source ? state : { source: action.source, runs: [] };
  if (action.type === 'add') return { ...base, runs: [action.run, ...base.runs] };
  return {
    ...base,
    runs: base.runs.map((r) => (r.runId === action.runId ? { ...r, ...action.patch } : r)),
  };
}

export interface StartRequest {
  profile: DiagnosticProfile;
  target: string | null;
  /** Must reflect an explicit user confirmation. */
  authorised: boolean;
}

interface RunsValue {
  runs: SessionRun[];
  start(req: StartRequest): Promise<BridgeResult<DiagnosticRunAccepted>>;
  cancel(runId: string): Promise<BridgeResult<CancelDiagnosticResponse>>;
  /** Re-reads the run with get_diagnostic_run (used when no event has arrived). */
  refresh(runId: string): Promise<void>;
}

const NO_RUNS: SessionRun[] = [];
const RunsContext = createContext<RunsValue | null>(null);

export function RunsProvider({ children }: { children: ReactNode }) {
  const { bridge, source } = useBackend();
  const [state, dispatch] = useReducer(reducer, { source, runs: [] });
  const earlyCompleted = useRef(new Map<string, RunStatus>());
  const known = useRef(new Set<string>());
  const runs = state.source === source ? state.runs : NO_RUNS;

  const refresh = useCallback(
    async (runId: string) => {
      if (!bridge) return;
      const res = await bridge.getDiagnosticRun(runId);
      if (res.ok) {
        dispatch({
          type: 'patch',
          source,
          runId,
          patch: { status: res.data.status, result: res.data, resultError: null },
        });
      } else {
        dispatch({ type: 'patch', source, runId, patch: { resultError: res.error } });
      }
    },
    [bridge, source],
  );

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    const offs: (() => void)[] = [];
    const keep = (p: Promise<() => void>) => void p.then((off) => (alive ? offs.push(off) : off()));

    keep(
      bridge.onDiagnosticProgress((p) => {
        dispatch({
          type: 'patch',
          source,
          runId: p.runId,
          patch: {
            status: 'running',
            progress: { stage: p.stage, percent: p.percent, message: p.message },
          },
        });
      }),
    );
    keep(
      bridge.onDiagnosticCompleted((c) => {
        if (!known.current.has(c.runId)) {
          earlyCompleted.current.set(c.runId, c.status); // event raced ahead of the accept reply
          return;
        }
        dispatch({ type: 'patch', source, runId: c.runId, patch: { status: c.status } });
        void refresh(c.runId);
      }),
    );
    return () => {
      alive = false;
      offs.forEach((o) => o());
    };
  }, [bridge, source, refresh]);

  const start = useCallback<RunsValue['start']>(
    async (req) => {
      if (!bridge) {
        return {
          ok: false,
          error: {
            code: 'not_available',
            message: 'No backend is available.',
            details: null,
            retryable: false,
          },
          provenance: 'live',
        };
      }
      const res = await bridge.runDiagnostic(req);
      if (res.ok) {
        known.current.add(res.data.runId);
        dispatch({
          type: 'add',
          source,
          run: {
            runId: res.data.runId,
            profile: req.profile,
            target: req.target,
            startedAt: res.data.startedAt,
            provenance: res.provenance,
            status: res.data.status,
            progress: null,
            result: null,
            resultError: null,
            cancelRequested: false,
          },
        });
        const early = earlyCompleted.current.get(res.data.runId);
        if (early) {
          earlyCompleted.current.delete(res.data.runId);
          dispatch({ type: 'patch', source, runId: res.data.runId, patch: { status: early } });
          void refresh(res.data.runId);
        }
      }
      return res;
    },
    [bridge, source, refresh],
  );

  const cancel = useCallback<RunsValue['cancel']>(
    async (runId) => {
      if (!bridge) throw new Error('No backend');
      dispatch({ type: 'patch', source, runId, patch: { cancelRequested: true } });
      const res = await bridge.cancelDiagnostic(runId);
      // Only the backend's reply changes the status; a click alone proves nothing.
      if (res.ok) dispatch({ type: 'patch', source, runId, patch: { status: res.data.status } });
      else
        dispatch({
          type: 'patch',
          source,
          runId,
          patch: { cancelRequested: false, resultError: res.error },
        });
      return res;
    },
    [bridge, source],
  );

  const value = useMemo(() => ({ runs, start, cancel, refresh }), [runs, start, cancel, refresh]);
  return <RunsContext.Provider value={value}>{children}</RunsContext.Provider>;
}

export function useRuns(): RunsValue {
  const v = useContext(RunsContext);
  if (!v) throw new Error('useRuns must be used inside <RunsProvider>');
  return v;
}

export const isActive = (r: SessionRun) => !isTerminal(r.status);
