# MeshOps Desktop: Frontend

React + TypeScript + Vite interface for MeshOps. It never touches the network itself: every
value comes through one typed bridge to the Rust core (see
[`docs/contracts/desktop-ipc-v1.md`](../../docs/contracts/desktop-ipc-v1.md)).

Owner: the `claude/frontend-shell` workstream. This directory does not modify Rust, Tauri or
shared-contract files.

## Quick start

```bash
cd apps/desktop
npm install
npm run dev        # http://localhost:1420 (strict port: Tauri's devUrl depends on it)
```

| Script                 | Purpose                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| `npm run dev`          | Vite dev server on `:1420` (fails if taken)                      |
| `npm run build`        | Typecheck, then build to `dist/` (Tauri's `frontendDist`)        |
| `npm run typecheck`    | `tsc --noEmit` (strict, `noUncheckedIndexedAccess`)              |
| `npm run lint`         | ESLint (also forbids Tauri imports outside the bridge transport) |
| `npm test`             | Vitest: bridge, states, flows, accessibility                     |
| `npm run format:check` | Prettier                                                         |

Opening the dev server in a plain browser shows an honest **"Desktop backend not detected"**
state. From there you can opt in to labelled demo data to explore the interface.

### Compatibility with the Tauri configuration

These must stay in sync with `src-tauri/tauri.conf.json` (owned by the native workstream):

- dev server at `http://localhost:1420`, `strictPort: true`
- build output in `apps/desktop/dist`
- no remote fonts, scripts, images or network calls (CSP is `default-src 'self'`); the UI uses
  system fonts and bundles everything. Verified: the production build makes zero external
  requests.

## Architecture

```
src/
  bridge/            the ONLY place that knows about IPC
    types.ts         contract types (camelCase, exactly as serialised)
    client.ts        one typed method per command + 4 event channels → Result envelopes
    errors.ts        normalises every rejection shape into the contract error envelope
    validators.ts    structural guards: malformed payloads are refused, never rendered
    transports/      tauri (sole @tauri-apps importer) · demo (synthetic) · unavailable
    fixtures.ts      synthetic data (RFC 5737 / RFC 7042 documentation ranges only)
  state/             backend (live vs demo), ui prefs, useCommand, session runs
  components/        Shell, AsyncView (all states), RunPanel, RunForm, Findings, primitives
  pages/             Overview · Discovery · Speed Lab · Diagnostics · Security · Topology · Reports · Settings
  styles/            tokens (light/dark) + components
  test/              component, flow, state and accessibility tests
```

### The bridge

- Components call `bridge.getTopology()` etc. They never call `invoke` directly.
- Every method resolves to `{ ok: true, data, provenance } | { ok: false, error, provenance }`.
  It **never throws**.
- `provenance` is `'live' | 'demo'` and is carried all the way to the screen.
- `runDiagnostic` refuses to call the backend unless `authorised === true` (defence in depth;
  the backend validates independently).

### Live vs demo data

| Situation            | Behaviour                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Inside Tauri         | Live backend. **Demo is off.**                                                                                                      |
| Plain browser        | "Backend not detected". User may opt in to demo from that state.                                                                    |
| Demo on              | Persistent banner, dashed frame + **Demo data** badge on every payload, "Not measured" caption, `provenance: "demo"` in any export. |
| Persistence          | Demo choice is never saved: every launch starts with demo off.                                                                      |
| Compile-time removal | `VITE_MESHOPS_DISABLE_DEMO=1 npm run build` removes every demo affordance.                                                          |

Switching data source discards session runs so live and demo results can never mix.

### Guided vs Analyst

Same underlying data, different presentation.

- **Guided**: plain-language framing, rounded values, static explanations of confidence. It
  adds no conclusions, ratings or severities.
- **Analyst**: exact values and units, RFC 3339 timestamps as received, run/device IDs,
  evidence tables, raw JSON, and an explicit **"Not provided"** wherever IPC v1 has no value
  (percentiles, severity, remediation, endpoint, bytes, duration…).

Presentation preferences (mode, theme) are stored only in frontend `localStorage` under
`meshops.ui.v1`. They are separate from backend preferences, whose `mode` field is the backend
operating mode (`local`) and which has no write command.

## Safety behaviour

- Authorisation checkbox is mandatory and never pre-ticked.
- Targets are pre-checked client-side (private IPv4 only, prefix 16–32). **This is a
  convenience; the backend remains authoritative** and may refuse.
- The internet profile discloses that it contacts a remote endpoint, without claiming
  endpoint/volume details the contract does not supply.
- Run status changes only on backend replies/events, never on a click (Cancel shows
  "Cancelling" until the backend says otherwise).
- Empty results are never presented as "healthy" or "secure".

## Testing

179 tests in 7 files, all passing and stable over repeated runs.

- **Bridge (37)**: command/argument mapping, every error code, unknown codes, "command not
  found", malformed payloads, event channels and guards, provenance tagging, demo lifecycle,
  cancellation, pagination, and a guard that fixtures only use documentation address ranges.
- **Shell (16)** and **states (15)**: navigation, focus handling, skip link, mode persistence,
  unavailable / `not_available` / `permission_denied` / `unsupported_platform` / retry /
  malformed / loading / empty, demo-vs-live labelling.
- **Diagnostics & Speed Lab (29)**, **Discovery & Topology (16)**, **Security & Reports (12)**.
- **Accessibility (54)**: axe on all 8 routes × Guided/Analyst × live/demo/unavailable, plus
  post-run states.
- **Contrast** (jsdom cannot compute it): verified from the design tokens. All text pairs ≥
  4.5:1 in both themes; form-control borders ≥ 4.6:1 (light) / 5.2:1 (dark).
- **Browser run**: production build exercised in headless Chromium with zero external requests
  and zero console errors.

## Screenshots

All captured from the production build with **demo data** (labelled in every image).

|                                                                                              |                                                                                                 |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| ![Backend unavailable](docs/screenshots/01-backend-unavailable.png) Backend unavailable      | ![Overview, Guided](docs/screenshots/02-overview-guided-demo.png) Overview (Guided)             |
| ![Overview, Analyst](docs/screenshots/03-overview-analyst-demo.png) Overview (Analyst)       | ![Diagnostics running](docs/screenshots/04-diagnostics-running-demo.png) Diagnostic running     |
| ![Results, Guided](docs/screenshots/05-diagnostics-results-guided-demo.png) Results (Guided) | ![Results, Analyst](docs/screenshots/06-diagnostics-results-analyst-demo.png) Results (Analyst) |
| ![Speed Lab](docs/screenshots/07-speed-lab.png) Speed Lab                                    | ![Discovery](docs/screenshots/08-discovery.png) Discovery                                       |
| ![Topology](docs/screenshots/09-topology.png) Topology                                       | ![Security](docs/screenshots/10-security.png) Security                                          |
| ![Reports](docs/screenshots/11-reports.png) Reports                                          | ![Settings](docs/screenshots/12-settings.png) Settings                                          |
| ![Dark theme](docs/screenshots/13-overview-dark-demo.png) Dark theme                         |                                                                                                 |

## Known limitations

- **Not tested against the real Tauri backend.** Rust is out of scope for this workstream and
  the native branch had not merged. Integration is verified only against a mocked transport
  and the Rust source (command names, flat argument names, event channels, `core:event:default`
  capability). **First integration pass should confirm the handshake end to end.**
- Most backend commands currently answer `not_available`, so live screens will mostly show
  "Not available yet" until the core is implemented. That is intended.
- Reports hold **session-only** runs (memory) next to persisted `list_events`; earlier runs
  cannot be shown after a restart.
- Report export is copy-as-JSON only. Saving a file needs a backend command.
- Security is a labelled "planned" surface; the only findings shown are ones a diagnostic run
  reports.
- Topology uses a simple deterministic layout; positions carry no meaning.
- Percentiles, severity, remediation and several other fields are not in IPC v1 and are shown
  as "Not provided" rather than inferred.

## Outstanding contract dependencies (proposals for coordinated review)

The frontend does **not** assume any of these. Each is a proposal for review with the native
workstream; nothing here changes `desktop-ipc-v1.md`.

| #   | Proposal                                                                                              | Why the UI needs it                                                                      |
| --- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | `Measurement`: optional `percentiles`, `sampleCount`, `target`, `confidence`, `method`                | Analyst mode cannot show percentiles, sample size or confidence today                    |
| 2   | `Finding`: optional `severity`, `remediation`, `evidenceIds`                                          | Roadmap promises "confidence and remediation context"; findings cannot link to evidence  |
| 3   | `DeviceSummary`: optional `ipv4Address`, `macAddress`, `vendorHint`, `lastSeenAt`, per-field `source` | Inventory shows only name and trust today                                                |
| 4   | `TopologyNode`/`Edge`: optional `confidence`, `interfaceId`                                           | Distinguish confirmed from inferred links                                                |
| 5   | `MeshEvent`: optional `message`, `relatedRunId`, `relatedDeviceId`                                    | Events are opaque type strings today                                                     |
| 6   | Speed-test result fields: `endpoint`, `bytesTransferred`, `duration`, `direction`                     | Roadmap calls for reproducible reports with these; internet profile cannot disclose them |
| 7   | New command `list_diagnostic_runs`                                                                    | Honest run history in Reports instead of session-only                                    |
| 8   | New command `set_preferences` (+ a UX-level field, distinct from backend `mode`)                      | Persist Guided/Analyst and theme beyond frontend `localStorage`                          |
| 9   | New command `request_permission`                                                                      | Settings can only display permission state today                                         |
| 10  | New command `start_discovery` (scoped, authorised)                                                    | Discovery lists devices but cannot start a scan                                          |
| 11  | New command `acknowledge_event`                                                                       | `acknowledged` exists but cannot be changed                                              |
| 12  | New command `export_report` (file save)                                                               | Export is clipboard-only                                                                 |
| 13  | Document `invalid_scope` semantics and the accepted `target` grammar                                  | UI pre-check mirrors a guess at the rules (private IPv4, /16–/32)                        |
