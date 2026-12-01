# Workstream: Claude Code — MeshOps Desktop UX

Agent: Claude Code  
Branch: `claude/frontend-shell`  
Issue: Create the initial React + TypeScript desktop UI shell  
Owner paths: `apps/desktop/src/**`, `apps/desktop/index.html`, `apps/desktop/vite.config.ts`, `apps/desktop/tsconfig*.json`, `apps/desktop/package.json`, UI tests/assets under `apps/desktop/`.

## Objective
Deliver a polished professional desktop interface for MeshOps, with Guided Mode and Analyst Mode, using synthetic demo fixtures where backend commands are not yet implemented.

## Required sections
- Overview
- Discovery / device inventory
- Speed Lab
- Diagnostics
- Security findings (clearly labelled planned/demo until data exists)
- Topology
- Reports/history
- Settings and permissions

## Acceptance criteria
1. React + TypeScript app builds and starts in development mode.
2. Responsive, accessible desktop-first design; keyboard navigation and visible focus states.
3. Professional information hierarchy; no fake live metrics.
4. Single typed IPC bridge module matching `docs/contracts/desktop-ipc-v1.md`.
5. Explicit backend unavailable/permission denied/loading/empty/error states.
6. Demo fixtures are visibly labelled and easy to disable.
7. Guided Mode explains findings in plain language; Analyst Mode exposes exact measurements, units, percentiles, provenance and limitations.
8. Tests cover navigation, error states and core bridge wrappers.
9. Do not edit Rust/Tauri files or shared IPC contract without coordination.

## Deliverables
- `apps/desktop/package.json`, Vite/TypeScript config and UI source.
- UI component/system tokens and navigation.
- Typed IPC bridge.
- Unit/component tests.
- README for frontend development and screenshots.

## PR
Open a PR to `main`, title: `feat(ui): establish MeshOps desktop shell`. Link the assigned GitHub issue. Do not merge.
