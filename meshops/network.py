from __future__ import annotations

import ipaddress
import platform
import re
import shutil
import socket
import subprocess
from typing import Any


def run_command(args: list[str], timeout: float = 5.0) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False)
        return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
    except FileNotFoundError:
        return 127, "", f"Command not found: {args[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", f"Command timed out after {timeout:g}s"
    except Exception as exc:  # defensive boundary for platform utilities
        return 1, "", str(exc)


def _netmask_from_hex(value: str) -> str | None:
    try:
        return str(ipaddress.IPv4Address(int(value, 16)))
    except Exception:
        return None


def _mac_default_route() -> tuple[str | None, str | None]:
    _, output, _ = run_command(["route", "-n", "get", "default"])
    gateway = re.search(r"gateway:\s*(\S+)", output)
    interface = re.search(r"interface:\s*(\S+)", output)
    return (gateway.group(1) if gateway else None, interface.group(1) if interface else None)


def _linux_default_route() -> tuple[str | None, str | None]:
    _, output, _ = run_command(["ip", "route", "show", "default"])
    gateway = re.search(r"default via ([^ ]+)", output)
    interface = re.search(r"\bdev ([^ ]+)", output)
    return (gateway.group(1) if gateway else None, interface.group(1) if interface else None)


def interface_ipv4(interface: str | None) -> tuple[str | None, str | None, str | None]:
    if not interface:
        return None, None, None
    system = platform.system()
    if system == "Darwin":
        _, output, _ = run_command(["ifconfig", interface])
        match = re.search(r"inet\s+(\d+\.\d+\.\d+\.\d+)\s+netmask\s+(0x[0-9a-fA-F]+)", output)
        mac = re.search(r"ether\s+([0-9a-fA-F:]{17})", output)
        if not match:
            return None, None, mac.group(1).lower() if mac else None
        ip = match.group(1)
        mask = _netmask_from_hex(match.group(2)[2:])
        return ip, mask, mac.group(1).lower() if mac else None
    if system == "Linux":
        _, output, _ = run_command(["ip", "-o", "-4", "addr", "show", "dev", interface])
        match = re.search(r"\binet\s+(\d+\.\d+\.\d+\.\d+/\d+)", output)
        mac_out = run_command(["cat", f"/sys/class/net/{interface}/address"])[1]
        if not match:
            return None, None, mac_out or None
        addr = ipaddress.ip_interface(match.group(1))
        return str(addr.ip), str(addr.network.netmask), mac_out or None
    return None, None, None


def network_overview() -> dict[str, Any]:
    system = platform.system()
    if system == "Darwin":
        gateway, interface = _mac_default_route()
    elif system == "Linux":
        gateway, interface = _linux_default_route()
    else:
        gateway, interface = None, None

    ip, netmask, mac = interface_ipv4(interface)
    network = None
    if ip and netmask:
        try:
            network = str(ipaddress.ip_network(f"{ip}/{netmask}", strict=False))
        except ValueError:
            pass

    _, hostname, _ = run_command(["hostname"])
    wifi = wifi_details(interface)
    return {
        "hostname": hostname or socket.gethostname(),
        "platform": platform.platform(),
        "os": system,
        "architecture": platform.machine(),
        "interface": interface,
        "interface_mac": mac,
        "ipv4": ip,
        "netmask": netmask,
        "gateway": gateway,
        "network": network,
        "wifi": wifi,
        "nmap_available": shutil.which("nmap") is not None,
        "network_quality_available": shutil.which("networkQuality") is not None,
        "timestamp": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def wifi_details(interface: str | None = None) -> dict[str, Any]:
    if platform.system() != "Darwin":
        return {"available": False, "note": "Detailed radio metrics are currently implemented for macOS."}
    code, output, err = run_command(["wdutil", "info"], timeout=8)
    if code != 0 or not output:
        return {"available": False, "note": "Wi-Fi radio details unavailable. macOS may require elevated permission to read wdutil information."}

    def field(name: str) -> str | None:
        match = re.search(rf"^\s*{re.escape(name)}\s*:\s*(.*?)\s*$", output, re.MULTILINE | re.IGNORECASE)
        return match.group(1) if match else None

    rssi = field("RSSI")
    noise = field("Noise")
    snr = None
    try:
        snr = int(rssi.split()[0]) - int(noise.split()[0]) if rssi and noise else None
    except (ValueError, AttributeError):
        pass
    return {
        "available": True,
        "ssid": field("SSID"),
        "rssi_dbm": rssi,
        "noise_dbm": noise,
        "snr_db": snr,
        "tx_rate_mbps": field("Tx Rate"),
        "phy_mode": field("PHY Mode"),
        "channel": field("Channel"),
        "cca_percent": field("CCA"),
        "security": field("Security"),
        "interface": interface,
    }


def validate_private_scan_scope(cidr: str, active_network: str | None) -> ipaddress.IPv4Network:
    """Allow only explicit private IPv4 scopes no larger than /24 and within active LAN."""
    try:
        network = ipaddress.ip_network(cidr, strict=False)
    except ValueError as exc:
        raise ValueError("Enter a valid IPv4 network, e.g. 192.168.1.0/24.") from exc
    if not isinstance(network, ipaddress.IPv4Network):
        raise ValueError("MeshOps discovery supports IPv4 scopes only.")
    if not network.is_private:
        raise ValueError("Only private IPv4 ranges are allowed in MeshOps.")
    if network.num_addresses > 256:
        raise ValueError("For safety and predictable scan time, MeshOps discovery is limited to /24 networks or smaller.")
    if active_network:
        try:
            current = ipaddress.ip_network(active_network, strict=False)
            if not network.subnet_of(current) and not current.subnet_of(network):
                raise ValueError(f"The requested scope {network} does not overlap this Mac's active network {current}.")
        except ValueError as exc:
            if str(exc).startswith("The requested scope"):
                raise
    return network
