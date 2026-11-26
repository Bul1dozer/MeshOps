# MeshOps changelog

## 0.2.0 — Phase 2

- Renamed the product and Python package from NetSentinel to MeshOps.
- Added bounded private-subnet device discovery using Nmap host discovery when available, otherwise ARP cache, plus mDNS and SSDP/UPnP service clues.
- Added device identity enrichment and confidence notes; identity remains an estimate, not proof of ownership.
- Added UniFi read-only client and adopted-infrastructure inventory, with optional adopted-device detail reads for uplink metadata.
- Added a logical topology view that distinguishes LAN membership from controller-reported parent/uplink relationships.
- Added persistent device sighting history, new-device events, event acknowledgement and optional browser notifications.
- Added a local-first/hybrid access foundation and backward compatibility with Phase 1 NetSentinel data/configuration.
- Kept all router enforcement, client blocking, pausing, QoS, VLAN changes and traffic shaping out of this release.
