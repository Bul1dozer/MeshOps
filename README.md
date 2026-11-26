# MeshOps — Phase 2 Network Intelligence

**MeshOps** is a local-first network operations application for macOS, with a responsive web dashboard that can also be opened from authorised browsers on other platforms. Phase 2 adds enriched discovery, a logical network topology view, device sighting history and new-device events.

> **Scope:** MeshOps is an observation and inventory tool in this release. It does not block, pause, deauthenticate, rate-limit, change VLANs, reconfigure routers or alter QoS. Network discovery must be explicitly authorised by the operator.

## Phase 2 capabilities

- Responsive installable web dashboard and optional macOS desktop window.
- Local FastAPI agent; localhost-only by default, with token-gated private-network access as an optional hybrid mode.
- One-click diagnostics carried forward from Phase 1.
- Bounded private IPv4 host discovery: Nmap `-sn` (no port scan) when available; otherwise the local ARP cache.
- mDNS service browsing for common local service types (AirPlay, RAOP, printers, Google Cast, SMB, device-info, HomeKit, HTTP and SSH).
- SSDP/UPnP M-SEARCH discovery with short time limits. UPnP descriptions are fetched only when the responder's literal IPv4 address is inside the authorised active subnet.
- Device enrichment from names, local MAC-vendor hints, advertised services and UPnP device descriptions. Confidence is an estimate, not proof of owner or identity.
- UniFi read-only inventory for connected clients and adopted infrastructure. Phase 2 optionally reads the documented adopted-device detail endpoint to retrieve uplink information where exposed by the installed Network API version.
- Evidence-labelled topology: logical LAN membership is distinguished from controller-reported uplink relationships. Unknown physical relationships are not invented.
- SQLite device sighting history and new-device events. The first scan creates a baseline; first-seen devices on later scans generate events.
- Acknowledgeable event centre and optional browser notifications after the user grants browser permission.
- Local audit records for discovery, topology refreshes and event acknowledgement.

## What device discovery can and cannot identify

MeshOps can combine several sources:

| Source | Information it may reveal |
|---|---|
| Nmap host discovery | Live host, IPv4, MAC and local vendor database hint; reverse name when returned |
| ARP cache | Recently resolved IPv4-to-MAC mappings visible to this computer |
| mDNS | Advertised service type, instance name, service port and selected TXT metadata |
| SSDP/UPnP | Responder IP, advertised service/server and, when safely retrievable, friendly name, manufacturer and model |
| UniFi Network API | Controller client inventory and adopted UniFi APs, switches and gateways; device uplink metadata where returned |

This is not omniscient network inventory. Devices on other VLANs/subnets need an authorised data source for those scopes. Client isolation, sleeping hosts, multicast filtering, firewall rules and randomised/private MAC addresses affect visibility. An unmanaged switch is normally transparent and may not appear as a host. MeshOps does not bypass segmentation or client isolation.

### Topology semantics

The topology view uses these relationship types:

- **Logical route/subnet relationship:** Derived from the active default route and local subnet.
- **LAN membership:** A device was observed on the scanned subnet. This is not proof of a direct cable or Wi-Fi association.
- **UniFi uplink candidate:** A parent reference was explicitly returned by a UniFi adopted-device detail record and matched to another known adopted device.

A client-to-access-point association or switch-port mapping is only drawn if the connected controller API supplies a sufficiently clear relation. Otherwise, MeshOps shows the device as an endpoint on the LAN segment.

## Requirements

- Python 3.11 or newer.
- macOS recommended for the first deployment. Linux is partially supported by the local network inspection routines. The browser dashboard is platform-neutral.
- Optional Nmap for broader host discovery: `brew install nmap`.
- Python `zeroconf` dependency (installed from `requirements.txt`) for mDNS discovery.
- UniFi Network API key, site ID and documented base URL for controller enrichment.

## Quick start — macOS

Extract the archive, open Terminal and enter the project directory:

```bash
cd ~/Applications/MeshOps
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
cp .env.example .env
python -m meshops
```

Open <http://127.0.0.1:8765>.

For a macOS desktop window:

```bash
python -m pip install -e '.[desktop]'
python -m meshops.desktop
```

Or use the launch scripts:

```bash
chmod +x scripts/start-macos.command scripts/start-macos-desktop.command
./scripts/start-macos.command
```

The desktop shell is a development launcher. A signed and notarised `.app` installer is not included in this source release.

## Authorised discovery workflow

1. Navigate to **Device inspector**.
2. Confirm that you own or have explicit permission to inspect the active network.
3. Leave the CIDR blank to use the detected active subnet, or enter a private IPv4 subnet that overlaps the Mac's active network.
4. Select **Scan network**.
5. Review devices, service clues and confidence. Mark known devices Trusted or Production only after confirming their purpose.
6. Visit **Alerts & events**. The first scan forms the baseline; subsequent scans can generate new-device events.
7. Visit **Topology** and select **Build topology**. Configure UniFi for adopted-device and uplink enrichment.

The target is constrained to a private IPv4 range no larger than `/24` that overlaps the active interface subnet. Nmap runs `-sn` host discovery only. It does not execute port scans or vulnerability scripts.

## UniFi read-only integration

1. Open the UniFi Network application and navigate to **Network → Integrations** to view the API documentation for the installed Network version.
2. Create an API key following the official Ubiquiti instructions. Use the least privilege that can read connected clients and adopted devices.
3. Set the following in the local `.env` file:

```dotenv
UNIFI_BASE_URL=https://YOUR-UNIFI-CONSOLE/proxy/network/integration
UNIFI_SITE_ID=YOUR_SITE_ID
UNIFI_API_KEY=YOUR_API_KEY
UNIFI_VERIFY_TLS=true
```

For supported UniFi Cloud Connector deployments, use the documented connector URL form from Ubiquiti's current API guide. Confirm console firmware requirements in the official documentation.

MeshOps reads:

- `GET /v1/sites/{siteId}/clients`
- `GET /v1/sites/{siteId}/devices`
- `GET /v1/sites/{siteId}/devices/{deviceId}` (bounded detail reads, maximum 60 adopted devices per topology refresh)

The device details endpoint documents an `uplink` object describing the adopted device's connection to a parent device. MeshOps only creates a parent relationship when a returned reference can be matched to another device in the same inventory. If the installed API version omits the fields, the topology remains logical and labels that limitation.

Credentials are read by the local service from `.env`; they are never sent to the browser or written to the audit log. Do not paste API keys into chat, screenshots or source control. Keep TLS verification enabled.

## Hybrid access

Default mode binds only to `127.0.0.1`. To intentionally provide access over a trusted private network or Tailscale, set:

```dotenv
MESHOPS_BIND=0.0.0.0
MESHOPS_PORT=8765
MESHOPS_ACCESS_TOKEN=REPLACE_WITH_A_LONG_RANDOM_SECRET
```

Generate a token using:

```bash
python3 -c 'import secrets; print(secrets.token_urlsafe(40))'
```

The browser agent sends the token in the `X-MeshOps-Token` header and stores it in tab-scoped `sessionStorage`. This is a basic access gate, not a full identity or role-management system. For remote use, put the agent behind Tailscale Serve or another authenticated TLS proxy. Do not port-forward the agent directly to the public internet. Do not use unencrypted remote HTTP over an untrusted network.

### Backwards compatibility

MeshOps accepts legacy `NETSENTINEL_BIND`, `NETSENTINEL_PORT`, `NETSENTINEL_ACCESS_TOKEN` and `NETSENTINEL_DB` environment variables as fallback values. If the default legacy database `~/.netsentinel/netsentinel.db` exists and no new database path is configured, MeshOps will reuse it. New installations use `~/.meshops/meshops.db`.

## Events and notifications

- No background network scan is scheduled in Phase 2.
- Each authorised discovery run records a snapshot and updates device first/last-seen history.
- The initial snapshot creates the baseline without generating one alert per existing host.
- A device not seen in previous snapshots creates a `new_device` event on subsequent scans.
- Browser notifications are optional and require the user to grant browser permission.
- The event list persists locally and can be acknowledged by an operator.

Device sightings use MAC as the preferred identity key, falling back to IP when a MAC is not visible. MAC randomisation can therefore cause a familiar device to appear as new. Always verify before treating a discovery event as an access violation.

## Local data and privacy

- SQLite data defaults to `~/.meshops/meshops.db`.
- No telemetry is sent to MeshOps or any hosted service.
- No packet payloads or browsing contents are captured.
- mDNS/SSDP discovery is local multicast and limited to the explicitly authorised active private subnet.
- UPnP description requests are limited to literal IPv4 responder addresses within that subnet; DNS hostnames and redirects are not followed.
- UniFi credentials stay local to the service process.

## Tests

```bash
python -m unittest discover -s tests -v
```

## Current boundaries and next phases

- **Phase 2 (this release):** Topology enrichment, mDNS/SSDP device identification, sighting history and new-device events.
- **Phase 3:** Router enforcement only after the exact UniFi console, firmware, API schema and least-privilege permissions are verified. Any control action needs explicit confirmation, expiry/rollback, protected-device guardrails and an audit record.
- **Phase 4:** QoS/traffic prioritisation and a livestream profile, with measured WAN capacity and passive monitoring.
- **Packaging:** Signed macOS application, Windows package and properly authenticated managed web deployment.

## Official references

- [Getting started with the Official UniFi API](https://help.ui.com/hc/en-us/articles/30076656117655-Getting-Started-with-the-Official-UniFi-API)
- [UniFi Network API developer documentation](https://developer.ui.com/network/)
- [List adopted UniFi devices](https://developer.ui.com/network/v10.6.102/getadopteddeviceoverviewpage)
- [Get adopted device details (including uplink state)](https://developer.ui.com/network/v11.0.97/getadopteddevicedetails)
- [python-zeroconf](https://github.com/python-zeroconf/python-zeroconf)
