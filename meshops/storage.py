from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


class Store:
    def __init__(self, path: Path):
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._init()

    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(self.path, timeout=8)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("PRAGMA foreign_keys=ON")
        return con

    def _init(self) -> None:
        with self._connect() as con:
            con.execute("""CREATE TABLE IF NOT EXISTS devices (
                mac TEXT PRIMARY KEY,
                label TEXT NOT NULL DEFAULT '',
                trust_status TEXT NOT NULL DEFAULT 'unreviewed',
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )""")
            con.execute("""CREATE TABLE IF NOT EXISTS audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action TEXT NOT NULL,
                target TEXT,
                details TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )""")
            con.execute("""CREATE TABLE IF NOT EXISTS device_sightings (
                identity_key TEXT PRIMARY KEY,
                mac TEXT,
                ip TEXT,
                name TEXT,
                vendor TEXT,
                model TEXT,
                device_type TEXT,
                first_seen TEXT NOT NULL,
                last_seen TEXT NOT NULL,
                seen_count INTEGER NOT NULL DEFAULT 1,
                last_source TEXT
            )""")
            con.execute("""CREATE TABLE IF NOT EXISTS network_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                identity_key TEXT,
                payload TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                acknowledged_at TEXT
            )""")
            con.execute("""CREATE TABLE IF NOT EXISTS discovery_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                network TEXT NOT NULL,
                method TEXT NOT NULL,
                device_count INTEGER NOT NULL,
                devices_json TEXT NOT NULL,
                captured_at TEXT NOT NULL
            )""")
            con.execute("""CREATE TABLE IF NOT EXISTS topology_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                topology_json TEXT NOT NULL,
                captured_at TEXT NOT NULL
            )""")
            con.execute("CREATE INDEX IF NOT EXISTS idx_events_created ON network_events(created_at DESC)")
            con.execute("CREATE INDEX IF NOT EXISTS idx_sightings_last_seen ON device_sightings(last_seen DESC)")

    def get_device_annotations(self) -> dict[str, dict[str, str]]:
        with self._connect() as con:
            rows = con.execute("SELECT mac,label,trust_status FROM devices").fetchall()
        return {r["mac"].lower(): {"label": r["label"], "trust_status": r["trust_status"]} for r in rows}

    def annotate_device(self, mac: str, label: str, trust_status: str) -> None:
        with self._connect() as con:
            con.execute("""INSERT INTO devices(mac,label,trust_status,updated_at)
                VALUES(?,?,?,CURRENT_TIMESTAMP)
                ON CONFLICT(mac) DO UPDATE SET label=excluded.label, trust_status=excluded.trust_status, updated_at=CURRENT_TIMESTAMP""",
                (mac.lower(), label[:80], trust_status))
            con.execute("INSERT INTO audit_log(action,target,details) VALUES(?,?,?)", ("device_annotation", mac.lower(), json.dumps({"label": label[:80], "trust_status": trust_status})))

    def record_discovery(self, network: str, method: str, devices: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Persist a discovery snapshot and emit new-device events after the first baseline."""
        timestamp = _now()
        new_events: list[dict[str, Any]] = []
        with self._connect() as con:
            existing_count = con.execute("SELECT COUNT(*) FROM device_sightings").fetchone()[0]
            is_baseline = existing_count == 0
            for device in devices:
                mac = (device.get("mac") or "").lower() or None
                ip = device.get("ip")
                identity_key = f"mac:{mac}" if mac else (f"ip:{ip}" if ip else None)
                if not identity_key:
                    continue
                previous = con.execute("SELECT identity_key FROM device_sightings WHERE identity_key=?", (identity_key,)).fetchone()
                values = (
                    mac, ip, (device.get("name") or "")[:160], (device.get("vendor") or "")[:120],
                    (device.get("model") or "")[:120], (device.get("type") or "")[:100], timestamp,
                    timestamp, device.get("source", "")[:240], identity_key,
                )
                if previous:
                    con.execute("""UPDATE device_sightings SET mac=?,ip=?,name=?,vendor=?,model=?,device_type=?,
                        last_seen=?,seen_count=seen_count+1,last_source=? WHERE identity_key=?""",
                        (values[0], values[1], values[2], values[3], values[4], values[5], timestamp, values[8], identity_key))
                else:
                    con.execute("""INSERT INTO device_sightings
                        (mac,ip,name,vendor,model,device_type,first_seen,last_seen,last_source,identity_key)
                        VALUES(?,?,?,?,?,?,?,?,?,?)""", values)
                    if not is_baseline:
                        event_payload = {
                            "ip": ip, "mac": mac, "name": device.get("name"), "vendor": device.get("vendor"),
                            "model": device.get("model"), "source": device.get("source"),
                        }
                        title = "New device detected"
                        label = device.get("name") or device.get("vendor") or "Unidentified device"
                        message = f"{label} was first observed at {ip or 'an unknown IP address'}. Verify its owner before changing access." 
                        cursor = con.execute("""INSERT INTO network_events
                            (event_type,title,message,identity_key,payload,created_at)
                            VALUES(?,?,?,?,?,?)""", ("new_device", title, message, identity_key, json.dumps(event_payload), timestamp))
                        new_events.append({"id": cursor.lastrowid, "event_type": "new_device", "title": title, "message": message, "identity_key": identity_key, "payload": event_payload, "created_at": timestamp, "acknowledged_at": None})
            con.execute("""INSERT INTO discovery_snapshots(network,method,device_count,devices_json,captured_at)
                VALUES(?,?,?,?,?)""", (network, method, len(devices), json.dumps(devices), timestamp))
            con.execute("INSERT INTO audit_log(action,target,details) VALUES(?,?,?)", ("discovery_snapshot", network, json.dumps({"count": len(devices), "method": method, "new_device_events": len(new_events), "baseline": is_baseline})))
        return new_events

    def latest_discovery(self) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute("SELECT network,method,device_count,devices_json,captured_at FROM discovery_snapshots ORDER BY id DESC LIMIT 1").fetchone()
        if not row:
            return None
        return {"network": row["network"], "method": row["method"], "device_count": row["device_count"], "devices": json.loads(row["devices_json"]), "captured_at": row["captured_at"]}


    def save_topology(self, graph: dict[str, Any]) -> None:
        with self._connect() as con:
            con.execute("INSERT INTO topology_snapshots(topology_json,captured_at) VALUES(?,?)", (json.dumps(graph), _now()))

    def latest_topology(self) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute("SELECT topology_json,captured_at FROM topology_snapshots ORDER BY id DESC LIMIT 1").fetchone()
        if not row:
            return None
        return {"graph": json.loads(row["topology_json"]), "saved_at": row["captured_at"]}

    def recent_sightings(self, limit: int = 100) -> list[dict[str, Any]]:
        with self._connect() as con:
            rows = con.execute("""SELECT identity_key,mac,ip,name,vendor,model,device_type,first_seen,last_seen,seen_count,last_source
                FROM device_sightings ORDER BY last_seen DESC LIMIT ?""", (limit,)).fetchall()
        return [dict(row) for row in rows]

    def recent_events(self, limit: int = 100, unacknowledged_only: bool = False) -> list[dict[str, Any]]:
        query = "SELECT id,event_type,title,message,identity_key,payload,created_at,acknowledged_at FROM network_events"
        if unacknowledged_only:
            query += " WHERE acknowledged_at IS NULL"
        query += " ORDER BY id DESC LIMIT ?"
        with self._connect() as con:
            rows = con.execute(query, (limit,)).fetchall()
        results = []
        for row in rows:
            item = dict(row)
            item["payload"] = json.loads(item["payload"] or "{}")
            results.append(item)
        return results

    def acknowledge_event(self, event_id: int) -> bool:
        with self._connect() as con:
            cursor = con.execute("UPDATE network_events SET acknowledged_at=? WHERE id=? AND acknowledged_at IS NULL", (_now(), event_id))
            if cursor.rowcount:
                con.execute("INSERT INTO audit_log(action,target,details) VALUES(?,?,?)", ("event_acknowledged", str(event_id), "{}"))
            return cursor.rowcount > 0

    def audit(self, action: str, target: str | None = None, details: dict[str, Any] | None = None) -> None:
        with self._connect() as con:
            con.execute("INSERT INTO audit_log(action,target,details) VALUES(?,?,?)", (action, target, json.dumps(details or {})))

    def recent_audit(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._connect() as con:
            rows = con.execute("SELECT action,target,details,created_at FROM audit_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [dict(row) for row in rows]
