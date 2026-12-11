import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoTransport } from '../bridge';
import { validateTarget } from '../validate';
import { fail, renderApp, scriptedTransport } from './utils';

const RUN = '22222222-2222-4222-8222-222222222222';
const accepted = { runId: RUN, status: 'queued', startedAt: '2026-01-01T10:00:00Z' };
const completedRun = {
  runId: RUN,
  status: 'completed',
  measurements: [
    { name: 'gateway_rtt_median', value: 2.123456, unit: 'ms', observedAt: '2026-01-01T10:00:05Z' },
  ],
  findings: [
    {
      id: 'f-1',
      title: 'Example finding',
      description: 'Something to look at.',
      confidence: 'medium',
    },
  ],
  evidence: [{ id: 'e-1', evidenceType: 'icmp', source: 'probe' }],
};

describe('validateTarget', () => {
  it.each(['', '192.168.1.10', '192.168.1.0/24', '10.0.0.0/16', '172.16.5.4', '169.254.1.1'])(
    'accepts %j',
    (v) => expect(validateTarget(v)).toBeNull(),
  );
  it.each([
    ['8.8.8.8', /private/i],
    ['1.1.1.0/24', /private/i],
    ['172.32.0.1', /private/i],
    ['10.0.0.0/8', /prefix/i],
    ['192.168.1.0/33', /prefix/i],
    ['999.1.1.1', /0 and 255/],
    ['example.com', /IPv4/],
  ])('rejects %j', (v, msg) => expect(validateTarget(v)).toMatch(msg));
});

describe('Diagnostics: authorisation and target safety', () => {
  it('blocks the run until the user confirms authorisation, and never calls the backend before', async () => {
    const user = userEvent.setup();
    const { transport, calls } = scriptedTransport({ run_diagnostic: accepted });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: transport });
    const run = screen.getByRole('button', { name: /run diagnostic/i });
    expect(run).toBeDisabled();
    await user.click(run);
    expect(calls.some((c) => c.command === 'run_diagnostic')).toBe(false);
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    expect(run).toBeEnabled();
    await user.click(run);
    await waitFor(() => expect(calls.find((c) => c.command === 'run_diagnostic')).toBeTruthy());
    expect(calls.find((c) => c.command === 'run_diagnostic')?.args).toEqual({
      profile: 'quick',
      target: null,
      authorised: true,
    });
  });

  it('rejects a public target in the form and keeps Run disabled', async () => {
    const user = userEvent.setup();
    const { transport, calls } = scriptedTransport();
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.type(screen.getByLabelText(/target/i), '8.8.8.8');
    expect(screen.getByRole('alert')).toHaveTextContent(/only private local addresses/i);
    expect(screen.getByRole('button', { name: /run diagnostic/i })).toBeDisabled();
    expect(calls.some((c) => c.command === 'run_diagnostic')).toBe(false);
  });

  it('sends a valid private target through unchanged', async () => {
    const user = userEvent.setup();
    const { transport, calls } = scriptedTransport({ run_diagnostic: accepted });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: transport });
    await user.click(screen.getByRole('radio', { name: /local network/i }));
    await user.type(screen.getByLabelText(/target/i), ' 192.168.1.0/24 ');
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await waitFor(() =>
      expect(calls.find((c) => c.command === 'run_diagnostic')?.args).toEqual({
        profile: 'lan',
        target: '192.168.1.0/24',
        authorised: true,
      }),
    );
  });

  it('shows the backend refusal inline and creates no run (e.g. invalid_scope, not_available)', async () => {
    const user = userEvent.setup();
    const { transport } = scriptedTransport({
      run_diagnostic: fail('not_available', 'Diagnostic probes is not available yet.'),
    });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    expect(await screen.findByText('Not available yet')).toBeInTheDocument();
    expect(screen.getByText('No runs yet')).toBeInTheDocument();
  });

  it('discloses that the internet profile leaves the network', async () => {
    const user = userEvent.setup();
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    expect(screen.queryByText(/sends data outside your network/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /^internet/i }));
    expect(screen.getByText(/sends data outside your network/i)).toBeInTheDocument();
  });
});

describe('Diagnostics: run lifecycle (live transport)', () => {
  async function startRun(finalRun: unknown = completedRun) {
    const user = userEvent.setup();
    const s = scriptedTransport({
      run_diagnostic: accepted,
      cancel_diagnostic: { runId: RUN, status: 'cancelling' },
      get_diagnostic_run: finalRun,
    });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('progressbar');
    return { user, ...s };
  }

  it('shows progress from events, then fetches and renders results on completion', async () => {
    const { emit, calls } = await startRun();
    expect(screen.getByText(/waiting for the backend/i)).toBeInTheDocument();
    act(() =>
      emit('diagnostic://progress', {
        runId: RUN,
        stage: 'dns',
        percent: 35,
        message: 'Resolving test targets',
      }),
    );
    const bar = await screen.findByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '35');
    expect(screen.getByText(/Resolving test targets \(35%\)/)).toBeInTheDocument();
    // Not complete until the backend says so.
    expect(screen.queryByText('Measurements')).not.toBeInTheDocument();
    act(() => emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    expect(await screen.findByRole('heading', { name: 'Measurements' })).toBeInTheDocument();
    expect(calls.find((c) => c.command === 'get_diagnostic_run')?.args).toEqual({ runId: RUN });
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText('Example finding')).toBeInTheDocument();
    expect(screen.getByText('Medium confidence')).toBeInTheDocument();
    expect(screen.getByTestId('badge-live')).toBeInTheDocument();
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
  });

  it('cancel shows "Cancelling" from the backend reply, and "Cancelled" only after the completion event', async () => {
    const { user, emit, calls } = await startRun({
      runId: RUN,
      status: 'cancelled',
      measurements: [],
      findings: [],
      evidence: [],
    });
    await user.click(screen.getByRole('button', { name: /cancel run/i }));
    expect(calls.find((c) => c.command === 'cancel_diagnostic')?.args).toEqual({ runId: RUN });
    await waitFor(() =>
      expect(within(screen.getByTestId(`run-${RUN}`)).getByText('Cancelling')).toBeInTheDocument(),
    );
    expect(screen.queryByText('This run was cancelled')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel run/i })).toBeDisabled();
    act(() => emit('diagnostic://completed', { runId: RUN, status: 'cancelled' }));
    expect(await screen.findByText('This run was cancelled')).toBeInTheDocument();
  });

  it('"Check status" re-reads the run when no event has arrived', async () => {
    const { user, calls } = await startRun();
    await user.click(screen.getByRole('button', { name: /check status/i }));
    await screen.findByRole('heading', { name: 'Measurements' });
    expect(calls.filter((c) => c.command === 'get_diagnostic_run')).toHaveLength(1);
  });

  it('handles a completion event that arrives before the accept reply', async () => {
    const user = userEvent.setup();
    let resolveRun: (v: unknown) => void = () => undefined;
    const s = scriptedTransport({
      run_diagnostic: () => new Promise((r) => (resolveRun = r)),
      get_diagnostic_run: completedRun,
    });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    act(() => s.emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    await act(async () => resolveRun(accepted));
    expect(await screen.findByRole('heading', { name: 'Measurements' })).toBeInTheDocument();
  });

  it('Guided rounds values and avoids judgement; Analyst shows exact values, provenance and limitations', async () => {
    const { user, emit } = await startRun();
    act(() => emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    await screen.findByRole('heading', { name: 'Measurements' });
    expect(screen.getByText('2.12')).toBeInTheDocument();
    expect(screen.getByText(/does not rate them as good or bad/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Analyst' }));
    expect(screen.getByText('2.123456')).toBeInTheDocument();
    expect(screen.getByText('gateway_rtt_median')).toBeInTheDocument();
    expect(screen.getByText(RUN)).toBeInTheDocument();
    expect(screen.getByText(/Limitations of this data/)).toBeInTheDocument();
    expect(screen.getAllByText('Not provided').length).toBeGreaterThan(0); // severity, remediation, etc.
    expect(screen.getByText('icmp')).toBeInTheDocument(); // evidence table
    expect(screen.getByText(/Raw response/)).toBeInTheDocument();
  });

  it('says a finished-but-empty run is not the same as "no problems"', async () => {
    const user = userEvent.setup();
    const s = scriptedTransport({
      run_diagnostic: accepted,
      get_diagnostic_run: {
        runId: RUN,
        status: 'completed',
        measurements: [],
        findings: [],
        evidence: [],
      },
    });
    renderApp('/diagnostics', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('progressbar');
    act(() => s.emit('diagnostic://completed', { runId: RUN, status: 'completed' }));
    expect(await screen.findByText(/not the same as “no problems found”/)).toBeInTheDocument();
  });
});

describe('Diagnostics with demo data', () => {
  it('labels every demo run as Demo data and never as Live', async () => {
    const user = userEvent.setup();
    renderApp('/diagnostics', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 40 }),
    });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    const panel = await screen.findByRole('progressbar');
    expect(panel).toBeInTheDocument();
    expect(screen.getAllByTestId('badge-demo').length).toBeGreaterThan(0);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Measurements', hidden: false },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('badge-live')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Synthetic values for interface preview/).length).toBeGreaterThan(0);
  });

  it('discards session runs when switching data source', async () => {
    const user = userEvent.setup();
    renderApp('/diagnostics', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 100 }),
    });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('progressbar');
    await user.click(screen.getByRole('button', { name: 'Turn off demo data' }));
    expect(screen.queryByTestId('badge-demo')).not.toBeInTheDocument();
  });
});

describe('Speed Lab', () => {
  it('offers local and internet tests separately and marks private-server testing as planned', async () => {
    const user = userEvent.setup();
    renderApp('/speed-lab', { runtime: 'tauri', liveTransport: scriptedTransport().transport });
    expect(screen.getByRole('heading', { name: 'Local network test' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Internet' }));
    expect(screen.getByRole('heading', { name: 'Internet test' })).toBeInTheDocument();
    expect(screen.getByText(/sends data outside your network/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Private server' }));
    expect(screen.getByText(/Planned: private server throughput/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /start test/i })).not.toBeInTheDocument();
  });

  it('runs the matching profile and states what the result is not', async () => {
    const user = userEvent.setup();
    const s = scriptedTransport({ run_diagnostic: accepted });
    renderApp('/speed-lab', { runtime: 'tauri', liveTransport: s.transport });
    await user.click(screen.getByRole('button', { name: 'Internet' }));
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /start test/i }));
    await waitFor(() =>
      expect(s.calls.find((c) => c.command === 'run_diagnostic')?.args).toEqual({
        profile: 'internet',
        target: null,
        authorised: true,
      }),
    );
    expect(screen.getByText(/not an ISP line-rate certification/i)).toBeInTheDocument();
  });

  it('shows the backend-unavailable state in a plain browser', () => {
    renderApp('/speed-lab', { runtime: 'browser' });
    expect(screen.getByText('Desktop backend not detected')).toBeInTheDocument();
  });
});
