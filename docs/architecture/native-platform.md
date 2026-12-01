# MeshOps Native Platform Architecture

Status: Proposed foundation baseline  
Target: macOS first, Windows-compatible architecture  
Desktop: Tauri 2 + React + TypeScript  
Core: Rust  
Local persistence: SQLite  
Default operation: local-first; no hosted service required

## Product boundary
MeshOps is the product, not a wrapper around NetAlertX, Nmap, Docker, UTM, Python, Wireshark, or another installed application. It owns the user experience, orchestration, domain models, diagnostic result interpretation, device inventory and local history. It may implement standard protocols and integrate directly with supported router/controller APIs.

External services are only used where the operation inherently requires a remote endpoint (for example, an internet throughput measurement). The UI must disclose the selected endpoint, data volume and whether data leaves the local network.

## Proposed workspace
```text
apps/
  desktop/
    src/                 # React + TypeScript (Claude workstream)
    src-tauri/           # Tauri runtime and Rust command layer (Codex workstream)
crates/
  meshops-domain/        # shared models, validation and result contracts
  meshops-engine/        # diagnostics/discovery orchestration interfaces
  meshops-storage/       # SQLite persistence and migrations
docs/
  architecture/
  contracts/
  agent-workstreams/
```

The existing root Python project is a prototype/reference and remains untouched during the initial native foundation work.

## Layering
1. UI: React routes, components, accessibility and presentation.
2. Desktop bridge: typed Tauri commands/events. No direct shell execution from UI code.
3. Application services: command validation, permission gating, orchestration and cancellation.
4. Domain: interfaces, networks, devices, diagnostics, measurements, findings, events and policies.
5. Engines: protocol implementations and OS-specific probes behind traits.
6. Storage: SQLite repositories and migrations.
7. Platform adapters: macOS and Windows APIs, OS permission checks and interface enumeration.

## Operating modes
- Local: all core processing and persistence take place on the user's computer.
- Hybrid (later): an optional authenticated MeshOps node may exchange metadata/results with a central MeshOps server. It must not require NetAlertX or a third-party discovery application.
- Multi-site (later): collectors discover only their local authorised segments and synchronise structured results over authenticated encrypted channels. Layer-2 discovery does not magically cross routed VPNs.

## Network safety model
- Read-only discovery/diagnostics by default.
- User explicitly confirms ownership or permission for a target scope.
- Validate scope against local/private ranges and the selected interface.
- Bound scan size, rate, timeout, retries and concurrency.
- Cancellation is supported.
- Discovery results are observations, not proof of identity or authorisation.
- No automatic device blocking based on unfamiliarity.
- Router enforcement is isolated behind vendor adapters and requires a separate reviewed feature.
- No deauthentication, password guessing, exploit execution, stealth or persistence features.
- No packet payload capture by default; metadata-only operation is preferred.

## Speed-test design
Separate:
- LAN throughput (between two opted-in MeshOps endpoints).
- Internet throughput (selected, disclosed remote measurement endpoint).
- Private server throughput (owner-operated measurement endpoint).
Report download/upload, idle latency, loaded latency, jitter, loss, direction, test duration, bytes transferred, endpoint and confidence. Do not describe a test as an ISP line-rate certification.

## Device identity and topology
Merge observations from first-party probes and optional official controller integrations. Preserve provenance for each field. MAC vendor is only a manufacturer hint; hostnames and service advertisements are clues. Avoid inferring a person's identity. Distinguish logical subnet membership from a confirmed physical uplink or AP association.

## Core domain types (initial)
- NetworkInterface
- NetworkScope
- DeviceObservation
- DeviceIdentity
- DeviceTrustState
- TopologyNode / TopologyEdge
- DiagnosticProfile
- ProbeProgress
- ProbeResult
- Measurement
- Finding
- EvidenceReference
- PermissionState
- AuditEvent

## Build and distribution
- Reproducible builds.
- Signed/notarised macOS release packages before public distribution.
- Signed Windows installer before public distribution.
- Minimise runtime dependencies; bundle the application and required libraries.
- Store secrets in OS-native credential stores (Keychain / Windows Credential Manager), not source files or plain-text logs.
