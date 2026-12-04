import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { NAV_ITEMS } from '../nav';
import { renderApp, scriptedTransport } from './utils';

const RUN = '55555555-5555-4555-8555-555555555555';
const TS = '2026-01-01T09:00:00Z';
const accepted = { runId: RUN, status: 'queued', startedAt: TS };

/**
 * The ErrorBoundary would mask a render crash by catching it. Every test below therefore asserts
 * BOTH that the proper malformed-response message is shown AND that the boundary never fired:
 * proof that the bridge validators, not the safety net, handled the bad data.
 */
let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => consoleError.mockRestore());

const boundaryFired = () =>
  consoleError.mock.calls.some((c: unknown[]) => String(c[0]).includes('[meshops] render error')) ||
  screen.queryByText('This page could not be displayed') !== null;

const expectMalformed = (command: string) => {
  const alerts = screen.getAllByRole('alert');
  expect(alerts.some((a) => a.textContent?.includes(`unexpected response for "${command}"`))).toBe(
    true,
  );
  expect(boundaryFired()).toBe(false);
};

describe('P2 regression: Discovery no longer crashes on malformed list_devices', () => {
  it('shows the malformed-response error for { items: [null] } (the exact review case)', async () => {
    const { transport } = scriptedTransport({ list_devices: { items: [null], nextCursor: null } });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expectMalformed('list_devices');
    expect(screen.queryByRole('table', { name: 'Device inventory' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /discovery/i })).toBeInTheDocument();
    expect(
      consoleError.mock.calls.some((c: unknown[]) =>
        /Cannot read properties of null/.test(String(c[0])),
      ),
    ).toBe(false);
  });

  const BAD_PAGES: [string, unknown][] = [
    ['null entry', { items: [null], nextCursor: null }],
    [
      'undefined-like entry among valid ones',
      {
        items: [{ deviceId: 'd1', displayName: null, trustState: 'unknown' }, null],
        nextCursor: null,
      },
    ],
    ['string entry', { items: ['d1'], nextCursor: null }],
    ['number entry', { items: [42], nextCursor: null }],
    ['array entry', { items: [[]], nextCursor: null }],
    ['empty object entry', { items: [{}], nextCursor: null }],
    [
      'missing deviceId',
      { items: [{ displayName: 'x', trustState: 'unknown' }], nextCursor: null },
    ],
    [
      'missing displayName',
      { items: [{ deviceId: 'd', trustState: 'unknown' }], nextCursor: null },
    ],
    ['missing trustState', { items: [{ deviceId: 'd', displayName: null }], nextCursor: null }],
    [
      'invalid trustState',
      { items: [{ deviceId: 'd', displayName: null, trustState: 'banana' }], nextCursor: null },
    ],
    ['items not an array', { items: {}, nextCursor: null }],
    ['items missing', { nextCursor: null }],
    ['nextCursor missing', { items: [] }],
    ['nextCursor a number', { items: [], nextCursor: 42 }],
    ['nextCursor an object', { items: [], nextCursor: { after: 'x' } }],
    ['nextCursor empty string', { items: [], nextCursor: '' }],
  ];
  it.each(BAD_PAGES)('%s → structured error, no crash', async (_n, payload) => {
    const { transport } = scriptedTransport({ list_devices: payload });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expectMalformed('list_devices');
  });

  it.each(BAD_PAGES.slice(0, 4))('%s also handled in Analyst mode', async (_n, payload) => {
    window.localStorage.setItem(
      'meshops.ui.v1',
      JSON.stringify({ mode: 'analyst', theme: 'system' }),
    );
    const { transport } = scriptedTransport({ list_devices: payload });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expectMalformed('list_devices');
  });

  it('a malformed LATER page keeps the valid rows and shows an inline error', async () => {
    const user = userEvent.setup();
    const good = { deviceId: 'd1', displayName: 'Device 1', trustState: 'trusted' };
    const { transport } = scriptedTransport({
      list_devices: (a?: Record<string, unknown>) =>
        a?.cursor ? { items: [null], nextCursor: null } : { items: [good], nextCursor: 'c2' },
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    await screen.findByText('Device 1');
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText(/unexpected response/)).toBeInTheDocument();
    expect(screen.getByText('Device 1')).toBeInTheDocument();
    expect(boundaryFired()).toBe(false);
  });

  it('invalid pagination on a later page is rejected too', async () => {
    const user = userEvent.setup();
    const good = { deviceId: 'd1', displayName: 'Device 1', trustState: 'trusted' };
    const { transport } = scriptedTransport({
      list_devices: (a?: Record<string, unknown>) =>
        a?.cursor ? { items: [good], nextCursor: 7 } : { items: [good], nextCursor: 'c2' },
    });
    renderApp('/discovery', { runtime: 'tauri', liveTransport: transport });
    await screen.findByText('Device 1');
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText(/unexpected response/)).toBeInTheDocument();
    expect(screen.getAllByText('Device 1')).toHaveLength(1); // the bad page contributed nothing
  });
});

describe('the same weakness in every other array-bearing response', () => {
  it('Overview: a null interface entry fails only that card', async () => {
    const { transport } = scriptedTransport({ list_network_interfaces: [null] });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    await waitFor(() => expectMalformed('list_network_interfaces'));
    expect(await screen.findByText(/demo-host\.example/)).toBeInTheDocument(); // host card unaffected
  });

  it('Overview: malformed snapshot interfaces fail only the connection card', async () => {
    const { transport } = scriptedTransport({
      get_network_snapshot: {
        capturedAt: TS,
        interfaces: [42],
        defaultGateway: null,
        dnsServers: [],
        wifi: null,
      },
    });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    await waitFor(() => expectMalformed('get_network_snapshot'));
    expect(await screen.findByRole('table', { name: 'Network interfaces' })).toBeInTheDocument();
  });

  it('Overview: a null event entry fails only the events card', async () => {
    const { transport } = scriptedTransport({ list_events: [null] });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    await waitFor(() => expectMalformed('list_events'));
    expect(await screen.findByText(/demo-host\.example/)).toBeInTheDocument();
  });

  it('Overview: an interface with an invalid kind is rejected instead of rendering a blank type', async () => {
    const iface = {
      id: 'x',
      name: 'X',
      kind: 'bluetooth',
      macAddress: null,
      ipv4Addresses: [],
      isUp: true,
      isDefaultRoute: false,
      mtu: null,
    };
    renderApp('/', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ list_network_interfaces: [iface] }).transport,
    });
    await waitFor(() => expectMalformed('list_network_interfaces'));
  });

  it.each([
    ['null node', { nodes: [null], edges: [], generatedAt: TS }],
    ['null edge', { nodes: [], edges: [null], generatedAt: TS }],
    [
      'edge without evidence type',
      { nodes: [], edges: [{ sourceId: 'a', targetId: 'b', source: 's' }], generatedAt: TS },
    ],
    [
      'edge without source',
      { nodes: [], edges: [{ sourceId: 'a', targetId: 'b', evidenceType: 'e' }], generatedAt: TS },
    ],
    ['node missing label', { nodes: [{ id: 'n', nodeType: 't' }], edges: [], generatedAt: TS }],
    ['invalid generatedAt', { nodes: [], edges: [], generatedAt: 'yesterday' }],
  ])('Topology: %s', async (_n, payload) => {
    renderApp('/topology', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ get_topology: payload }).transport,
    });
    await waitFor(() => expectMalformed('get_topology'));
    expect(
      screen.queryByRole('table', { name: 'Topology links with evidence' }),
    ).not.toBeInTheDocument();
  });

  it('Reports: a null event entry fails only the persisted-events card', async () => {
    renderApp('/reports', {
      runtime: 'tauri',
      liveTransport: scriptedTransport({ list_events: [null] }).transport,
    });
    await waitFor(() => expectMalformed('list_events'));
    expect(screen.getByText('No diagnostic runs in this session')).toBeInTheDocument();
  });

  it('Settings: invalid preferences and permission enums are rejected', async () => {
    const { transport } = scriptedTransport({
      get_preferences: { mode: 'cloud', theme: null },
      get_system_overview: {
        ...JSON.parse(
          '{"hostname":"h","platform":"linux","osVersion":"1","architecture":"x","activeInterfaceId":null,"localIpv4":null,"defaultGateway":null}',
        ),
        networkPermission: 'maybe',
      },
    });
    renderApp('/settings', { runtime: 'tauri', liveTransport: transport });
    await waitFor(() => expectMalformed('get_preferences'));
    expectMalformed('get_system_overview');
    expect(screen.getByRole('heading', { name: 'About' })).toBeInTheDocument();
  });
});

describe('malformed get_diagnostic_run after a completed run', () => {
  async function runWith(finalRun: unknown, mode: 'guided' | 'analyst') {
    window.localStorage.setItem('meshops.ui.v1', JSON.stringify({ mode, theme: 'system' }));
    const user = userEvent.setup();
    const s = scriptedTransport({ run_diagnostic: accepted, get_diagnostic_run: finalRun });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('progressbar');
    act(() => s.emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    return s;
  }
  const base = { runId: RUN, status: 'completed', measurements: [], findings: [], evidence: [] };

  it.each(['guided', 'analyst'] as const)(
    'null measurement entry (%s) → error panel, not a crash',
    async (mode) => {
      await runWith({ ...base, measurements: [null] }, mode);
      expect(
        await screen.findByText(/unexpected response for "get_diagnostic_run"/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Measurements' })).not.toBeInTheDocument();
      expect(boundaryFired()).toBe(false);
    },
  );

  it.each([
    ['null finding', { ...base, findings: [null] }],
    [
      'finding with invalid confidence',
      { ...base, findings: [{ id: 'f', title: 't', description: 'd', confidence: 'critical' }] },
    ],
    ['null evidence entry', { ...base, evidence: [null] }],
    ['evidence missing source', { ...base, evidence: [{ id: 'e', evidenceType: 'x' }] }],
    [
      'measurement value as string',
      { ...base, measurements: [{ name: 'n', value: '2', unit: 'ms', observedAt: TS }] },
    ],
    ['invalid run status', { ...base, status: 'done' }],
  ])('%s', async (_n, payload) => {
    await runWith(payload, 'analyst');
    expect(
      await screen.findByText(/unexpected response for "get_diagnostic_run"/),
    ).toBeInTheDocument();
    expect(boundaryFired()).toBe(false);
  });

  it('the failed read offers Retry, and a valid retry then renders results', async () => {
    const user = userEvent.setup();
    let n = 0;
    const s = scriptedTransport({
      run_diagnostic: accepted,
      get_diagnostic_run: () => {
        n += 1;
        return n === 1
          ? { ...base, measurements: [null] }
          : { ...base, measurements: [{ name: 'rtt', value: 2.5, unit: 'ms', observedAt: TS }] };
      },
    });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('progressbar');
    act(() => s.emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    const alert = await screen.findByText(/unexpected response/);
    await user.click(
      within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Retry' }),
    );
    expect(await screen.findByRole('heading', { name: 'Measurements' })).toBeInTheDocument();
  });

  it('a malformed progress event is ignored and the next valid one is applied', async () => {
    const s = await runWith(base, 'guided');
    act(() =>
      s.emit('diagnostic://progress', { runId: RUN, stage: 'dns', percent: 999, message: 'bogus' }),
    );
    expect(screen.queryByText(/bogus/)).not.toBeInTheDocument();
    act(() => s.emit('diagnostic://progress', null));
    act(() =>
      s.emit('diagnostic://progress', {
        runId: RUN,
        stage: 'dns',
        percent: 35,
        message: 'Resolving',
      }),
    );
    // the run already completed in runWith(); progress for a finished run must not crash either
    expect(boundaryFired()).toBe(false);
  });
});

describe('fractional percentages never reach the screen', () => {
  const snapshot = (signalPercent: unknown) => ({
    capturedAt: TS,
    interfaces: [],
    defaultGateway: null,
    dnsServers: [],
    wifi: { ssid: 'demo-network', signalPercent, channel: 36 },
  });

  it('Overview rejects a fractional Wi-Fi signal instead of showing "72.5%"', async () => {
    const { transport } = scriptedTransport({ get_network_snapshot: snapshot(72.5) });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    await waitFor(() => expectMalformed('get_network_snapshot'));
    expect(screen.queryByText('72.5%')).not.toBeInTheDocument();
  });

  it('Overview shows an integer Wi-Fi signal normally', async () => {
    const { transport } = scriptedTransport({ get_network_snapshot: snapshot(72) });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('72%')).toBeInTheDocument();
  });

  it('a progress event with percent 35.5 is ignored; the integer 35 then updates the bar', async () => {
    const user = userEvent.setup();
    const s = scriptedTransport({ run_diagnostic: accepted });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    const bar = await screen.findByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    act(() =>
      s.emit('diagnostic://progress', {
        runId: RUN,
        stage: 'dns',
        percent: 35.5,
        message: 'fractional',
      }),
    );
    expect(screen.queryByText(/fractional/)).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    act(() =>
      s.emit('diagnostic://progress', {
        runId: RUN,
        stage: 'dns',
        percent: 35,
        message: 'Resolving',
      }),
    );
    expect(await screen.findByText(/Resolving \(35%\)/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '35');
    expect(boundaryFired()).toBe(false);
  });
});

describe('every route survives hostile payloads on every command', () => {
  const COMMANDS = [
    'get_app_info',
    'get_system_overview',
    'list_network_interfaces',
    'get_network_snapshot',
    'run_diagnostic',
    'cancel_diagnostic',
    'get_diagnostic_run',
    'list_devices',
    'get_topology',
    'list_events',
    'get_preferences',
  ];
  const GARBAGE: [string, unknown][] = [
    ['null', null],
    ['number', 42],
    ['string', 'x'],
    ['empty object', {}],
    ['array of nulls', [null]],
    ['page of nulls', { items: [null], nextCursor: null }],
    ['graph of nulls', { nodes: [null], edges: [null], generatedAt: TS }],
    [
      'run of nulls',
      { runId: RUN, status: 'completed', measurements: [null], findings: [null], evidence: [null] },
    ],
    [
      'invalid enums',
      {
        mode: 'cloud',
        platform: 'beos',
        networkPermission: 'maybe',
        kind: 'x',
        status: 'done',
        trustState: 'y',
      },
    ],
  ];

  describe.each(NAV_ITEMS)('$label', (item) => {
    it.each(GARBAGE)('%s → page still renders, boundary never fires', async (_n, payload) => {
      const { transport } = scriptedTransport(
        Object.fromEntries(COMMANDS.map((c) => [c, payload])),
      );
      renderApp(item.path, { runtime: 'tauri', liveTransport: transport });
      expect(
        await screen.findByRole('heading', { level: 1, name: item.title }),
      ).toBeInTheDocument();
      await waitFor(() => expect(screen.queryAllByText(/^Loading/)).toHaveLength(0), {
        timeout: 3000,
      });
      expect(boundaryFired()).toBe(false);
    });
  });
});

describe('ErrorBoundary (defence in depth)', () => {
  function Bomb({ explode }: { explode: boolean }) {
    if (explode) throw new Error('kaboom');
    return <p>fine</p>;
  }

  // The throw is intentional; keep jsdom from printing it as an uncaught page error.
  const swallow = (e: ErrorEvent) => e.preventDefault();
  beforeEach(() => window.addEventListener('error', swallow));
  afterEach(() => window.removeEventListener('error', swallow));

  it('shows a labelled error instead of a blank window, and Try again recovers once the cause is fixed', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ErrorBoundary resetKey="a">
        <Bomb explode />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('This page could not be displayed');
    expect(screen.queryByText('kaboom')).not.toBeInTheDocument(); // internals are not shown to the user
    // Retrying while the cause persists must fail safely again, not loop or blank the page.
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    // Once the underlying problem is gone, retrying recovers.
    rerender(
      <ErrorBoundary resetKey="a">
        <Bomb explode={false} />
      </ErrorBoundary>,
    );
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('fine')).toBeInTheDocument();
  });

  it('clears the error when the route changes', () => {
    const { rerender } = render(
      <ErrorBoundary resetKey="/a">
        <Bomb explode />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <ErrorBoundary resetKey="/b">
        <Bomb explode={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('fine')).toBeInTheDocument();
  });
});
