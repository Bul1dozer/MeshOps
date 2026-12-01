# Workstream: Codex — Rust/Tauri Native Foundation

Agent: Codex  
Branch: `codex/native-shell`  
Issue: Establish the MeshOps Rust workspace, Tauri 2 shell and typed IPC foundation  
Owner paths: root Cargo workspace files, `apps/desktop/src-tauri/**`, `crates/**`, Rust tests and Rust-specific configuration.

## Objective
Establish the native runtime and a minimal, tested Rust backend that exposes the commands in `docs/contracts/desktop-ipc-v1.md`. This is a foundation task, not a request to implement all scanners or router control.

## Required deliverables
1. Cargo workspace and reproducible Rust dependency configuration.
2. Tauri 2 desktop shell under `apps/desktop/src-tauri`.
3. Domain models in `crates/meshops-domain`.
4. Engine interfaces and validation primitives in `crates/meshops-engine`.
5. Storage abstraction and initial SQLite migration in `crates/meshops-storage`.
6. Tauri commands matching the v1 IPC contract. Unimplemented operations must return typed `not_available` results, never fake data.
7. Progress/event plumbing for long-running diagnostic jobs, with cancellation API shape.
8. Local-network permission/error states and platform adapter boundaries.
9. Rust unit tests for scope validation, domain serde contracts, error envelopes and storage migrations.
10. Developer instructions for macOS build/run and Windows cross-platform considerations.

## Safety requirements
- No network discovery beyond explicitly authorised private/local target scopes.
- Do not implement blocking, deauthentication, router mutation, exploit execution, password guessing or stealth.
- Do not add NetAlertX/Nmap/Docker/Python as runtime dependencies.
- No shell-based delegation to external scanners as core functionality.
- Keep platform-specific APIs behind traits/adapters.
- No real network identifiers or credentials in fixtures.

## Acceptance criteria
- `cargo fmt --check` passes.
- `cargo clippy --workspace --all-targets -- -D warnings` passes or exact toolchain blockers are documented.
- `cargo test --workspace` passes.
- Tauri shell builds on macOS target when toolchain is available.
- Command names and JSON shapes match the IPC contract.
- No direct edits to Claude-owned UI paths.

## PR
Open a PR to `main`, title: `feat(core): establish Rust and Tauri foundation`. Link the assigned GitHub issue. Do not merge.
