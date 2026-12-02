import { ClipboardCopy } from 'lucide-react';
import { useState } from 'react';
import { BackendUnavailable, AsyncView, EmptyState } from '../components/AsyncView';
import { Time } from '../components/helpers';
import { Card, DataBadge, Notice, PageHeader, StatusPill } from '../components/primitives';
import { RunPanel } from '../components/RunPanel';
import { PROFILE_LABEL, RUN_STATUS_LABEL, RUN_STATUS_TONE } from '../labels';
import { NAV_ITEMS } from '../nav';
import { useBackend } from '../state/backend';
import { useRuns, type SessionRun } from '../state/runs';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';

const TITLE = NAV_ITEMS.find((n) => n.path === '/reports')?.title ?? 'Reports';

/** Provenance is part of the export so a demo run can never be passed off as a measurement. */
function exportJson(run: SessionRun): string {
  return JSON.stringify(
    {
      kind: 'meshops.session-run',
      provenance: run.provenance,
      runId: run.runId,
      profile: run.profile,
      target: run.target,
      startedAt: run.startedAt,
      status: run.status,
      result: run.result,
    },
    null,
    2,
  );
}

function SessionRuns() {
  const { runs } = useRuns();
  const { mode } = useUi();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const selected = runs.find((r) => r.runId === selectedId) ?? runs[0];

  async function copy(run: SessionRun) {
    try {
      await navigator.clipboard.writeText(exportJson(run));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <Card
      title="Diagnostic runs from this session"
      actions={<StatusPill tone="neutral">In memory only · not saved</StatusPill>}
    >
      <div className="stack">
        <Notice tone="info" title="Run history is not available from the backend">
          These are runs started in this window. They disappear when it closes. The desktop contract
          (v1) has no command to list earlier runs, and saving a report to a file also needs a
          backend command that does not exist yet.
        </Notice>
        {runs.length === 0 ? (
          <EmptyState title="No diagnostic runs in this session">
            Start one from Diagnostics or Speed Lab and it will be listed here.
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <caption className="visually-hidden">Diagnostic runs from this session</caption>
                <thead>
                  <tr>
                    <th scope="col">Started</th>
                    <th scope="col">Profile</th>
                    <th scope="col">Status</th>
                    <th scope="col">Data</th>
                    {mode === 'analyst' && <th scope="col">runId</th>}
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.runId}>
                      <td>
                        <Time value={r.startedAt} />
                      </td>
                      <td>{PROFILE_LABEL[r.profile]}</td>
                      <td>
                        <StatusPill tone={RUN_STATUS_TONE[r.status]}>
                          {RUN_STATUS_LABEL[r.status]}
                        </StatusPill>
                      </td>
                      <td>
                        <DataBadge provenance={r.provenance} />
                      </td>
                      {mode === 'analyst' && <td className="mono">{r.runId}</td>}
                      <td>
                        <button
                          type="button"
                          className="btn btn--secondary"
                          aria-pressed={selected?.runId === r.runId}
                          onClick={() => setSelectedId(r.runId)}
                        >
                          View
                          <span className="visually-hidden"> {PROFILE_LABEL[r.profile]} run</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selected && (
              <div className="stack">
                <RunPanel run={selected} />
                <div className="row">
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => void copy(selected)}
                  >
                    <ClipboardCopy size={14} aria-hidden="true" /> Copy run as JSON
                  </button>
                  <span role="status" aria-live="polite" className="muted">
                    {copyState === 'copied' && 'Copied to the clipboard.'}
                    {copyState === 'failed' &&
                      'The clipboard is not available. Select and copy the text below.'}
                  </span>
                </div>
                {copyState === 'failed' && <pre>{exportJson(selected)}</pre>}
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function PersistedEvents() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.listEvents());
  return (
    <Card
      title="Events recorded by the backend"
      actions={<StatusPill tone="info">Stored by backend</StatusPill>}
    >
      <div className="stack">
        <p className="muted">
          Events note that something happened. They are not diagnostic results and do not contain
          measurements.
        </p>
        <AsyncView
          state={state}
          onRetry={reload}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState title="No events recorded yet" />}
        >
          {(events) => (
            <div className="table-wrap">
              <table>
                <caption className="visually-hidden">Persisted events</caption>
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Event</th>
                    <th scope="col">State</th>
                    {mode === 'analyst' && <th scope="col">id</th>}
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <Time value={e.occurredAt} />
                      </td>
                      <td className={mode === 'analyst' ? 'mono' : ''}>{e.eventType}</td>
                      <td>
                        <StatusPill tone={e.acknowledged ? 'neutral' : 'info'}>
                          {e.acknowledged ? 'Acknowledged' : 'New'}
                        </StatusPill>
                      </td>
                      {mode === 'analyst' && <td className="mono">{e.id}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AsyncView>
      </div>
    </Card>
  );
}

export function Reports() {
  const { mode } = useUi();
  const { bridge } = useBackend();
  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'What you ran in this window, and what the app has recorded. These are two different things and are kept apart.'
            : 'Session-scoped run results (memory only) alongside persisted events from list_events.'
        }
      />
      {!bridge ? (
        <BackendUnavailable />
      ) : (
        <div className="stack">
          <SessionRuns />
          <PersistedEvents />
        </div>
      )}
    </>
  );
}
