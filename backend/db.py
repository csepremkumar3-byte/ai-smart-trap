"""
Database layer for ICAR-CICR AI Smart Trap Platform.
Production: PostgreSQL 16 (via psycopg2-binary).
Local unit tests: seamless SQLite fallback when DATABASE_URL starts with 'sqlite://'.
"""

import os
import sqlite3
import hashlib
import secrets
from contextlib import contextmanager
from typing import Any, Dict, List, Optional

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    psycopg2 = None

DATABASE_URL = os.getenv("DATABASE_URL", "")
DATA_DIR = os.getenv("DATA_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"))
if not DATABASE_URL.startswith(("postgres://", "postgresql://", "sqlite:///")):
    os.makedirs(DATA_DIR, exist_ok=True)
DEFAULT_SQLITE_PATH = os.path.join(DATA_DIR, "traps.db")

# Exact Official 3 States & 7 Districts Mapping
DISTRICTS_BY_STATE: Dict[str, List[str]] = {
    "Punjab": ["Bathinda", "Mansa", "Sri Muktsar"],
    "Haryana": ["Sirsa", "Hisar"],
    "Rajasthan": ["Sri Ganganagar", "Hanumangarh"],
}

ALL_STATES = list(DISTRICTS_BY_STATE.keys())
ALL_DISTRICTS = [d for ds in DISTRICTS_BY_STATE.values() for d in ds]

DISTRICT_TO_STATE: Dict[str, str] = {
    dist: state
    for state, dists in DISTRICTS_BY_STATE.items()
    for dist in dists
}

# Exact 11 Official Role-Based User Accounts
DEFAULT_USERS = [
    {
        "id": "central_directorate",
        "username": "admin",
        "password": os.getenv("ADMIN_DEFAULT_PASSWORD", "admin123"),
        "name": "Dr. K. Rameash",
        "designation": "Principal Scientist, ICAR-CICR",
        "department": "ICAR - Central Institute for Cotton Research",
        "role_level": "overall",
        "state": None,
        "district": None,
        "jurisdiction": "All 3 States & 7 Districts (National)",
    },
    # State Nodal Officers (3 States)
    {
        "id": "state_punjab",
        "username": "punjab",
        "password": "punjab123",
        "name": "State Nodal Officer - Punjab",
        "designation": "Joint Director (Plant Protection)",
        "department": "Department of Agriculture & Farmers Welfare, Punjab",
        "role_level": "state",
        "state": "Punjab",
        "district": None,
        "jurisdiction": "Bathinda, Mansa, Sri Muktsar",
    },
    {
        "id": "state_haryana",
        "username": "haryana",
        "password": "haryana123",
        "name": "State Nodal Officer - Haryana",
        "designation": "Joint Director (Cotton)",
        "department": "Department of Agriculture & Farmers Welfare, Haryana",
        "role_level": "state",
        "state": "Haryana",
        "district": None,
        "jurisdiction": "Sirsa, Hisar",
    },
    {
        "id": "state_rajasthan",
        "username": "rajasthan",
        "password": "rajasthan123",
        "name": "State Nodal Officer - Rajasthan",
        "designation": "Joint Director (Plant Protection)",
        "department": "Department of Agriculture, Rajasthan",
        "role_level": "state",
        "state": "Rajasthan",
        "district": None,
        "jurisdiction": "Sri Ganganagar, Hanumangarh",
    },
    # District Officers (7 Districts)
    {
        "id": "dist_bathinda",
        "username": "bathinda",
        "password": "bathinda123",
        "name": "Chief Agriculture Officer - Bathinda",
        "designation": "District Agriculture Officer - Bathinda",
        "department": "Department of Agriculture & Farmers Welfare, Punjab",
        "role_level": "district",
        "state": "Punjab",
        "district": "Bathinda",
        "jurisdiction": "Bathinda District Traps",
    },
    {
        "id": "dist_mansa",
        "username": "mansa",
        "password": "mansa123",
        "name": "Chief Agriculture Officer - Mansa",
        "designation": "District Agriculture Officer - Mansa",
        "department": "Department of Agriculture & Farmers Welfare, Punjab",
        "role_level": "district",
        "state": "Punjab",
        "district": "Mansa",
        "jurisdiction": "Mansa District Traps",
    },
    {
        "id": "dist_muktsar",
        "username": "muktsar",
        "password": "muktsar123",
        "name": "Chief Agriculture Officer - Sri Muktsar",
        "designation": "District Agriculture Officer - Sri Muktsar",
        "department": "Department of Agriculture & Farmers Welfare, Punjab",
        "role_level": "district",
        "state": "Punjab",
        "district": "Sri Muktsar",
        "jurisdiction": "Sri Muktsar District Traps",
    },
    {
        "id": "dist_sirsa",
        "username": "sirsa",
        "password": "sirsa123",
        "name": "Deputy Director of Agriculture - Sirsa",
        "designation": "District Agriculture Officer - Sirsa",
        "department": "Department of Agriculture & Farmers Welfare, Haryana",
        "role_level": "district",
        "state": "Haryana",
        "district": "Sirsa",
        "jurisdiction": "Sirsa District Traps",
    },
    {
        "id": "dist_hisar",
        "username": "hisar",
        "password": "hisar123",
        "name": "Deputy Director of Agriculture - Hisar",
        "designation": "District Agriculture Officer - Hisar",
        "department": "Department of Agriculture & Farmers Welfare, Haryana",
        "role_level": "district",
        "state": "Haryana",
        "district": "Hisar",
        "jurisdiction": "Hisar District Traps",
    },
    {
        "id": "dist_ganganagar",
        "username": "ganganagar",
        "password": "ganganagar123",
        "name": "Deputy Director of Agriculture - Sri Ganganagar",
        "designation": "District Agriculture Officer - Sri Ganganagar",
        "department": "Department of Agriculture, Rajasthan",
        "role_level": "district",
        "state": "Rajasthan",
        "district": "Sri Ganganagar",
        "jurisdiction": "Sri Ganganagar District Traps",
    },
    {
        "id": "dist_hanumangarh",
        "username": "hanumangarh",
        "password": "hanumangarh123",
        "name": "Deputy Director of Agriculture - Hanumangarh",
        "designation": "District Agriculture Officer - Hanumangarh",
        "department": "Department of Agriculture, Rajasthan",
        "role_level": "district",
        "state": "Rajasthan",
        "district": "Hanumangarh",
        "jurisdiction": "Hanumangarh District Traps",
    },
]


def is_postgres() -> bool:
    url = os.getenv("DATABASE_URL", DATABASE_URL)
    return url.startswith("postgresql://") or url.startswith("postgres://")


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt, expected = stored_hash.split("$", 2)
        if scheme != "pbkdf2_sha256":
            return False
        actual = hash_password(password, salt)
        return secrets.compare_digest(actual, stored_hash)
    except Exception:
        return False


def _adapt_sql(sql: str) -> str:
    """Convert %s placeholders to ? when running against local SQLite."""
    if is_postgres():
        return sql
    return sql.replace("%s", "?")


@contextmanager
def get_conn():
    url = os.getenv("DATABASE_URL", DATABASE_URL)
    if is_postgres():
        if psycopg2 is None:
            raise RuntimeError("psycopg2-binary is required for PostgreSQL connections")
        conn = psycopg2.connect(url)
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    else:
        db_path = DEFAULT_SQLITE_PATH
        if url.startswith("sqlite:///"):
            db_path = url.replace("sqlite:///", "", 1)
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def fetch_all(conn, sql: str, params: tuple = ()) -> List[Dict[str, Any]]:
    sql = _adapt_sql(sql)
    if is_postgres():
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            if params:
                cur.execute(sql, params)
            else:
                cur.execute(sql)
            return [dict(r) for r in cur.fetchall()]
    else:
        cur = conn.cursor()
        cur.execute(sql, params)
        return [dict(r) for r in cur.fetchall()]


def fetch_one(conn, sql: str, params: tuple = ()) -> Optional[Dict[str, Any]]:
    sql = _adapt_sql(sql)
    if is_postgres():
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            if params:
                cur.execute(sql, params)
            else:
                cur.execute(sql)
            row = cur.fetchone()
            return dict(row) if row else None
    else:
        cur = conn.cursor()
        cur.execute(sql, params)
        row = cur.fetchone()
        return dict(row) if row else None


def execute(conn, sql: str, params: tuple = ()) -> None:
    sql = _adapt_sql(sql)
    if is_postgres():
        with conn.cursor() as cur:
            if params:
                cur.execute(sql, params)
            else:
                cur.execute(sql)
    else:
        cur = conn.cursor()
        cur.execute(sql, params)


def init_db() -> None:
    """Create PostgreSQL (or SQLite) schema and seed official 11 RBAC users."""
    pk_serial = "SERIAL PRIMARY KEY" if is_postgres() else "INTEGER PRIMARY KEY AUTOINCREMENT"
    ts_type = "TIMESTAMPTZ" if is_postgres() else "TEXT"

    with get_conn() as conn:
        execute(conn, f"""
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                name TEXT NOT NULL,
                designation TEXT NOT NULL,
                department TEXT NOT NULL,
                role_level TEXT NOT NULL,
                state TEXT,
                district TEXT,
                jurisdiction TEXT,
                created_at {ts_type} DEFAULT CURRENT_TIMESTAMP
            )
        """)

        execute(conn, f"""
            CREATE TABLE IF NOT EXISTS traps (
                id TEXT PRIMARY KEY,
                device_sn TEXT NOT NULL,
                full_name TEXT NOT NULL,
                village TEXT DEFAULT 'Field Station',
                district TEXT NOT NULL DEFAULT 'Hisar',
                state TEXT NOT NULL DEFAULT 'Haryana',
                temp REAL DEFAULT 0.0,
                humidity REAL DEFAULT 0.0,
                pressure REAL DEFAULT 0.0,
                battery REAL DEFAULT 0.0,
                issue TEXT DEFAULT 'None',
                last_sync TEXT DEFAULT '',
                image_url TEXT DEFAULT '',
                annotated_image_url TEXT DEFAULT '',
                moths INTEGER DEFAULT 0,
                raw_moth_count INTEGER DEFAULT 0,
                daily_moth_count INTEGER DEFAULT 0,
                non_target_count INTEGER DEFAULT 0,
                etl_status TEXT DEFAULT 'Not Reached',
                current_batch_id INTEGER DEFAULT 1,
                current_batch_max INTEGER DEFAULT 0,
                status TEXT DEFAULT 'Active',
                updated_at {ts_type} DEFAULT CURRENT_TIMESTAMP
            )
        """)

        execute(conn, f"""
            CREATE TABLE IF NOT EXISTS trap_captures (
                id {pk_serial},
                trap_id TEXT NOT NULL,
                batch_id INTEGER NOT NULL DEFAULT 1,
                captured_at TEXT NOT NULL,
                trap_day TEXT NOT NULL,
                ist_hour INTEGER NOT NULL,
                trap_hour_index INTEGER NOT NULL,
                raw_yolo_count INTEGER NOT NULL DEFAULT 0,
                non_target_count INTEGER NOT NULL DEFAULT 0,
                batch_max_after INTEGER NOT NULL DEFAULT 0,
                net_new_moths INTEGER NOT NULL DEFAULT 0,
                image_url TEXT DEFAULT '',
                annotated_image_url TEXT DEFAULT '',
                detections_json TEXT DEFAULT '[]',
                temp REAL DEFAULT 0.0,
                humidity REAL DEFAULT 0.0,
                pressure REAL DEFAULT 0.0,
                battery REAL DEFAULT 0.0
            )
        """)

        # Safe additive migration for existing PostgreSQL / SQLite databases
        if is_postgres():
            for col in ("temp", "humidity", "pressure", "battery"):
                execute(conn, f"ALTER TABLE trap_captures ADD COLUMN IF NOT EXISTS {col} REAL DEFAULT 0.0")
        else:
            existing_cols = {
                r["name"] for r in fetch_all(conn, "PRAGMA table_info(trap_captures)")
            }
            for col in ("temp", "humidity", "pressure", "battery"):
                if col not in existing_cols:
                    execute(conn, f"ALTER TABLE trap_captures ADD COLUMN {col} REAL DEFAULT 0.0")

        execute(conn, f"""
            CREATE TABLE IF NOT EXISTS sticky_liner_changes (
                id {pk_serial},
                trap_id TEXT NOT NULL,
                old_batch_id INTEGER NOT NULL,
                new_batch_id INTEGER NOT NULL,
                previous_sheet_count INTEGER NOT NULL DEFAULT 0,
                changed_by TEXT NOT NULL,
                notes TEXT DEFAULT '',
                changed_at TEXT NOT NULL
            )
        """)

        execute(conn, f"""
            CREATE TABLE IF NOT EXISTS telemetry_logs (
                id {pk_serial},
                trap_id TEXT NOT NULL,
                temp REAL DEFAULT 0.0,
                humidity REAL DEFAULT 0.0,
                pressure REAL DEFAULT 0.0,
                battery REAL DEFAULT 0.0,
                recorded_at TEXT NOT NULL
            )
        """)

        # Indexes for fast Hourly/Daily/Weekly/Monthly ETL queries
        execute(conn, "CREATE INDEX IF NOT EXISTS idx_captures_trap_day ON trap_captures (trap_id, trap_day)")
        execute(conn, "CREATE INDEX IF NOT EXISTS idx_captures_captured_at ON trap_captures (captured_at)")
        execute(conn, "CREATE INDEX IF NOT EXISTS idx_telemetry_trap_time ON telemetry_logs (trap_id, recorded_at)")

        # Seed / upsert the 11 official RBAC user accounts (preserve existing password hashes if already created)
        for u in DEFAULT_USERS:
            existing = fetch_one(conn, "SELECT id FROM users WHERE username = %s", (u["username"],))
            if not existing:
                execute(
                    conn,
                    """
                    INSERT INTO users (id, username, password_hash, name, designation, department, role_level, state, district, jurisdiction)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        u["id"],
                        u["username"],
                        hash_password(u["password"]),
                        u["name"],
                        u["designation"],
                        u["department"],
                        u["role_level"],
                        u["state"],
                        u["district"],
                        u["jurisdiction"],
                    ),
                )
            else:
                execute(
                    conn,
                    """
                    UPDATE users
                    SET name = %s, designation = %s, department = %s, role_level = %s,
                        state = %s, district = %s, jurisdiction = %s
                    WHERE username = %s
                    """,
                    (
                        u["name"],
                        u["designation"],
                        u["department"],
                        u["role_level"],
                        u["state"],
                        u["district"],
                        u["jurisdiction"],
                        u["username"],
                    ),
                )

        # Remove any stale placeholder photo paths
        execute(conn, "UPDATE traps SET image_url = '' WHERE image_url LIKE %s", ("/trap-inspection-images/%",))
