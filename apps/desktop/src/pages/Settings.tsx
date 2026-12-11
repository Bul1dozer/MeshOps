import { AsyncView } from '../components/AsyncView';
import { PermissionStatus, orDash } from '../components/helpers';
import { Card, DataBadge, Notice, PageHeader } from '../components/primitives';
import { PERMISSION_PLAIN } from '../labels';
import { NAV_ITEMS } from '../nav';
import { useBackend } from '../state/backend';
import { useUi, type ThemeChoice, type UxMode } from '../state/ui';
import { useCommand } from '../state/useCommand';

const TITLE = NAV_ITEMS.find((n) => n.path === '/settings')?.title ?? 'Settings';

const SOURCE_LABEL = {
  live: 'Live desktop backend',
  demo: 'Demo data (synthetic)',
  none: 'None: no backend available',
} as const;

function ExperienceCard() {
  const { mode, setMode, theme, setTheme } = useUi();
  const modes: { value: UxMode; label: string; text: string }[] = [
    { value: 'guided', label: 'Guided', text: 'Plain-language explanations for non-specialists.' },
    {
      value: 'analyst',
      label: 'Analyst',
      text: 'Exact values, units, timestamps, provenance, limitations and raw evidence.',
    },
  ];
  return (
    <Card title="Interface">
      <div className="stack">
        <fieldset>
          <legend>Experience mode</legend>
          <div className="stack">
            {modes.map((m) => (
              <label key={m.value} className="check">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === m.value}
                  onChange={() => setMode(m.value)}
                />
                <span>
                  {m.label}
                  <span className="field__hint" style={{ display: 'block', fontWeight: 400 }}>
                    {m.text}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor="theme">Theme</label>
          <select
            id="theme"
            value={theme}
            onChange={(e) => setTheme(e.target.value as ThemeChoice)}
          >
            <option value="system">Follow system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
        <p className="field__hint">
          These choices are stored only in this app on this computer. They are separate from backend
          preferences, which the backend does not let the interface change yet.
        </p>
      </div>
    </Card>
  );
}

function DataSourceCard() {
  const { source, runtime, demoAllowed, demoEnabled, setDemoEnabled } = useBackend();
  return (
    <Card title="Data source">
      <div className="stack">
        <dl className="kv">
          <dt>Currently showing</dt>
          <dd>
            <strong>{SOURCE_LABEL[source]}</strong>
          </dd>
          <dt>Runtime</dt>
          <dd>
            {runtime === 'tauri' ? 'MeshOps desktop app' : 'Regular browser (no desktop backend)'}
          </dd>
        </dl>
        {demoAllowed ? (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={demoEnabled}
                onChange={(e) => setDemoEnabled(e.target.checked)}
              />
              <span>
                Use demo data
                <span className="field__hint" style={{ display: 'block', fontWeight: 400 }}>
                  Replaces live results with synthetic fixtures for interface preview. Always
                  labelled, never saved, and off every time MeshOps starts.
                </span>
              </span>
            </label>
            {demoEnabled && runtime === 'tauri' && (
              <Notice
                tone="demo"
                title="Live results are hidden while demo data is on"
                role="status"
              />
            )}
          </>
        ) : (
          <p className="muted">Demo data is disabled in this build.</p>
        )}
      </div>
    </Card>
  );
}

function PermissionsCard() {
  const { mode } = useUi();
  const { state, reload } = useCommand((b) => b.getSystemOverview());
  return (
    <Card title="Permissions">
      <AsyncView state={state} onRetry={reload}>
        {(o) => (
          <div className="stack">
            <table>
              <caption className="visually-hidden">Permission status</caption>
              <thead>
                <tr>
                  <th scope="col">Permission</th>
                  <th scope="col">Status</th>
                  <th scope="col">What it means</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Local network access</td>
                  <td>
                    <PermissionStatus initial={o.networkPermission} />
                    {mode === 'analyst' && <div className="mono muted">{o.networkPermission}</div>}
                  </td>
                  <td>{PERMISSION_PLAIN[o.networkPermission]}</td>
                </tr>
              </tbody>
            </table>
            <p className="field__hint">
              MeshOps cannot request permissions from this screen yet because the desktop contract
              (v1) has no permission-request command. If access is needed, change it in your system
              settings. This page updates when the backend reports a permission change.
            </p>
          </div>
        )}
      </AsyncView>
    </Card>
  );
}

function BackendPrefsCard() {
  const { state, reload } = useCommand((b) => b.getPreferences());
  return (
    <Card title="Backend preferences (read-only)">
      <AsyncView state={state} onRetry={reload}>
        {(p, provenance) => (
          <div className="stack">
            <dl className="kv">
              <dt>Operating mode</dt>
              <dd className="mono">{p.mode}</dd>
              <dt>Theme (backend)</dt>
              <dd className="mono">{orDash(p.theme)}</dd>
              <dt>Source</dt>
              <dd>
                <DataBadge provenance={provenance} />
              </dd>
            </dl>
            <p className="field__hint">
              The backend exposes read access only. The Guided/Analyst choice above is not one of
              these values.
            </p>
          </div>
        )}
      </AsyncView>
    </Card>
  );
}

function AboutCard() {
  const { state, reload } = useCommand((b) => b.getAppInfo());
  return (
    <Card title="About">
      <AsyncView state={state} onRetry={reload}>
        {(a, provenance) => (
          <dl className="kv">
            <dt>Application</dt>
            <dd>{a.name}</dd>
            <dt>Version</dt>
            <dd className="mono">{a.version}</dd>
            <dt>Platform</dt>
            <dd>{a.platform}</dd>
            <dt>Mode</dt>
            <dd>{a.mode}</dd>
            <dt>Source</dt>
            <dd>
              <DataBadge provenance={provenance} />
            </dd>
          </dl>
        )}
      </AsyncView>
    </Card>
  );
}

function PrivacyCard() {
  return (
    <Card title="Privacy and safety">
      <ul className="stack" style={{ margin: 0, paddingLeft: 18 }}>
        <li>
          This interface makes no network requests of its own. Everything arrives through the
          desktop bridge.
        </li>
        <li>The interface never runs commands or scans directly; it only asks the backend.</li>
        <li>
          No secrets are stored by the interface. Only the display preferences above are saved
          locally.
        </li>
      </ul>
      <p className="field__hint" style={{ marginTop: 12 }}>
        Project commitments (read-only inspection by default, explicit authorisation for any network
        target, no packet payload capture by default) are defined in the project documentation and
        enforced by the backend. The interface cannot verify them.
      </p>
    </Card>
  );
}

export function Settings() {
  return (
    <>
      <PageHeader
        title={TITLE}
        description="Display preferences, data source, permissions and privacy."
      />
      <div className="grid grid--2">
        <ExperienceCard />
        <DataSourceCard />
        <PermissionsCard />
        <BackendPrefsCard />
        <AboutCard />
        <PrivacyCard />
      </div>
    </>
  );
}
