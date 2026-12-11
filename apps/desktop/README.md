# MeshOps Desktop: Frontend

React + TypeScript + Vite interface for MeshOps. It never touches the network itself: every
value comes through one typed bridge to the Rust core (see
[`docs/contracts/desktop-ipc-v1.md`](../../docs/contracts/desktop-ipc-v1.md)).

Owner: the `claude/frontend-shell` workstream. This directory does not modify Rust, Tauri or
shared-contract files.

## Quick start

Requires **Node.js `^22.22.2 || ^24.15.0 || >=26`** (declared in `package.json` `engines`; this is the
intersection of what Vitest and jsdom support, so Node 20 is not supported by the test toolchain).

```bash
cd apps/desktop
npm ci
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
  requests, and runs with **zero CSP violations** under the exact policy from `tauri.conf.json`
  and under a stricter one without `'unsafe-inline'` in `style-src` (Tauri injects nonces at
  build time, which makes browsers ignore `'unsafe-inline'`).
- `beforeDevCommand` / `beforeBuildCommand` must be plain `npm run dev` / `npm run build`. The
  Tauri CLI (2.13.0) runs these hooks with the **frontend directory (`apps/desktop`) as the
  working directory**, not `src-tauri`, so a `--prefix ..` resolves to `apps/` and fails with
  `ENOENT … apps/package.json`. Verified against the CLI source (`dev.rs`: `cwd =
script_cwd.unwrap_or(dirs.frontend)`) and by running the real CLI. The native branch used
  `--prefix ..` at `1b8daea` and was corrected to the plain commands at `d6b6942`; with those, the
  real CLI starts Vite on `:1420` (from the repo root or from `src-tauri`) and the build produces
  `apps/desktop/dist` (`frontendDist: ../dist`).
- the `@tauri-apps/api` version (2.13.0) matches the `tauri` crate in `Cargo.lock` (2.13.0).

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

### Response validation

Every command response and event payload is **deeply** validated in `src/bridge/validators.ts`
before any component sees it, so a malformed backend reply becomes a structured error result,
never a rendering exception. (A shallow "is it an array?" guard let `{ items: [null] }` through
and crashed Discovery; see PR #4 review / Issue #5.)

| Rule                          | Detail                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every nested entry is checked | interfaces, snapshot interfaces, `list_devices.items`, measurements, findings, evidence, topology nodes and edges, events                                                                                                                                                                                      |
| Required fields               | must be present with the right type; the Rust core never skips `None`, so a nullable field is always present as `null` and "missing" is malformed                                                                                                                                                              |
| Closed enums                  | platform, interface kind, permission state, run status, finding confidence, device trust state, backend mode                                                                                                                                                                                                   |
| Identifiers and formats       | IDs are non-empty; `runId` is a UUID; timestamps are calendar-valid RFC 3339 (no `Date.parse`, which differs across engines on nanoseconds); percentages are **integers** 0 to 100 (the Rust fields `signal_percent: Option<u8>` and `percent: u8`; fractions such as `72.5` are rejected); numbers are finite |
| Pagination                    | `nextCursor` must be present and be a non-empty string or `null`                                                                                                                                                                                                                                               |
| Topology edges                | `evidenceType` and `source` must be non-empty (the contract requires every edge to carry both)                                                                                                                                                                                                                 |
| Unknown extra fields          | ignored and preserved, so additive contract changes never break the UI                                                                                                                                                                                                                                         |
| Failure result                | `{ ok: false, error: { code: "internal_error", message: "The backend returned an unexpected response for \"<command>\".", details: { command, problem } } }` where `problem` is a path and reason such as `items[0].deviceId: missing required field`; payload values are never echoed                         |
| Malformed events              | dropped, never delivered to handlers                                                                                                                                                                                                                                                                           |

Nothing is invented: no field or constraint is required that IPC v1 (the contract plus the
serialised Rust types) does not already define. As defence in depth, an `ErrorBoundary` wraps the
routed page so an unforeseen rendering bug shows a labelled error with working navigation instead
of a blank window.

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

596 tests in 12 files, all passing.

- **Bridge (37)**: command/argument mapping, every error code, unknown codes, "command not
  found", event channels, provenance tagging, demo lifecycle, cancellation, pagination, and a
  guard that fixtures only use documentation address ranges.
- **Validators (212)**: explicit regression cases for null, non-object and array entries, missing
  fields, invalid enums, invalid pagination, bad timestamps/UUIDs and non-finite
  numbers; both `u8` percentage fields (`wifi.signalPercent`, `progress.percent`: integers 0-100
  accepted, fractions, out-of-range, `NaN`, `Infinity` and non-numbers rejected, and `signalPercent`
  `null` still valid because the Rust field is `Option<u8>`); valid payloads and extra fields still pass; and an automated **mutation sweep** that
  corrupts every field and every array entry of every response (delete, `undefined`, type flip,
  object/array injection, junk elements) and asserts nothing is accepted.
- **Malformed bridge results (33)**: each of the 11 methods returns a structured
  `internal_error` carrying the failing path; hostile payloads cannot throw; values are not
  leaked into errors; all four event channels drop malformed payloads.
- **Malformed UI regressions (122)**: the exact review case (`{ items: [null] }`) plus 16
  Discovery page shapes (Guided and Analyst), later-page failures, Overview, Topology, Reports,
  Settings, malformed `get_diagnostic_run` and events, a matrix of **8 routes x 9 hostile
  payloads on all 11 commands**, and the `ErrorBoundary`. Each test asserts the malformed message
  is shown **and** that the boundary never fired, so the validators, not the safety net, did the
  work.
- **Native integration (46)**: drives the whole app through the **real `@tauri-apps/api`**
  (`invoke`, `listen`, `transformCallback`) against an emulation of the native command layer at
  `codex/native-shell` `d6b6942` (`src/test/fakeTauri.ts`), with no test seams. Covers runtime
  auto-detection; the `get_app_info` handshake; the live host adapter's data shown as **Live**
  (including an IPv6-only interface, an unknown MTU, a down interface, nanosecond timestamps and
  `wifi: null`); the neutral wording for the adapter's `unsupported` permission state (it must not
  claim the permission is irrelevant, nor that access is allowed); an empty hostname; every
  still-unimplemented command showing its native `not_available` message with no fabricated data
  and no demo markers; the earlier all-`not_available` native layer (`1b8daea`) as a
  backwards-compatibility case; exact argument shapes (camelCase keys, Tauri's string-typed
  deserialisation failures); all nine `IpcError` codes through the real invoke path; the real
  event-plugin register / deliver / drop-malformed / unregister cycle; teardown after the runtime
  has gone; and a "future adapter" scenario proving progress and completion events reach the UI.
- **Contract conformance (4)**: reads `docs/contracts/desktop-ipc-v1.md` (read-only) and asserts
  the bridge invokes exactly the documented commands with exactly the documented input keys and
  subscribes to exactly the documented event channels.
- **Shell (16)**, **states (15)**, **Diagnostics & Speed Lab (29)**, **Discovery & Topology
  (16)**, **Security & Reports (12)**.
- **Accessibility (54)**: axe on all 8 routes x Guided/Analyst x live/demo/unavailable, plus
  post-run states.
- **Contrast** (jsdom cannot compute it): verified from the design tokens. All text pairs >=
  4.5:1 in both themes; form-control borders >= 4.6:1 (light) / 5.2:1 (dark).
- **Browser run**: production build exercised in headless Chromium with zero external requests
  and zero console errors.

The new regression tests were also run against the _previous_ shallow validators to confirm they
detect the bug: 101 of 148 validator tests and 42 of 119 UI tests fail there, including the exact
review case and the mutation sweep for all 11 commands.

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

- **The real compiled Tauri app has not been run.** There is no Rust toolchain in the
  environment this was built in. What _is_ verified: the frontend speaks the Tauri runtime
  protocol correctly through the real `@tauri-apps/api` against an emulation of the native
  layer; the production bundle runs in Chromium under the exact CSP; and the real Tauri CLI
  executes the frontend hooks (see the hook note above). The emulation mirrors the native Rust
  source, so it cannot prove that source behaves as written. **The first integration pass on a
  machine with Rust should confirm the handshake end to end** (Settings → About shows **Live**).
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
