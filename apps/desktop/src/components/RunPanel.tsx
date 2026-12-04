import { RefreshCw, Square } from 'lucide-react';
import type { Measurement } from '../bridge';
import { PROFILE_LABEL, RUN_STATUS_LABEL, RUN_STATUS_TONE, isTerminal } from '../labels';
import { useRuns, type SessionRun } from '../state/runs';
import { useUi } from '../state/ui';
import { EmptyState, ErrorNotice, DemoFrame } from './AsyncView';
import { EvidenceTable, FindingList } from './Findings';
import { Time } from './helpers';
import { DataBadge, Notice, NotProvided, StatusPill } from './primitives';

const humanise = (name: string) => {
  const s = name.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const rounded = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function MeasurementTable({ items }: { items: Measurement[] }) {
  const { mode } = useUi();
  return (
    <div className="stack">
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">Measurements</caption>
          <thead>
            <tr>
              <th scope="col">{mode === 'guided' ? 'Measurement' : 'name'}</th>
              <th scope="col" className="num">
                {mode === 'guided' ? 'Value' : 'value (exact)'}
              </th>
              <th scope="col">{mode === 'guided' ? 'Unit' : 'unit'}</th>
              {mode === 'analyst' && <th scope="col">observedAt</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr key={`${m.name}-${m.observedAt}`}>
                <td className={mode === 'analyst' ? 'mono' : ''}>
                  {mode === 'guided' ? humanise(m.name) : m.name}
                </td>
                <td className="num mono">
                  {mode === 'guided' ? rounded.format(m.value) : String(m.value)}
                </td>
                <td>{m.unit}</td>
                {mode === 'analyst' && (
                  <td>
                    <Time value={m.observedAt} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mode === 'guided' ? (
        <p className="field__hint">
          Numbers are shown as measured. MeshOps does not rate them as good or bad because the
          backend has not supplied a baseline to compare against.
        </p>
      ) : (
        <details>
          <summary>Limitations of this data (IPC v1)</summary>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              Percentiles: <NotProvided what="Percentiles" />. Each measurement is a single value.
            </li>
            <li>
              Sample count, target and measurement confidence: <NotProvided what="These fields" />.
            </li>
            <li>
              Endpoint, bytes transferred, test duration and direction:{' '}
              <NotProvided what="These fields" />.
            </li>
          </ul>
        </details>
      )}
    </div>
  );
}

function Results({ run }: { run: SessionRun }) {
  const { mode } = useUi();
  const r = run.result;
  if (!r) return null;
  if (r.status === 'completed' && !r.measurements.length && !r.findings.length) {
    return (
      <EmptyState title="Finished with no measurements or findings">
        The backend reported nothing for this run. That is not the same as “no problems found”.
      </EmptyState>
    );
  }
  return (
    <div className="stack">
      {r.measurements.length > 0 && (
        <section aria-label="Measurements" className="stack">
          <h3>Measurements</h3>
          <MeasurementTable items={r.measurements} />
        </section>
      )}
      {r.findings.length > 0 && (
        <section aria-label="Findings" className="stack">
          <h3>Findings</h3>
          <FindingList findings={r.findings} />
        </section>
      )}
      {mode === 'analyst' && r.evidence.length > 0 && (
        <section aria-label="Evidence" className="stack">
          <h3>Evidence</h3>
          <EvidenceTable evidence={r.evidence} />
        </section>
      )}
      {mode === 'guided' && r.evidence.length > 0 && (
        <p className="muted">
          {r.evidence.length} piece{r.evidence.length === 1 ? '' : 's'} of supporting evidence
          recorded. Switch to Analyst mode to inspect it.
        </p>
      )}
      {mode === 'analyst' && (
        <details>
          <summary>Raw response (get_diagnostic_run)</summary>
          <pre>{JSON.stringify(r, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

/** One session run: header, live progress, cancel, and results. Provenance is always visible. */
export function RunPanel({ run }: { run: SessionRun }) {
  const { mode } = useUi();
  const { cancel, refresh } = useRuns();
  const active = !isTerminal(run.status);

  const body = (
    <div className="stack" data-testid={`run-${run.runId}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <h3>{PROFILE_LABEL[run.profile]}</h3>
          <StatusPill tone={RUN_STATUS_TONE[run.status]}>{RUN_STATUS_LABEL[run.status]}</StatusPill>
          {/* Demo runs are already labelled by the surrounding DemoFrame. */}
          {run.provenance === 'live' && <DataBadge provenance={run.provenance} />}
        </div>
        <span className="muted">
          Started <Time value={run.startedAt} />
        </span>
      </div>

      {mode === 'analyst' && (
        <dl className="kv">
          <dt>runId</dt>
          <dd className="mono">{run.runId}</dd>
          <dt>status</dt>
          <dd className="mono">{run.status}</dd>
          <dt>target</dt>
          <dd className="mono">{run.target ?? 'none (active network)'}</dd>
        </dl>
      )}

      {active && (
        <div className="stack">
          <div
            className="progress"
            role="progressbar"
            aria-label="Diagnostic progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={run.progress?.percent ?? 0}
            aria-valuetext={
              run.progress
                ? `${run.progress.percent}% — ${run.progress.message}`
                : 'Waiting for progress'
            }
          >
            <span style={{ width: `${run.progress?.percent ?? 0}%` }} />
          </div>
          <p className="muted" role="status" aria-live="polite">
            {run.status === 'cancelling'
              ? 'Cancelling…'
              : run.progress
                ? `${run.progress.message} (${run.progress.percent}%)${mode === 'analyst' ? ` · stage: ${run.progress.stage}` : ''}`
                : 'Waiting for the backend to report progress…'}
          </p>
          <div className="row">
            <button
              type="button"
              className="btn btn--secondary"
              disabled={run.cancelRequested || run.status === 'cancelling'}
              onClick={() => void cancel(run.runId)}
            >
              <Square size={14} aria-hidden="true" /> Cancel run
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void refresh(run.runId)}
            >
              <RefreshCw size={14} aria-hidden="true" /> Check status
            </button>
          </div>
        </div>
      )}

      {run.status === 'cancelled' && (
        <Notice tone="neutral" title="This run was cancelled" role="status">
          Any partial results the backend returned are shown below.
        </Notice>
      )}
      {run.status === 'failed' && (
        <Notice tone="danger" title="The backend reported that this run failed" role="alert" />
      )}
      {run.resultError && (
        <ErrorNotice error={run.resultError} onRetry={() => void refresh(run.runId)} />
      )}
      {!active && <Results run={run} />}
    </div>
  );

  return run.provenance === 'demo' ? <DemoFrame>{body}</DemoFrame> : body;
}
