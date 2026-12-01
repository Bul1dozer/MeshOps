# AGENTS.md — MeshOps engineering instructions

## Product direction
MeshOps is an independent, local-first, cross-platform network intelligence and operations application. The production target is a Tauri 2 desktop app with a React + TypeScript UI and a Rust core. Do not add NetAlertX, Nmap, Docker, UTM, Python, or another desktop application as a runtime dependency. Third-party protocol specifications, libraries, and optional router APIs may be used where appropriate; the installed user experience must remain one MeshOps application.

The existing root-level Python package (`meshops/`, `pyproject.toml`, `requirements.txt`) is a Phase 1/2 prototype and reference implementation. Preserve it during the foundation migration. Do not expand it as the production architecture and do not delete it without an explicit migration issue.

## Product principles
- Local-first: core diagnostics and inventory work without a cloud account.
- Privacy by default: no telemetry, packet payload capture, or external sharing unless the user explicitly opts in.
- Permission-aware: explain and request OS/network permissions before operations that require them.
- Safe by design: passive/read-only inspection is the default; disruptive or router-mutating actions require explicit authorisation, confirmation, safeguards, expiry/rollback, and audit records.
- Evidence before conclusions: distinguish measurements, observations, hypotheses, and confirmed findings.
- Cross-platform: macOS first, Windows supported by architecture; avoid macOS-only assumptions in shared Rust crates.
- No shelling out to standalone scanners as a core runtime dependency. Implement first-party functionality or use vetted Rust libraries. OS-native APIs are acceptable behind platform adapters.
- Never invent device identities, topology links, severity, or performance conclusions.

## Repository layout target
- `apps/desktop/`: React + TypeScript UI and Tauri desktop application.
- `apps/desktop/src-tauri/`: Tauri runtime, app capabilities, command registration, platform integration boundary.
- `crates/meshops-domain/`: shared domain models and contracts.
- `crates/meshops-engine/`: diagnostics/discovery orchestration abstractions and result types.
- `crates/meshops-storage/`: local persistence abstractions and migrations.
- `docs/`: architecture, ADRs, threat model, test strategy, API contracts and operator guides.
- Existing Python prototype remains at repository root until an explicit migration plan is approved.

## Agent collaboration rules
- Read `docs/architecture/native-platform.md`, `docs/contracts/desktop-ipc-v1.md`, and your assigned workstream brief before coding.
- Work only on your assigned paths. If a shared file must change, explain why in the PR and coordinate before editing.
- Never push directly to `main`. Create a focused branch and open a pull request.
- Do not merge your own PR.
- Do not rewrite or force-push another agent's branch.
- Do not commit secrets, API keys, tokens, local network credentials, real device identifiers, or personal data.
- Keep changes small and reviewable. Include tests and update docs where relevant.
- Do not claim a command, diagnostic, permission flow, or platform is supported unless implemented and tested.
- If the contract is insufficient, open an issue or propose a contract change before silently diverging.

## Quality gates
- Format and lint Rust and TypeScript.
- Add unit tests for domain logic and validation.
- Add tests for errors and permission-denied paths.
- Keep network operations bounded, cancellable, observable, and rate-limited.
- Do not scan public address ranges. Network discovery must require an explicit authorised target scope.
- Do not implement Wi-Fi deauthentication, credential guessing, exploit execution, or stealth/evasion features.
- Never capture or store packet payloads by default.
- Do not automatically block devices merely because they are unfamiliar.
- Platform-specific capabilities must be behind typed adapters and feature detection.

## Definition of done
A task is complete only when:
1. The implementation matches its issue scope.
2. Tests and format/lint checks pass (or an exact blocker is documented).
3. No secrets or local machine configuration are included.
4. Documentation and screenshots/demo notes are updated where useful.
5. The PR describes design choices, limitations, permissions, test evidence, and follow-up work.
