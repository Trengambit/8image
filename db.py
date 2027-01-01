"""SQLite data layer for 8image.

A single lightweight SQLite database stores users, linked OAuth accounts,
generations, purchases and the token ledger. WAL mode plus short IMMEDIATE
transactions keep concurrent request threads and the background poller safe.
"""

import json
import os
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone

from flask import g

import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    name TEXT,
    avatar_url TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    token_balance INTEGER NOT NULL DEFAULT 0 CHECK (token_balance >= 0),
    free_generations_remaining INTEGER NOT NULL DEFAULT 2
        CHECK (free_generations_remaining >= 0),
    showcase_quarters INTEGER NOT NULL DEFAULT 0 CHECK (showcase_quarters >= 0),
    showcase_approved_total INTEGER NOT NULL DEFAULT 0,
    session_version INTEGER NOT NULL DEFAULT 1,
    signup_ip TEXT,
    signup_subnet TEXT,
    signup_device TEXT,
    email_canonical TEXT,
    signup_source TEXT,
    signup_medium TEXT,
    signup_campaign TEXT,
    signup_referrer TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0,
    email_verified_at TEXT,
    stripe_customer_id TEXT,
    totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_last_step INTEGER NOT NULL DEFAULT 0,
    branding_config TEXT,
    branding_logo_svg TEXT,
    branding_logo_png BLOB,
    branding_logo_ts REAL,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    last_login_at TEXT,
    last_login_ts REAL
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    provider_user_id TEXT NOT NULL,
    provider_email TEXT,
    provider_username TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (provider, provider_user_id)
);

CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id TEXT,
    status TEXT NOT NULL DEFAULT 'processing',
    mode TEXT NOT NULL,
    tokens_charged INTEGER NOT NULL DEFAULT 0,
    refunded INTEGER NOT NULL DEFAULT 0,
    watermark INTEGER NOT NULL DEFAULT 0,
    original_filename TEXT,
    input_url TEXT,
    output_url TEXT,
    file_name TEXT,
    file_size INTEGER,
    file_expired INTEGER NOT NULL DEFAULT 0,
    ip TEXT,
    device_hash TEXT,
    moderation_status TEXT NOT NULL DEFAULT 'clear',
    moderation_reason TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    finished_at TEXT,
    finished_ts REAL,
    duration_seconds REAL,
    credits_consumed REAL,
    cost_usd REAL NOT NULL DEFAULT 0,
    idempotency_key TEXT,
    original_media_path TEXT,
    result_media_path TEXT,
    media_expires_ts REAL,
    media_deleted INTEGER NOT NULL DEFAULT 0,
    expiry_reminder_sent INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_generations_user
    ON generations (user_id, created_ts DESC);
CREATE INDEX IF NOT EXISTS idx_generations_status
    ON generations (status, created_ts);
CREATE INDEX IF NOT EXISTS idx_generations_task
    ON generations (task_id);

CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    stripe_session_id TEXT NOT NULL UNIQUE,
    stripe_payment_intent TEXT,
    pack_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    tokens INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    status TEXT NOT NULL DEFAULT 'pending',
    tax_cents INTEGER NOT NULL DEFAULT 0,
    refunded_cents INTEGER NOT NULL DEFAULT 0,
    refunded_at TEXT,
    refund_reason TEXT,
    stripe_refund_id TEXT,
    tokens_clawed INTEGER NOT NULL DEFAULT 0,
    refunded_by_user_id INTEGER,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    paid_at TEXT,
    paid_ts REAL
);

CREATE INDEX IF NOT EXISTS idx_purchases_user
    ON purchases (user_id, created_ts DESC);

CREATE TABLE IF NOT EXISTS token_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    delta INTEGER NOT NULL,
    type TEXT NOT NULL,
    reason TEXT,
    generation_id TEXT,
    purchase_id INTEGER,
    actor_user_id INTEGER,
    stripe_session_id TEXT,
    balance_after INTEGER,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_tx_user
    ON token_transactions (user_id, created_ts DESC);

CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_ts REAL NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user
    ON password_resets (user_id, created_ts DESC);

CREATE TABLE IF NOT EXISTS email_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_ts REAL NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_user
    ON email_verifications (user_id, created_ts DESC);

CREATE TABLE IF NOT EXISTS analytics_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    visitor_id TEXT,
    path TEXT,
    referrer TEXT,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    meta TEXT,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_ts
    ON analytics_events (name, created_ts);
CREATE INDEX IF NOT EXISTS idx_analytics_events_user_ts
    ON analytics_events (user_id, created_ts);

CREATE TABLE IF NOT EXISTS generation_thumbnails (
    generation_id TEXT PRIMARY KEY REFERENCES generations(id) ON DELETE CASCADE,
    mime TEXT NOT NULL DEFAULT 'image/jpeg',
    data BLOB NOT NULL,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS generation_edits (
    id TEXT PRIMARY KEY,
    generation_id TEXT NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    preset_id TEXT NOT NULL,
    rotation REAL NOT NULL DEFAULT 0,
    crop_x REAL NOT NULL DEFAULT 0,
    crop_y REAL NOT NULL DEFAULT 0,
    crop_w REAL NOT NULL DEFAULT 1,
    crop_h REAL NOT NULL DEFAULT 1,
    out_w INTEGER NOT NULL,
    out_h INTEGER NOT NULL,
    zoom REAL NOT NULL DEFAULT 1,
    pan_x REAL NOT NULL DEFAULT 0,
    pan_y REAL NOT NULL DEFAULT 0,
    tilt REAL NOT NULL DEFAULT 0,
    tilt_side REAL NOT NULL DEFAULT 0,
    export_mode TEXT,
    watermark_config TEXT,
    finalized_at TEXT,
    finalized_ts REAL,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_generation_edits_generation
    ON generation_edits (generation_id, created_ts DESC);
CREATE INDEX IF NOT EXISTS idx_generation_edits_user
    ON generation_edits (user_id, created_ts DESC);

CREATE TABLE IF NOT EXISTS admin_recovery_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    used_at TEXT,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    UNIQUE (user_id, code_hash)
);

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT
);

-- Public before/after showcase entries. Approved entries are permanent and
-- intentionally survive account deletion (user_id becomes NULL); pending
-- entries are removed together with the account. Files live under
-- MEDIA_DIR/showcase/<id>/ and are copied there when the user submits, so the
-- 14-day temporary generation cleanup never removes showcase masters.
CREATE TABLE IF NOT EXISTS showcase_entries (
    id TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    generation_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'published', 'unpublished')),
    display_name TEXT,
    caption TEXT,
    featured INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_admin INTEGER NOT NULL DEFAULT 0,
    before_full_path TEXT NOT NULL,
    after_full_path TEXT NOT NULL,
    after_master_path TEXT NOT NULL,
    before_display_path TEXT,
    after_display_path TEXT,
    before_thumb_path TEXT,
    after_thumb_path TEXT,
    before_width INTEGER,
    before_height INTEGER,
    after_width INTEGER,
    after_height INTEGER,
    before_bytes INTEGER,
    after_bytes INTEGER,
    watermark_config TEXT,
    edited_full_path TEXT,
    edited_display_path TEXT,
    edited_thumb_path TEXT,
    edited_width INTEGER,
    edited_height INTEGER,
    edited_bytes INTEGER,
    edit_recipe TEXT,
    credit_awarded INTEGER NOT NULL DEFAULT 0,
    download_count INTEGER NOT NULL DEFAULT 0,
    approved_by_user_id INTEGER,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    reviewed_at TEXT,
    reviewed_ts REAL,
    published_at TEXT,
    published_ts REAL,
    updated_at TEXT,
    updated_ts REAL
);

CREATE INDEX IF NOT EXISTS idx_showcase_status
    ON showcase_entries (status, featured DESC, sort_order ASC, published_ts DESC);
CREATE INDEX IF NOT EXISTS idx_showcase_user
    ON showcase_entries (user_id, created_ts DESC);

-- Curated landing-page hero demo. Built-in sample rows start with the original
-- nine samples; admins can reorder/remove them and add published showcase
-- entries. Showcase-backed rows are hidden publicly when the entry is
-- unpublished and removed when the entry is deleted/rejected.
CREATE TABLE IF NOT EXISTS landing_demo_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('builtin', 'showcase')),
    sample_id TEXT,
    showcase_entry_id TEXT,
    label TEXT NOT NULL,
    note TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    updated_at TEXT,
    updated_ts REAL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_landing_demo_sample
    ON landing_demo_items (sample_id) WHERE sample_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_landing_demo_showcase
    ON landing_demo_items (showcase_entry_id) WHERE showcase_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_landing_demo_order
    ON landing_demo_items (sort_order ASC, created_ts ASC);

-- Curated close-up detail spotlights for the landing page. Each item picks a
-- built-in sample or published showcase entry and a normalized crop rectangle
-- (0..1 of the source image) shown side by side (original vs enhanced).
CREATE TABLE IF NOT EXISTS landing_detail_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('builtin', 'showcase')),
    sample_id TEXT,
    showcase_entry_id TEXT,
    title TEXT NOT NULL,
    description TEXT,
    crop_mode TEXT NOT NULL DEFAULT 'tracking',
    crop_x REAL NOT NULL DEFAULT 0,
    crop_y REAL NOT NULL DEFAULT 0,
    crop_w REAL NOT NULL DEFAULT 0.35,
    crop_h REAL NOT NULL DEFAULT 0.35,
    after_crop_x REAL,
    after_crop_y REAL,
    after_crop_w REAL,
    after_crop_h REAL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    updated_at TEXT,
    updated_ts REAL
);

CREATE INDEX IF NOT EXISTS idx_landing_details_order
    ON landing_detail_items (sort_order ASC, created_ts ASC);
CREATE INDEX IF NOT EXISTS idx_landing_details_showcase
    ON landing_detail_items (showcase_entry_id);

-- User reports about public showcase entries. Reports survive entry deletion
-- so moderators keep an audit trail.
CREATE TABLE IF NOT EXISTS showcase_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT,
    ip TEXT,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_showcase_reports_entry
    ON showcase_reports (entry_id, created_ts DESC);
CREATE INDEX IF NOT EXISTS idx_showcase_reports_ts
    ON showcase_reports (created_ts);

-- Optional "what are you using this photo for?" notes left by visitors after
-- downloading a published showcase entry. They are shown only to the
-- photographer in their Community posts panel. No IP is stored (the public
-- endpoint is rate-limited in memory); rows are removed when the entry is
-- deleted, rejected or cleaned up.
CREATE TABLE IF NOT EXISTS showcase_use_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id TEXT NOT NULL,
    use_type TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_showcase_use_reports_entry
    ON showcase_use_reports (entry_id, created_ts DESC);
CREATE INDEX IF NOT EXISTS idx_showcase_use_reports_ts
    ON showcase_use_reports (created_ts);

-- Messages sent through the public contact / report-abuse form.
CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    topic TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT,
    email_sent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contact_messages_ts
    ON contact_messages (created_ts);

-- Persistent anti-abuse ledger. Kept when an account is deleted so free-trial
-- limits cannot be reset by deleting and recreating accounts.
CREATE TABLE IF NOT EXISTS abuse_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    scope TEXT NOT NULL,
    key TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 1,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    generation_id TEXT,
    ts REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_abuse_events_lookup
    ON abuse_events (kind, scope, key, ts);
CREATE INDEX IF NOT EXISTS idx_abuse_events_ts
    ON abuse_events (ts);
"""


def now_iso(ts: float | None = None) -> str:
    dt = datetime.fromtimestamp(ts if ts is not None else time.time(), tz=timezone.utc)
    return dt.isoformat(timespec="seconds").replace("+00:00", "Z")


def connect(db_path: str | None = None) -> sqlite3.Connection:
    path = db_path or config.DB_PATH
    os.makedirs(os.path.dirname(path), exist_ok=True)
    conn = sqlite3.connect(path, timeout=20.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn


def get_db() -> sqlite3.Connection:
    """Request-scoped connection."""
    conn = getattr(g, "_db", None)
    if conn is None:
        conn = connect()
        g._db = conn
    return conn


def close_db(_exc=None) -> None:
    conn = getattr(g, "_db", None)
    if conn is not None:
        try:
            conn.close()
        finally:
            g._db = None


@contextmanager
def db_connection():
    """Fresh connection for background threads / scripts."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def transaction(conn: sqlite3.Connection):
    """Serialized write transaction."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except Exception:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


def init_db(db_path: str | None = None) -> None:
    conn = connect(db_path)
    try:
        conn.executescript(SCHEMA)
        _migrate(conn)
        if db_path is None:
            conn.execute("PRAGMA journal_mode = WAL")
    finally:
        conn.close()


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, ddl: str) -> bool:
    columns = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in columns:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")
        return True
    return False


_PURCHASES_TABLE_DDL = """
CREATE TABLE {name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    stripe_session_id TEXT NOT NULL UNIQUE,
    stripe_payment_intent TEXT,
    pack_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    tokens INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    status TEXT NOT NULL DEFAULT 'pending',
    tax_cents INTEGER NOT NULL DEFAULT 0,
    refunded_cents INTEGER NOT NULL DEFAULT 0,
    refunded_at TEXT,
    refund_reason TEXT,
    stripe_refund_id TEXT,
    tokens_clawed INTEGER NOT NULL DEFAULT 0,
    refunded_by_user_id INTEGER,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL,
    paid_at TEXT,
    paid_ts REAL
)
"""

_TOKEN_TRANSACTIONS_TABLE_DDL = """
CREATE TABLE {name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    delta INTEGER NOT NULL,
    type TEXT NOT NULL,
    reason TEXT,
    generation_id TEXT,
    purchase_id INTEGER,
    actor_user_id INTEGER,
    stripe_session_id TEXT,
    balance_after INTEGER,
    created_at TEXT NOT NULL,
    created_ts REAL NOT NULL
)
"""


def _needs_nullable_user_fk(conn: sqlite3.Connection, table: str) -> bool:
    """True when ``table.user_id`` is NOT NULL or does not SET NULL on delete."""
    columns = {
        row["name"]: row for row in conn.execute(f"PRAGMA table_info({table})").fetchall()
    }
    uid = columns.get("user_id")
    if uid is None:
        return False
    if int(uid["notnull"] or 0) != 0:
        return True
    fks = [
        row
        for row in conn.execute(f"PRAGMA foreign_key_list({table})").fetchall()
        if row["from"] == "user_id" and row["table"] == "users"
    ]
    if not fks:
        return True
    return any(str(fk["on_delete"] or "").upper() != "SET NULL" for fk in fks)


def _rebuild_financial_table(conn: sqlite3.Connection, table: str, ddl: str) -> bool:
    """Rebuild one table inside the caller's transaction, preserving rows/indexes."""
    if not _needs_nullable_user_fk(conn, table):
        return False
    tmp = f"{table}__migrating"
    columns = [row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()]
    index_sql = [
        row["sql"]
        for row in conn.execute(
            "SELECT sql FROM sqlite_master "
            "WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL",
            (table,),
        ).fetchall()
    ]
    conn.execute(f"DROP TABLE IF EXISTS {tmp}")
    conn.execute(ddl.format(name=tmp))
    quoted = ", ".join(f'"{col}"' for col in columns)
    conn.execute(f"INSERT INTO {tmp} ({quoted}) SELECT {quoted} FROM {table}")
    conn.execute(f"DROP TABLE {table}")
    conn.execute(f"ALTER TABLE {tmp} RENAME TO {table}")
    for sql in index_sql:
        conn.execute(sql)
    return True


def _backfill_abuse_event(
    conn: sqlite3.Connection,
    kind: str,
    scope: str,
    key: str | None,
    *,
    amount: int = 1,
    ts: float,
    user_id: int | None = None,
) -> bool:
    """Insert one backfilled abuse event without ever double-counting it.

    The one-time marker is written in the same transaction as the backfill, so
    a rolled-back run leaves neither events nor marker. The duplicate check
    additionally keeps a retry safe for databases that were left partially
    backfilled by older, non-atomic releases (or after a marker is cleared).
    """
    key = str(key or "").strip()
    amount = int(amount)
    if not key or amount <= 0:
        return False
    existing = conn.execute(
        "SELECT 1 FROM abuse_events "
        "WHERE kind = ? AND scope = ? AND key = ? "
        "AND COALESCE(user_id, -1) = COALESCE(?, -1) "
        "AND ts = ? AND amount = ? LIMIT 1",
        (kind, scope, key, user_id, ts, amount),
    ).fetchone()
    if existing is not None:
        return False
    conn.execute(
        "INSERT INTO abuse_events "
        "(kind, scope, key, amount, user_id, generation_id, ts) "
        "VALUES (?, ?, ?, ?, ?, NULL, ?)",
        (kind, scope, key, amount, user_id, ts),
    )
    return True


def _migrate_financial_tables(conn: sqlite3.Connection) -> None:
    """Rebuild legacy financial tables inside the caller's transaction.

    ``_migrate`` wraps the whole migration batch in one IMMEDIATE transaction,
    so both rebuilds commit or roll back together with the column additions,
    backfills and seed markers. Callers must hold that transaction.
    """
    if not (
        _needs_nullable_user_fk(conn, "purchases")
        or _needs_nullable_user_fk(conn, "token_transactions")
    ):
        return
    _rebuild_financial_table(conn, "purchases", _PURCHASES_TABLE_DDL)
    _rebuild_financial_table(
        conn, "token_transactions", _TOKEN_TRANSACTIONS_TABLE_DDL
    )


def _migrate(conn: sqlite3.Connection) -> None:
    """Apply all startup migrations atomically.

    Column additions, table rebuilds, one-time abuse backfills and landing
    seed rows run in a single IMMEDIATE transaction together with their
    ``app_meta`` markers. A failure rolls the whole batch back and leaves the
    next startup to retry cleanly instead of half-applying a migration.
    """
    with transaction(conn):
        _migrate_in_transaction(conn)


def _migrate_in_transaction(conn: sqlite3.Connection) -> None:
    """Add columns introduced after the first release to existing databases.

    The caller (``_migrate``) must hold one IMMEDIATE transaction; every DDL
    statement, rebuild, backfill and seed marker commits or rolls back as a
    unit.
    """
    _ensure_column(conn, "users", "session_version", "INTEGER NOT NULL DEFAULT 1")
    _ensure_column(conn, "users", "signup_ip", "TEXT")
    _ensure_column(conn, "users", "signup_subnet", "TEXT")
    _ensure_column(conn, "users", "signup_device", "TEXT")
    _ensure_column(conn, "users", "email_canonical", "TEXT")
    _ensure_column(conn, "users", "signup_source", "TEXT")
    _ensure_column(conn, "users", "signup_medium", "TEXT")
    _ensure_column(conn, "users", "signup_campaign", "TEXT")
    _ensure_column(conn, "users", "signup_referrer", "TEXT")
    email_verified_added = _ensure_column(
        conn, "users", "email_verified", "INTEGER NOT NULL DEFAULT 0"
    )
    _ensure_column(conn, "users", "email_verified_at", "TEXT")
    if email_verified_added:
        # Accounts created before email verification existed are grandfathered
        # as verified so enabling SMTP later does not lock out existing users.
        conn.execute("UPDATE users SET email_verified = 1, email_verified_at = created_at")
    _ensure_column(conn, "users", "stripe_customer_id", "TEXT")
    _ensure_column(conn, "users", "totp_secret", "TEXT")
    _ensure_column(conn, "users", "totp_enabled", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "users", "totp_last_step", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "users", "branding_config", "TEXT")
    _ensure_column(conn, "users", "branding_logo_svg", "TEXT")
    _ensure_column(conn, "users", "branding_logo_png", "BLOB")
    _ensure_column(conn, "users", "branding_logo_ts", "REAL")
    _ensure_column(conn, "users", "showcase_quarters", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "users", "showcase_approved_total", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "generations", "ip", "TEXT")
    _ensure_column(conn, "generations", "device_hash", "TEXT")
    _ensure_column(conn, "generations", "moderation_status", "TEXT NOT NULL DEFAULT 'clear'")
    _ensure_column(conn, "generations", "moderation_reason", "TEXT")
    _ensure_column(conn, "generations", "idempotency_key", "TEXT")
    _ensure_column(conn, "generations", "original_media_path", "TEXT")
    _ensure_column(conn, "generations", "result_media_path", "TEXT")
    _ensure_column(conn, "generations", "media_expires_ts", "REAL")
    _ensure_column(conn, "generations", "media_deleted", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(
        conn, "generations", "expiry_reminder_sent", "INTEGER NOT NULL DEFAULT 0"
    )
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_generations_idempotency "
        "ON generations (user_id, idempotency_key) "
        "WHERE idempotency_key IS NOT NULL"
    )
    _ensure_column(conn, "purchases", "tax_cents", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "purchases", "refunded_cents", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "purchases", "refunded_at", "TEXT")
    _ensure_column(conn, "purchases", "refund_reason", "TEXT")
    _ensure_column(conn, "purchases", "stripe_refund_id", "TEXT")
    _ensure_column(conn, "purchases", "tokens_clawed", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "purchases", "refunded_by_user_id", "INTEGER")
    _ensure_column(conn, "abuse_events", "generation_id", "TEXT")
    _ensure_column(conn, "generation_edits", "watermark_config", "TEXT")
    _ensure_column(conn, "generation_edits", "zoom", "REAL NOT NULL DEFAULT 1")
    _ensure_column(conn, "generation_edits", "pan_x", "REAL NOT NULL DEFAULT 0")
    _ensure_column(conn, "generation_edits", "pan_y", "REAL NOT NULL DEFAULT 0")
    _ensure_column(conn, "generation_edits", "tilt", "REAL NOT NULL DEFAULT 0")
    _ensure_column(conn, "generation_edits", "tilt_side", "REAL NOT NULL DEFAULT 0")
    _ensure_column(conn, "generation_edits", "export_mode", "TEXT")
    _ensure_column(conn, "generation_edits", "finalized_at", "TEXT")
    _ensure_column(conn, "generation_edits", "finalized_ts", "REAL")
    # Public gallery "final edit" version (unbranded render of the creator's
    # saved recipe). Legacy rows keep these NULL and fall back to the raw
    # ``after`` media at the public routes.
    _ensure_column(conn, "showcase_entries", "edited_full_path", "TEXT")
    _ensure_column(conn, "showcase_entries", "edited_display_path", "TEXT")
    _ensure_column(conn, "showcase_entries", "edited_thumb_path", "TEXT")
    _ensure_column(conn, "showcase_entries", "edited_width", "INTEGER")
    _ensure_column(conn, "showcase_entries", "edited_height", "INTEGER")
    _ensure_column(conn, "showcase_entries", "edited_bytes", "INTEGER")
    _ensure_column(conn, "showcase_entries", "edit_recipe", "TEXT")
    # Community recognition loop: public download counter (existing rows 0).
    _ensure_column(
        conn, "showcase_entries", "download_count", "INTEGER NOT NULL DEFAULT 0"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_abuse_events_generation "
        "ON abuse_events (generation_id)"
    )
    # New tables are also part of SCHEMA, which runs on every init_db. Keep
    # them here for older databases / direct _migrate callers.
    conn.execute(
        "CREATE TABLE IF NOT EXISTS showcase_reports ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id TEXT NOT NULL, "
        "reason TEXT NOT NULL, details TEXT, ip TEXT, created_at TEXT NOT NULL, "
        "created_ts REAL NOT NULL, resolved INTEGER NOT NULL DEFAULT 0)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS contact_messages ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, "
        "email TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL, "
        "ip TEXT, email_sent INTEGER NOT NULL DEFAULT 0, "
        "created_at TEXT NOT NULL, created_ts REAL NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS showcase_use_reports ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id TEXT NOT NULL, "
        "use_type TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL, "
        "created_ts REAL NOT NULL)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_showcase_reports_entry "
        "ON showcase_reports (entry_id, created_ts DESC)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_showcase_reports_ts "
        "ON showcase_reports (created_ts)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_contact_messages_ts "
        "ON contact_messages (created_ts)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_showcase_use_reports_entry "
        "ON showcase_use_reports (entry_id, created_ts DESC)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_showcase_use_reports_ts "
        "ON showcase_use_reports (created_ts)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS landing_detail_items ("
        "id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('builtin', 'showcase')), "
        "sample_id TEXT, showcase_entry_id TEXT, title TEXT NOT NULL, "
        "description TEXT, crop_mode TEXT NOT NULL DEFAULT 'tracking', "
        "crop_x REAL NOT NULL DEFAULT 0, "
        "crop_y REAL NOT NULL DEFAULT 0, crop_w REAL NOT NULL DEFAULT 0.35, "
        "crop_h REAL NOT NULL DEFAULT 0.35, after_crop_x REAL, after_crop_y REAL, "
        "after_crop_w REAL, after_crop_h REAL, sort_order INTEGER NOT NULL DEFAULT 0, "
        "created_at TEXT NOT NULL, created_ts REAL NOT NULL, "
        "updated_at TEXT, updated_ts REAL)"
    )
    _ensure_column(conn, "landing_detail_items", "crop_mode", "TEXT NOT NULL DEFAULT 'tracking'")
    _ensure_column(conn, "landing_detail_items", "after_crop_x", "REAL")
    _ensure_column(conn, "landing_detail_items", "after_crop_y", "REAL")
    _ensure_column(conn, "landing_detail_items", "after_crop_w", "REAL")
    _ensure_column(conn, "landing_detail_items", "after_crop_h", "REAL")
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_landing_details_order "
        "ON landing_detail_items (sort_order ASC, created_ts ASC)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_landing_details_showcase "
        "ON landing_detail_items (showcase_entry_id)"
    )

    # Financial/audit rows must survive account deletion. Older databases
    # defined purchases.user_id / token_transactions.user_id as NOT NULL with
    # ON DELETE CASCADE; rebuild those tables with a nullable user_id and
    # ON DELETE SET NULL, preserving every existing row and index.
    _migrate_financial_tables(conn)

    # Backfill canonical emails + anti-abuse counters once for older databases.
    import abuse as abuse_mod

    pending = conn.execute(
        "SELECT id, email FROM users WHERE email_canonical IS NULL OR email_canonical = ''"
    ).fetchall()
    for row in pending:
        conn.execute(
            "UPDATE users SET email_canonical = ? WHERE id = ?",
            (abuse_mod.canonical_email(row["email"]), row["id"]),
        )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_users_email_canonical ON users (email_canonical)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_users_signup_ip ON users (signup_ip)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_users_signup_device ON users (signup_device)"
    )
    if get_meta(conn, "abuse_events_backfilled_v1") is None:
        for row in conn.execute(
            """
            SELECT id, signup_ip, signup_device, created_ts,
                   free_generations_remaining
            FROM users WHERE is_admin = 0
            """
        ).fetchall():
            ip_info = abuse_mod.normalize_ip(row["signup_ip"])
            if ip_info["ip_key"]:
                _backfill_abuse_event(
                    conn,
                    "signup",
                    "ip",
                    ip_info["ip_key"],
                    ts=row["created_ts"],
                    user_id=row["id"],
                )
                _backfill_abuse_event(
                    conn,
                    "signup",
                    "subnet",
                    ip_info["subnet_key"],
                    ts=row["created_ts"],
                    user_id=row["id"],
                )
                remaining = int(row["free_generations_remaining"] or 0)
                if remaining > 0:
                    _backfill_abuse_event(
                        conn,
                        "trial_grant",
                        "ip",
                        ip_info["ip_key"],
                        amount=remaining,
                        ts=row["created_ts"],
                        user_id=row["id"],
                    )
            if row["signup_device"]:
                _backfill_abuse_event(
                    conn,
                    "signup",
                    "device",
                    row["signup_device"],
                    ts=row["created_ts"],
                    user_id=row["id"],
                )
        for row in conn.execute(
            "SELECT user_id, ip, created_ts FROM generations WHERE mode = 'free'"
        ).fetchall():
            ip_info = abuse_mod.normalize_ip(row["ip"])
            if ip_info["ip_key"]:
                _backfill_abuse_event(
                    conn,
                    "free_gen",
                    "ip",
                    ip_info["ip_key"],
                    ts=row["created_ts"],
                    user_id=row["user_id"],
                )
                _backfill_abuse_event(
                    conn,
                    "free_gen",
                    "subnet",
                    ip_info["subnet_key"],
                    ts=row["created_ts"],
                    user_id=row["user_id"],
                )
        set_meta(conn, "abuse_events_backfilled_v1", "1")

    if get_meta(conn, "landing_demo_seeded_v1") is None:
        import landing_demo

        landing_demo.seed_defaults(conn)
        set_meta(conn, "landing_demo_seeded_v1", "1")

    if get_meta(conn, "landing_details_seeded_v1") is None:
        import landing_details

        landing_details.seed_defaults(conn)
        set_meta(conn, "landing_details_seeded_v1", "1")


# ── Helpers ───────────────────────────────────────────────────────────
def get_user_by_id(conn: sqlite3.Connection, user_id: int):
    return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def get_user_by_email(conn: sqlite3.Connection, email: str):
    return conn.execute(
        "SELECT * FROM users WHERE email = ? COLLATE NOCASE", (email.lower(),)
    ).fetchone()


def get_user_by_canonical_email(conn: sqlite3.Connection, canonical: str):
    return conn.execute(
        "SELECT * FROM users WHERE email_canonical = ? COLLATE NOCASE",
        (canonical.lower(),),
    ).fetchone()


def get_user_oauth_providers(conn: sqlite3.Connection, user_id: int) -> list[str]:
    rows = conn.execute(
        "SELECT provider FROM oauth_accounts WHERE user_id = ? ORDER BY provider",
        (user_id,),
    ).fetchall()
    return [r["provider"] for r in rows]


def public_user(row, conn: sqlite3.Connection | None = None) -> dict:
    """Safe user payload for the browser (never includes password hashes)."""
    if row is None:
        return None
    providers = []
    if conn is not None:
        try:
            providers = get_user_oauth_providers(conn, row["id"])
        except sqlite3.Error:
            providers = []
    keys = row.keys()
    branding_cfg = None
    if "branding_config" in keys and row["branding_config"]:
        try:
            parsed = json.loads(row["branding_config"])
            if isinstance(parsed, dict):
                branding_cfg = parsed
        except (TypeError, ValueError):
            branding_cfg = None
    logo_ts = row["branding_logo_ts"] if "branding_logo_ts" in keys else None
    return {
        "id": row["id"],
        "email": row["email"],
        "name": row["name"] or "",
        "avatar_url": row["avatar_url"],
        "is_admin": bool(row["is_admin"]),
        "is_active": bool(row["is_active"]),
        "unlimited_tokens": bool(row["is_admin"]),
        "token_balance": int(row["token_balance"]),
        "free_generations_remaining": int(row["free_generations_remaining"]),
        "showcase_quarters": int(row["showcase_quarters"] or 0) if "showcase_quarters" in keys else 0,
        "showcase_credit": round(
            (int(row["showcase_quarters"] or 0) if "showcase_quarters" in keys else 0) * 0.25, 2
        ),
        "showcase_approved_total": int(row["showcase_approved_total"] or 0)
        if "showcase_approved_total" in keys
        else 0,
        "created_at": row["created_at"],
        "last_login_at": row["last_login_at"],
        "has_password": bool(row["password_hash"]),
        "oauth_providers": providers,
        "two_factor_enabled": bool(row["totp_enabled"]),
        "email_verified": bool(row["email_verified"]) if "email_verified" in keys else False,
        "email_verified_at": row["email_verified_at"] if "email_verified_at" in keys else None,
        "branding": {
            "config": branding_cfg,
            "has_logo": bool(row["branding_logo_svg"]) if "branding_logo_svg" in keys else False,
            "logo_version": int(float(logo_ts) * 1000) if logo_ts else 0,
        },
    }


def record_token_tx(
    conn: sqlite3.Connection,
    user_id: int | None,
    delta: int,
    tx_type: str,
    *,
    reason: str | None = None,
    generation_id: str | None = None,
    purchase_id: int | None = None,
    actor_user_id: int | None = None,
    stripe_session_id: str | None = None,
    balance_after: int | None = None,
) -> None:
    ts = time.time()
    conn.execute(
        """
        INSERT INTO token_transactions
            (user_id, delta, type, reason, generation_id, purchase_id,
             actor_user_id, stripe_session_id, balance_after, created_at, created_ts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            user_id,
            delta,
            tx_type,
            reason,
            generation_id,
            purchase_id,
            actor_user_id,
            stripe_session_id,
            balance_after,
            now_iso(ts),
            ts,
        ),
    )


def get_meta(conn: sqlite3.Connection, key: str, default: str | None = None):
    row = conn.execute("SELECT value FROM app_meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def prune_old_data(conn: sqlite3.Connection, now: float | None = None) -> dict[str, int]:
    """Prune expired/low-value operational rows on a safe retention schedule.

    - ``abuse_events`` older than ``ABUSE_EVENT_RETENTION_DAYS`` (default 180)
    - ``analytics_events`` older than ``ANALYTICS_EVENT_RETENTION_DAYS`` (default 730)
    - used/expired password reset and email verification tokens > 30 days old

    Set either event-retention env var to 0 to disable pruning for that table.
    Returns a dict of deleted row counts.
    """
    now = time.time() if now is None else float(now)
    token_cutoff = now - 30 * 86400
    abuse_days = int(getattr(config, "ABUSE_EVENT_RETENTION_DAYS", 180) or 0)
    analytics_days = int(getattr(config, "ANALYTICS_EVENT_RETENTION_DAYS", 730) or 0)
    counts = {
        "abuse_events": 0,
        "analytics_events": 0,
        "password_resets": 0,
        "email_verifications": 0,
    }
    with transaction(conn):
        if abuse_days > 0:
            cur = conn.execute(
                "DELETE FROM abuse_events WHERE ts < ?", (now - abuse_days * 86400,)
            )
            counts["abuse_events"] = max(0, int(cur.rowcount or 0))
        if analytics_days > 0:
            cur = conn.execute(
                "DELETE FROM analytics_events WHERE created_ts < ?",
                (now - analytics_days * 86400,),
            )
            counts["analytics_events"] = max(0, int(cur.rowcount or 0))
        cur = conn.execute(
            "DELETE FROM password_resets "
            "WHERE expires_ts < ? OR (used = 1 AND created_ts < ?)",
            (token_cutoff, token_cutoff),
        )
        counts["password_resets"] = max(0, int(cur.rowcount or 0))
        cur = conn.execute(
            "DELETE FROM email_verifications "
            "WHERE expires_ts < ? OR (used = 1 AND created_ts < ?)",
            (token_cutoff, token_cutoff),
        )
        counts["email_verifications"] = max(0, int(cur.rowcount or 0))
    return counts
