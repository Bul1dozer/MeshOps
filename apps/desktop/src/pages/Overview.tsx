import { AsyncView, EmptyState } from '../components/AsyncView';
import { PermissionStatus, Time, orDash } from '../components/helpers';
import { Card, DataBadge, PageHeader, StatusPill } from '../components/primitives';
import { INTERFACE_KIND_LABEL, PERMISSION_PLAIN } from '../labels';
import { NAV_ITEMS } from '../nav';
import { useCommand } from '../state/useCommand';
import { useUi } from '../state/ui';

const TITLE = NAV_ITEMS[0]?.title ?? 'Overview';

function HostCard() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.getSystemOverview());
  return (
    <Card title="This computer">
      <AsyncView state={state} onRetry={reload}>
        {(o, provenance) => (
          <div className="stack">
            {mode === 'guided' ? (
              <>
                <p>
                  {o.localIpv4
                    ? `${o.hostname.trim() || 'This computer'} is connected${o.activeInterfaceId ? ` through ${o.activeInterfaceId}` : ''} with the address ${o.localIpv4}.`
                    : `${o.hostname.trim() || 'This computer'} is not reporting a local network address.`}{' '}
                  {o.defaultGateway
                    ? `Its gateway, usually your router, is ${o.defaultGateway}.`
                    : 'No gateway was reported.'}
                </p>
                <p className="row">
                  <PermissionStatus initial={o.networkPermission} />
                  <span>{PERMISSION_PLAIN[o.networkPermission]}</span>
                </p>
              </>
            ) : (
              <dl className="kv">
                <dt>Hostname</dt>
                <dd className="mono">{o.hostname}</dd>
                <dt>Platform</dt>
                <dd className="mono">
                  {o.platform} · {o.osVersion} · {o.architecture}
                </dd>
                <dt>activeInterfaceId</dt>
                <dd className="mono">{orDash(o.activeInterfaceId)}</dd>
                <dt>localIpv4</dt>
                <dd className="mono">{orDash(o.localIpv4)}</dd>
                <dt>defaultGateway</dt>
                <dd className="mono">{orDash(o.defaultGateway)}</dd>
                <dt>networkPermission</dt>
                <dd>
                  <PermissionStatus initial={o.networkPermission} />{' '}
                  <span className="mono muted">({o.networkPermission})</span>
                </dd>
                <dt>Source</dt>
                <dd>
                  <DataBadge provenance={provenance} />{' '}
                  <span className="mono">get_system_overview</span>
                </dd>
              </dl>
            )}
          </div>
        )}
      </AsyncView>
    </Card>
  );
}

function ConnectionCard() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.getNetworkSnapshot());
  return (
    <Card title="Connection details">
      <AsyncView state={state} onRetry={reload}>
        {(s, provenance) => (
          <dl className="kv">
            <dt>{mode === 'guided' ? 'Name servers (DNS)' : 'dnsServers'}</dt>
            <dd className="mono">{s.dnsServers.length ? s.dnsServers.join(', ') : orDash(null)}</dd>
            <dt>{mode === 'guided' ? 'Wi-Fi network' : 'wifi.ssid'}</dt>
            <dd>
              {s.wifi ? orDash(s.wifi.ssid) : <span className="not-provided">Not reported</span>}
            </dd>
            <dt>{mode === 'guided' ? 'Wi-Fi signal' : 'wifi.signalPercent'}</dt>
            <dd>{s.wifi?.signalPercent != null ? `${s.wifi.signalPercent}%` : orDash(null)}</dd>
            {mode === 'analyst' && (
              <>
                <dt>wifi.channel</dt>
                <dd className="mono">{orDash(s.wifi?.channel)}</dd>
                <dt>defaultGateway</dt>
                <dd className="mono">{orDash(s.defaultGateway)}</dd>
              </>
            )}
            <dt>Captured</dt>
            <dd>
              <Time value={s.capturedAt} />{' '}
              {mode === 'analyst' && <DataBadge provenance={provenance} />}
            </dd>
          </dl>
        )}
      </AsyncView>
    </Card>
  );
}

function InterfacesCard() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.listNetworkInterfaces());
  return (
    <Card title="Network interfaces">
      <AsyncView
        state={state}
        onRetry={reload}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="No network interfaces reported" />}
      >
        {(items) => (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Network interfaces</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">Addresses</th>
                  <th scope="col">Status</th>
                  {mode === 'analyst' && <th scope="col">ID · MAC · MTU</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      {i.name}{' '}
                      {i.isDefaultRoute && <StatusPill tone="info">Default route</StatusPill>}
                    </td>
                    <td>{INTERFACE_KIND_LABEL[i.kind]}</td>
                    <td className="mono">{i.ipv4Addresses.join(', ') || '—'}</td>
                    <td>
                      <StatusPill tone={i.isUp ? 'ok' : 'neutral'}>
                        {i.isUp ? 'Up' : 'Down'}
                      </StatusPill>
                    </td>
                    {mode === 'analyst' && (
                      <td className="mono">
                        {i.id} · {i.macAddress ?? 'no MAC'} · {i.mtu ?? 'no MTU'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AsyncView>
    </Card>
  );
}

function EventsCard() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.listEvents());
  return (
    <Card title="Recent events">
      <AsyncView
        state={state}
        onRetry={reload}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="No events recorded yet">
            Events appear here once MeshOps records them.
          </EmptyState>
        }
      >
        {(events) => (
          <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {events.slice(0, 5).map((e) => (
              <li key={e.id} className="row">
                <Time value={e.occurredAt} />
                <span className={mode === 'analyst' ? 'mono' : ''}>{e.eventType}</span>
                <StatusPill tone={e.acknowledged ? 'neutral' : 'info'}>
                  {e.acknowledged ? 'Acknowledged' : 'New'}
                </StatusPill>
              </li>
            ))}
          </ul>
        )}
      </AsyncView>
    </Card>
  );
}

export function Overview() {
  const { mode } = useUi();
  return (
    <>
      <PageHeader
        title={TITLE}
        description={
          mode === 'guided'
            ? 'A plain-language snapshot of this computer’s network connection. MeshOps only reads; it does not change anything.'
            : 'Host and network summary with the exact values the backend reports.'
        }
      />
      <div className="grid grid--2">
        <HostCard />
        <ConnectionCard />
        <InterfacesCard />
        <EventsCard />
      </div>
    </>
  );
}
