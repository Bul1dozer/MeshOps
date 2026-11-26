from __future__ import annotations

import concurrent.futures
import json
import platform
import re
import shutil
import subprocess
import time
from typing import Any

from .network import network_overview, run_command


def _ping(host: str, count: int = 5) -> dict[str, Any]:
    system = platform.system()
    if system == "Darwin":
        args = ["ping", "-c", str(count), "-W", "1000", host]
    elif system == "Linux":
        args = ["ping", "-c", str(count), "-W", "1", host]
    else:
        return {"target": host, "status": "unsupported", "message": "Ping diagnostics are currently supported on macOS and Linux."}
    code, output, err = run_command(args, timeout=max(8, count * 1.5))
    loss = None
    avg = minimum = maximum = stddev = None
    match = re.search(r"([\d.]+)%\s*packet loss", output)
    if match:
        loss = float(match.group(1))
    # macOS: round-trip min/avg/max/stddev = 3.1/4.2/5.3/0.4 ms
    stats = re.search(r"(?:round-trip|rtt)\s+min/avg/max/(?:stddev|mdev)\s*=\s*([\d.]+)/([\d.]+)/([\d.]+)/([\d.]+)", output)
    if stats:
        minimum, avg, maximum, stddev = map(float, stats.groups())
    received = None
    packet_stats = re.search(r"(\d+) packets transmitted,\s*(\d+) packets received", output)
    if packet_stats:
        received = int(packet_stats.group(2))
    if loss is None and code != 0:
        status = "unreachable"
    elif loss is not None and loss >= 100:
        status = "unreachable"
    else:
        status = "ok"
    return {
        "target": host,
        "status": status,
        "packet_loss_percent": loss,
        "packets_received": received,
        "min_ms": minimum,
        "avg_ms": avg,
        "max_ms": maximum,
        "jitter_stddev_ms": stddev,
        "raw_summary": output[-900:] if output else err,
    }


def _dns(host: str) -> dict[str, Any]:
    if shutil.which("dig"):
        started = time.perf_counter()
        code, output, err = run_command(["dig", host, "A", "+time=2", "+tries=1", "+stats"], timeout=4)
        elapsed = (time.perf_counter() - started) * 1000
        query = re.search(r"Query time:\s*(\d+)\s*msec", output)
        status = re.search(r"status:\s*(\w+)", output)
        return {
            "hostname": host,
            "status": status.group(1) if status else ("error" if code else "unknown"),
            "duration_ms": float(query.group(1)) if query else round(elapsed, 1),
            "resolver": (re.search(r"SERVER:\s*(\S+)", output).group(1) if re.search(r"SERVER:\s*(\S+)", output) else None),
        }
    # fallback to system resolver through Python
    import socket
    started = time.perf_counter()
    try:
        socket.getaddrinfo(host, 443)
        return {"hostname": host, "status": "NOERROR", "duration_ms": round((time.perf_counter() - started) * 1000, 1), "resolver": "system"}
    except OSError as exc:
        return {"hostname": host, "status": "error", "duration_ms": round((time.perf_counter() - started) * 1000, 1), "error": str(exc)}


def _https(url: str) -> dict[str, Any]:
    if not shutil.which("curl"):
        return {"url": url, "status": "unsupported", "message": "curl is not installed."}
    fmt = "status=%{http_code};dns=%{time_namelookup};connect=%{time_connect};tls=%{time_appconnect};ttfb=%{time_starttransfer};total=%{time_total}"
    code, output, err = run_command(["curl", "-sS", "-L", "-o", "/dev/null", "--max-time", "10", "-w", fmt, url], timeout=12)
    result = {"url": url, "status": "error" if code else "ok"}
    for item in (output or "").split(";"):
        if "=" in item:
            key, value = item.split("=", 1)
            try:
                result[key] = int(value) if key == "status" else float(value)
            except ValueError:
                result[key] = value
    if err:
        result["message"] = err[:300]
    return result


def _traceroute(target: str = "1.1.1.1") -> dict[str, Any]:
    command = "traceroute" if shutil.which("traceroute") else None
    if not command:
        return {"target": target, "status": "unavailable", "message": "traceroute is not installed."}
    if platform.system() == "Darwin":
        args = [command, "-m", "8", "-q", "1", "-w", "1", target]
    else:
        args = [command, "-m", "8", "-q", "1", "-w", "1", target]
    code, output, err = run_command(args, timeout=12)
    return {"target": target, "status": "ok" if output else "error", "hops": output.splitlines()[1:] if output else [], "message": err[:300] if err else None}


def _network_quality(interface: str | None) -> dict[str, Any]:
    if platform.system() != "Darwin" or not shutil.which("networkQuality"):
        return {"status": "unavailable", "message": "Apple networkQuality is only available on supported macOS versions."}
    args = ["networkQuality"]
    if interface:
        args += ["-I", interface]
    code, output, err = run_command(args, timeout=75)
    values: dict[str, Any] = {"status": "ok" if code == 0 else "error"}
    for key, pattern in {
        "uplink_mbps": r"Uplink capacity:\s*([\d.]+)\s*Mbps",
        "downlink_mbps": r"Downlink capacity:\s*([\d.]+)\s*Mbps",
        "idle_latency_ms": r"Idle Latency:[\s\S]*?\(([\d.]+)\s*milliseconds\)",
        "responsiveness_rpm": r"Responsiveness:\s*(?:\w+\s*\()?([\d.]+)\s*RPM",
    }.items():
        match = re.search(pattern, output, re.IGNORECASE)
        if match:
            values[key] = float(match.group(1))
    values["note"] = "This test transfers data and can consume bandwidth. Run only when the network is not carrying livestream traffic."
    if err:
        values["message"] = err[:300]
    return values


def build_findings(results: dict[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    overview = results.get("overview", {})
    wifi = overview.get("wifi", {})
    if wifi.get("snr_db") is not None:
        snr = wifi["snr_db"]
        if snr < 10:
            findings.append({"severity": "critical", "title": "Wi-Fi signal-to-noise ratio is poor", "detail": f"Measured SNR is {snr} dB. Improve access-point proximity or investigate interference before changing ISP settings."})
        elif snr < 20:
            findings.append({"severity": "warning", "title": "Wi-Fi radio conditions could be better", "detail": f"Measured SNR is {snr} dB. Monitor retransmissions and compare performance near the access point."})
        else:
            findings.append({"severity": "success", "title": "Wi-Fi signal quality looks healthy", "detail": f"Measured SNR is {snr} dB. This does not rule out congestion or upstream problems."})
    pings = results.get("pings", [])
    gateway = next((p for p in pings if p.get("role") == "gateway"), None)
    external = [p for p in pings if p.get("role") == "external"]
    if gateway and gateway.get("avg_ms") is not None:
        if gateway["packet_loss_percent"] and gateway["packet_loss_percent"] > 0:
            findings.append({"severity": "critical", "title": "Packet loss detected to the local gateway", "detail": f"{gateway['packet_loss_percent']}% loss to {gateway['target']}. Investigate the Wi-Fi/LAN link or router."})
        elif gateway["avg_ms"] > 20:
            findings.append({"severity": "warning", "title": "Local gateway latency is elevated", "detail": f"Average gateway latency is {gateway['avg_ms']} ms. Check Wi-Fi quality, local load and router response."})
        else:
            findings.append({"severity": "success", "title": "Local gateway responds normally", "detail": f"Average gateway latency is {gateway['avg_ms']} ms."})
    good_gateway = gateway and (gateway.get("avg_ms") is not None and gateway["avg_ms"] < 30 and (gateway.get("packet_loss_percent") or 0) == 0)
    if good_gateway and any(p.get("avg_ms") and p["avg_ms"] > 150 for p in external):
        findings.append({"severity": "warning", "title": "Latency rises beyond the local network", "detail": "The gateway is relatively responsive while an external target is slow. Compare multiple destinations and repeat at a different time before attributing the issue to the ISP."})
    for dns in results.get("dns", []):
        if dns.get("duration_ms") is not None and dns["duration_ms"] > 500:
            findings.append({"severity": "warning", "title": f"Slow DNS response for {dns['hostname']}", "detail": f"The measured query took {dns['duration_ms']} ms. Compare resolvers before changing DNS configuration."})
    quality = results.get("network_quality", {})
    if quality.get("downlink_mbps") is not None and quality["downlink_mbps"] < 5:
        findings.append({"severity": "critical", "title": "Measured download capacity is low", "detail": f"Apple Network Quality measured {quality['downlink_mbps']} Mbps. This active test uses bandwidth and can be affected by other traffic."})
    if not findings:
        findings.append({"severity": "info", "title": "No major issue identified by this run", "detail": "These checks are indicators, not a full certification of network health."})
    findings.append({"severity": "info", "title": "Interpretation note", "detail": "Intermediate traceroute timeouts and destination-specific ICMP loss do not alone prove packet loss for normal application traffic."})
    return findings


def run_diagnostics(include_bandwidth: bool = False) -> dict[str, Any]:
    overview = network_overview()
    tests: list[tuple[str, str, str, int]] = []
    if overview.get("gateway"):
        tests.append(("gateway", overview["gateway"], "gateway", 10))
    tests.extend([
        ("cloudflare", "1.1.1.1", "external", 5),
        ("google", "8.8.8.8", "external", 5),
    ])
    start = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = {pool.submit(_ping, target, count): (name, role) for name, target, role, count in tests}
        pings = []
        for future in concurrent.futures.as_completed(futures):
            name, role = futures[future]
            try:
                result = future.result()
            except Exception as exc:
                result = {"target": name, "status": "error", "message": str(exc)}
            result["name"] = name
            result["role"] = role
            pings.append(result)
    pings.sort(key=lambda p: (0 if p.get("role") == "gateway" else 1, p.get("name", "")))

    dns = [_dns("google.com"), _dns("cloudflare.com")]
    https = [_https("https://www.google.com/"), _https("https://www.cloudflare.com/")]
    route = _traceroute()
    quality = _network_quality(overview.get("interface")) if include_bandwidth else {"status": "skipped", "message": "Not run. Enable the bandwidth test only when the network is not carrying livestream traffic."}
    result: dict[str, Any] = {
        "started_at": overview["timestamp"],
        "duration_seconds": round(time.perf_counter() - start, 1),
        "overview": overview,
        "pings": pings,
        "dns": dns,
        "https": https,
        "traceroute": route,
        "network_quality": quality,
        "findings": [],
        "disclaimer": "MeshOps performs basic, non-invasive diagnostics. Results vary with network load, routing, ICMP policies and test endpoints.",
    }
    result["findings"] = build_findings(result)
    return result
