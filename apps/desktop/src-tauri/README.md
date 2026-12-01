# Native desktop foundation

The desktop runtime is a Tauri 2 application backed by the workspace crates. Keep UI implementation and its package/build configuration in the frontend workstream under `apps/desktop/`.

## Prerequisites

- Rust stable (MSRV 1.85; Rust 2024 edition)
- Node.js and npm for the React frontend
- Tauri platform prerequisites for the host OS (WebView2 on Windows, WebKitGTK on Linux, and Xcode command-line tools on macOS)

From the repository root:

```sh
cargo test --workspace
cargo tauri dev --manifest-path apps/desktop/src-tauri/Cargo.toml
```

The Tauri configuration starts the frontend with `npm run dev --prefix ..` and expects the frontend build at `apps/desktop/dist`. Those UI files are maintained by the frontend workstream.

For a macOS bundle, run `cargo tauri build --manifest-path apps/desktop/src-tauri/Cargo.toml` on macOS with the Tauri CLI installed. Windows builds should be run on Windows with WebView2 installed; the shared domain, engine, and storage crates avoid macOS-only APIs. The application bundle is not signed or notarised by this foundation.

## Foundation boundaries

The command layer exposes IPC v1 names and typed error envelopes. Host/interface inspection, diagnostics, device inventory, topology, event history, and preferences return `not_available` until real adapters and persistence-backed implementations exist. No measurements or network entities are synthesized. SQLite is initialized beneath Tauri's per-application data directory and uses versioned migrations. Network scope validation is available in `meshops-engine` but is not used to start scans by itself.
