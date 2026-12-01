import { useState } from 'react';
import { BackendUnavailable, EmptyState } from '../components/AsyncView';
import { Card, Notice, PageHeader } from '../components/primitives';
import { RunForm } from '../components/RunForm';
import { RunPanel } from '../components/RunPanel';
import { NAV_ITEMS } from '../nav';
import { useBackend } from '../state/backend';
import { useRuns } from '../state/runs';
import { useUi } from '../state/ui';

const TITLE = NAV_ITEMS.find((n) => n.path === '/speed-lab')?.title ?? 'Speed Lab';
type Kind = 'lan' | 'internet' | 'private';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'lan', label: 'Local network' },
  { value: 'internet', label: 'Internet' },
  { value: 'private', label: 'Private server' },
];

function Glossary() {
  return (
    <details>
      <summary>What do these terms mean?</summary>
      <dl className="kv">
        <dt>Download / upload</dt>
        <dd>How quickly data can arrive at, or leave, this computer.</dd>
        <dt>Latency</dt>
        <dd>How long a small message takes to make a round trip, in milliseconds.</dd>
        <dt>Jitter</dt>
        <dd>How much latency varies from one message to the next.</dd>
        <dt>Packet loss</dt>
        <dd>The share of messages that never made it back.</dd>
      </dl>
    </details>
  );
}

export function SpeedLab() {
  const { mode } = useUi();
  const { bridge } = useBackend();
  const { runs } = useRuns();
  const [kind, setKind] = useState<Kind>('lan');
  const profile = kind === 'private' ? null : kind;
  const latest = profile ? runs.find((r) => r.profile === profile) : undefined;

  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'Check how fast and steady your connection is. Local and internet tests are kept separate because they answer different questions.'
            : 'Throughput, latency, jitter and loss from the lan and internet profiles, with the exact values and the fields the backend does not yet provide.'
        }
        actions={
          <div role="group" aria-label="Test type" className="segmented">
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => setKind(k.value)}
              >
                {k.label}
              </button>
            ))}
          </div>
        }
      />

      {kind === 'private' ? (
        <Notice tone="neutral" title="Planned: private server throughput" role="status">
          Testing against a server you operate is part of the product roadmap. Desktop contract v1
          has no command for it, so it is not offered yet.
        </Notice>
      ) : !bridge ? (
        <BackendUnavailable />
      ) : (
        <div className="stack">
          <div className="grid grid--2" style={{ alignItems: 'start' }}>
            <Card title={kind === 'lan' ? 'Local network test' : 'Internet test'}>
              <div className="stack">
                {kind === 'lan' ? (
                  <p>
                    Uses the <span className="mono">lan</span> profile. Which endpoint it measures
                    against is decided by the backend; the contract does not expose that yet.
                  </p>
                ) : (
                  <p>
                    Uses the <span className="mono">internet</span> profile.
                  </p>
                )}
                <RunForm
                  key={kind}
                  profiles={[kind === 'lan' ? 'lan' : 'internet']}
                  fixedProfile={kind === 'lan' ? 'lan' : 'internet'}
                  submitLabel="Start test"
                />
                {mode === 'guided' && <Glossary />}
              </div>
            </Card>
            <Card title="Result">
              {latest ? (
                <RunPanel run={latest} />
              ) : (
                <EmptyState title="No test run yet">
                  Results appear here after you start a test.
                </EmptyState>
              )}
            </Card>
          </div>
          <Notice tone="info" title="What this result is not">
            These figures are single measurements, not an ISP line-rate certification. Direction,
            duration, bytes transferred, loaded latency, endpoint and confidence are not provided by
            the backend yet, so they are not shown or estimated.
          </Notice>
        </div>
      )}
    </>
  );
}
