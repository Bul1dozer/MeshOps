//! Read-only adapters for host and local network metadata.

use std::net::IpAddr;

use chrono::Utc;
use meshops_domain::{
    ErrorCode, InterfaceKind, IpcError, NetworkInterface, NetworkSnapshot, PermissionState,
    Platform, SystemOverview,
};
use meshops_engine::PlatformAdapter;
use netdev::{Interface, interface::types::InterfaceType};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PlatformError {
    #[error("Could not read the host name: {0}")]
    Hostname(#[from] std::io::Error),
}

impl From<PlatformError> for IpcError {
    fn from(error: PlatformError) -> Self {
        Self::new(ErrorCode::InternalError, error.to_string(), true)
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct NativePlatformAdapter;

impl PlatformAdapter for NativePlatformAdapter {
    fn system_overview(&self) -> Result<SystemOverview, IpcError> {
        system_overview().map_err(IpcError::from)
    }

    fn network_interfaces(&self) -> Result<Vec<NetworkInterface>, IpcError> {
        Ok(collect_network_state().interfaces)
    }

    fn network_snapshot(&self) -> Result<NetworkSnapshot, IpcError> {
        Ok(collect_network_state().into_snapshot())
    }

    fn local_network_permission(&self) -> Result<PermissionState, IpcError> {
        // This adapter does not attempt network connections and does not query OS privacy
        // permission state. Reporting Unsupported is more accurate than claiming access.
        Ok(PermissionState::Unsupported)
    }
}

#[derive(Debug)]
struct NetworkState {
    interfaces: Vec<NetworkInterface>,
    default_gateway: Option<String>,
    dns_servers: Vec<String>,
}

impl NetworkState {
    fn into_snapshot(self) -> NetworkSnapshot {
        NetworkSnapshot {
            captured_at: Utc::now(),
            interfaces: self.interfaces,
            default_gateway: self.default_gateway,
            dns_servers: self.dns_servers,
            // SSID and radio measurements require a permission-aware, OS-specific Wi-Fi API.
            wifi: None,
        }
    }
}

fn collect_network_state() -> NetworkState {
    let raw_interfaces = netdev::get_interfaces();
    let mut dns_servers = Vec::new();
    let interfaces = raw_interfaces
        .iter()
        .map(|interface| {
            for server in &interface.dns_servers {
                let server = server.to_string();
                if !dns_servers.contains(&server) {
                    dns_servers.push(server);
                }
            }
            to_domain_interface(interface)
        })
        .collect();

    let default_gateway = netdev::get_default_gateway()
        .ok()
        .and_then(|gateway| {
            gateway
                .ipv4
                .first()
                .copied()
                .map(IpAddr::V4)
                .or_else(|| gateway.ipv6.first().copied().map(IpAddr::V6))
        })
        .map(|address| address.to_string());

    NetworkState {
        interfaces,
        default_gateway,
        dns_servers,
    }
}

fn to_domain_interface(interface: &Interface) -> NetworkInterface {
    NetworkInterface {
        id: interface.name.clone(),
        name: interface
            .friendly_name
            .clone()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| interface.name.clone()),
        kind: interface_kind(interface),
        mac_address: interface.mac_addr.as_ref().map(ToString::to_string),
        ipv4_addresses: interface.ipv4.iter().map(ToString::to_string).collect(),
        is_up: interface.is_up(),
        is_default_route: interface.default,
        mtu: interface.mtu,
    }
}

fn interface_kind(interface: &Interface) -> InterfaceKind {
    match interface.if_type {
        InterfaceType::Loopback => InterfaceKind::Loopback,
        InterfaceType::Wireless80211 | InterfaceType::PeerToPeerWireless => InterfaceKind::Wifi,
        InterfaceType::Tunnel | InterfaceType::Ppp | InterfaceType::Slip => InterfaceKind::Vpn,
        InterfaceType::Ethernet
        | InterfaceType::Ethernet3Megabit
        | InterfaceType::FastEthernetT
        | InterfaceType::FastEthernetFx
        | InterfaceType::GigabitEthernet => InterfaceKind::Ethernet,
        _ => InterfaceKind::Other,
    }
}

fn system_overview() -> Result<SystemOverview, PlatformError> {
    let hostname = hostname::get()?.to_string_lossy().trim().to_owned();
    let state = collect_network_state();
    let default_interface = state
        .interfaces
        .iter()
        .find(|interface| interface.is_default_route);
    let local_ipv4 = default_interface
        .and_then(|interface| interface.ipv4_addresses.first())
        .and_then(|address| address.split('/').next())
        .filter(|address| !address.is_empty())
        .map(str::to_owned);

    Ok(SystemOverview {
        hostname,
        platform: current_platform(),
        os_version: os_info::get().version().to_string(),
        architecture: std::env::consts::ARCH.to_owned(),
        active_interface_id: default_interface.map(|interface| interface.id.clone()),
        local_ipv4,
        default_gateway: state.default_gateway,
        network_permission: PermissionState::Unsupported,
    })
}

fn current_platform() -> Platform {
    #[cfg(target_os = "macos")]
    {
        Platform::Macos
    }
    #[cfg(target_os = "windows")]
    {
        Platform::Windows
    }
    #[cfg(target_os = "linux")]
    {
        Platform::Linux
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        Platform::Other
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use netdev::ipnet::Ipv4Net;

    #[test]
    fn interface_mapping_preserves_observed_values_and_classifies_wireless() {
        let mut interface = Interface::dummy();
        interface.name = "test-wlan0".into();
        interface.friendly_name = Some("Test Wi-Fi".into());
        interface.if_type = InterfaceType::Wireless80211;
        interface.ipv4 = vec!["192.0.2.10/24".parse::<Ipv4Net>().unwrap()];
        interface.mtu = Some(1500);
        interface.default = true;

        let mapped = to_domain_interface(&interface);

        assert_eq!(mapped.id, "test-wlan0");
        assert_eq!(mapped.name, "Test Wi-Fi");
        assert_eq!(mapped.kind, InterfaceKind::Wifi);
        assert_eq!(mapped.ipv4_addresses, ["192.0.2.10/24"]);
        assert!(mapped.is_default_route);
        assert_eq!(mapped.mtu, Some(1500));
    }

    #[test]
    fn interface_mapping_classifies_tunnels_and_loopback() {
        let mut interface = Interface::dummy();
        interface.if_type = InterfaceType::Tunnel;
        assert_eq!(interface_kind(&interface), InterfaceKind::Vpn);

        interface.if_type = InterfaceType::Loopback;
        assert_eq!(interface_kind(&interface), InterfaceKind::Loopback);
    }

    #[test]
    fn network_commands_return_a_contract_shaped_live_snapshot() {
        let adapter = NativePlatformAdapter;
        let snapshot = adapter.network_snapshot().unwrap();
        let value = serde_json::to_value(&snapshot).unwrap();

        assert!(value["capturedAt"].as_str().is_some());
        assert!(value["interfaces"].is_array());
        assert!(value["dnsServers"].is_array());
        assert!(value["wifi"].is_null());
    }

    #[test]
    fn system_overview_uses_live_host_metadata_without_claiming_permission() {
        let overview = NativePlatformAdapter.system_overview().unwrap();

        assert!(!overview.hostname.is_empty());
        assert!(!overview.os_version.is_empty());
        assert!(!overview.architecture.is_empty());
        assert_eq!(overview.network_permission, PermissionState::Unsupported);
    }
}
