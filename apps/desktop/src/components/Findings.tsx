import type { EvidenceReference, Finding } from '../bridge';
import { CONFIDENCE_LABEL, CONFIDENCE_PLAIN, CONFIDENCE_TONE } from '../labels';
import { useUi } from '../state/ui';
import { NotProvided, StatusPill } from './primitives';

/**
 * Renders findings exactly as supplied. Severity, remediation and per-finding evidence links do
 * not exist in IPC v1, so Analyst mode says so instead of implying them.
 */
export function FindingList({ findings }: { findings: Finding[] }) {
  const { mode } = useUi();
  return (
    <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {findings.map((f) => (
        <li key={f.id} className="card" style={{ background: 'var(--surface-2)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3>{f.title}</h3>
            <StatusPill tone={CONFIDENCE_TONE[f.confidence]}>
              {CONFIDENCE_LABEL[f.confidence]}
            </StatusPill>
          </div>
          <p style={{ marginTop: 8 }}>{f.description}</p>
          {mode === 'guided' ? (
            <p className="muted">{CONFIDENCE_PLAIN[f.confidence]}</p>
          ) : (
            <dl className="kv">
              <dt>id</dt>
              <dd className="mono">{f.id}</dd>
              <dt>confidence</dt>
              <dd className="mono">{f.confidence}</dd>
              <dt>Severity</dt>
              <dd>
                <NotProvided what="Severity" />
              </dd>
              <dt>Remediation</dt>
              <dd>
                <NotProvided what="Remediation guidance" />
              </dd>
              <dt>Linked evidence</dt>
              <dd>
                <NotProvided what="A link from this finding to specific evidence" />
              </dd>
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}

export function EvidenceTable({ evidence }: { evidence: EvidenceReference[] }) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="visually-hidden">Evidence references</caption>
        <thead>
          <tr>
            <th scope="col">id</th>
            <th scope="col">evidenceType</th>
            <th scope="col">source</th>
          </tr>
        </thead>
        <tbody>
          {evidence.map((e) => (
            <tr key={e.id}>
              <td className="mono">{e.id}</td>
              <td className="mono">{e.evidenceType}</td>
              <td className="mono">{e.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
