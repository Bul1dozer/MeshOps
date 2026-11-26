from __future__ import annotations

import ipaddress
import platform
import re
import shutil
import socket
import subprocess
import time
import xml.etree.ElementTree as ET
from typing import Any
from urllib.parse import urlsplit

import httpx

from .config import settings
from .network import network_overview, run_command, validate_private_scan_scope

VENDOR_HINTS = {
    "apple": "Apple", "samsung": "Samsung", "google": "Google", "amazon": "Amazon",
    "dell": "Dell", "hewlett": "HP", "hp": "HP", "canon": "Canon", "epson": "Epson",
    "ubiquiti": "Ubiquiti", "tp-link": "TP-Link", "tplink": "TP-Link", "cisco": "Cisco",
    "intel": "Intel", "raspberry": "Raspberry Pi", "espressif": "Espressif / IoT",
    "xiaomi": "Xiaomi", "huawei": "Huawei", "motorola": "Motorola", "sony": "Sony",
    "microsoft": "Microsoft", "lenovo": "Lenovo", "asustek": "ASUS", "lg electronics": "LG",
}

MDNS_TYPES = [
    "_airplay._tcp.local.", "_raop._tcp.local.", "_ipp._tcp.local.", "_ipps._tcp.local.",
    "_printer._tcp.local.", "_pdl-datastream._tcp.local.", "_googlecast._tcp.local.",
    "_smb._tcp.local.", "_device-info._tcp.local.", "_http._tcp.local.",
    "_hap._tcp.local.", "_scanner._tcp.local.", "_ssh._tcp.local.",
]


def _classify(name: str | None, vendor: str | None, ip: str, gateway: str | None, services: list[str] | None = None) -> str:
    if gateway and ip == gateway:
        return "Router / gateway"
    text = f"{name or ''} {vendor or ''} {' '.join(services or [])}".lower()
    if any(s in text for s in ("iphone", "ipad", "android", "phone", "pixel", "galaxy")):
        return "Mobile device (estimated)"
    if any(s in text for s in ("printer", "_ipp.", "_printer.", "canon", "epson", "brother", "laserjet")):
        return "Printer (estimated)"
    if any(s in text for s in ("_airplay.", "_raop.", "_googlecast.", "apple tv", "chromecast", "smart tv")):
        return "Media device (estimated)"
    if any(s in text for s in ("access point", "unifi", "ubiquiti", "eap", "_hap.")):
        return "Network / smart-home device (estimated)"
    if any(s in text for s in ("macbook", "imac", "windows", "desktop", "laptop", "workstation", "dell", "lenovo", "hp")):
        return "Computer (estimated)"
    if any(s in text for s in ("esp", "tuya", "iot", "sonoff")):
        return "IoT device (estimated)"
    return "Unknown device"


def _vendor_from_nmap(value: str | None) -> str | None:
    if not value:
        return None
    low = value.lower()
    for hint, label in VENDOR_HINTS.items():
        if hint in low:
            return label
    return value


def _arp_cache() -> list[dict[str, Any]]:
    if platform.system() == "Darwin":
        command = ["arp", "-an"]
    else:
        command = ["arp", "-an"] if shutil.which("arp") else ["ip", "neigh", "show"]
    _, output, _ = run_command(command, timeout=4)
    items: list[dict[str, Any]] = []
    for line in output.splitlines():
        match = re.search(r"\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F:]{17}|\(incomplete\))", line)
        if match and match.group(2) != "(incomplete)":
            ip, mac = match.groups()
            items.append({"ip": ip, "mac": mac.lower(), "name": None, "vendor": None, "source": "ARP cache"})
    return items


def _nmap_scan(network: ipaddress.IPv4Network) -> list[dict[str, Any]]:
    # Host discovery only: no port scan and no NSE scripts.
    args = ["nmap", "-sn", "-T2", "--max-retries", "1", "-oX", "-", str(network)]
    code, output, err = run_command(args, timeout=max(25, network.num_addresses * 0.12))
    if code not in (0, 1) or not output:
        raise RuntimeError(err or "Nmap discovery did not return results.")
    root = ET.fromstring(output)
    devices: list[dict[str, Any]] = []
    for host in root.findall("host"):
        status = host.find("status")
        if status is not None and status.attrib.get("state") != "up":
            continue
        address = host.find("address[@addrtype='ipv4']")
        if address is None:
            continue
        ip = address.attrib.get("addr")
        mac_node = host.find("address[@addrtype='mac']")
        mac = mac_node.attrib.get("addr", "").lower() if mac_node is not None else None
        vendor = _vendor_from_nmap(mac_node.attrib.get("vendor") if mac_node is not None else None)
        names = host.find("hostnames")
        name = None
        if names is not None:
            for node in names.findall("hostname"):
                if node.attrib.get("name"):
                    name = node.attrib["name"]
                    break
        devices.append({"ip": ip, "mac": mac, "name": name, "vendor": vendor, "source": "Nmap host discovery"})
    return devices


def _decode_txt(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        value = value.decode("utf-8", errors="replace")
    value = str(value).strip()
    return value[:160] or None


def _mdns_discovery(timeout_seconds: float, allowed_network: ipaddress.IPv4Network) -> tuple[list[dict[str, Any]], str | None]:
    """Browse common multicast-DNS service types; this is discovery, not port scanning."""
    try:
        from zeroconf import IPVersion, ServiceBrowser, ServiceListener, Zeroconf
    except ImportError:
        return [], "mDNS enrichment unavailable: install the zeroconf dependency."

    collected: dict[str, dict[str, Any]] = {}

    class Listener(ServiceListener):
        def _capture(self, zc: Any, service_type: str, name: str) -> None:
            try:
                info = zc.get_service_info(service_type, name, timeout=650)
                if not info:
                    return
                addresses = info.parsed_addresses(IPVersion.V4Only)
                instance = name.removesuffix(service_type).rstrip(".")
                properties = getattr(info, "properties", {}) or {}
                allowed_properties = {"model", "manufacturer", "md", "fn", "product", "deviceid", "ty", "am"}
                metadata = {}
                for key, value in properties.items():
                    key_text = _decode_txt(key)
                    if key_text and key_text.lower() in allowed_properties:
                        decoded = _decode_txt(value)
                        if decoded:
                            metadata[key_text.lower()] = decoded
                for address in addresses:
                    ip = str(ipaddress.ip_address(address))
                    if ip not in allowed_network:
                        continue
                    record = collected.setdefault(ip, {
                        "ip": ip, "mac": None, "name": None, "vendor": None,
                        "source": "mDNS service discovery", "services": [], "service_metadata": {},
                    })
                    if instance and (not record.get("name") or len(instance) > len(record["name"])):
                        record["name"] = instance[:120]
                    if service_type not in record["services"]:
                        record["services"].append(service_type)
                    for key, value in metadata.items():
                        record["service_metadata"].setdefault(key, value)
                    server = getattr(info, "server", None)
                    if server:
                        record["mdns_server"] = str(server)[:160]
                    port = getattr(info, "port", None)
                    if port:
                        record.setdefault("service_ports", []).append({"service": service_type, "port": int(port)})
            except Exception:
                # Discovery remains best-effort; one malformed responder must not abort a scan.
                return

        def add_service(self, zc: Any, service_type: str, name: str) -> None:
            self._capture(zc, service_type, name)

        def update_service(self, zc: Any, service_type: str, name: str) -> None:
            self._capture(zc, service_type, name)

        def remove_service(self, zc: Any, service_type: str, name: str) -> None:
            return

    zc = None
    browser = None
    try:
        zc = Zeroconf(ip_version=IPVersion.V4Only)
        listener = Listener()
        browser = ServiceBrowser(zc, MDNS_TYPES, listener=listener)
        time.sleep(max(0.5, min(timeout_seconds, 8.0)))
    except Exception as exc:
        return list(collected.values()), f"mDNS discovery had a problem: {str(exc)[:180]}"
    finally:
        if browser is not None:
            try:
                browser.cancel()
            except Exception:
                pass
        if zc is not None:
            try:
                zc.close()
            except Exception:
                pass
    return list(collected.values()), None


def _safe_ssdp_description(location: str | None, network: ipaddress.IPv4Network) -> dict[str, str]:
    """Fetch a small UPnP description only when LOCATION is a literal host in the authorised subnet."""
    if not location:
        return {}
    parsed = urlsplit(location)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return {}
    try:
        address = ipaddress.ip_address(parsed.hostname)
    except ValueError:
        # Do not resolve names returned by a multicast responder.
        return {}
    if not isinstance(address, ipaddress.IPv4Address):
        return {}
    if address not in network:
        return {}
    try:
        with httpx.Client(timeout=1.25, follow_redirects=False, trust_env=False) as client:
            response = client.get(location, headers={"Accept": "application/xml, text/xml"})
            if response.status_code != 200 or len(response.content) > 128_000:
                return {}
            root = ET.fromstring(response.content)
        wanted = {"friendlyName", "manufacturer", "modelName", "modelNumber", "UDN"}
        data: dict[str, str] = {}
        for element in root.iter():
            tag = element.tag.rsplit("}", 1)[-1]
            if tag in wanted and element.text:
                data[tag] = element.text.strip()[:160]
        return data
    except Exception:
        return {}


def _ssdp_discovery(local_ip: str, timeout_seconds: float, allowed_network: ipaddress.IPv4Network) -> tuple[list[dict[str, Any]], str | None]:
    """Send one bounded SSDP M-SEARCH on the local interface and collect local responders."""
    request = (
        "M-SEARCH * HTTP/1.1\r\n"
        "HOST: 239.255.255.250:1900\r\n"
        'MAN: "ssdp:discover"\r\n'
        "MX: 1\r\n"
        "ST: ssdp:all\r\n\r\n"
    ).encode("ascii")
    found: dict[str, dict[str, Any]] = {}
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    try:
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(local_ip))
        sock.bind((local_ip, 0))
        sock.settimeout(0.2)
        sock.sendto(request, ("239.255.255.250", 1900))
        deadline = time.monotonic() + max(0.5, min(timeout_seconds, 6.0))
        while time.monotonic() < deadline:
            try:
                packet, peer = sock.recvfrom(8192)
            except socket.timeout:
                continue
            ip = peer[0]
            try:
                peer_ip = ipaddress.ip_address(ip)
            except ValueError:
                continue
            if peer_ip not in allowed_network:
                continue
            headers: dict[str, str] = {}
            for line in packet.decode("iso-8859-1", errors="replace").splitlines()[1:]:
                if ":" in line:
                    key, value = line.split(":", 1)
                    headers[key.strip().lower()] = value.strip()
            location = headers.get("location")
            description = _safe_ssdp_description(location, allowed_network)
            record = found.setdefault(ip, {
                "ip": ip, "mac": None, "name": None, "vendor": None,
                "source": "SSDP/UPnP discovery", "services": [], "service_metadata": {},
            })
            name = description.get("friendlyName")
            if name:
                record["name"] = name
            vendor = description.get("manufacturer")
            if vendor:
                record["vendor"] = _vendor_from_nmap(vendor) or vendor
            if description.get("modelName"):
                record["model"] = description["modelName"]
            if description.get("modelNumber"):
                record["model_number"] = description["modelNumber"]
            record["ssdp_server"] = headers.get("server", "")[:180]
            record["ssdp_st"] = headers.get("st", "")[:180]
            record["ssdp_usn"] = headers.get("usn", "")[:180]
            record["ssdp_location"] = location if location and peer_ip in allowed_network else None
            if "ssdp" not in record["services"]:
                record["services"].append("SSDP/UPnP")
            record["service_metadata"].update({k: v for k, v in description.items() if k != "friendlyName"})
    except OSError as exc:
        return list(found.values()), f"SSDP discovery unavailable on {local_ip}: {str(exc)[:160]}"
    finally:
        sock.close()
    return list(found.values()), None


def _merge_devices(items: list[dict[str, Any]], gateway: str | None) -> list[dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for item in items:
        ip = item.get("ip")
        if not ip:
            continue
        try:
            if not ipaddress.ip_address(ip).version == 4:
                continue
        except ValueError:
            continue
        current = merged.setdefault(ip, {
            "ip": ip, "mac": None, "name": None, "vendor": None, "model": None,
            "source": item.get("source", "Network discovery"), "services": [], "service_metadata": {},
            "service_ports": [],
        })
        for key in ("mac", "name", "vendor", "model", "model_number", "mdns_server", "ssdp_server", "ssdp_st", "ssdp_usn", "ssdp_location"):
            if item.get(key) and not current.get(key):
                current[key] = item[key]
        current["services"] = sorted(set(current.get("services", [])) | set(item.get("services", [])))
        current["service_ports"].extend(item.get("service_ports", []))
        current["service_metadata"].update({k: v for k, v in item.get("service_metadata", {}).items() if k not in current["service_metadata"]})
        sources = set(str(current.get("source", "")).split(" + ")) | set(str(item.get("source", "")).split(" + "))
        current["source"] = " + ".join(sorted(s for s in sources if s))
    result = []
    for item in merged.values():
        item["type"] = _classify(item.get("name"), item.get("vendor"), item["ip"], gateway, item.get("services"))
        clues = sum(bool(item.get(k)) for k in ("name", "vendor", "model")) + bool(item.get("services"))
        item["identification_confidence"] = "high" if item.get("model") and (item.get("vendor") or item.get("name")) else "medium" if clues >= 2 else "low"
        item["identity_notes"] = []
        if item.get("name"):
            item["identity_notes"].append("Observed hostname/service name")
        if item.get("vendor"):
            item["identity_notes"].append("MAC vendor or advertised manufacturer")
        if item.get("services"):
            item["identity_notes"].append("Advertised local network service")
        result.append(item)
    return sorted(result, key=lambda x: tuple(int(part) for part in x["ip"].split(".")))


def scan_network(cidr: str | None = None, include_service_discovery: bool = True) -> dict[str, Any]:
    overview = network_overview()
    active_network = overview.get("network")
    target = cidr or active_network
    if not target:
        raise ValueError("MeshOps could not determine the active IPv4 network. Check the active interface and try again.")
    network = validate_private_scan_scope(target, active_network)
    devices: list[dict[str, Any]] = []
    warnings: list[str] = []
    method_parts: list[str] = []

    if shutil.which("nmap"):
        try:
            devices.extend(_nmap_scan(network))
            method_parts.append("Nmap host discovery (no port scan)")
        except Exception as exc:
            warnings.append(f"Nmap discovery failed; using the ARP cache instead. {str(exc)[:180]}")
            devices.extend(_arp_cache())
    else:
        devices.extend(_arp_cache())
        warnings.append("Nmap is not installed. Host discovery is limited to the local ARP cache and multicast service observations.")
        method_parts.append("ARP cache")

    if include_service_discovery and overview.get("ipv4"):
        mdns, mdns_warning = _mdns_discovery(settings.mdns_discovery_seconds, network)
        devices.extend(mdns)
        method_parts.append("mDNS service discovery")
        if mdns_warning:
            warnings.append(mdns_warning)
        ssdp, ssdp_warning = _ssdp_discovery(overview["ipv4"], settings.ssdp_discovery_seconds, network)
        devices.extend(ssdp)
        method_parts.append("SSDP/UPnP discovery")
        if ssdp_warning:
            warnings.append(ssdp_warning)

    if overview.get("ipv4"):
        devices.append({"ip": overview["ipv4"], "mac": overview.get("interface_mac"), "name": overview.get("hostname"), "vendor": "Local machine", "source": "Local interface"})
    if overview.get("gateway"):
        devices.append({"ip": overview["gateway"], "mac": None, "name": "Default gateway", "vendor": None, "source": "Routing table"})

    final = _merge_devices(devices, overview.get("gateway"))
    final = [d for d in final if ipaddress.ip_address(d["ip"]) in network]
    return {
        "network": str(network),
        "count": len(final),
        "method": " + ".join(dict.fromkeys(method_parts)),
        "devices": final,
        "warnings": warnings,
        "warning": " ".join(warnings) if warnings else None,
        "scope_notice": f"Discovery was limited to {network}. Nmap host discovery and local multicast service discovery were used; no ports were scanned and no device access settings were changed.",
        "discovery_features": {"nmap": bool(shutil.which("nmap")), "mdns": include_service_discovery, "ssdp": include_service_discovery},
    }
