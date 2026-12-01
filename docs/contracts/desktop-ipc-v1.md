# MeshOps Desktop IPC Contract v1

Status: Initial shared contract for frontend and Rust shell  
Version: 1.0  
This document is the source of truth for the first desktop UI/backend integration.

## Conventions
- Command names use snake_case.
- JSON object fields use camelCase.
- All commands return a typed success payload or a structured error.
- Long-running operations return a run ID immediately and emit progress events.
- The frontend must not shell out to commands or invoke network protocols directly.
- Backend commands must validate input and permissions independently of UI state.

## Error envelope
```json
{
  "code": "permission_denied",
  "message": "Local network access has not been granted.",
  "details": null,
  "retryable": false
}
```
Known codes: `permission_denied`, `invalid_scope`, `unsupported_platform`, `not_available`, `cancelled`, `timeout`, `network_error`, `storage_error`, `internal_error`.

## Commands

### get_app_info
Returns:
```json
{ "name": "MeshOps", "version": "0.1.0-dev", "platform": "macos", "mode": "local" }
```

### get_system_overview
Returns current host summary:
```json
{
  "hostname": "example-host",
  "platform": "macos",
  "osVersion": "version-string",
  "architecture": "aarch64",
  "activeInterfaceId": "en0",
  "localIpv4": "192.0.2.10",
  "defaultGateway": "192.0.2.1",
  "networkPermission": "granted"
}
```
Use synthetic values in fixtures. Never check real local values into source.

### list_network_interfaces
Returns an array of:
```json
{
  "id": "en0",
  "name": "Wi-Fi",
  "kind": "wifi",
  "macAddress": null,
  "ipv4Addresses": ["192.0.2.10/24"],
  "isUp": true,
  "isDefaultRoute": true,
  "mtu": 1500
}
```
Kinds: `wifi`, `ethernet`, `loopback`, `vpn`, `other`.

### get_network_snapshot
Returns a point-in-time local snapshot:
```json
{
  "capturedAt": "RFC3339 timestamp",
  "interfaces": [],
  "defaultGateway": null,
  "dnsServers": [],
  "wifi": null
}
```
Wi-Fi object is optional and platform-specific; use explicit null/unsupported status instead of invented data.

### run_diagnostic
Input:
```json
{
  "profile": "quick",
  "target": null,
  "authorised": true
}
```
Profiles: `quick`, `full`, `internet`, `lan`. Target is optional and must be validated against the active local/private scope. The initial backend may return a clear `not_available` result for not-yet-implemented probes; it must not fabricate measurements.

Returns:
```json
{ "runId": "uuid", "status": "queued", "startedAt": "RFC3339 timestamp" }
```

### cancel_diagnostic
Input: `{ "runId": "uuid" }`  
Returns: `{ "runId": "uuid", "status": "cancelling" }`

### get_diagnostic_run
Input: `{ "runId": "uuid" }`  
Returns the run status, measurements, findings and evidence references.

### list_devices
Input: `{ "networkId": null, "trustState": null, "limit": 200, "cursor": null }`  
Returns: `{ "items": [], "nextCursor": null }`.

### get_topology
Returns `{ "nodes": [], "edges": [], "generatedAt": "RFC3339 timestamp" }`. Every edge must include an evidence type and source.

### list_events
Returns persisted diagnostic/device events, newest first, with acknowledgement state.

### get_preferences
Returns non-secret UI and monitoring preferences only.

## Event channels
- `diagnostic://progress`: `{ "runId": "uuid", "stage": "dns", "percent": 35, "message": "Resolving test targets" }`
- `diagnostic://completed`: `{ "runId": "uuid", "status": "completed" }`
- `device://observed`: `{ "deviceId": "stable-local-id", "observedAt": "RFC3339 timestamp" }`
- `network://permission-changed`: `{ "permission": "local_network", "state": "granted" }`

## Frontend requirements
- Keep all IPC calls in one typed bridge module.
- Show loading, empty, unavailable, permission-denied and error states.
- Mark demo fixtures visibly as Demo data.
- Do not infer success from a button click; wait for the command result.
- Long tasks must expose progress and cancellation.
- Do not persist secrets in browser localStorage.

## Contract evolution
Any breaking change requires a contract version update and coordinated PR. Additive fields must be optional until all consumers handle them.
