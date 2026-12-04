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

Tauri starts the frontend with `npm run dev --prefix ..` at `http://localhost:1420` and expects the production build at `apps/desktop/dist`. For a macOS bundle, run `cargo tauri build --manifest-path apps/desktop/src-tauri/Cargo.toml` on macOS with the Tauri CLI installed. Windows builds should be run on Windows with WebView2 installed; the shared domain, engine, and storage crates avoid macOS-only APIs. The application bundle is not signed or notarised by this foundation.

## Foundation boundaries

## Native command availability

| Command | Status | Notes |
| --- | --- | --- |
| `get_app_info` | Implemented | Returns product, version, host platform, and local mode. |
| `get_system_overview` | Implemented with limitations | Reads hostname, OS version, architecture, default-interface address, and gateway where exposed. Network permission is reported as `unsupported` because this adapter does not query or request OS privacy permission. |
| `list_network_interfaces` | Implemented with limitations | Read-only OS interface enumeration. Per-interface metadata depends on platform and driver. |
| `get_network_snapshot` | Implemented with limitations | Captures interface addresses, gateway and DNS values where available. Wi-Fi SSID and radio details remain unavailable. |
| `run_diagnostic` | Placeholder / not available | Enforces explicit authorization and refuses unbindable target scopes; no probes or measurements are fabricated. |
| `cancel_diagnostic` | Placeholder / not available | No diagnostic jobs are started yet. |
| `get_diagnostic_run` | Placeholder / not available | Run history is not yet wired to SQLite. |
| `list_devices` | Placeholder / not available | No discovery adapter exists. |
| `get_topology` | Placeholder / not available | No observations exist to build topology. |
| `list_events` | Placeholder / not available | Event history queries are not yet implemented. |
| `get_preferences` | Placeholder / not available | Preference persistence is not yet implemented. |

The native system adapter is in `crates/meshops-platform` and uses read-only OS metadata APIs through the cross-platform `netdev` library. SQLite is initialized beneath Tauri's per-application data directory and uses versioned migrations. Windows uses the same adapter boundary, but must be validated on a Windows host before being claimed as supported. Network scope validation is available in `meshops-engine` but is not used to start scans by itself.
