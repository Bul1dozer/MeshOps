use std::{fs, path::PathBuf, sync::Mutex};

use meshops_domain::{
    AppInfo, AppMode, CancelDiagnosticResponse, DeviceTrustState, DiagnosticProfile, DiagnosticRun,
    DiagnosticRunAccepted, ErrorCode, IpcError, MeshEvent, NetworkInterface, NetworkSnapshot, Page,
    Platform, Preferences, SystemOverview, Topology,
};
use meshops_engine::PlatformAdapter;
use meshops_engine::ProgressSink;
use meshops_platform::NativePlatformAdapter;
use meshops_storage::Database;
use tauri::{Emitter, Manager};

pub const DIAGNOSTIC_PROGRESS_EVENT: &str = "diagnostic://progress";
pub const DIAGNOSTIC_COMPLETED_EVENT: &str = "diagnostic://completed";
pub const DEVICE_OBSERVED_EVENT: &str = "device://observed";
pub const NETWORK_PERMISSION_CHANGED_EVENT: &str = "network://permission-changed";

pub struct TauriProgressSink(tauri::AppHandle);

impl TauriProgressSink {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self(app)
    }
}

impl ProgressSink for TauriProgressSink {
    fn emit(&self, progress: meshops_domain::ProbeProgress) -> Result<(), IpcError> {
        self.0
            .emit(DIAGNOSTIC_PROGRESS_EVENT, progress)
            .map_err(|error| {
                IpcError::new(
                    ErrorCode::InternalError,
                    format!("Could not deliver diagnostic progress: {error}"),
                    true,
                )
            })
    }
}

struct AppState {
    _database: Mutex<Database>,
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        name: "MeshOps".into(),
        version: "0.1.0-dev".into(),
        platform: current_platform(),
        mode: AppMode::Local,
    }
}

#[tauri::command]
fn get_system_overview() -> Result<SystemOverview, IpcError> {
    NativePlatformAdapter.system_overview()
}

#[tauri::command]
fn list_network_interfaces() -> Result<Vec<NetworkInterface>, IpcError> {
    NativePlatformAdapter.network_interfaces()
}

#[tauri::command]
fn get_network_snapshot() -> Result<NetworkSnapshot, IpcError> {
    NativePlatformAdapter.network_snapshot()
}

#[tauri::command]
fn run_diagnostic(
    profile: DiagnosticProfile,
    target: Option<String>,
    authorised: bool,
) -> Result<DiagnosticRunAccepted, IpcError> {
    if !authorised {
        return Err(IpcError::new(
            ErrorCode::PermissionDenied,
            "Explicit network authorisation is required.",
            false,
        ));
    }
    if target.is_some() {
        // The current IPC v1 request has no interface identifier. Until a real
        // interface adapter exists, a supplied scope cannot be safely bound.
        return Err(IpcError::new(
            ErrorCode::InvalidScope,
            "A target cannot be verified against a selected local interface yet.",
            false,
        ));
    }
    let _ = profile;
    Err(IpcError::not_available("Diagnostic probes"))
}

#[tauri::command]
fn cancel_diagnostic(run_id: uuid::Uuid) -> Result<CancelDiagnosticResponse, IpcError> {
    let _ = run_id;
    Err(IpcError::not_available("Diagnostic cancellation"))
}

#[tauri::command]
fn get_diagnostic_run(run_id: uuid::Uuid) -> Result<DiagnosticRun, IpcError> {
    let _ = run_id;
    Err(IpcError::not_available("Diagnostic run history"))
}

#[tauri::command]
fn list_devices(
    network_id: Option<String>,
    trust_state: Option<DeviceTrustState>,
    limit: Option<u16>,
    cursor: Option<String>,
) -> Result<Page<meshops_domain::DeviceSummary>, IpcError> {
    let _ = (network_id, trust_state, cursor);
    if limit.is_some_and(|value| value == 0 || value > 200) {
        return Err(IpcError::new(
            ErrorCode::InternalError,
            "Device page limit must be between 1 and 200.",
            false,
        ));
    }
    Err(IpcError::not_available("Device inventory"))
}

#[tauri::command]
fn get_topology() -> Result<Topology, IpcError> {
    Err(IpcError::not_available("Topology observations"))
}

#[tauri::command]
fn list_events() -> Result<Vec<MeshEvent>, IpcError> {
    Err(IpcError::not_available("Event history"))
}

#[tauri::command]
fn get_preferences() -> Result<Preferences, IpcError> {
    Err(IpcError::not_available("Preference storage"))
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

fn database_path(app: &tauri::AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let directory = app.path().app_data_dir()?;
    fs::create_dir_all(&directory)?;
    Ok(directory.join("meshops.sqlite3"))
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let path = database_path(app.handle())?;
            let database = Database::open(path)?;
            app.manage(AppState {
                _database: Mutex::new(database),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            get_system_overview,
            list_network_interfaces,
            get_network_snapshot,
            run_diagnostic,
            cancel_diagnostic,
            get_diagnostic_run,
            list_devices,
            get_topology,
            list_events,
            get_preferences,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run MeshOps desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;
    use serde_json::Value;

    #[test]
    fn get_app_info_matches_contract_shape() {
        let value: Value = serde_json::to_value(get_app_info()).unwrap();
        assert_eq!(value["name"], "MeshOps");
        assert_eq!(value["version"], "0.1.0-dev");
        assert!(matches!(
            value["platform"].as_str(),
            Some("macos" | "windows" | "linux" | "other")
        ));
        assert_eq!(value["mode"], "local");
    }

    #[test]
    fn diagnostics_never_return_fabricated_runs() {
        let error = run_diagnostic(DiagnosticProfile::Quick, None, true).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAvailable);
        assert!(!error.retryable);
    }

    #[test]
    fn diagnostic_rejects_missing_authorisation() {
        assert_eq!(
            run_diagnostic(DiagnosticProfile::Lan, None, false)
                .unwrap_err()
                .code,
            ErrorCode::PermissionDenied
        );
    }

    #[test]
    fn target_diagnostic_requires_bindable_scope() {
        assert_eq!(
            run_diagnostic(DiagnosticProfile::Lan, Some("192.168.1.0/24".into()), true)
                .unwrap_err()
                .code,
            ErrorCode::InvalidScope
        );
    }

    #[test]
    fn device_page_bounds_are_checked() {
        assert_eq!(
            list_devices(None, None, Some(201), None).unwrap_err().code,
            ErrorCode::InternalError
        );
        assert_eq!(
            list_devices(None, None, Some(0), None).unwrap_err().code,
            ErrorCode::InternalError
        );
    }

    #[test]
    fn domain_timestamp_uses_rfc3339_serialization() {
        let snapshot = meshops_domain::NetworkSnapshot {
            captured_at: Utc::now(),
            interfaces: vec![],
            default_gateway: None,
            dns_servers: vec![],
            wifi: None,
        };
        assert!(
            serde_json::to_value(snapshot).unwrap()["capturedAt"]
                .as_str()
                .unwrap()
                .contains('T')
        );
    }
}
