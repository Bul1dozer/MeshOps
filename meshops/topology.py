from __future__ import annotations

from typing import Any


def _feature_text(device: dict[str, Any]) -> str:
    features = device.get("features") or []
    if isinstance(features, dict):
        features = list(features.keys()) + [str(v) for v in features.values()]
    if not isinstance(features, list):
        features = [str(features)]
    return f"{device.get('model') or ''} {device.get('name') or ''} {' '.join(map(str, features))}".lower()


def _infra_kind(device: dict[str, Any]) -> str:
    text = _feature_text(device)
    if any(term in text for term in ("gateway", "router", "udm", "uxg", "usg")):
        return "gateway"
    if any(term in text for term in ("switch", "switching")):
        return "switch"
    if any(term in text for term in ("access point", "wireless", "uap", "u6", "u7", "uap")):
        return "access_point"
    return "network_device"


def _uplink_references(uplink: Any) -> list[str]:
    """Extract only explicit parent references from the controller's uplink object."""
    if not isinstance(uplink, dict):
        return []
    reference_keys = {
        "deviceid", "parentdeviceid", "parentid", "macaddress", "parentmacaddress",
        "parentdevicemacaddress", "devicemacaddress", "name", "parentdevicename",
        "devicename", "parentname",
    }
    references: list[str] = []
    def walk(value: Any, parent_context: bool = False) -> None:
        if isinstance(value, dict):
            for key, child in value.items():
                key_norm = str(key).replace("_", "").lower()
                context = parent_context or "parent" in key_norm or key_norm == "uplink"
                if isinstance(child, (str, int)) and (key_norm in reference_keys or context and key_norm in {"id", "mac", "name"}):
                    references.append(str(child).strip().lower())
                elif isinstance(child, (dict, list)):
                    walk(child, context)
        elif isinstance(value, list):
            for child in value:
                walk(child, parent_context)
    walk(uplink)
    return [ref for ref in references if ref]


def build_topology(
    overview: dict[str, Any],
    snapshot: dict[str, Any] | None,
    unifi_inventory: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build an evidence-labelled logical topology, not an invented physical map."""
    gateway_ip = overview.get("gateway")
    network = (snapshot or {}).get("network") or overview.get("network")
    nodes: list[dict[str, Any]] = [
        {"id": "internet", "name": "Internet", "kind": "internet", "layer": 0, "detail": "External network", "source": "Logical root"},
        {"id": "lan-segment", "name": network or "Local network", "kind": "segment", "layer": 2, "detail": "Observed local subnet", "source": "Active interface"},
    ]
    edges: list[dict[str, Any]] = []
    gateway_node = {"id": "gateway", "name": "Default gateway", "kind": "gateway", "layer": 1, "detail": gateway_ip or "Gateway not detected", "source": "Local routing table"}
    nodes.append(gateway_node)
    edges.extend([
        {"from": "internet", "to": "gateway", "kind": "logical", "evidence": "Default route relationship"},
        {"from": "gateway", "to": "lan-segment", "kind": "logical", "evidence": "Local subnet route"},
    ])

    infrastructure = (unifi_inventory or {}).get("infrastructure", [])
    clients = (unifi_inventory or {}).get("clients", [])
    infra_by_ref: dict[str, str] = {}
    infra_nodes: list[dict[str, Any]] = []
    for device in infrastructure:
        mac = (device.get("mac") or "").lower()
        ip = device.get("ip")
        device_id = str(device.get("id") or mac or ip or device.get("name") or "").strip()
        if not device_id:
            continue
        node_id = f"unifi:{device_id}"
        kind = _infra_kind(device)
        if gateway_ip and ip == gateway_ip:
            gateway_node.update({"name": device.get("name") or "UniFi gateway", "detail": f"{ip} · {device.get('model') or 'Gateway'}", "source": "UniFi adopted-device inventory"})
            node_id = "gateway"
        else:
            infra_nodes.append({
                "id": node_id, "name": device.get("name") or "UniFi infrastructure",
                "kind": kind, "layer": 3,
                "detail": " · ".join(v for v in [device.get("model"), device.get("ip"), device.get("state")] if v) or "Managed infrastructure",
                "source": "UniFi adopted-device inventory", "mac": mac or None, "device_id": device.get("id"),
                "uplink": device.get("uplink"), "detail_available": device.get("detail_available", False),
            })
        for ref in (device_id.lower(), mac, (device.get("name") or "").lower(), (ip or "").lower()):
            if ref:
                infra_by_ref[ref] = node_id

    nodes.extend(infra_nodes)
    parent_edges: set[tuple[str, str]] = set()
    for node in infra_nodes:
        uplink_refs = _uplink_references(node.get("uplink"))
        parent = next((infra_by_ref[ref] for ref in uplink_refs if ref in infra_by_ref and infra_by_ref[ref] != node["id"]), None)
        if parent:
            parent_edges.add((parent, node["id"]))
            edges.append({"from": parent, "to": node["id"], "kind": "physical_candidate", "evidence": "Parent reference reported by UniFi device uplink details"})
        else:
            edges.append({"from": "lan-segment", "to": node["id"], "kind": "membership", "evidence": "Adopted on this UniFi site; exact upstream parent not resolved"})

    local_devices = (snapshot or {}).get("devices", [])
    seen_keys: set[str] = set()
    combined = list(local_devices)
    for client in clients:
        combined.append({
            "ip": client.get("ip"), "mac": client.get("mac"), "name": client.get("name"),
            "type": client.get("type") or "UniFi connected client", "vendor": None,
            "source": "UniFi Network API", "identification_confidence": client.get("identification_confidence", "medium"),
        })

    endpoint_count = 0
    for device in combined:
        ip = device.get("ip")
        mac = str(device.get("mac") or "").lower()
        if gateway_ip and ip == gateway_ip:
            continue
        mac_key = f"mac:{mac}" if mac else None
        ip_key = f"ip:{ip}" if ip else None
        if (mac_key and mac_key in seen_keys) or (ip_key and ip_key in seen_keys):
            continue
        key = mac or ip
        if not key:
            continue
        if mac_key:
            seen_keys.add(mac_key)
        if ip_key:
            seen_keys.add(ip_key)
        # Do not duplicate a UniFi infrastructure node in the endpoint layer.
        if any((infra.get("mac") and infra.get("mac") == mac) or (infra.get("ip") and infra.get("ip") == ip) for infra in infrastructure):
            continue
        endpoint_count += 1
        node_id = f"client:{key}"
        label = device.get("label") or device.get("name") or device.get("vendor") or "Unidentified device"
        extra = [v for v in [ip, device.get("vendor"), device.get("type")] if v]
        nodes.append({
            "id": node_id, "name": label, "kind": "client", "layer": 4,
            "detail": " · ".join(map(str, extra)) or "Discovered endpoint",
            "source": device.get("source") or "Local discovery", "mac": mac or None,
            "confidence": device.get("identification_confidence", "low"),
        })
        edges.append({"from": "lan-segment", "to": node_id, "kind": "membership", "evidence": "Observed on the authorised local subnet"})

    warnings = [
        "Topology is evidence-labelled. A LAN membership edge does not mean a direct cable or Wi-Fi association was verified.",
        "Exact client-to-access-point and switch-port relationships are shown only when the connected controller API explicitly supplies them.",
        "Unmanaged switches are usually transparent and may not appear as independently addressable devices.",
    ]
    if not infrastructure:
        warnings.append("No UniFi infrastructure inventory was supplied. Configure the read-only UniFi API to enrich the topology with adopted gateways, switches and access points.")
    return {
        "network": network,
        "captured_at": (snapshot or {}).get("captured_at"),
        "nodes": nodes,
        "edges": edges,
        "summary": {
            "infrastructure": len(infra_nodes) + (1 if gateway_node.get("source") == "UniFi adopted-device inventory" else 0),
            "endpoints": endpoint_count,
            "relationships": len(edges),
        },
        "warnings": warnings,
    }
