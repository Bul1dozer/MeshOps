import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoTransport } from '../bridge';
import { fail, renderApp, scriptedTransport } from './utils';

const RUN = '33333333-3333-4333-8333-333333333333';
const accepted = { runId: RUN, status: 'queued', startedAt: '2026-01-01T10:00:00Z' };
const done = {
  runId: RUN,
  status: 'completed',
  measurements: [
    { name: 'packet_loss', value: 0.4, unit: '%', observedAt: '2026-01-01T10:00:05Z' },
  ],
  findings: [
    {
      id: 'f-9',
      title: 'Elevated packet loss',
      description: 'Loss above zero.',
      confidence: 'low',
    },
  ],
  evidence: [{ id: 'e-9', evidenceType: 'icmp', source: 'probe' }],
};

/** Starts and completes a live run from the Diagnostics screen, then returns to navigate on. */
async function completeLiveRun(over: Record<string, unknown> = {}) {
  const user = userEvent.setup();
  const s = scriptedTransport({ run_diagnostic: accepted, get_diagnostic_run: done, ...over });
  renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
  await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
  await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
  await screen.findByRole('progressbar');
  act(() => s.emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
  await screen.findByRole('heading', { name: 'Measurements' });
  return { user, ...s };
}
const go = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(
    within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name }),
  );

afterEach(() => vi.restoreAllMocks());

/** user-event installs its own clipboard stub in setup(); override it afterwards. */
function mockClipboard(writeText: (t: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

describe('Security', () => {
  it('is honest that security analysis is planned and lists only roadmap items as planned', () => {
    renderApp('/security', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    expect(screen.getByText('Security analysis is planned, not available yet')).toBeInTheDocument();
    expect(screen.getByText('Authorised port and service inventory')).toBeInTheDocument();
    expect(screen.getAllByText('Planned').length).toBe(5);
    expect(screen.getByText(/exploit execution, credential guessing/i)).toBeInTheDocument();
  });

  it('shows an empty state that does not equate "no findings" with "secure"', () => {
    renderApp('/security', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    expect(screen.getByText('No findings to show')).toBeInTheDocument();
    expect(screen.getByText(/does not mean your network is secure/i)).toBeInTheDocument();
  });

  it('shows findings reported by a run with confidence, never an invented severity', async () => {
    const { user } = await completeLiveRun();
    await go(user, 'Security');
    const section = await screen.findByRole('region', { name: /findings from.*run/i });
    expect(within(section).getByText('Elevated packet loss')).toBeInTheDocument();
    expect(within(section).getByText('Low confidence')).toBeInTheDocument();
    expect(within(section).getByTestId('badge-live')).toBeInTheDocument();
    expect(screen.queryByText(/severity: (low|medium|high|critical)/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Analyst' }));
    const dts = screen.getAllByText('Severity');
    expect(dts.length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not provided').length).toBeGreaterThan(0);
  });

  it('labels findings from demo runs as demo', async () => {
    const user = userEvent.setup();
    renderApp('/diagnostics', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 20 }),
    });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('radio', { name: /full check/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('heading', { name: 'Measurements' }, { timeout: 3000 });
    await go(user, 'Security');
    const section = await screen.findByRole('region', { name: /findings from.*run/i });
    expect(within(section).getByTestId('badge-demo')).toBeInTheDocument();
    expect(screen.getAllByText(/Synthetic values for interface preview/).length).toBeGreaterThan(0);
  });
});

describe('Reports', () => {
  it('separates session runs (memory only) from persisted events and denies having history', async () => {
    renderApp('/reports', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    expect(screen.getByText('In memory only · not saved')).toBeInTheDocument();
    expect(screen.getByText('Stored by backend')).toBeInTheDocument();
    expect(screen.getByText('Run history is not available from the backend')).toBeInTheDocument();
    expect(screen.getByText('No diagnostic runs in this session')).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Persisted events' })).toBeInTheDocument();
    expect(
      screen.queryByRole('table', { name: /diagnostic runs from this session/i }),
    ).not.toBeInTheDocument();
  });

  it('lists this session’s runs with status and provenance, and shows the selected run', async () => {
    const { user } = await completeLiveRun();
    await go(user, 'Reports');
    const table = await screen.findByRole('table', { name: 'Diagnostic runs from this session' });
    expect(within(table).getByText('Completed')).toBeInTheDocument();
    expect(within(table).getByTestId('badge-live')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Measurements' })).toBeInTheDocument();
  });

  it('copies a JSON export that carries provenance', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { user } = await completeLiveRun();
    mockClipboard(writeText);
    await go(user, 'Reports');
    await user.click(await screen.findByRole('button', { name: /copy run as json/i }));
    expect(writeText).toHaveBeenCalledOnce();
    const exported = JSON.parse(writeText.mock.calls[0]![0] as string);
    expect(exported).toMatchObject({
      provenance: 'live',
      runId: RUN,
      profile: 'quick',
      status: 'completed',
    });
    expect(exported.result.measurements).toHaveLength(1);
    expect(await screen.findByText('Copied to the clipboard.')).toBeInTheDocument();
  });

  it('falls back to selectable text when the clipboard is unavailable', async () => {
    const { user } = await completeLiveRun();
    mockClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    await go(user, 'Reports');
    await user.click(await screen.findByRole('button', { name: /copy run as json/i }));
    expect(await screen.findByText(/clipboard is not available/i)).toBeInTheDocument();
    expect(screen.getByText(/"kind": "meshops.session-run"/)).toBeInTheDocument();
  });

  it('marks exported demo runs as demo', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const user = userEvent.setup();
    renderApp('/diagnostics', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 20 }),
    });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('heading', { name: 'Measurements' }, { timeout: 3000 });
    await go(user, 'Reports');
    mockClipboard(writeText);
    await user.click(await screen.findByRole('button', { name: /copy run as json/i }));
    expect(JSON.parse(writeText.mock.calls[0]![0] as string).provenance).toBe('demo');
  });

  it('keeps session runs visible when persisted events are unavailable', async () => {
    const { user } = await completeLiveRun({
      list_events: fail('not_available', 'Event history is not available yet.'),
    });
    await go(user, 'Reports');
    expect(await screen.findByText('Not available yet')).toBeInTheDocument();
    expect(
      screen.getByRole('table', { name: 'Diagnostic runs from this session' }),
    ).toBeInTheDocument();
  });

  it('Analyst mode shows run and event IDs', async () => {
    const { user } = await completeLiveRun();
    await go(user, 'Reports');
    await user.click(screen.getByRole('button', { name: 'Analyst' }));
    const runs = await screen.findByRole('table', { name: 'Diagnostic runs from this session' });
    expect(within(runs).getByRole('columnheader', { name: 'runId' })).toBeInTheDocument();
    const events = await screen.findByRole('table', { name: 'Persisted events' });
    expect(within(events).getByRole('columnheader', { name: 'id' })).toBeInTheDocument();
  });

  it('is unavailable (not fabricated) in a plain browser', () => {
    renderApp('/reports', { runtime: 'browser' });
    expect(screen.getByText('Desktop backend not detected')).toBeInTheDocument();
  });
});
