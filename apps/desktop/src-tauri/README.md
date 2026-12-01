# Native desktop foundation

The desktop runtime is a Tauri 2 application backed by the workspace crates. Keep UI implementation and its package/build configuration in the frontend workstream under `apps/desktop/`.

The `claude/frontend-shell` branch currently contains no `apps/desktop` UI or npm package. For that reason, `tauri.conf.json` intentionally has no frontend build hooks, dev URL, or frontend distribution path. Do not add a placeholder page or bundle. Once the frontend branch supplies its real package scripts and output directory, coordinate an update to this Tauri configuration. Until then, the native Rust workspace can be checked and tested, but the desktop UI cannot be launched as a usable app.

## Prerequisites

- Rust stable (MSRV 1.85; Rust 2024 edition)
- Node.js and npm once the React frontend is available
- Tauri platform prerequisites for the host OS (WebView2 on Windows, WebKitGTK on Linux, and Xcode command-line tools on macOS)

From the repository root, validate the native workspace:

```sh
cargo test --workspace
```

After the frontend workstream lands its package and build output, use the coordinated Tauri hooks to run `cargo tauri dev --manifest-path apps/desktop/src-tauri/Cargo.toml`. Until then, frontend development and Tauri app packaging are not available. Windows builds should be run on Windows with WebView2 installed; the shared domain, engine, and storage crates avoid macOS-only APIs. The application bundle is not signed or notarised by this foundation.

## Foundation boundaries

The command layer exposes IPC v1 names and typed error envelopes. Host/interface inspection, diagnostics, device inventory, topology, event history, and preferences return `not_available` until real adapters and persistence-backed implementations exist. No measurements or network entities are synthesized. SQLite is initialized beneath Tauri's per-application data directory and uses versioned migrations. Network scope validation is available in `meshops-engine` but is not used to start scans by itself.
