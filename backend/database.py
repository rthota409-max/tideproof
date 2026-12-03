"""SQLite database configuration and connection helpers for TideProof."""

import os
import sqlite3
from pathlib import Path

DB_PATH = Path(os.getenv("TIDEPROOF_DB_PATH", Path(__file__).resolve().parent / "tideproof.db"))


def get_connection() -> sqlite3.Connection:
    """Return a SQLite connection with row factory enabled."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn
