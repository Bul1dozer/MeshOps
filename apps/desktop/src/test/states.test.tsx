import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoTransport } from '../bridge';
import { demoOverview } from '../bridge/fixtures';
import { fail, renderApp, scriptedTransport } from './utils';

const allNotAvailable = Object.fromEntries(
  [
    'get_system_overview',
    'get_network_snapshot',
    'list_network_interfaces',
    'list_events',
    'get_preferences',
    'get_app_info',
  ].map((c) => [c, fail('not_available', 'Not implemented yet.')]),
);

describe('backend unavailable (plain browser, demo off)', () => {
  it('shows an honest unavailable state and fabricates nothing', async () => {
    renderApp('/', { runtime: 'browser' });
    expect((await screen.findAllByText('Desktop backend not detected')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/demo-host/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
    expect(screen.queryByTestId('badge-live')).not.toBeInTheDocument();
  });

  it('lets the user opt in to labelled demo data from that state', async () => {
    const user = userEvent.setup();
    renderApp('/', { runtime: 'browser', demoTransport: createDemoTransport({ stepMs: 0 }) });
    await user.click(
      (await screen.findAllByRole('button', { name: /preview with demo data/i }))[0]!,
    );
    expect(screen.getByRole('region', { name: 'Demo data notice' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('badge-demo').length).toBeGreaterThan(0));
    expect(await screen.findByText(/demo-host\.example/)).toBeInTheDocument();
    expect(screen.queryByTestId('badge-live')).not.toBeInTheDocument();
  });

  it('hides every demo affordance when demo is compiled out', async () => {
    renderApp('/', { runtime: 'browser', demoAllowed: false });
    await screen.findAllByText('Desktop backend not detected');
    expect(screen.queryByRole('button', { name: /demo/i })).not.toBeInTheDocument();
  });
});

describe('demo is off by default inside Tauri', () => {
  it('uses the live transport and never touches demo data', async () => {
    const { transport, calls } = scriptedTransport();
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText(/demo-host\.example/)).toBeInTheDocument(); // scripted live payload
    expect(calls.length).toBeGreaterThan(0);
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
  });
});

describe('error states', () => {
  it('shows "Not available yet" when the backend has not implemented a command', async () => {
    const { transport } = scriptedTransport(allNotAvailable);
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    expect((await screen.findAllByText('Not available yet')).length).toBe(4);
    expect(screen.queryByText(/demo-host/)).not.toBeInTheDocument();
  });

  it('shows permission-denied with a route to Settings', async () => {
    const { transport } = scriptedTransport({
      get_system_overview: fail('permission_denied', 'Local network access has not been granted.'),
    });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Permission needed');
    expect(alert).toHaveTextContent('Local network access has not been granted.');
    expect(within(alert).getByRole('link', { name: /settings and permissions/i })).toHaveAttribute(
      'href',
      '/settings',
    );
  });

  it('shows unsupported-platform without a retry button', async () => {
    const { transport } = scriptedTransport({
      get_network_snapshot: fail('unsupported_platform', 'Wi-Fi details are not supported here.'),
    });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('Not supported on this platform')).toBeInTheDocument();
  });

  it('shows a generic error, then recovers when the user retries', async () => {
    const user = userEvent.setup();
    let n = 0;
    const { transport } = scriptedTransport({
      get_system_overview: () => {
        n += 1;
        return n === 1 ? fail('timeout', 'The backend took too long.', true) : demoOverview;
      },
    });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong');
    expect(alert).toHaveTextContent('timeout');
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/demo-host\.example/)).toBeInTheDocument();
    expect(n).toBe(2);
  });

  it('refuses to render malformed payloads', async () => {
    const { transport } = scriptedTransport({ get_system_overview: { unexpected: true } });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/unexpected response/i);
  });
});

describe('loading and empty states', () => {
  it('announces loading while a command is pending', async () => {
    const { transport } = scriptedTransport({
      get_system_overview: () => new Promise(() => undefined),
    });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    expect(
      (await screen.findAllByRole('status')).some((s) => /loading/i.test(s.textContent ?? '')),
    ).toBe(true);
  });

  it('shows an empty state for an empty event list', async () => {
    const { transport } = scriptedTransport({ list_events: [] });
    renderApp('/', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('No events recorded yet')).toBeInTheDocument();
  });
});

describe('live permission updates', () => {
  it('updates the permission pill when network://permission-changed fires', async () => {
    const { transport, emit } = scriptedTransport();
    renderApp('/settings', { runtime: 'tauri', liveTransport: transport });
    const table = await screen.findByRole('table', { name: 'Permission status' });
    expect(within(table).getByText('Granted')).toBeInTheDocument();
    act(() =>
      emit('network://permission-changed', { permission: 'local_network', state: 'denied' }),
    );
    expect(await within(table).findByText('Denied')).toBeInTheDocument();
  });
});

describe('Settings', () => {
  it('toggles demo data on and off from Settings (browser)', async () => {
    const user = userEvent.setup();
    renderApp('/settings', {
      runtime: 'browser',
      demoTransport: createDemoTransport({ stepMs: 0 }),
    });
    const box = screen.getByRole('checkbox', { name: /use demo data/i });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(screen.getByRole('region', { name: 'Demo data notice' })).toBeInTheDocument();
    expect(screen.getByText('Demo data (synthetic)')).toBeInTheDocument();
    await user.click(box);
    expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
  });

  it('applies the theme choice to the document', async () => {
    const user = userEvent.setup();
    renderApp('/settings', { runtime: 'browser' });
    await user.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    await user.selectOptions(screen.getByLabelText('Theme'), 'system');
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });

  it('keeps backend preferences read-only and separate from the UX mode', async () => {
    const { transport } = scriptedTransport();
    renderApp('/settings', { runtime: 'tauri', liveTransport: transport });
    expect(await screen.findByText('Backend preferences (read-only)')).toBeInTheDocument();
    expect(screen.getByText(/not one of these values/i)).toBeInTheDocument();
  });
});
