import { FlaskConical } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { NAV_ITEMS } from '../nav';
import { ErrorBoundary } from './ErrorBoundary';
import { useBackend } from '../state/backend';
import { useUi, type UxMode } from '../state/ui';

function ModeSwitch() {
  const { mode, setMode } = useUi();
  const options: { value: UxMode; label: string; hint: string }[] = [
    { value: 'guided', label: 'Guided', hint: 'Plain-language explanations' },
    {
      value: 'analyst',
      label: 'Analyst',
      hint: 'Exact values, units, provenance and raw evidence',
    },
  ];
  return (
    <div role="group" aria-label="Experience mode" className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={mode === o.value}
          title={o.hint}
          onClick={() => setMode(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function DemoBanner() {
  const { demoEnabled, setDemoEnabled } = useBackend();
  if (!demoEnabled) return null;
  return (
    <div className="demo-banner" role="region" aria-label="Demo data notice">
      <FlaskConical size={18} aria-hidden="true" />
      <p>
        <strong>Demo data is on.</strong> Everything shown is synthetic. None of it was measured or
        observed on your network.
      </p>
      <button type="button" className="btn btn--secondary" onClick={() => setDemoEnabled(false)}>
        Turn off demo data
      </button>
    </div>
  );
}

export function Shell() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);

  // Move focus to the page heading after navigation so keyboard and screen-reader users land on
  // the new content (skipped on first load).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.querySelector<HTMLElement>('#page-title')?.focus();
  }, [pathname]);

  const current = NAV_ITEMS.find((n) => n.path === pathname);
  useEffect(() => {
    document.title = `${current?.label ?? 'MeshOps'} · MeshOps`;
  }, [current]);

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            M
          </span>
          <span>MeshOps</span>
        </div>
        <nav aria-label="Primary">
          <ul>
            {NAV_ITEMS.map(({ path, label, icon: Icon }) => (
              <li key={path}>
                <NavLink to={path} end={path === '/'} className="nav-link">
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <p className="sidebar__foot muted">Local-first. Read-only by default.</p>
      </aside>
      <div className="content">
        <header className="topbar">
          <span className="muted">Experience</span>
          <ModeSwitch />
        </header>
        <DemoBanner />
        <main id="main" ref={main} className="main" tabIndex={-1}>
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
