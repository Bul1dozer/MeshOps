# MeshOps Architecture — Phase 2

## 1. Product boundaries

MeshOps is a local-first network operations application with a responsive browser UI, optional desktop shell and optional private remote access.

### In scope
- Local interface, route, Wi-Fi and network health diagnostics.
- Explicitly authorised private IPv4 host discovery limited to `/24` or smaller within the active subnet.
- mDNS and SSDP/UPnP service discovery on that same authorised local subnet.
- Local device identity clues, MAC-vendor hints, service metadata, model/manufacturer observations and confidence labels.
- Official UniFi read-only client, adopted device and adopted-device detail inventory.
- Evidence-labelled logical and controller-reported topology.
- Device sightings, first/last-seen history, first-seen events and operator acknowledgement.
- Optional browser notifications, triggered by explicit user-initiated scans.

### Out of scope
- Device block/pause/unblock, deauthentication or wireless disruption.
- Router configuration, VLAN changes, QoS, rate limits or traffic shaping.
- Port scans, vulnerability scripts, exploit testing or password checks.
- Continuous packet capture or payload inspection.
- Automatic attribution of a device to a specific person.
- Background discovery schedules in Phase 2.

## 2. Architecture

```mermaid
flowchart TB
  Browser[Responsive browser / PWA]
  Desktop[Optional macOS desktop shell]
  API[MeshOps FastAPI local agent]
  Diag[Diagnostics]
  Discovery[Bounded host discovery]
  Services[mDNS and SSDP discovery]
  UniFi[Official UniFi read-only adapter]
  Topology[Evidence-labelled topology builder]
  Events[Device sighting and event engine]
  Store[(Local SQLite database)]
  OS[macOS / Linux network utilities]
  Controller[UniFi Network application]

  Browser --> API
  Desktop --> API
  API --> Diag
  API --> Discovery
  API --> Services
  API --> UniFi
  API --> Topology
  API --> Events
  API --> Store
  Diag --> OS
  Discovery --> OS
  Services --> OS
  UniFi --> Controller
  Events --> Store
  Topology --> Store
```

## 3. Deployment modes

### Local mode (default)
- Agent binds to `127.0.0.1:8765`.
- UI and API remain on the Mac that performs discovery.
- SQLite database defaults to `~/.meshops/meshops.db`.

### Hybrid/private access mode
- Agent can bind to a private interface only when a strong `MESHOPS_ACCESS_TOKEN` is configured.
- Remote browser requests must include `X-MeshOps-Token`.
- Prefer Tailscale Serve or another authenticated TLS reverse proxy.
- No direct public internet port forwarding.
- The current token model is not a full SSO/RBAC solution; that is a later architecture gate.

## 4. Discovery data flow

1. Determine active interface, IPv4, gateway, mask and network.
2. Require explicit user confirmation that the network is owned or the scope is authorised.
3. Validate private IPv4, maximum `/24`, overlap with active subnet.
4. Use Nmap `-sn` host discovery where installed; otherwise use the current ARP cache.
5. Browse a bounded list of common mDNS service types using `python-zeroconf`.
6. Send one bounded SSDP M-SEARCH on the selected local IPv4 interface.
7. If an SSDP responder supplies a literal IPv4 `LOCATION` inside the authorised subnet, optionally fetch a small UPnP device description. Hostname-based locations and redirects are not followed.
8. Merge records by observed IPv4 address, preserving source/service clues and confidence metadata.
9. Persist the discovery snapshot and first/last-seen sightings.
10. After the initial baseline, create an event for each identity key first observed in a later scan.

No port scan or vulnerability-script execution is performed.

## 5. Device identity model

Identity sources are clues with different strengths:
- MAC address and OUI/vendor hint from Nmap's local database.
- Reverse hostname, when host discovery returns one.
- mDNS instance name, advertised service type, service port and selected TXT fields.
- SSDP server/service type and a bounded in-subnet UPnP description.
- UniFi client and adopted-device inventory.

`identification_confidence` represents how much descriptive evidence is available. It does not represent proof of ownership or authorisation. MAC randomisation can create new identity keys; IP-only records may be less stable.

## 6. Topology model

Nodes are grouped into logical layers: Internet, default gateway, local subnet, adopted UniFi infrastructure and discovered endpoints.

Edges are evidence-labelled:
- `logical`: default-route and subnet relationships.
- `membership`: host was observed within the authorised local subnet or adopted on the configured UniFi site.
- `physical_candidate`: the UniFi adopted-device detail response contained a parent reference that matched another inventory device.

MeshOps does not infer an exact physical relationship merely because two devices share a subnet. A client-to-AP or client-to-switch-port edge is not asserted unless that detail becomes available through a documented source.

The official UniFi adopted-device detail endpoint documents an `uplink` object describing the device connection to its parent. The adapter reads this endpoint for at most 60 adopted devices per refresh and resolves references only when they match an ID, MAC, IP or name in the same adopted-device inventory.

## 7. Events and history

SQLite tables:
- `devices`: operator-provided label and trust category keyed by MAC.
- `audit_log`: local action record.
- `device_sightings`: first/last-seen observation keyed by MAC, or IP if MAC is unavailable.
- `network_events`: new-device events and acknowledgement timestamp.
- `discovery_snapshots`: latest and historical discovery result snapshots.

The first discovery snapshot creates a baseline and does not issue a new-device event for every existing host. Subsequent snapshots can generate events for first-seen identity keys. Phase 2 does not schedule discovery in the background.

## 8. UniFi adapter

Read-only endpoints:
- `GET /v1/sites/{siteId}/clients`
- `GET /v1/sites/{siteId}/devices`
- `GET /v1/sites/{siteId}/devices/{deviceId}`

The API key is read from the local process environment and sent in `X-API-Key`. TLS verification is enabled by default. Up to 60 device details are read per topology refresh. API failures degrade topology enrichment but do not prevent a local-only map from being built.

## 9. Security and privacy controls

- Localhost-only by default.
- Explicit ownership/authorisation checkbox in the user flow.
- Strict private IPv4 scope bounds and active subnet overlap validation.
- No port scans, exploit checks or vulnerability scripts.
- SSDP description HTTP fetch constrained to a literal address within the active authorised subnet; redirects disabled; bounded response size and timeout.
- API credentials never returned to the dashboard or audit log.
- No device enforcement endpoints in Phase 2.
- Local event and inventory storage only; no telemetry or packet payload capture.

## 10. Upgrade and compatibility

- Package/import name is `meshops`.
- Environment variables use the `MESHOPS_` prefix.
- Legacy `NETSENTINEL_` environment names remain accepted as fallback values.
- If an existing default Phase 1 database is found at `~/.netsentinel/netsentinel.db` and no new database path is configured, MeshOps reuses it.
- New database path: `~/.meshops/meshops.db`.

## 11. Next design gates

Before any router enforcement in Phase 3:
1. Verify exact UniFi console model, UniFi OS firmware and Network application version.
2. Verify documented API paths and least-privilege permissions for each desired client action.
3. Implement confirmation, timeout/expiry, rollback, protected-device lockout safeguards and audit attribution.
4. Test controls against a non-production test client before any operational network.
5. Keep livestream production devices protected by explicit allowlists and administrator recovery access.
