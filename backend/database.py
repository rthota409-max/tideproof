"""SQLite database configuration, schema initialization, and connection helpers for TideProof."""

import os
import sqlite3
from pathlib import Path

DB_PATH = Path(os.getenv("TIDEPROOF_DB_PATH", Path(__file__).resolve().parent / "tideproof.db"))

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_code TEXT UNIQUE NOT NULL,
    organization_name TEXT NOT NULL,
    community_name TEXT NOT NULL,
    site_name TEXT NOT NULL,
    region TEXT NOT NULL,
    claimed_planting_date TEXT NOT NULL,
    area_hectares REAL NOT NULL,
    geometry_geojson TEXT NOT NULL,
    gmw_pre_restoration_cover_pct REAL NOT NULL,
    cloud_cover_pct REAL NOT NULL,
    observation_count INTEGER NOT NULL,
    community_notes TEXT NOT NULL,
    owner_username TEXT,
    data_origin TEXT NOT NULL DEFAULT 'synthetic',
    scene_ids_json TEXT
);

CREATE TABLE IF NOT EXISTS time_series (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    plot_type TEXT NOT NULL CHECK (plot_type IN ('claim', 'control_pool')),
    control_id TEXT,
    ndvi REAL NOT NULL,
    mndwi REAL NOT NULL,
    valid_pixel_ratio REAL NOT NULL DEFAULT 0.90,
    data_origin TEXT NOT NULL DEFAULT 'synthetic',
    FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gmw_baseline (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gmw_id TEXT UNIQUE NOT NULL,
    baseline_year INTEGER NOT NULL,
    area_ha REAL NOT NULL,
    geometry_geojson TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL,
    source_name TEXT NOT NULL,
    area_hectares REAL NOT NULL,
    sapling_count INTEGER NOT NULL,
    claimed_planting_date TEXT NOT NULL,
    notes TEXT NOT NULL,
    FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    block_index INTEGER UNIQUE NOT NULL,
    claim_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    editor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    previous_hash TEXT NOT NULL,
    block_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    organization TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('community_user', 'verifier_buyer')),
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_uploads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id TEXT NOT NULL,
    uploaded_by_user_id INTEGER NOT NULL,
    uploaded_by_name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('field_photo', 'village_notebook', 'forest_dept_record', 'consultant_sheet', 'boundary_geojson')),
    filename TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    file_sha256 TEXT NOT NULL,
    capture_date TEXT NOT NULL,
    gps_lat REAL,
    gps_lon REAL,
    notes TEXT NOT NULL,
    review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'verified', 'needs_clarification')),
    reviewer_note TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_workflow_state (
    claim_code TEXT PRIMARY KEY,
    community_photo_count INTEGER NOT NULL DEFAULT 0,
    community_survival_notes TEXT,
    community_submitted_by TEXT,
    community_submitted_at TEXT,
    reconciliation_signed_off INTEGER NOT NULL DEFAULT 0,
    reconciliation_signed_off_by TEXT,
    reconciliation_signed_off_at TEXT,
    reconciliation_signoff_note TEXT,
    last_inspection_by TEXT,
    last_inspection_at TEXT,
    last_inspection_notes TEXT,
    last_inspection_survival_pct REAL
);

CREATE TABLE IF NOT EXISTS verifier_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_code TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('Verified', 'Flagged', 'More Evidence Required', 'Dispute Escalated')),
    rationale TEXT NOT NULL,
    decided_by_user_id INTEGER,
    decided_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_code TEXT NOT NULL,
    requested_item TEXT NOT NULL,
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'resolved')),
    requested_by_name TEXT NOT NULL,
    resolution_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_claims_code ON claims(claim_code);
CREATE INDEX IF NOT EXISTS idx_ts_claim_plot_date ON time_series(claim_id, plot_type, date);
CREATE INDEX IF NOT EXISTS idx_ts_control_id ON time_series(control_id);
CREATE INDEX IF NOT EXISTS idx_sources_claim ON source_records(claim_id);
CREATE INDEX IF NOT EXISTS idx_ledger_block ON audit_ledger(block_index);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_uploads_claim ON claim_uploads(claim_id);
CREATE INDEX IF NOT EXISTS idx_decisions_claim ON verifier_decisions(claim_code);
CREATE INDEX IF NOT EXISTS idx_evreq_claim ON evidence_requests(claim_code);
"""


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    """Return a SQLite connection with row factory and foreign keys enabled."""
    target_path = db_path or DB_PATH
    conn = sqlite3.connect(target_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(db_path: Path | None = None, reset: bool = False) -> Path:
    """Initialize the TideProof SQLite database schema."""
    target_path = Path(db_path) if db_path else DB_PATH
    target_path.parent.mkdir(parents=True, exist_ok=True)

    with get_connection(target_path) as conn:
        if reset:
            conn.executescript(
                """
                DROP TABLE IF EXISTS claim_uploads;
                DROP TABLE IF EXISTS claim_workflow_state;
                DROP TABLE IF EXISTS users;
                DROP TABLE IF EXISTS audit_ledger;
                DROP TABLE IF EXISTS source_records;
                DROP TABLE IF EXISTS time_series;
                DROP TABLE IF EXISTS claims;
                DROP TABLE IF EXISTS gmw_baseline;
                """
            )
        conn.executescript(SCHEMA_SQL)
        # Safe migrations for existing databases
        claim_cols = {r["name"] for r in conn.execute("PRAGMA table_info(claims)").fetchall()}
        if "data_origin" not in claim_cols:
            conn.execute("ALTER TABLE claims ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'synthetic'")
        if "scene_ids_json" not in claim_cols:
            conn.execute("ALTER TABLE claims ADD COLUMN scene_ids_json TEXT")
        ts_cols = {r["name"] for r in conn.execute("PRAGMA table_info(time_series)").fetchall()}
        if "data_origin" not in ts_cols:
            conn.execute("ALTER TABLE time_series ADD COLUMN data_origin TEXT NOT NULL DEFAULT 'synthetic'")
        conn.commit()

    return target_path


if __name__ == "__main__":
    initialized_path = init_db()
    print(f"Initialized TideProof SQLite database at {initialized_path}")
