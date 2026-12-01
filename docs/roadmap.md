# MeshOps Product Roadmap

## Direction
Build one independent, local-first application with its own UI, discovery, diagnostics, inventory, analysis, reporting and administration workflows. Third-party applications such as NetAlertX and Nmap may inform feature research but are not runtime dependencies.

## Foundation milestone
- Tauri 2 desktop shell.
- React + TypeScript frontend.
- Rust domain and engine crates.
- SQLite local persistence.
- Typed IPC contract.
- macOS-first, Windows-compatible platform abstractions.
- Reproducible CI and contributor workflows.

## Core Network Intelligence
- Interface and route inventory.
- IPv4/IPv6 local device discovery.
- MAC vendor/hostname/service clues with provenance and confidence.
- Device history and trust labels.
- Evidence-based logical topology.
- Optional direct router/controller adapters.

## Diagnostics and Speed Lab
- Ping, latency distributions, loss and jitter.
- Traceroute and route timing.
- DNS performance and resolver diagnostics.
- TCP connect and TLS handshake timings.
- HTTP response timing.
- Path MTU discovery.
- Internet, LAN and private-server throughput testing.
- Loaded latency and bufferbloat-style analysis.
- Reproducible reports with endpoint, bytes, duration and confidence.

## Security and exposure analysis
- Authorised port and service inventory.
- TLS/certificate inspection.
- Router and wireless configuration observations.
- Firmware/version inventory and vulnerability-feed correlation.
- Evidence-based findings with clear confidence and remediation context.
- No exploit execution, credential guessing, stealth or disruptive scanning.

## Administration
- Optional vendor adapters (UniFi first).
- Device trust and grouping.
- Router-enforced pause/block/unblock only when supported by documented APIs.
- Expiring restrictions, confirmation, rollback and audit.
- QoS and traffic-priority workflows where supported.

## Livestream operations
- Production device profiles and allowlist protection.
- Streaming endpoint health checks.
- Upload headroom and bitrate monitoring.
- Alerts for loss, jitter, latency and device disconnects.
- Low-impact monitoring profile for live services.

## Multi-site/hybrid
- Optional MeshOps central hub and authenticated collectors.
- Local collection continues during WAN outages.
- Encrypted synchronisation of metadata and measurements.
- No assumption that Layer-2 discovery crosses routed VPNs.
