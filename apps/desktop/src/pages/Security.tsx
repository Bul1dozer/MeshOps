import { DemoFrame, EmptyState } from '../components/AsyncView';
import { FindingList } from '../components/Findings';
import { Time } from '../components/helpers';
import { Card, DataBadge, Notice, PageHeader, StatusPill } from '../components/primitives';
import { CONFIDENCE_LABEL, CONFIDENCE_PLAIN, CONFIDENCE_TONE, PROFILE_LABEL } from '../labels';
import { NAV_ITEMS } from '../nav';
import { useRuns } from '../state/runs';
import { useUi } from '../state/ui';
import type { FindingConfidence } from '../bridge';
import { BackendUnavailable } from '../components/AsyncView';
import { useBackend } from '../state/backend';

const TITLE = NAV_ITEMS.find((n) => n.path === '/security')?.title ?? 'Security';

/** Verbatim from docs/roadmap.md → "Security and exposure analysis". */
const PLANNED = [
  'Authorised port and service inventory',
  'TLS/certificate inspection',
  'Router and wireless configuration observations',
  'Firmware/version inventory and vulnerability-feed correlation',
  'Evidence-based findings with clear confidence and remediation context',
];

export function Security() {
  const { mode } = useUi();
  const { bridge } = useBackend();
  const { runs } = useRuns();
  const withFindings = runs.filter((r) => (r.result?.findings.length ?? 0) > 0);

  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'Findings are things worth a closer look. They come with a confidence level so you can tell a lead from a confirmed fact.'
            : 'Findings returned by diagnostic runs, with confidence as supplied. Severity and remediation are not part of IPC v1.'
        }
      />
      <div className="stack">
        <Notice
          tone="neutral"
          title="Security analysis is planned, not available yet"
          role="status"
        >
          Nothing on this page is a security assessment of your network. Dedicated security checks
          do not exist in the backend yet. The only findings that can appear here are ones a
          diagnostic run happens to report.
        </Notice>

        <Card title="Findings from this session’s diagnostic runs">
          {!bridge ? (
            <BackendUnavailable />
          ) : withFindings.length === 0 ? (
            <EmptyState title="No findings to show">
              Findings appear after a diagnostic run reports them. The absence of findings does not
              mean your network is secure; it only means none have been reported.
            </EmptyState>
          ) : (
            <div className="stack">
              {withFindings.map((r) => {
                const body = (
                  <section
                    aria-label={`Findings from ${PROFILE_LABEL[r.profile]} run`}
                    className="stack"
                  >
                    <div className="row">
                      <h3>{PROFILE_LABEL[r.profile]} run</h3>
                      <DataBadge provenance={r.provenance} />
                      <span className="muted">
                        started <Time value={r.startedAt} />
                      </span>
                    </div>
                    <FindingList findings={r.result?.findings ?? []} />
                  </section>
                );
                return r.provenance === 'demo' ? (
                  <DemoFrame key={r.runId}>{body}</DemoFrame>
                ) : (
                  <div key={r.runId}>{body}</div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="grid grid--2" style={{ alignItems: 'start' }}>
          <Card title="How to read confidence">
            <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {(Object.keys(CONFIDENCE_LABEL) as FindingConfidence[]).map((c) => (
                <li key={c} className="row">
                  <StatusPill tone={CONFIDENCE_TONE[c]}>{CONFIDENCE_LABEL[c]}</StatusPill>
                  <span>{CONFIDENCE_PLAIN[c]}</span>
                </li>
              ))}
            </ul>
            <p className="field__hint" style={{ marginTop: 12 }}>
              Confidence describes how certain the evidence is. It is not a severity rating.
            </p>
          </Card>
          <Card title="Planned capabilities">
            <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {PLANNED.map((p) => (
                <li key={p} className="row">
                  <StatusPill tone="neutral">Planned</StatusPill> <span>{p}</span>
                </li>
              ))}
            </ul>
            <p className="field__hint" style={{ marginTop: 12 }}>
              Listed in the project roadmap. Out of scope by design: exploit execution, credential
              guessing, stealth or disruptive scanning.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
