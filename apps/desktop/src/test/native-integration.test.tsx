import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, AppProviders } from '../App';
import {
  createBridge,
  createTauriTransport,
  makeError,
  normaliseError,
  ERROR_CODES,
} from '../bridge';
import { NAV_ITEMS } from '../nav';
import {
  installFakeTauri,
  NATIVE_1B8DAEA_STUBS,
  SAMPLE_CAPTURED_AT,
  SAMPLE_DNS,
  SAMPLE_INTERFACES,
  type FakeTauri,
} from './fakeTauri';

/**
 * Integration with the native command layer (codex/native-shell @ d6b6942), emulated at the Tauri
 * runtime boundary. NO test seams are used here: `detectRuntime()`, the real
 * `createTauriTransport()` and the real `@tauri-apps/api` invoke/listen code all run.
 * See fakeTauri.ts for exactly what is, and is not, being emulated.
 */
const RUN = '66666666-6666-4666-8666-666666666666';
const TS = '2026-01-01T09:00:00Z';
/** The one Node facility used by a test; avoids pulling @types/node into a browser project. */
interface NodeProcessEvents {
  on(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
  off(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
}
let native: FakeTauri;
beforeEach(() => {
  native = installFakeTauri();
});
afterEach(() => {
  cleanup(); // unmount first so unlisten still has a runtime to talk to
  native.uninstall();
});

function renderNative(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppProviders>
        <App />
      </AppProviders>
    </MemoryRouter>,
  );
}
const settled = () =>
  waitFor(() => expect(screen.queryAllByText(/^Loading/)).toHaveLength(0), { timeout: 3000 });
const check = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('checkbox', { name: /i own this network/i }));

describe('get_app_info handshake', () => {
  it('detects the Tauri runtime and shows the real native app info as Live', async () => {
    renderNative('/settings');
    expect(await screen.findByText('0.1.0-dev')).toBeInTheDocument();
    const about = screen.getByRole('heading', { name: 'About' }).closest('section') as HTMLElement;
    expect(within(about).getByText('MeshOps')).toBeInTheDocument();
    expect(within(about).getByText('linux')).toBeInTheDocument();
    expect(within(about).getByText('local')).toBeInTheDocument();
    expect(within(about).getByTestId('badge-live')).toBeInTheDocument();
    expect(screen.getByText('Live desktop backend')).toBeInTheDocument();
    expect(screen.getByText('MeshOps desktop app')).toBeInTheDocument();
    expect(native.appCalls().find((c) => c.cmd === 'get_app_info')?.args).toEqual({});
  });

  it.each(['macos', 'windows', 'linux', 'other'] as const)(
    'accepts platform %s from the native side',
    async (platform) => {
      native.uninstall();
      native = installFakeTauri({ platform });
      renderNative('/settings');
      const about = (await screen.findByRole('heading', { name: 'About' })).closest(
        'section',
      ) as HTMLElement;
      expect(await within(about).findByText(platform)).toBeInTheDocument();
    },
  );

  it('turns a malformed native get_app_info into a structured error, not a crash', async () => {
    native.uninstall();
    native = installFakeTauri({
      overrides: { get_app_info: () => ({ name: 'MeshOps', platform: 'solaris' }) },
    });
    renderNative('/settings');
    const about = (await screen.findByRole('heading', { name: 'About' })).closest(
      'section',
    ) as HTMLElement;
    expect(
      await within(about).findByText(/unexpected response for "get_app_info"/),
    ).toBeInTheDocument();
    expect(screen.queryByText('This page could not be displayed')).not.toBeInTheDocument();
  });
});

describe('native data is shown as live, and nothing unimplemented is presented as real', () => {
  it('Overview (Guided) shows the live host adapter data, and only the still-missing event history is unavailable', async () => {
    renderNative('/');
    expect(
      await screen.findByText(
        /synthetic-host is connected through en0 with the address 192\.0\.2\.10\./,
      ),
    ).toBeInTheDocument();
    await settled();
    expect(
      screen.getByText(/Its gateway, usually your router, is 192\.0\.2\.1\./),
    ).toBeInTheDocument();
    expect(screen.getByText(SAMPLE_DNS.join(', '))).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Network interfaces' });
    // (a name can legitimately also appear as the type, e.g. "Wi-Fi", so match any occurrence)
    for (const i of SAMPLE_INTERFACES)
      expect(within(table).getAllByText(i.name).length).toBeGreaterThan(0);
    expect(within(table).getByText('Default route')).toBeInTheDocument();
    expect(within(table).getByText('Down')).toBeInTheDocument(); // bridge0
    // only the genuinely unimplemented command is reported as unavailable
    expect(screen.getAllByText('Not available yet')).toHaveLength(1);
    expect(screen.getByText(/Event history is not available yet\./)).toBeInTheDocument();
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
  });

  it('Overview (Analyst) labels the live data as Live and shows exact values, including nanosecond timestamps', async () => {
    window.localStorage.setItem(
      'meshops.ui.v1',
      JSON.stringify({ mode: 'analyst', theme: 'system' }),
    );
    renderNative('/');
    expect(await screen.findByText('synthetic-host')).toBeInTheDocument();
    await settled();
    expect(screen.getAllByTestId('badge-live').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(SAMPLE_CAPTURED_AT)).toBeInTheDocument(); // exactly as received
    expect(screen.getByText('(unsupported)')).toBeInTheDocument(); // raw networkPermission
    expect(screen.getByText('wifi.ssid')).toBeInTheDocument();
    expect(screen.getAllByText('Not reported').length).toBeGreaterThan(0); // wifi is null, never invented
    expect(screen.getByText(/bridge0 · 00:00:5e:00:53:02 · no MTU/)).toBeInTheDocument(); // mtu null
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
  });

  it('shows an IPv6-only interface without inventing an IPv4 address', async () => {
    renderNative('/');
    const table = await screen.findByRole('table', { name: 'Network interfaces' });
    const row = within(table).getByText('utun3').closest('tr') as HTMLElement;
    expect(within(row).getByText('—')).toBeInTheDocument();
  });

  it('an `unsupported` permission is described as "not reported", never as irrelevant or granted', async () => {
    renderNative('/');
    await screen.findByText(/synthetic-host is connected/);
    expect(screen.getByText('Status unavailable')).toBeInTheDocument();
    expect(screen.getByText(/makes no claim about whether access is allowed/)).toBeInTheDocument();
    expect(screen.queryByText(/does not apply/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/not applicable/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Granted')).not.toBeInTheDocument();
  });

  it('Settings shows the same neutral wording in the permissions table', async () => {
    renderNative('/settings');
    const table = await screen.findByRole('table', { name: 'Permission status' });
    expect(within(table).getByText('Status unavailable')).toBeInTheDocument();
    expect(
      within(table).getByText(/makes no claim about whether access is allowed/),
    ).toBeInTheDocument();
    expect(within(table).queryByText(/does not apply/i)).not.toBeInTheDocument();
  });

  it('the permission pill follows network://permission-changed through the real event plugin', async () => {
    renderNative('/settings');
    const table = await screen.findByRole('table', { name: 'Permission status' });
    await waitFor(() =>
      expect(native.listenerCount('network://permission-changed')).toBeGreaterThan(0),
    );
    act(() =>
      native.emit('network://permission-changed', {
        permission: 'local_network',
        state: 'granted',
      }),
    );
    expect(await within(table).findByText('Granted')).toBeInTheDocument();
  });

  it('an empty host name does not leave a dangling sentence', async () => {
    native.uninstall();
    native = installFakeTauri({
      overrides: {
        get_system_overview: () => ({
          hostname: '  ',
          platform: 'linux',
          osVersion: '1',
          architecture: 'x86_64',
          activeInterfaceId: 'en0',
          localIpv4: '192.0.2.10',
          defaultGateway: null,
          networkPermission: 'unsupported',
        }),
      },
    });
    renderNative('/');
    expect(await screen.findByText(/^This computer is connected through en0/)).toBeInTheDocument();
  });

  it('still behaves correctly against the earlier native layer where the host adapters were stubs (1b8daea)', async () => {
    native.uninstall();
    native = installFakeTauri({ overrides: NATIVE_1B8DAEA_STUBS });
    renderNative('/');
    await settled();
    expect(screen.getAllByText('Not available yet')).toHaveLength(4);
    for (const msg of [
      /System overview adapter is not available yet\./,
      /Network snapshot adapter is not available yet\./,
      /Network interface enumeration is not available yet\./,
      /Event history is not available yet\./,
    ]) {
      expect(screen.getByText(msg)).toBeInTheDocument();
    }
    expect(screen.queryAllByRole('table')).toHaveLength(0);
    expect(screen.queryByTestId('badge-live')).not.toBeInTheDocument(); // no live data was returned
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
  });

  // How many "Not available yet" notices each page must show against the current native layer.
  const EXPECTED: Record<string, number> = {
    '/': 1, // events only: the host adapters now return live data
    '/discovery': 1,
    '/speed-lab': 0, // action page: nothing is fetched
    '/diagnostics': 0, // action page: nothing is fetched
    '/security': 0, // no backend command exists
    '/topology': 1,
    '/reports': 1, // events (session runs are local)
    '/settings': 1, // backend preferences only: permissions come from the live overview
  };
  it.each(NAV_ITEMS)(
    '$label renders meaningfully with no demo markers and no fabricated data',
    async (item) => {
      renderNative(item.path);
      expect(
        await screen.findByRole('heading', { level: 1, name: item.title }),
      ).toBeInTheDocument();
      await settled();
      expect(screen.queryAllByText('Not available yet')).toHaveLength(EXPECTED[item.path] ?? -1);
      expect(screen.queryByText('This page could not be displayed')).not.toBeInTheDocument();
      expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
      expect(screen.queryByText(/Synthetic values for interface preview/)).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Measurements' })).not.toBeInTheDocument();
    },
  );

  it('demo data is off by default inside Tauri and can be toggled without disturbing live data', async () => {
    const user = userEvent.setup();
    renderNative('/settings');
    const box = await screen.findByRole('checkbox', { name: /use demo data/i });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(screen.getByRole('region', { name: 'Demo data notice' })).toBeInTheDocument();
    expect(screen.getByText(/Live results are hidden while demo data is on/)).toBeInTheDocument();
    await user.click(box);
    expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
    expect(await screen.findByText('0.1.0-dev')).toBeInTheDocument();
  });
});

describe('Diagnostics against the native command layer', () => {
  it('sends exactly the contract arguments and shows the native refusal inline, creating no run', async () => {
    const user = userEvent.setup();
    renderNative('/diagnostics');
    await check(user);
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    expect(await screen.findByText(/Diagnostic probes is not available yet\./)).toBeInTheDocument();
    expect(screen.getByText('No runs yet')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    const calls = native.appCalls().filter((c) => c.cmd === 'run_diagnostic');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual({ profile: 'quick', target: null, authorised: true });
  });

  it('shows the native invalid_scope refusal for a (client-valid) private target', async () => {
    const user = userEvent.setup();
    renderNative('/diagnostics');
    await user.click(screen.getByRole('radio', { name: /local network/i }));
    await user.type(screen.getByLabelText(/target/i), '192.168.1.0/24');
    await check(user);
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    const alert = await screen.findByText('That target was rejected');
    expect(alert.closest('[role="alert"]')).toHaveTextContent(
      /cannot be verified against a selected local interface/,
    );
    expect(native.appCalls().find((c) => c.cmd === 'run_diagnostic')?.args).toEqual({
      profile: 'lan',
      target: '192.168.1.0/24',
      authorised: true,
    });
    expect(screen.getByText('No runs yet')).toBeInTheDocument();
  });

  it('never contacts the backend without explicit authorisation', async () => {
    const user = userEvent.setup();
    renderNative('/diagnostics');
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    expect(native.appCalls().filter((c) => c.cmd === 'run_diagnostic')).toHaveLength(0);
  });

  it('Speed Lab sends the lan and internet profiles to the native layer', async () => {
    const user = userEvent.setup();
    renderNative('/speed-lab');
    await check(user);
    await user.click(screen.getByRole('button', { name: /start test/i }));
    await screen.findByText(/Diagnostic probes is not available yet\./);
    await user.click(screen.getByRole('button', { name: 'Internet' }));
    await check(user);
    await user.click(screen.getByRole('button', { name: /start test/i }));
    await waitFor(() =>
      expect(native.appCalls().filter((c) => c.cmd === 'run_diagnostic')).toHaveLength(2),
    );
    expect(
      native
        .appCalls()
        .filter((c) => c.cmd === 'run_diagnostic')
        .map((c) => c.args.profile),
    ).toEqual(['lan', 'internet']);
  });
});

describe('Discovery against the native command layer', () => {
  it('sends in-contract list_devices arguments for every filter and never trips the native limit check', async () => {
    const user = userEvent.setup();
    renderNative('/discovery');
    expect(await screen.findByText(/Device inventory is not available yet\./)).toBeInTheDocument();
    for (const trust of ['trusted', 'untrusted', 'unknown']) {
      await user.selectOptions(screen.getByLabelText('Trust'), trust);
      await waitFor(() =>
        expect(
          native
            .appCalls()
            .filter((c) => c.cmd === 'list_devices')
            .slice(-1)[0]?.args,
        ).toEqual({
          networkId: null,
          trustState: trust,
          limit: 50,
          cursor: null,
        }),
      );
    }
    expect(screen.queryByText(/must be between 1 and 200/)).not.toBeInTheDocument();
  });
});

describe('argument shapes and error shapes through the real @tauri-apps/api', () => {
  const bridge = () => createBridge(createTauriTransport());

  it('sends camelCase keys the native signature expects (runId, not run_id)', async () => {
    const b = bridge();
    const cancel = await b.cancelDiagnostic(RUN);
    const get = await b.getDiagnosticRun(RUN);
    expect(cancel).toMatchObject({
      ok: false,
      error: { code: 'not_available', message: 'Diagnostic cancellation is not available yet.' },
    });
    expect(get).toMatchObject({
      ok: false,
      error: { code: 'not_available', message: 'Diagnostic run history is not available yet.' },
    });
    expect(native.appCalls().map((c) => [c.cmd, c.args])).toEqual([
      ['cancel_diagnostic', { runId: RUN }],
      ['get_diagnostic_run', { runId: RUN }],
    ]);
  });

  it('a Tauri argument-deserialisation failure arrives as a string and becomes a structured error', async () => {
    const result = await bridge().cancelDiagnostic('not-a-uuid');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('internal_error');
    expect(result.error.message).toMatch(/invalid args `runId` for command `cancel_diagnostic`/);
  });

  it('an unknown command rejects with a string that is mapped to not_available', async () => {
    let rejection: unknown;
    await createTauriTransport()
      .invoke('does_not_exist')
      .catch((e: unknown) => (rejection = e));
    expect(typeof rejection).toBe('string');
    expect(normaliseError(rejection)).toMatchObject({ code: 'not_available' });
  });

  it('list_devices: the native out-of-range limit error is surfaced as a structured error', async () => {
    const b = bridge();
    for (const limit of [0, 201]) {
      const r = await b.listDevices({ limit });
      expect(r).toMatchObject({
        ok: false,
        error: { code: 'internal_error', message: 'Device page limit must be between 1 and 200.' },
      });
    }
    expect(await b.listDevices({ limit: 200 })).toMatchObject({
      ok: false,
      error: { code: 'not_available' },
    });
  });

  it.each(ERROR_CODES)(
    'passes the %s IpcError envelope through the real invoke path unchanged',
    async (code) => {
      native.uninstall();
      const envelope = makeError(code, `msg-${code}`, code === 'timeout');
      native = installFakeTauri({
        overrides: {
          get_topology: () => {
            throw envelope;
          },
        },
      });
      expect(await bridge().getTopology()).toEqual({
        ok: false,
        error: envelope,
        provenance: 'live',
      });
    },
  );

  it('tags successful native results as live', async () => {
    expect(await bridge().getAppInfo()).toMatchObject({
      ok: true,
      provenance: 'live',
      data: { version: '0.1.0-dev' },
    });
  });
});

describe('events through the real event plugin path', () => {
  it('registers, delivers valid payloads, drops malformed ones and unregisters', async () => {
    const b = createBridge(createTauriTransport());
    const handler = vi.fn();
    const off = await b.onDiagnosticProgress(handler);
    expect(native.listenerCount('diagnostic://progress')).toBe(1);

    const good = { runId: RUN, stage: 'dns', percent: 35, message: 'Resolving' };
    native.emit('diagnostic://progress', good);
    native.emit('diagnostic://progress', { ...good, percent: 35.5 });
    native.emit('diagnostic://progress', null);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(good);

    off();
    await waitFor(() => expect(native.listenerCount('diagnostic://progress')).toBe(0));
    expect(native.calls.some((c) => c.cmd === 'plugin:event|unlisten')).toBe(true);
    native.emit('diagnostic://progress', good);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('subscribes to all four contract channels', async () => {
    const b = createBridge(createTauriTransport());
    await Promise.all([
      b.onDiagnosticProgress(() => undefined),
      b.onDiagnosticCompleted(() => undefined),
      b.onDeviceObserved(() => undefined),
      b.onPermissionChanged(() => undefined),
    ]);
    for (const ch of [
      'diagnostic://progress',
      'diagnostic://completed',
      'device://observed',
      'network://permission-changed',
    ]) {
      expect(native.listenerCount(ch), ch).toBe(1);
    }
  });
});

describe('teardown robustness', () => {
  it('unsubscribing after the Tauri runtime has gone does not raise an unhandled rejection', async () => {
    const unhandled = vi.fn();
    const nodeProcess = (globalThis as unknown as { process: NodeProcessEvents }).process;
    nodeProcess.on('unhandledRejection', unhandled);
    try {
      const off = await createBridge(createTauriTransport()).onDiagnosticProgress(() => undefined);
      native.uninstall(); // the runtime disappears, as it can while a window closes
      expect(() => off()).not.toThrow();
      await new Promise((r) => setTimeout(r, 30));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      nodeProcess.off('unhandledRejection', unhandled);
    }
  });
});

describe('when the native side gains a real diagnostics adapter (event wiring end to end)', () => {
  it('runs a diagnostic: progress and completion events reach the UI and results are labelled Live', async () => {
    native.uninstall();
    native = installFakeTauri({
      overrides: {
        run_diagnostic: () => ({ runId: RUN, status: 'queued', startedAt: TS }),
        get_diagnostic_run: () => ({
          runId: RUN,
          status: 'completed',
          measurements: [{ name: 'gateway_rtt_median', value: 2.5, unit: 'ms', observedAt: TS }],
          findings: [],
          evidence: [],
        }),
      },
    });
    const user = userEvent.setup();
    renderNative('/diagnostics');
    await check(user);
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    await waitFor(() => expect(native.listenerCount('diagnostic://progress')).toBeGreaterThan(0));

    act(() =>
      native.emit('diagnostic://progress', {
        runId: RUN,
        stage: 'dns',
        percent: 35,
        message: 'Resolving',
      }),
    );
    expect(await screen.findByText(/Resolving \(35%\)/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Measurements' })).not.toBeInTheDocument(); // not done until the backend says so

    act(() => native.emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    expect(await screen.findByRole('heading', { name: 'Measurements' })).toBeInTheDocument();
    expect(screen.getByTestId('badge-live')).toBeInTheDocument();
    expect(native.appCalls().find((c) => c.cmd === 'get_diagnostic_run')?.args).toEqual({
      runId: RUN,
    });
  });
});
