# MeshOps

**MeshOps is an independent, local-first network intelligence and operations platform.**

The goal is one professional application for network discovery, diagnostics, speed testing, security assessment, device inventory, reporting and authorised network administration. MeshOps owns its core experience and engines; it is not a wrapper around NetAlertX, Nmap, Docker, UTM, Python or another network application.

> **Project status:** Native architecture and parallel-agent foundation work are being established. The current root-level Python application is the preserved Phase 1/2 prototype. New production work is being built under the Rust/Tauri + React/TypeScript architecture described below.

## Product direction

- One desktop application with Guided Mode and Analyst Mode.
- Native Rust network engine and platform adapters.
- Tauri 2 desktop shell.
- React + TypeScript user interface.
- SQLite local persistence.
- macOS first, with a Windows-compatible architecture.
- Local-first by default; optional authenticated hybrid/multi-site features later.
- Optional direct integrations with supported routers/controllers (UniFi first); integrations enrich or enforce actions that hardware must perform, but they do not replace MeshOps' own core.

## Core capability areas

1. **Network Intelligence:** interface inventory, authorised device discovery, identity clues, history and evidence-labelled topology.
2. **Diagnostics:** latency, jitter, packet loss, ping analysis, route tracing, DNS, TCP, TLS, HTTP, MTU, loaded latency and connectivity.
3. **Speed Lab:** internet, LAN and private-endpoint throughput measurements with endpoint, duration and data-volume disclosure.
4. **Security Assessment:** authorised service/exposure inventory, TLS inspection, configuration observations and evidence-based findings.
5. **Administration:** trusted-device inventory and optional router-enforced access/QoS controls, only when supported by documented APIs and explicit administrator approval.
6. **Livestream Operations:** production-device protection profiles, streaming endpoint health and low-impact monitoring.

## Native production architecture

See:
- [Native platform architecture](docs/architecture/native-platform.md)
- [Desktop IPC v1 contract](docs/contracts/desktop-ipc-v1.md)
- [Product roadmap](docs/roadmap.md)
- [Contribution workflow](CONTRIBUTING.md)

Target workspace:

```text
apps/
  desktop/
    src/                 # React + TypeScript UI (Claude workstream)
    src-tauri/           # Tauri runtime and Rust command layer (Codex workstream)
crates/
  meshops-domain/
  meshops-engine/
  meshops-storage/
docs/
  architecture/
  contracts/
  agent-workstreams/
```

## Multi-agent development

The project uses separate Claude Code and Codex workstreams:

- [Claude Code instructions](CLAUDE.md) — owns the React/TypeScript UI paths.
- [Codex and agent instructions](AGENTS.md) — owns Rust/Tauri core paths.
- [Claude frontend task](docs/agent-workstreams/claude-frontend-shell.md)
- [Codex native-shell task](docs/agent-workstreams/codex-native-shell.md)

Both agents must work on separate branches, follow the shared IPC contract and open pull requests. Neither agent should push directly to `main` or merge its own PR.

## Existing Python prototype (preserved)

The root-level `meshops/` package is the earlier Phase 1/2 proof of concept. It contains useful reference implementations for:
- Basic local diagnostics and network inspection.
- Bounded private-subnet discovery and service clues.
- Device sightings and event history.
- Evidence-labelled logical topology.
- Read-only UniFi inventory enrichment.
- Local browser dashboard and SQLite persistence.

It is not the target production architecture. Keep it intact while native feature parity and a migration plan are developed. Do not introduce new core runtime dependencies on Python, NetAlertX, Nmap, Docker or UTM.

## Safety, privacy and quality

- Read-only and passive inspection by default.
- Require explicit ownership/authorisation confirmation for network discovery.
- Bound target scope, rate, concurrency and duration; support cancellation.
- Do not scan public ranges or bypass segmentation/client isolation.
- Do not implement deauthentication, credential guessing, stealth or exploit execution.
- Do not automatically block a device merely because it is unfamiliar.
- Any router-mutating action requires a dedicated reviewed design, documented API support, explicit confirmation, rollback/expiry and audit logging.
- Never commit credentials, tokens, private keys or real private network inventories.
- Distinguish measurements, observations, hypotheses and confirmed findings.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md), then the relevant agent instructions and task brief. Use a focused feature branch and pull request.

## Licence

No licence has been selected yet. Until one is added, the repository remains proprietary by default. Do not assume permission to redistribute or relicense the project.
