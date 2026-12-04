import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoTransport } from '../bridge';
import { fail, renderApp, scriptedTransport } from './utils';

const dev = (n: number, trust = 'unknown', name: string | null = `Device ${n}`) => ({
  deviceId: `d-${n}`,
  displayName: name,
  trustState: trust,
});

describe('Discovery', () => {
  it('lists devices with trust labels and a clear unnamed-device label', async () => {
    const { transport } = scriptedTransport({
      list_devices: {
        items: [dev(1, 'trusted'), dev(2, 'untrusted'), dev(3, 'unknown', null)],
        nextCursor: null,
      },
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    const table = await screen.findByRole('table', { name: 'Device inventory' });
    expect(within(table).getByText('Device 1')).toBeInTheDocument();
    expect(within(table).getByText('Trusted')).toBeInTheDocument();
    expect(within(table).getByText('Marked untrusted')).toBeInTheDocument();
    expect(within(table).getByText('Unnamed device')).toBeInTheDocument();
    expect(screen.getByText(/Showing 3 devices/)).toBeInTheDocument();
  });

  it('never offers a scan button: contract v1 has no discovery command', async () => {
    renderApp('/discovery', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    await screen.findByRole('table', { name: 'Device inventory' });
    expect(screen.queryByRole('button', { name: /scan|discover/i })).not.toBeInTheDocument();
    expect(screen.getByText(/no discovery command yet/i)).toBeInTheDocument();
  });

  it('passes the trust filter to the backend and resets the list', async () => {
    const user = userEvent.setup();
    const { transport, calls } = scriptedTransport({
      list_devices: (a?: Record<string, unknown>) => ({
        items: a?.trustState === 'trusted' ? [dev(9, 'trusted', 'Only trusted')] : [dev(1), dev(2)],
        nextCursor: null,
      }),
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    await screen.findByText('Device 1');
    await user.selectOptions(screen.getByLabelText('Trust'), 'trusted');
    expect(await screen.findByText('Only trusted')).toBeInTheDocument();
    expect(screen.queryByText('Device 1')).not.toBeInTheDocument();
    expect(calls.filter((c) => c.command === 'list_devices').slice(-1)[0]?.args).toMatchObject({
      trustState: 'trusted',
      limit: 50,
      cursor: null,
    });
  });

  it('loads further pages with the backend cursor and appends them', async () => {
    const user = userEvent.setup();
    const { transport, calls } = scriptedTransport({
      list_devices: (a?: Record<string, unknown>) =>
        a?.cursor === 'c2'
          ? { items: [dev(3)], nextCursor: null }
          : { items: [dev(1), dev(2)], nextCursor: 'c2' },
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    await screen.findByText('Device 2');
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Device 3')).toBeInTheDocument();
    expect(screen.getByText('Device 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.command === 'list_devices').slice(-1)[0]?.args?.cursor).toBe('c2');
  });

  it('shows an inline error when a later page fails, keeping what is already shown', async () => {
    const user = userEvent.setup();
    const { transport } = scriptedTransport({
      list_devices: (a?: Record<string, unknown>) =>
        a?.cursor
          ? fail('timeout', 'Page timed out.', true)
          : { items: [dev(1)], nextCursor: 'c2' },
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    await screen.findByText('Device 1');
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText(/Page timed out\./)).toBeInTheDocument();
    expect(screen.getByText('Device 1')).toBeInTheDocument();
  });

  it('prompts to refresh after a device://observed event instead of silently changing the list', async () => {
    const user = userEvent.setup();
    const { transport, emit, calls } = scriptedTransport({
      list_devices: { items: [dev(1)], nextCursor: null },
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    await screen.findByText('Device 1');
    act(() => emit('device://observed', { deviceId: 'd-9', observedAt: '2026-01-01T00:00:00Z' }));
    const before = calls.filter((c) => c.command === 'list_devices').length;
    await user.click(await screen.findByRole('button', { name: /refresh list/i }));
    await waitFor(() =>
      expect(calls.filter((c) => c.command === 'list_devices').length).toBe(before + 1),
    );
    expect(screen.queryByRole('button', { name: /refresh list/i })).not.toBeInTheDocument();
  });

  it('empty, not_available and permission_denied states', async () => {
    const empty = scriptedTransport({ list_devices: { items: [], nextCursor: null } });
    const r1 = renderApp('/discovery', { runtime: 'tauri', liveTransport: empty.transport });
    expect(await screen.findByText('No devices recorded yet')).toBeInTheDocument();
    r1.unmount();
    const na = scriptedTransport({
      list_devices: fail('not_available', 'Device inventory is not available yet.'),
    });
    const r2 = renderApp('/discovery', { runtime: 'tauri', liveTransport: na.transport });
    expect(await screen.findByText('Not available yet')).toBeInTheDocument();
    r2.unmount();
    const pd = scriptedTransport({
      list_devices: fail('permission_denied', 'No local network access.'),
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: pd.transport });
    expect(await screen.findByText('Permission needed')).toBeInTheDocument();
  });

  it('Analyst mode adds device IDs and states which fields are not provided', async () => {
    const user = userEvent.setup();
    renderApp('/discovery', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    await screen.findByRole('table', { name: 'Device inventory' });
    await user.click(screen.getByRole('button', { name: 'Analyst' }));
    expect(screen.getByRole('columnheader', { name: 'deviceId' })).toBeInTheDocument();
    expect(
      screen.getByText(/IP and MAC addresses, manufacturer hint, last-seen time/),
    ).toBeInTheDocument();
  });

  it('demo devices are framed and labelled', async () => {
    renderApp('/discovery', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 0 }),
    });
    expect(await screen.findByText('Demo gateway')).toBeInTheDocument();
    expect(screen.getAllByTestId('badge-demo').length).toBeGreaterThan(0);
  });
});

describe('Topology', () => {
  const topo = {
    generatedAt: '2026-01-01T00:00:00Z',
    nodes: [
      { id: 'n1', label: 'Gateway', nodeType: 'gateway' },
      { id: 'n2', label: 'Laptop', nodeType: 'client' },
    ],
    edges: [
      { sourceId: 'n2', targetId: 'n1', evidenceType: 'arp_observation', source: 'local_scan' },
    ],
  };

  it('shows every link with its evidence type and source', async () => {
    renderApp('/topology', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ get_topology: topo }).transport,
    });
    const table = await screen.findByRole('table', { name: 'Topology links with evidence' });
    expect(within(table).getByText('arp_observation')).toBeInTheDocument();
    expect(within(table).getByText('local_scan')).toBeInTheDocument();
    expect(screen.getByText(/No guessed connections/)).toBeInTheDocument();
  });

  it('selecting a node reveals its recorded links; selecting again clears it', async () => {
    const user = userEvent.setup();
    renderApp('/topology', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ get_topology: topo }).transport,
    });
    const btn = await screen.findByRole('button', { name: 'Gateway' });
    await user.click(btn);
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText(/Laptop → Gateway · evidence: arp_observation \(local_scan\)/),
    ).toBeInTheDocument();
    await user.click(btn);
    expect(screen.queryByText(/evidence: arp_observation/)).not.toBeInTheDocument();
  });

  it('does not crash or invent nodes when an edge references an unknown node', async () => {
    const odd = {
      ...topo,
      edges: [{ sourceId: 'n1', targetId: 'ghost', evidenceType: 'x', source: 'y' }],
    };
    renderApp('/topology', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ get_topology: odd }).transport,
    });
    expect(await screen.findByText('(not in node list)')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Gateway|Laptop/ })).toHaveLength(2);
  });

  it('says so when nodes exist but no links are recorded', async () => {
    renderApp('/topology', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ get_topology: { ...topo, edges: [] } }).transport,
    });
    expect(await screen.findByText('No links recorded')).toBeInTheDocument();
  });

  it('empty and not_available states', async () => {
    const e = scriptedTransport({
      get_topology: { generatedAt: topo.generatedAt, nodes: [], edges: [] },
    });
    const r = renderApp('/topology', { runtime: 'tauri', liveTransport: e.transport });
    expect(await screen.findByText('No topology observations yet')).toBeInTheDocument();
    r.unmount();
    const n = scriptedTransport({
      get_topology: fail('not_available', 'Topology observations is not available yet.'),
    });
    renderApp('/topology', { runtime: 'tauri', liveTransport: n.transport });
    expect(await screen.findByText('Not available yet')).toBeInTheDocument();
  });

  it('Analyst mode shows node types, generatedAt as received, and the raw response', async () => {
    const user = userEvent.setup();
    renderApp('/topology', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ get_topology: topo }).transport,
    });
    await screen.findByRole('table', { name: 'Topology links with evidence' });
    await user.click(screen.getByRole('button', { name: 'Analyst' }));
    expect(screen.getByText('2026-01-01T00:00:00Z')).toBeInTheDocument();
    expect(screen.getByText(/Raw response \(get_topology\)/)).toBeInTheDocument();
  });

  it('demo topology is labelled', async () => {
    renderApp('/topology', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 0 }),
    });
    await screen.findByRole('table', { name: 'Topology links with evidence' });
    expect(screen.getAllByTestId('badge-demo').length).toBeGreaterThan(0);
  });
});
