# Claude Code instructions — MeshOps

Read `AGENTS.md`, `docs/architecture/native-platform.md`, `docs/contracts/desktop-ipc-v1.md`, and `docs/agent-workstreams/claude-frontend-shell.md` before starting.

## Your assigned ownership
You own the **React + TypeScript user experience** for the initial native desktop shell.

Primary ownership:
- `apps/desktop/src/**`
- `apps/desktop/index.html`
- `apps/desktop/vite.config.ts`
- `apps/desktop/tsconfig*.json`
- `apps/desktop/package.json`
- UI-specific tests and assets under `apps/desktop/`

Do not edit:
- `apps/desktop/src-tauri/**`
- `crates/**`
- root Cargo workspace files
- Rust command implementations
- the Python prototype

If a required backend command is not available, implement the typed frontend bridge against the IPC contract and provide a mock/demo adapter for UI development. Do not invent an IPC command or modify Rust to make the UI work.

## Required user experience
Build a professional, accessible, responsive network-operations desktop UI:
- Overview
- Network discovery and device inventory
- Speed Lab
- Diagnostics
- Security findings (evidence-based placeholders only until engine support lands)
- Network topology
- Reports/history
- Settings and permissions

Support at least two UX levels:
- Guided Mode for non-specialists.
- Analyst Mode for detailed measurements, raw evidence and diagnostic context.

The UI must clearly label mock/demo data. Do not present mocked data as live readings.

## API contract
The canonical contract is `docs/contracts/desktop-ipc-v1.md`. Create typed frontend wrappers that match it exactly. Use a single bridge module so future IPC changes do not leak throughout components.

## Branch and pull request
Create a branch named `claude/frontend-shell` (or a unique suffix if it already exists), commit only your assigned paths, and open a PR into `main`. Include screenshots, accessibility notes, test results and a list of commands the backend must expose.

Do not merge the PR. Do not modify the Codex-owned files.
