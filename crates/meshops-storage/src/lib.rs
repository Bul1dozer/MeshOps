//! Local SQLite persistence. Migrations are monotonic and safe to rerun.

use std::path::Path;

use chrono::{DateTime, Utc};
use meshops_domain::{ErrorCode, IpcError};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use thiserror::Error;
use uuid::Uuid;

const SCHEMA_VERSION: i64 = 1;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("SQLite operation failed: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Could not serialize stored payload: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("Database schema version {found} is newer than supported version {supported}")]
    UnsupportedSchema { found: i64, supported: i64 },
}

impl From<StorageError> for IpcError {
    fn from(error: StorageError) -> Self {
        IpcError::new(ErrorCode::StorageError, error.to_string(), true)
    }
}

pub struct Database {
    connection: Connection,
}

pub trait DiagnosticRunRepository {
    fn save_diagnostic_run(
        &self,
        run_id: Uuid,
        status: &str,
        started_at: DateTime<Utc>,
    ) -> Result<(), StorageError>;
    fn find_diagnostic_run_status(&self, run_id: Uuid) -> Result<Option<String>, StorageError>;
}

pub trait AuditEventRepository {
    fn append_audit_event(
        &self,
        event_type: &str,
        payload: &serde_json::Value,
        occurred_at: DateTime<Utc>,
    ) -> Result<Uuid, StorageError>;
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, StorageError> {
        let mut connection = Connection::open(path)?;
        configure(&connection)?;
        migrate(&mut connection)?;
        Ok(Self { connection })
    }

    pub fn in_memory() -> Result<Self, StorageError> {
        let mut connection = Connection::open_in_memory()?;
        configure(&connection)?;
        migrate(&mut connection)?;
        Ok(Self { connection })
    }

    pub fn schema_version(&self) -> Result<i64, StorageError> {
        Ok(self
            .connection
            .pragma_query_value(None, "user_version", |row| row.get(0))?)
    }
}

impl DiagnosticRunRepository for Database {
    fn save_diagnostic_run(
        &self,
        run_id: Uuid,
        status: &str,
        started_at: DateTime<Utc>,
    ) -> Result<(), StorageError> {
        self.connection.execute(
            "INSERT INTO diagnostic_runs (id, status, started_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET status = excluded.status",
            params![run_id.to_string(), status, started_at.to_rfc3339()],
        )?;
        Ok(())
    }

    fn find_diagnostic_run_status(&self, run_id: Uuid) -> Result<Option<String>, StorageError> {
        Ok(self
            .connection
            .query_row(
                "SELECT status FROM diagnostic_runs WHERE id = ?1",
                [run_id.to_string()],
                |row| row.get(0),
            )
            .optional()?)
    }
}

impl AuditEventRepository for Database {
    fn append_audit_event(
        &self,
        event_type: &str,
        payload: &serde_json::Value,
        occurred_at: DateTime<Utc>,
    ) -> Result<Uuid, StorageError> {
        let id = Uuid::new_v4();
        let payload_json = serde_json::to_string(payload)?;
        self.connection.execute(
            "INSERT INTO audit_events (id, event_type, payload_json, occurred_at) VALUES (?1, ?2, ?3, ?4)",
            params![id.to_string(), event_type, payload_json, occurred_at.to_rfc3339()],
        )?;
        Ok(id)
    }
}

fn configure(connection: &Connection) -> Result<(), rusqlite::Error> {
    connection.pragma_update(None, "foreign_keys", "ON")?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(())
}

fn migrate(connection: &mut Connection) -> Result<(), StorageError> {
    let current: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if current > SCHEMA_VERSION {
        return Err(StorageError::UnsupportedSchema {
            found: current,
            supported: SCHEMA_VERSION,
        });
    }
    if current == 0 {
        let transaction = connection.transaction()?;
        apply_initial_migration(&transaction)?;
        transaction.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        transaction.commit()?;
    }
    Ok(())
}

fn apply_initial_migration(transaction: &Transaction<'_>) -> Result<(), rusqlite::Error> {
    transaction.execute_batch(include_str!("../migrations/0001_initial.sql"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initial_migration_is_versioned_and_idempotent() {
        let mut connection = Connection::open_in_memory().unwrap();
        migrate(&mut connection).unwrap();
        migrate(&mut connection).unwrap();
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 1);
        let table_count: i64 = connection.query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('diagnostic_runs','audit_events')", [], |row| row.get(0)).unwrap();
        assert_eq!(table_count, 2);
    }

    #[test]
    fn stores_and_updates_run_status_without_duplicate_rows() {
        let database = Database::in_memory().unwrap();
        let id = Uuid::new_v4();
        let now = Utc::now();
        database.save_diagnostic_run(id, "queued", now).unwrap();
        database.save_diagnostic_run(id, "cancelled", now).unwrap();
        assert_eq!(
            database.find_diagnostic_run_status(id).unwrap().as_deref(),
            Some("cancelled")
        );
    }

    #[test]
    fn writes_audit_event_as_json() {
        let database = Database::in_memory().unwrap();
        let id = database
            .append_audit_event(
                "permission_changed",
                &serde_json::json!({"state":"granted"}),
                Utc::now(),
            )
            .unwrap();
        let count: i64 = database
            .connection
            .query_row(
                "SELECT count(*) FROM audit_events WHERE id=?1",
                [id.to_string()],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }
}
