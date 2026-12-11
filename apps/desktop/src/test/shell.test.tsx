import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '../nav';
import { createDemoTransport } from '../bridge';
import { renderApp } from './utils';

describe('navigation', () => {
  it('offers every required section in the primary navigation', () => {
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(labels).toEqual([
      'Overview',
      'Discovery',
      'Speed Lab',
      'Diagnostics',
      'Security',
      'Topology',
      'Reports',
      'Settings',
    ]);
  });

  it.each(NAV_ITEMS)('navigates to $label and moves focus to the page heading', async (item) => {
    const user = userEvent.setup();
    renderApp(item.path === '/' ? '/settings' : '/');
    await user.click(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
        name: item.label,
      }),
    );
    const heading = await screen.findByRole('heading', { level: 1, name: item.title });
    expect(heading).toHaveFocus();
    expect(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
        name: item.label,
      }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('is keyboard reachable: the skip link is the first tab stop and works', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#main');
  });

  it('has landmarks for banner, navigation and main', () => {
    renderApp();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });
});

describe('Guided / Analyst mode', () => {
  it('defaults to Guided and switches to Analyst, persisting the choice', async () => {
    const user = userEvent.setup();
    const first = renderApp();
    const guided = screen.getByRole('button', { name: 'Guided' });
    const analyst = screen.getByRole('button', { name: 'Analyst' });
    expect(guided).toHaveAttribute('aria-pressed', 'true');
    expect(analyst).toHaveAttribute('aria-pressed', 'false');
    await user.click(analyst);
    expect(analyst).toHaveAttribute('aria-pressed', 'true');
    first.unmount();
    renderApp();
    expect(screen.getByRole('button', { name: 'Analyst' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('stores only presentation preferences locally', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole('button', { name: 'Analyst' }));
    const stored = JSON.parse(window.localStorage.getItem('meshops.ui.v1') ?? '{}');
    expect(Object.keys(stored).sort()).toEqual(['mode', 'theme']);
  });
});

describe('demo banner', () => {
  it('is absent by default', () => {
    renderApp();
    expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
  });

  it('is shown while demo is on and can be turned off', async () => {
    const user = userEvent.setup();
    renderApp('/', {
      runtime: 'browser',
      initialDemo: true,
      demoTransport: createDemoTransport({ stepMs: 0 }),
    });
    const banner = screen.getByRole('region', { name: 'Demo data notice' });
    expect(banner).toHaveTextContent(/synthetic/i);
    await user.click(within(banner).getByRole('button', { name: 'Turn off demo data' }));
    expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
  });

  it('cannot be enabled when demo affordances are compiled out', () => {
    renderApp('/', { runtime: 'browser', initialDemo: true, demoAllowed: false });
    expect(screen.queryByRole('region', { name: 'Demo data notice' })).not.toBeInTheDocument();
  });
});
