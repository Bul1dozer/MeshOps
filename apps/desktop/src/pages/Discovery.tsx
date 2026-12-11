import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DeviceSummary, DeviceTrustState, IpcError } from '../bridge';
import { AsyncView, EmptyState, ErrorNotice } from '../components/AsyncView';
import { Card, Notice, PageHeader, StatusPill } from '../components/primitives';
import { TRUST_LABEL, TRUST_TONE } from '../labels';
import { NAV_ITEMS } from '../nav';
import { useBackend } from '../state/backend';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';

const TITLE = NAV_ITEMS.find((n) => n.path === '/discovery')?.title ?? 'Discovery';
const PAGE_SIZE = 50;
type Filter = 'all' | DeviceTrustState;

interface Extra {
  items: DeviceSummary[];
  /** undefined = no extra page requested yet; null = the last page has been reached. */
  cursor: string | null | undefined;
  loading: boolean;
  error: IpcError | null;
}
const NO_EXTRA: Extra = { items: [], cursor: undefined, loading: false, error: null };

function DeviceTable({ items }: { items: DeviceSummary[] }) {
  const { mode } = useUi();
  return (
    <div className="table-wrap">
      <table>
        <caption className="visually-hidden">Device inventory</caption>
        <thead>
          <tr>
            <th scope="col">Device</th>
            <th scope="col">Trust</th>
            {mode === 'analyst' && <th scope="col">deviceId</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.deviceId}>
              <td>{d.displayName ?? <span className="not-provided">Unnamed device</span>}</td>
              <td>
                <StatusPill tone={TRUST_TONE[d.trustState]}>{TRUST_LABEL[d.trustState]}</StatusPill>
              </td>
              {mode === 'analyst' && <td className="mono">{d.deviceId}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Remounted (via `key`) whenever the filter or data source changes, which resets paging. */
function DeviceList({ filter }: { filter: Filter }) {
  const { mode } = useUi();
  const { bridge } = useBackend();
  const trustState = filter === 'all' ? null : filter;
  const { state, reload } = useCommand(
    (b) => b.listDevices({ trustState, limit: PAGE_SIZE }),
    filter,
  );
  const [extra, setExtra] = useState<Extra>(NO_EXTRA);
  const [newObservations, setNewObservations] = useState(0);

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    let off: (() => void) | undefined;
    void bridge
      .onDeviceObserved(() => setNewObservations((n) => n + 1))
      .then((u) => (alive ? (off = u) : u()));
    return () => {
      alive = false;
      off?.();
    };
  }, [bridge]);

  const refresh = () => {
    setExtra(NO_EXTRA);
    setNewObservations(0);
    reload();
  };

  async function loadMore(firstNext: string | null) {
    if (!bridge) return;
    const cursor = extra.cursor !== undefined ? extra.cursor : firstNext;
    if (!cursor) return;
    setExtra((e) => ({ ...e, loading: true, error: null }));
    const res = await bridge.listDevices({ trustState, limit: PAGE_SIZE, cursor });
    setExtra((e) =>
      res.ok
        ? {
            items: [...e.items, ...res.data.items],
            cursor: res.data.nextCursor,
            loading: false,
            error: null,
          }
        : { ...e, loading: false, error: res.error },
    );
  }

  return (
    <div className="stack">
      {newObservations > 0 && (
        <Notice
          tone="info"
          title="The backend reported new device observations"
          role="status"
          actions={
            <button type="button" className="btn btn--secondary" onClick={refresh}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh list
            </button>
          }
        />
      )}
      <AsyncView
        state={state}
        onRetry={refresh}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState
            title={filter === 'all' ? 'No devices recorded yet' : 'No devices match this filter'}
          >
            Devices appear here when the backend reports observations from a network you have
            authorised.
          </EmptyState>
        }
      >
        {(page) => {
          const items = [...page.items, ...extra.items];
          const next = extra.cursor !== undefined ? extra.cursor : page.nextCursor;
          return (
            <div className="stack">
              <p className="muted" role="status">
                Showing {items.length} device{items.length === 1 ? '' : 's'}
                {next ? ' · more available' : ''}.
              </p>
              <DeviceTable items={items} />
              {extra.error && (
                <ErrorNotice error={extra.error} onRetry={() => void loadMore(page.nextCursor)} />
              )}
              {next && (
                <div>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={extra.loading}
                    onClick={() => void loadMore(page.nextCursor)}
                  >
                    {extra.loading ? 'Loading…' : 'Load more'}
                  </button>
                </div>
              )}
              <p className="field__hint">
                {mode === 'guided'
                  ? 'Only names and trust labels are available today. Addresses, manufacturer hints and last-seen times are not reported yet.'
                  : 'IPC v1 DeviceSummary carries deviceId, displayName and trustState only. IP and MAC addresses, manufacturer hint, last-seen time and per-field provenance are not provided.'}
              </p>
            </div>
          );
        }}
      </AsyncView>
    </div>
  );
}

export function Discovery() {
  const { mode } = useUi();
  const { source } = useBackend();
  const [filter, setFilter] = useState<Filter>('all');
  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'Devices MeshOps has seen on your network. A listing is an observation, not proof of who or what a device is.'
            : 'Device inventory from list_devices. Entries are observations; identity, trust and authorisation are separate questions.'
        }
      />
      <div className="stack">
        <Notice tone="info" title="Read-only, and only on networks you have authorised">
          MeshOps does not block or change anything because a device is unfamiliar. Starting a scan
          is not available from this screen: the desktop contract (v1) has no discovery command yet.
        </Notice>
        <Card
          title="Devices"
          actions={
            <div className="field" style={{ gridAutoFlow: 'column', alignItems: 'center' }}>
              <label htmlFor="trust-filter">Trust</label>
              <select
                id="trust-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value as Filter)}
              >
                <option value="all">All devices</option>
                <option value="unknown">{TRUST_LABEL.unknown}</option>
                <option value="trusted">{TRUST_LABEL.trusted}</option>
                <option value="untrusted">{TRUST_LABEL.untrusted}</option>
              </select>
            </div>
          }
        >
          <DeviceList key={`${source}|${filter}`} filter={filter} />
        </Card>
      </div>
    </>
  );
}
