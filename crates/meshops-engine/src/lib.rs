//! Safe orchestration boundaries. Concrete probes must implement these traits.

use std::{collections::HashMap, net::IpAddr, sync::Mutex};

use chrono::{DateTime, Utc};
use ipnet::IpNet;
use meshops_domain::{
    ErrorCode, IpcError, NetworkInterface, NetworkSnapshot, PermissionState, ProbeProgress,
    RunDiagnosticRequest, SystemOverview,
};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub const MAX_SCOPE_HOSTS: u128 = 4096;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthorisedScope {
    pub network: IpNet,
    pub interface_id: String,
}

impl AuthorisedScope {
    pub fn parse(target: &str, interface_id: &str, authorised: bool) -> Result<Self, IpcError> {
        if !authorised {
            return Err(IpcError::new(
                ErrorCode::PermissionDenied,
                "Explicit network authorisation is required.",
                false,
            ));
        }
        if interface_id.trim().is_empty() {
            return Err(IpcError::new(
                ErrorCode::InvalidScope,
                "A selected local interface is required.",
                false,
            ));
        }
        let network: IpNet = target.parse().map_err(|_| {
            IpcError::new(
                ErrorCode::InvalidScope,
                "Target must be a valid IP network in CIDR notation.",
                false,
            )
        })?;
        if !is_local_network(network) {
            return Err(IpcError::new(
                ErrorCode::InvalidScope,
                "Only private, loopback, or link-local network scopes are allowed.",
                false,
            ));
        }
        let address_bits = if network.addr().is_ipv4() { 32 } else { 128 };
        let host_bits = address_bits - network.prefix_len();
        if u32::from(host_bits) > MAX_SCOPE_HOSTS.trailing_zeros() {
            return Err(IpcError::new(
                ErrorCode::InvalidScope,
                format!("Target scope exceeds the {MAX_SCOPE_HOSTS} host limit."),
                false,
            ));
        }
        Ok(Self {
            network,
            interface_id: interface_id.trim().to_owned(),
        })
    }
}

fn is_local_network(network: IpNet) -> bool {
    match network.network() {
        IpAddr::V4(ip) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

#[derive(Debug, Clone)]
pub struct DiagnosticContext {
    pub run_id: Uuid,
    pub started_at: DateTime<Utc>,
    pub cancellation: CancellationToken,
}

pub trait DiagnosticEngine: Send + Sync {
    fn run(
        &self,
        request: RunDiagnosticRequest,
        context: DiagnosticContext,
    ) -> Result<(), IpcError>;
}

pub trait ProgressSink: Send + Sync {
    fn emit(&self, progress: ProbeProgress) -> Result<(), IpcError>;
}

/// Boundary implemented separately by macOS and Windows native adapters.
/// Implementations must report only observed operating-system data.
pub trait PlatformAdapter: Send + Sync {
    fn system_overview(&self) -> Result<SystemOverview, IpcError>;
    fn network_interfaces(&self) -> Result<Vec<NetworkInterface>, IpcError>;
    fn network_snapshot(&self) -> Result<NetworkSnapshot, IpcError>;
    fn local_network_permission(&self) -> Result<PermissionState, IpcError>;
}

#[derive(Default)]
pub struct CancellationRegistry {
    tokens: Mutex<HashMap<Uuid, CancellationToken>>,
}

impl CancellationRegistry {
    pub fn register(&self, run_id: Uuid) -> Result<CancellationToken, IpcError> {
        let mut tokens = self.tokens.lock().map_err(|_| {
            IpcError::new(
                ErrorCode::InternalError,
                "Diagnostic cancellation state is unavailable.",
                true,
            )
        })?;
        if tokens.contains_key(&run_id) {
            return Err(IpcError::new(
                ErrorCode::InternalError,
                "Diagnostic run is already registered.",
                false,
            ));
        }
        let token = CancellationToken::new();
        tokens.insert(run_id, token.clone());
        Ok(token)
    }

    pub fn cancel(&self, run_id: Uuid) -> Result<(), IpcError> {
        let tokens = self.tokens.lock().map_err(|_| {
            IpcError::new(
                ErrorCode::InternalError,
                "Diagnostic cancellation state is unavailable.",
                true,
            )
        })?;
        let token = tokens.get(&run_id).ok_or_else(|| {
            IpcError::new(
                ErrorCode::NotAvailable,
                "Diagnostic run was not found.",
                false,
            )
        })?;
        token.cancel();
        Ok(())
    }

    pub fn remove(&self, run_id: Uuid) {
        if let Ok(mut tokens) = self.tokens.lock() {
            tokens.remove(&run_id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_missing_authorisation_and_non_local_ranges() {
        assert_eq!(
            AuthorisedScope::parse("192.168.1.0/24", "en0", false)
                .unwrap_err()
                .code,
            ErrorCode::PermissionDenied
        );
        assert_eq!(
            AuthorisedScope::parse("8.8.8.0/24", "en0", true)
                .unwrap_err()
                .code,
            ErrorCode::InvalidScope
        );
    }

    #[test]
    fn accepts_bounded_private_ipv4_and_ula_ipv6() {
        assert!(AuthorisedScope::parse("192.168.1.0/24", "en0", true).is_ok());
        assert!(AuthorisedScope::parse("fd12:3456::/120", "en0", true).is_ok());
    }

    #[test]
    fn rejects_large_ranges_and_empty_interfaces() {
        assert_eq!(
            AuthorisedScope::parse("10.0.0.0/8", "en0", true)
                .unwrap_err()
                .code,
            ErrorCode::InvalidScope
        );
        assert_eq!(
            AuthorisedScope::parse("10.0.0.0/24", " ", true)
                .unwrap_err()
                .code,
            ErrorCode::InvalidScope
        );
    }

    #[test]
    fn cancellation_token_is_cancelled_through_registry() {
        let registry = CancellationRegistry::default();
        let run = Uuid::new_v4();
        let token = registry.register(run).unwrap();
        registry.cancel(run).unwrap();
        assert!(token.is_cancelled());
    }
}
