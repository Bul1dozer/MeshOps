import { Link } from 'react-router-dom';
import { EmptyState } from '../components/AsyncView';
import { Card, PageHeader } from '../components/primitives';
import { RunForm } from '../components/RunForm';
import { RunPanel } from '../components/RunPanel';
import { NAV_ITEMS } from '../nav';
import { useBackend } from '../state/backend';
import { useRuns } from '../state/runs';
import { useUi } from '../state/ui';
import { BackendUnavailable } from '../components/AsyncView';

const TITLE = NAV_ITEMS.find((n) => n.path === '/diagnostics')?.title ?? 'Diagnostics';

export function Diagnostics() {
  const { mode } = useUi();
  const { bridge } = useBackend();
  const { runs } = useRuns();
  const latest = runs[0];
  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'Run a read-only health check on your network. You will see progress while it runs, and you can stop it at any time.'
            : 'Run a diagnostic profile and inspect the exact measurements, findings and evidence returned by the backend.'
        }
      />
      {!bridge ? (
        <BackendUnavailable />
      ) : (
        <div className="grid grid--2" style={{ alignItems: 'start' }}>
          <Card title="Run a diagnostic">
            <RunForm profiles={['quick', 'full', 'internet', 'lan']} allowTarget />
          </Card>
          <Card
            title="Latest run"
            actions={
              runs.length > 1 ? (
                <Link to="/reports">All {runs.length} runs this session</Link>
              ) : undefined
            }
          >
            {latest ? (
              <RunPanel run={latest} />
            ) : (
              <EmptyState title="No runs yet">
                Results appear here after you start a diagnostic. Runs are kept only while this
                window is open.
              </EmptyState>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
