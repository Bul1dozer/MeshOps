import tempfile
import unittest
from pathlib import Path

from meshops.discovery import _merge_devices
from meshops.network import validate_private_scan_scope
from meshops.storage import Store
from meshops.topology import build_topology


class ScopeValidationTests(unittest.TestCase):
    def test_accepts_active_private_subnet(self):
        result = validate_private_scan_scope("192.168.8.0/24", "192.168.8.0/24")
        self.assertEqual(str(result), "192.168.8.0/24")

    def test_rejects_public_network(self):
        with self.assertRaises(ValueError):
            validate_private_scan_scope("8.8.8.0/24", "192.168.8.0/24")

    def test_rejects_scope_larger_than_24(self):
        with self.assertRaises(ValueError):
            validate_private_scan_scope("192.168.0.0/16", "192.168.8.0/24")

    def test_rejects_unrelated_private_network(self):
        with self.assertRaises(ValueError):
            validate_private_scan_scope("192.168.9.0/24", "192.168.8.0/24")

    def test_rejects_ipv6(self):
        with self.assertRaises(ValueError):
            validate_private_scan_scope("fd00::/64", "192.168.8.0/24")


class DeviceEnrichmentTests(unittest.TestCase):
    def test_merges_vendor_and_service_clues_by_ip(self):
        items = [
            {"ip": "192.168.8.20", "mac": "aa:bb:cc:dd:ee:ff", "vendor": "Apple", "source": "Nmap host discovery"},
            {"ip": "192.168.8.20", "name": "Living Room Apple TV", "services": ["_airplay._tcp.local."], "source": "mDNS service discovery"},
        ]
        result = _merge_devices(items, "192.168.8.1")
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["vendor"], "Apple")
        self.assertIn("_airplay._tcp.local.", result[0]["services"])
        self.assertIn(result[0]["identification_confidence"], {"medium", "high"})


class DeviceEventTests(unittest.TestCase):
    def test_first_scan_is_baseline_and_second_scan_records_new_device(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp) / "meshops.db")
            first = [{"ip": "192.168.8.10", "mac": "aa:aa:aa:aa:aa:10", "name": "Known PC", "source": "Nmap"}]
            baseline_events = store.record_discovery("192.168.8.0/24", "Nmap", first)
            self.assertEqual(baseline_events, [])

            second = first + [{"ip": "192.168.8.11", "mac": "aa:aa:aa:aa:aa:11", "name": "New phone", "source": "mDNS"}]
            events = store.record_discovery("192.168.8.0/24", "Nmap + mDNS", second)
            self.assertEqual(len(events), 1)
            self.assertEqual(events[0]["event_type"], "new_device")
            self.assertEqual(len(store.recent_events()), 1)
            self.assertEqual(len(store.recent_sightings()), 2)

    def test_event_can_be_acknowledged(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp) / "meshops.db")
            store.record_discovery("192.168.8.0/24", "Nmap", [{"ip": "192.168.8.10", "mac": "aa:aa:aa:aa:aa:10"}])
            events = store.record_discovery("192.168.8.0/24", "Nmap", [
                {"ip": "192.168.8.10", "mac": "aa:aa:aa:aa:aa:10"},
                {"ip": "192.168.8.11", "mac": "aa:aa:aa:aa:aa:11"},
            ])
            self.assertTrue(store.acknowledge_event(events[0]["id"]))
            self.assertEqual(store.recent_events(unacknowledged_only=True), [])


class TopologyTests(unittest.TestCase):
    def test_only_adds_parent_edge_when_uplink_reference_matches(self):
        overview = {"gateway": "192.168.8.1", "network": "192.168.8.0/24"}
        snapshot = {"network": "192.168.8.0/24", "devices": [
            {"ip": "192.168.8.50", "mac": "00:00:00:00:00:50", "name": "Office PC", "source": "Nmap"}
        ]}
        inventory = {"infrastructure": [
            {"id": "gw-1", "name": "Main Gateway", "ip": "192.168.8.1", "mac": "00:00:00:00:00:01", "model": "UniFi Gateway", "features": ["gateway"], "uplink": None},
            {"id": "sw-1", "name": "Office Switch", "ip": "192.168.8.2", "mac": "00:00:00:00:00:02", "model": "USW-24", "features": ["switching"], "uplink": {"deviceId": "gw-1"}},
        ], "clients": []}
        graph = build_topology(overview, snapshot, inventory)
        parent_edges = [edge for edge in graph["edges"] if edge["kind"] == "physical_candidate"]
        self.assertEqual(len(parent_edges), 1)
        self.assertEqual(parent_edges[0]["from"], "gateway")
        self.assertEqual(graph["summary"]["endpoints"], 1)


if __name__ == "__main__":
    unittest.main()
