CREATE TABLE diagnostic_runs (
    id TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','cancelling','completed','failed','cancelled')),
    started_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE INDEX diagnostic_runs_started_at_idx ON diagnostic_runs(started_at DESC);

CREATE TABLE audit_events (
    id TEXT PRIMARY KEY NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    occurred_at TEXT NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (acknowledged IN (0,1))
);

CREATE INDEX audit_events_occurred_at_idx ON audit_events(occurred_at DESC);
