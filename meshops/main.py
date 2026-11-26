from __future__ import annotations

import hmac
import re
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __version__
from .config import settings
from .diagnostics import run_diagnostics
from .discovery import scan_network
from .network import network_overview
from .storage import Store
from . import topology, unifi


if settings.is_remote_bind and not settings.access_token:
    raise RuntimeError("Refusing to bind MeshOps to a non-local interface without MESHOPS_ACCESS_TOKEN. Set a long random token in .env.")

app = FastAPI(title="MeshOps", version=__version__, docs_url="/api/docs")
store = Store(settings.database_path)
STATIC = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=STATIC), name="static")


class DiagnosticRequest(BaseModel):
    include_bandwidth: bool = False


class ScanRequest(BaseModel):
    authorized: bool = False
    cidr: str | None = Field(default=None, max_length=32)
    include_service_discovery: bool = True


class DeviceAnnotation(BaseModel):
    label: str = Field(default="", max_length=80)
    trust_status: str = Field(pattern="^(trusted|production|unreviewed)$")


class TopologyRequest(BaseModel):
    include_unifi: bool = True


def require_access(x_meshops_token: str | None = Header(default=None)) -> None:
    if not settings.is_remote_bind:
        return
    if not settings.access_token or not x_meshops_token or not hmac.compare_digest(settings.access_token, x_meshops_token):
        raise HTTPException(status_code=401, detail="A valid MeshOps access token is required.")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC / "index.html")


@app.get("/manifest.webmanifest")
def manifest() -> FileResponse:
    return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/sw.js")
def service_worker() -> FileResponse:
    return FileResponse(STATIC / "sw.js", media_type="application/javascript")


@app.get("/api/status", dependencies=[Depends(require_access)])
def api_status() -> dict[str, Any]:
    return {
        "name": "MeshOps",
        "version": __version__,
        "phase": 2,
        "mode": "local-first hybrid foundation",
        "platform": network_overview()["os"],
        "unifi": unifi.status(),
        "features": {
            "diagnostics": True, "local_discovery": True, "mdns_discovery": True,
            "ssdp_discovery": True, "device_annotations": True, "network_history": True,
            "new_device_events": True, "topology": True, "unifi_read_only": True,
            "router_controls": False,
        },
        "security": {"remote_bind": settings.is_remote_bind, "token_required": settings.is_remote_bind, "router_changes_enabled": False},
    }


@app.get("/api/overview", dependencies=[Depends(require_access)])
def overview() -> dict[str, Any]:
    return network_overview()


@app.post("/api/diagnostics/run", dependencies=[Depends(require_access)])
def diagnostics(body: DiagnosticRequest) -> dict[str, Any]:
    result = run_diagnostics(include_bandwidth=body.include_bandwidth)
    store.audit("diagnostics_run", details={"include_bandwidth": body.include_bandwidth, "duration_seconds": result.get("duration_seconds")})
    return result


@app.post("/api/devices/scan", dependencies=[Depends(require_access)])
def devices_scan(body: ScanRequest) -> dict[str, Any]:
    if not body.authorized:
        raise HTTPException(status_code=403, detail="Confirm that you own or are authorised to inspect this network before starting discovery.")
    try:
        result = scan_network(body.cidr, include_service_discovery=body.include_service_discovery)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    annotations = store.get_device_annotations()
    for device in result["devices"]:
        mac = device.get("mac")
        if mac and mac.lower() in annotations:
            device.update(annotations[mac.lower()])
        else:
            device.setdefault("trust_status", "unreviewed")
    has_previous_sightings = bool(store.recent_sightings(limit=1))
    events = store.record_discovery(result["network"], result["method"], result["devices"])
    result["new_events"] = events
    result["event_count"] = len(events)
    result["baseline"] = not has_previous_sightings
    return result


@app.get("/api/devices/annotations", dependencies=[Depends(require_access)])
def device_annotations() -> dict[str, Any]:
    return store.get_device_annotations()


@app.get("/api/devices/latest", dependencies=[Depends(require_access)])
def latest_devices() -> dict[str, Any]:
    snapshot = store.latest_discovery()
    if not snapshot:
        return {"network": None, "method": None, "device_count": 0, "devices": [], "captured_at": None}
    annotations = store.get_device_annotations()
    for device in snapshot["devices"]:
        mac = device.get("mac")
        if mac and mac.lower() in annotations:
            device.update(annotations[mac.lower()])
        else:
            device.setdefault("trust_status", "unreviewed")
    return snapshot


@app.get("/api/devices/history", dependencies=[Depends(require_access)])
def device_history() -> list[dict[str, Any]]:
    return store.recent_sightings()


@app.put("/api/devices/{mac}/annotation", dependencies=[Depends(require_access)])
def annotate_device(mac: str, body: DeviceAnnotation) -> dict[str, Any]:
    if not re.fullmatch(r"(?i)([0-9a-f]{2}:){5}[0-9a-f]{2}", mac):
        raise HTTPException(status_code=400, detail="A valid MAC address is required.")
    store.annotate_device(mac, body.label, body.trust_status)
    return {"saved": True, "mac": mac.lower(), "label": body.label, "trust_status": body.trust_status}


@app.get("/api/topology", dependencies=[Depends(require_access)])
def current_topology() -> dict[str, Any]:
    snapshot = store.latest_discovery()
    saved = store.latest_topology()
    if saved and snapshot and saved["graph"].get("captured_at") == snapshot.get("captured_at"):
        graph = saved["graph"]
        graph["saved_at"] = saved["saved_at"]
        return graph
    graph = topology.build_topology(network_overview(), snapshot)
    if saved and snapshot and saved["graph"].get("captured_at") != snapshot.get("captured_at"):
        graph.setdefault("warnings", []).append("A newer device scan exists than the saved topology. Rebuild the topology to refresh controller-enriched links.")
    return graph


@app.post("/api/topology/refresh", dependencies=[Depends(require_access)])
def refresh_topology(body: TopologyRequest) -> dict[str, Any]:
    snapshot = store.latest_discovery()
    inventory = None
    warnings: list[str] = []
    if body.include_unifi and unifi.status()["configured"]:
        try:
            inventory = unifi.list_inventory(include_device_details=True)
            warnings.extend(inventory.get("warnings", []))
            store.audit("topology_unifi_refresh", details={"clients": inventory["count"], "infrastructure": inventory["infrastructure_count"], "detail_reads": inventory.get("topology_detail_reads", 0)})
        except (unifi.UniFiConfigurationError, RuntimeError) as exc:
            warnings.append(str(exc))
    result = topology.build_topology(network_overview(), snapshot, inventory)
    result["warnings"] = warnings + result.get("warnings", [])
    result["unifi_connected"] = bool(inventory)
    result["unifi_counts"] = {
        "clients": inventory["count"] if inventory else 0,
        "infrastructure": inventory["infrastructure_count"] if inventory else 0,
        "detail_reads": inventory.get("topology_detail_reads", 0) if inventory else 0,
    }
    store.save_topology(result)
    store.audit("topology_refreshed", target=result.get("network"), details={"nodes": len(result["nodes"]), "edges": len(result["edges"]), "unifi_connected": bool(inventory)})
    return result


@app.get("/api/events", dependencies=[Depends(require_access)])
def events(limit: int = 100, unacknowledged_only: bool = False) -> dict[str, Any]:
    limit = max(1, min(limit, 200))
    items = store.recent_events(limit=limit, unacknowledged_only=unacknowledged_only)
    return {"events": items, "unacknowledged_count": len(store.recent_events(limit=200, unacknowledged_only=True))}


@app.post("/api/events/{event_id}/acknowledge", dependencies=[Depends(require_access)])
def acknowledge_event(event_id: int) -> dict[str, Any]:
    if event_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid event ID.")
    changed = store.acknowledge_event(event_id)
    if not changed:
        raise HTTPException(status_code=404, detail="Event not found or already acknowledged.")
    return {"acknowledged": True, "id": event_id}


@app.get("/api/unifi/status", dependencies=[Depends(require_access)])
def unifi_status() -> dict[str, Any]:
    return unifi.status()


@app.post("/api/unifi/test", dependencies=[Depends(require_access)])
def unifi_test() -> dict[str, Any]:
    try:
        data = unifi.list_inventory(include_device_details=False)
    except (unifi.UniFiConfigurationError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    store.audit("unifi_read_only_sync", details={"clients": data["count"], "infrastructure": data["infrastructure_count"]})
    return data


@app.get("/api/audit", dependencies=[Depends(require_access)])
def audit() -> list[dict[str, Any]]:
    return store.recent_audit()


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception):
    # Do not leak secrets, stack traces or environment values to the UI.
    return JSONResponse(status_code=500, content={"detail": "An unexpected application error occurred. Check the local terminal log."})
