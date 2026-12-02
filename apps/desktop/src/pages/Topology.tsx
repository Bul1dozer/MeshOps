import { useMemo, useState } from 'react';
import type { Topology as TopologyData, TopologyEdge, TopologyNode } from '../bridge';
import { AsyncView, EmptyState } from '../components/AsyncView';
import { Time } from '../components/helpers';
import { Card, Notice, PageHeader } from '../components/primitives';
import { NAV_ITEMS } from '../nav';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';

const TITLE = NAV_ITEMS.find((n) => n.path === '/topology')?.title ?? 'Topology';
const W = 640;
const H = 400;

interface Placed {
  node: TopologyNode;
  x: number;
  y: number;
}

/** Deterministic layout: the best-connected node in the middle, the rest on an ellipse.
 *  Position carries no meaning; it only keeps the picture readable. */
function layout(nodes: TopologyNode[], edges: TopologyEdge[]): Placed[] {
  if (nodes.length === 0) return [];
  const degree = new Map<string, number>();
  edges.forEach((e) => {
    degree.set(e.sourceId, (degree.get(e.sourceId) ?? 0) + 1);
    degree.set(e.targetId, (degree.get(e.targetId) ?? 0) + 1);
  });
  const hub = nodes.reduce(
    (best, n) => ((degree.get(n.id) ?? 0) > (degree.get(best.id) ?? 0) ? n : best),
    nodes[0]!,
  );
  const rest = nodes.filter((n) => n !== hub);
  const placed: Placed[] = [{ node: hub, x: W / 2, y: H / 2 }];
  rest.forEach((n, i) => {
    const a = (2 * Math.PI * i) / rest.length - Math.PI / 2;
    placed.push({ node: n, x: W / 2 + 250 * Math.cos(a), y: H / 2 + 150 * Math.sin(a) });
  });
  return placed;
}

function Graph({ data }: { data: TopologyData }) {
  const { mode } = useUi();
  const [selected, setSelected] = useState<string | null>(null);
  const placed = useMemo(() => layout(data.nodes, data.edges), [data]);
  const pos = useMemo(() => new Map(placed.map((p) => [p.node.id, p])), [placed]);
  const label = (id: string) => data.nodes.find((n) => n.id === id)?.label ?? id;
  const known = (id: string) => pos.has(id);
  const touches = (e: TopologyEdge) =>
    selected !== null && (e.sourceId === selected || e.targetId === selected);
  const selectedNode = data.nodes.find((n) => n.id === selected);
  const selectedEdges = data.edges.filter(touches);

  return (
    <div className="stack">
      <div className="grid grid--2" style={{ alignItems: 'start' }}>
        <div className="card" style={{ padding: 8 }}>
          {/* Decorative: the node list and links table carry the same information accessibly. */}
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" aria-hidden="true" focusable="false">
            {data.edges.map((e, i) => {
              const a = pos.get(e.sourceId);
              const b = pos.get(e.targetId);
              if (!a || !b) return null;
              const on = touches(e);
              return (
                <line
                  key={`${e.sourceId}-${e.targetId}-${i}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={on ? 'var(--accent)' : 'var(--control-border)'}
                  strokeWidth={on ? 3 : 2}
                />
              );
            })}
            {placed.map(({ node, x, y }) => (
              <g key={node.id} onClick={() => setSelected(node.id)} style={{ cursor: 'pointer' }}>
                <circle
                  cx={x}
                  cy={y}
                  r={22}
                  fill={node.id === selected ? 'var(--accent)' : 'var(--surface-2)'}
                  stroke={node.id === selected ? 'var(--accent)' : 'var(--text-muted)'}
                  strokeWidth={2}
                />
                <text
                  x={x}
                  y={y + 42}
                  textAnchor="middle"
                  fontSize="18"
                  stroke="var(--surface)"
                  strokeWidth={5}
                  paintOrder="stroke"
                  fill="var(--text)"
                >
                  {node.label}
                </text>
              </g>
            ))}
          </svg>
        </div>

        <div className="stack">
          <section aria-label="Nodes" className="stack">
            <h2>Nodes ({data.nodes.length})</h2>
            <ul className="row" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {data.nodes.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    aria-pressed={selected === n.id}
                    onClick={() => setSelected(selected === n.id ? null : n.id)}
                  >
                    {n.label}
                    {mode === 'analyst' && <span className="mono"> · {n.nodeType}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {selectedNode && (
            <Card title={selectedNode.label} headingLevel="h3">
              <dl className="kv">
                <dt>Type</dt>
                <dd>{selectedNode.nodeType}</dd>
                {mode === 'analyst' && (
                  <>
                    <dt>id</dt>
                    <dd className="mono">{selectedNode.id}</dd>
                  </>
                )}
                <dt>Recorded links</dt>
                <dd>
                  {selectedEdges.length === 0
                    ? 'None'
                    : selectedEdges.map((e, i) => (
                        <div key={i}>
                          {label(e.sourceId)} → {label(e.targetId)} · evidence: {e.evidenceType} (
                          {e.source})
                        </div>
                      ))}
                </dd>
              </dl>
            </Card>
          )}
        </div>
      </div>

      <section aria-label="Links" className="stack">
        <h2>Links and their evidence ({data.edges.length})</h2>
        {data.edges.length === 0 ? (
          <EmptyState title="No links recorded">
            Nodes are listed, but the backend has no evidence for any connection between them.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Topology links with evidence</caption>
              <thead>
                <tr>
                  <th scope="col">From</th>
                  <th scope="col">To</th>
                  <th scope="col">{mode === 'guided' ? 'How MeshOps knows' : 'evidenceType'}</th>
                  <th scope="col">{mode === 'guided' ? 'Reported by' : 'source'}</th>
                </tr>
              </thead>
              <tbody>
                {data.edges.map((e, i) => (
                  <tr
                    key={`${e.sourceId}-${e.targetId}-${i}`}
                    aria-selected={touches(e) || undefined}
                  >
                    <td>
                      {label(e.sourceId)}
                      {!known(e.sourceId) && <span className="muted"> (not in node list)</span>}
                    </td>
                    <td>
                      {label(e.targetId)}
                      {!known(e.targetId) && <span className="muted"> (not in node list)</span>}
                    </td>
                    <td className={mode === 'analyst' ? 'mono' : ''}>{e.evidenceType}</td>
                    <td className={mode === 'analyst' ? 'mono' : ''}>{e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="field__hint">
        Generated <Time value={data.generatedAt} />. Node positions are only for readability. A line
        means evidence of a relationship was recorded; the evidence type says what kind. It is not
        proof of a physical cable or Wi-Fi association unless the evidence type states that.
      </p>
      {mode === 'analyst' && (
        <details>
          <summary>Raw response (get_topology)</summary>
          <pre>{JSON.stringify(data, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

export function Topology() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.getTopology());
  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'How devices on your network are connected, drawn only from evidence MeshOps has recorded.'
            : 'Evidence-based logical topology from get_topology. Every edge carries an evidence type and source.'
        }
        actions={
          <button type="button" className="btn btn--secondary" onClick={reload}>
            Refresh
          </button>
        }
      />
      <Notice tone="info" title="No guessed connections">
        MeshOps never invents a link. If there is no evidence, there is no line.
      </Notice>
      <div style={{ marginTop: 16 }}>
        <AsyncView
          state={state}
          onRetry={reload}
          isEmpty={(d) => d.nodes.length === 0}
          empty={
            <EmptyState title="No topology observations yet">
              The picture fills in as the backend records devices and the evidence linking them.
            </EmptyState>
          }
        >
          {(data) => <Graph data={data} />}
        </AsyncView>
      </div>
    </>
  );
}
