import { screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import { createDemoTransport } from '../bridge';
import { NAV_ITEMS } from '../nav';
import { renderApp, scriptedTransport } from './utils';

// jsdom has no layout engine, so colour contrast is verified separately from the design
// tokens (see the PR notes). Every other axe rule runs.
const AXE = { rules: { 'color-contrast': { enabled: false } } };
const settled = () =>
  waitFor(() => expect(screen.queryAllByText(/^Loading/)).toHaveLength(0), { timeout: 3000 });

const setMode = (mode: 'guided' | 'analyst') =>
  window.localStorage.setItem('meshops.ui.v1', JSON.stringify({ mode, theme: 'system' }));

describe.each(['guided', 'analyst'] as const)('axe: %s mode', (mode) => {
  describe.each(NAV_ITEMS)('$label', (item) => {
    it('live data has no violations', async () => {
      setMode(mode);
      const { container } = renderApp(item.path, {
        runtime: 'tauri',
        liveTransport: scriptedTransport().transport,
      });
      await screen.findByRole('heading', { level: 1, name: item.title });
      await settled();
      expect(await axe(container, AXE)).toHaveNoViolations();
    });

    it('demo data has no violations', async () => {
      setMode(mode);
      const { container } = renderApp(item.path, {
        runtime: 'browser',
        initialDemo: true,
        demoTransport: createDemoTransport({ stepMs: 0 }),
      });
      await screen.findByRole('heading', { level: 1, name: item.title });
      await settled();
      expect(await axe(container, AXE)).toHaveNoViolations();
    });

    it('backend-unavailable state has no violations', async () => {
      setMode(mode);
      const { container } = renderApp(item.path, { runtime: 'browser' });
      await screen.findByRole('heading', { level: 1, name: item.title });
      expect(await axe(container, AXE)).toHaveNoViolations();
    });
  });
});

describe.each(['guided', 'analyst'] as const)('axe: after a completed run (%s)', (mode) => {
  it.each(['/diagnostics', '/security', '/reports'])('%s has no violations', async (route) => {
    const { act } = await import('@testing-library/react');
    const userEvent = (await import('@testing-library/user-event')).default;
    setMode(mode);
    const run = {
      runId: '44444444-4444-4444-8444-444444444444',
      status: 'completed',
      measurements: [
        { name: 'packet_loss', value: 0.4, unit: '%', observedAt: '2026-01-01T10:00:05Z' },
      ],
      findings: [
        {
          id: 'f-1',
          title: 'Elevated packet loss',
          description: 'Loss above zero.',
          confidence: 'low',
        },
      ],
      evidence: [{ id: 'e-1', evidenceType: 'icmp', source: 'probe' }],
    };
    const s = scriptedTransport({
      run_diagnostic: { runId: run.runId, status: 'queued', startedAt: '2026-01-01T10:00:00Z' },
      get_diagnostic_run: run,
    });
    const user = userEvent.setup();
    const { container } = renderApp('/diagnostics', {
      runtime: 'tauri',
      liveTransport: s.transport,
    });
    await user.click(screen.getByRole('checkbox', { name: /i own this network/i }));
    await user.click(screen.getByRole('button', { name: /run diagnostic/i }));
    await screen.findByRole('progressbar');
    act(() => s.emit('diagnostic://completed', { runId: run.runId, status: 'completed' }));
    await screen.findByRole('heading', { name: 'Measurements' });
    if (route !== '/diagnostics') {
      const label = route === '/security' ? 'Security' : 'Reports';
      await user.click(screen.getByRole('link', { name: label }));
      await screen.findByRole('heading', { level: 1, name: new RegExp(label, 'i') });
      await settled();
    }
    expect(await axe(container, AXE)).toHaveNoViolations();
  });
});
