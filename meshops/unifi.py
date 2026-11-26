from __future__ import annotations

from typing import Any
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin

import httpx

from .config import settings


class UniFiConfigurationError(RuntimeError):
    pass


def status() -> dict[str, Any]:
    configured = bool(settings.unifi_base_url and settings.unifi_site_id and settings.unifi_api_key)
    return {
        "configured": configured,
        "base_url_set": bool(settings.unifi_base_url),
        "site_id_set": bool(settings.unifi_site_id),
        "api_key_set": bool(settings.unifi_api_key),
        "mode": "Official UniFi Network API",
        "note": "Read-only connected-client and adopted-infrastructure inventory. Device detail reads are used in Phase 2 to discover uplink relationships where the installed API exposes them.",
    }


def _extract_payload_data(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, dict) and isinstance(payload.get("data"), list):
        return [item for item in payload["data"] if isinstance(item, dict)]
    return []


def list_inventory(include_device_details: bool = False) -> dict[str, Any]:
    if not (settings.unifi_base_url and settings.unifi_site_id and settings.unifi_api_key):
        raise UniFiConfigurationError("Configure UNIFI_BASE_URL, UNIFI_SITE_ID and UNIFI_API_KEY in the local .env file first.")

    base = settings.unifi_base_url.rstrip("/") + "/"
    headers = {"Accept": "application/json", "X-API-Key": settings.unifi_api_key}
    client_url = urljoin(base, f"v1/sites/{settings.unifi_site_id}/clients?limit=100&offset=0")
    device_url = urljoin(base, f"v1/sites/{settings.unifi_site_id}/devices?limit=100&offset=0")
    warnings: list[str] = []
    try:
        with httpx.Client(verify=settings.unifi_verify_tls, timeout=8.0) as client:
            clients_response = client.get(client_url, headers=headers)
            clients_response.raise_for_status()
            devices_response = client.get(device_url, headers=headers)
            devices_response.raise_for_status()
            clients_payload = clients_response.json()
            devices_payload = devices_response.json()
            clients = _extract_payload_data(clients_payload)
            adopted = _extract_payload_data(devices_payload)

            details_by_id: dict[str, dict[str, Any]] = {}
            if include_device_details:
                # Bounded concurrent detail reads; no configuration/action endpoint is invoked.
                selected = [device for device in adopted[:60] if device.get("id")]
                def read_detail(device: dict[str, Any]) -> tuple[str, dict[str, Any] | None, str | None]:
                    device_id = str(device["id"])
                    detail_url = urljoin(base, f"v1/sites/{settings.unifi_site_id}/devices/{device_id}")
                    try:
                        response = client.get(detail_url, headers=headers, timeout=6.0)
                        response.raise_for_status()
                        payload = response.json()
                        detail = payload.get("data", payload) if isinstance(payload, dict) else {}
                        return device_id, detail if isinstance(detail, dict) else None, None
                    except (httpx.HTTPError, ValueError) as exc:
                        return device_id, None, f"Could not read detail for UniFi device {device.get('name') or device_id}: {str(exc)[:140]}"
                with ThreadPoolExecutor(max_workers=6) as pool:
                    futures = [pool.submit(read_detail, device) for device in selected]
                    for future in as_completed(futures):
                        device_id, detail, error = future.result()
                        if detail:
                            details_by_id[device_id] = detail
                        if error:
                            warnings.append(error)
    except httpx.HTTPStatusError as exc:
        raise RuntimeError(f"UniFi API returned HTTP {exc.response.status_code}. Check API key, base URL, site ID and Network application version.") from exc
    except httpx.RequestError as exc:
        raise RuntimeError(f"Could not reach the UniFi API: {exc}") from exc

    normalized_clients = [{
        "id": item.get("id"),
        "name": item.get("name"),
        "ip": item.get("ipAddress"),
        "mac": item.get("macAddress"),
        "type": item.get("type"),
        "connected_at": item.get("connectedAt"),
        "access": item.get("access"),
        "source": "UniFi Network API",
        "identification_confidence": "high" if item.get("name") and item.get("macAddress") else "medium",
    } for item in clients]

    normalized_devices = []
    for item in adopted:
        detail = details_by_id.get(str(item.get("id")), {})
        uplink = detail.get("uplink") if isinstance(detail.get("uplink"), dict) else None
        normalized_devices.append({
            "id": item.get("id"),
            "name": detail.get("name") or item.get("name"),
            "ip": detail.get("ipAddress") or item.get("ipAddress"),
            "mac": detail.get("macAddress") or item.get("macAddress"),
            "model": detail.get("model") or item.get("model"),
            "state": detail.get("state") or item.get("state"),
            "firmware_version": detail.get("firmwareVersion") or item.get("firmwareVersion"),
            "firmware_updatable": detail.get("firmwareUpdatable", item.get("firmwareUpdatable")),
            "features": detail.get("features", item.get("features", [])),
            "interfaces": detail.get("interfaces", item.get("interfaces", [])),
            "uplink": uplink,
            "detail_available": bool(detail),
            "source": "UniFi adopted device inventory",
            "identification_confidence": "high" if item.get("model") and item.get("macAddress") else "medium",
        })

    return {
        "count": len(normalized_clients),
        "total_count": clients_payload.get("totalCount", len(normalized_clients)) if isinstance(clients_payload, dict) else len(normalized_clients),
        "clients": normalized_clients,
        "infrastructure_count": len(normalized_devices),
        "infrastructure_total_count": devices_payload.get("totalCount", len(normalized_devices)) if isinstance(devices_payload, dict) else len(normalized_devices),
        "infrastructure": normalized_devices,
        "topology_detail_reads": len(details_by_id) if include_device_details else 0,
        "warnings": warnings,
    }
