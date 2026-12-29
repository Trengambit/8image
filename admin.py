"""Admin-only API: business stats, user management, token adjustments, audit views."""

import logging
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request, session
from werkzeug.security import check_password_hash

import auth
import analytics
import billing
import config
import db
import generation
import landing_demo
import landing_details
import landing_pipeline
import showcase
import two_factor
import watermark_fonts

logger = logging.getLogger(__name__)

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")

# Step-up verification failures (disable 2FA / regenerate recovery codes) are
# rate-limited per admin account, independent of IP.
_step_up_failures: dict[int, deque] = defaultdict(deque)
_step_up_lock = threading.Lock()
STEP_UP_FAILURE_LIMIT = 10
STEP_UP_FAILURE_WINDOW = 10 * 60
STEP_UP_LOCKED_MESSAGE = (
    "Too many failed verification attempts. Please wait a few minutes and try again."
)


def _require_admin():
    user = auth.get_current_user()
    if user is None:
        return None, (jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401)
    if not user["is_admin"]:
        return None, (jsonify({"error": "Admin access required.", "code": "forbidden"}), 403)
    return user, None


@admin_bp.before_request
def _guard_admin_blueprint():
    """Defense in depth: every /api/admin/* route requires a live admin row.

    The database is the only source of truth for the admin flag; nothing in
    the request, query string, headers or client-side route can elevate a
    user. This blueprint-level guard also protects future admin endpoints.
    """
    if request.method == "OPTIONS":
        return None
    _admin, error = _require_admin()
    return error


def _int_arg(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(request.args.get(name, default))
    except (TypeError, ValueError):
        value = default
    return max(minimum, min(maximum, value))


# ── Admin two-factor authentication ───────────────────────────────────
def _two_factor_status(conn, user_id: int) -> dict:
    user = db.get_user_by_id(conn, user_id)
    remaining = conn.execute(
        "SELECT COUNT(*) AS c FROM admin_recovery_codes WHERE user_id = ? AND used = 0",
        (user_id,),
    ).fetchone()["c"]
    return {
        "enabled": bool(user["totp_enabled"] and user["totp_secret"]),
        "recovery_codes_remaining": int(remaining),
    }


def _consume_recovery_or_totp(conn, user, code: str) -> tuple[bool, str]:
    """Verify a current TOTP code or an unused recovery code (consuming it)."""
    code = str(code or "").strip()
    digits = "".join(ch for ch in code if ch.isdigit())
    if len(digits) == 6 and len(code.replace(" ", "")) == 6 and user["totp_secret"]:
        last_step = int(user["totp_last_step"] or 0)
        ok, step = two_factor.verify_totp(
            user["totp_secret"], digits, last_step=last_step
        )
        if ok:
            with db.transaction(conn):
                updated = conn.execute(
                    """
                    UPDATE users SET totp_last_step = ?
                    WHERE id = ? AND COALESCE(totp_last_step, 0) < ?
                    """,
                    (step, user["id"], step),
                )
            if updated.rowcount == 1:
                return True, "totp"
            return False, ""
    normalized = two_factor.normalize_recovery_code(code)
    if len(normalized) == 8:
        ts = time.time()
        with db.transaction(conn):
            consumed = conn.execute(
                """
                UPDATE admin_recovery_codes SET used = 1, used_at = ?
                WHERE user_id = ? AND code_hash = ? AND used = 0
                """,
                (db.now_iso(ts), user["id"], two_factor.hash_recovery_code(normalized)),
            )
        if consumed.rowcount == 1:
            return True, "recovery"
    return False, ""


def _step_up_rate_limited(admin_id: int) -> bool:
    now = time.time()
    with _step_up_lock:
        q = _step_up_failures.get(admin_id)
        if not q:
            return False
        while q and now - q[0] > STEP_UP_FAILURE_WINDOW:
            q.popleft()
        if not q:
            _step_up_failures.pop(admin_id, None)
            return False
        return len(q) >= STEP_UP_FAILURE_LIMIT


def _record_step_up_failure(admin_id: int) -> None:
    now = time.time()
    with _step_up_lock:
        if len(_step_up_failures) > 4096:
            for key in list(_step_up_failures.keys()):
                q = _step_up_failures[key]
                while q and now - q[0] > STEP_UP_FAILURE_WINDOW:
                    q.popleft()
                if not q:
                    _step_up_failures.pop(key, None)
        q = _step_up_failures[admin_id]
        while q and now - q[0] > STEP_UP_FAILURE_WINDOW:
            q.popleft()
        q.append(now)


def _clear_step_up_failures(admin_id: int) -> None:
    with _step_up_lock:
        _step_up_failures.pop(admin_id, None)


@admin_bp.get("/2fa/status")
def two_factor_status():
    admin_user, error = _require_admin()
    if error:
        return error
    conn = db.get_db()
    return jsonify(_two_factor_status(conn, admin_user["id"]))


@admin_bp.post("/2fa/setup")
def two_factor_setup():
    admin_user, error = _require_admin()
    if error:
        return error
    conn = db.get_db()
    status = _two_factor_status(conn, admin_user["id"])
    if status["enabled"]:
        return jsonify({"error": "Two-factor authentication is already enabled."}), 400
    secret = two_factor.generate_secret()
    uri = two_factor.provisioning_uri(secret, admin_user["email"])
    session["totp_setup_secret"] = secret
    session["totp_setup_ts"] = time.time()
    return jsonify(
        {
            "secret": secret,
            "otpauth_uri": uri,
            "qr_data_url": two_factor.qr_data_url(uri),
            "issuer": config.TOTP_ISSUER,
            "account": admin_user["email"],
        }
    )


@admin_bp.post("/2fa/enable")
def two_factor_enable():
    admin_user, error = _require_admin()
    if error:
        return error
    conn = db.get_db()
    status = _two_factor_status(conn, admin_user["id"])
    if status["enabled"]:
        return jsonify({"error": "Two-factor authentication is already enabled."}), 400
    secret = session.get("totp_setup_secret")
    setup_ts = float(session.get("totp_setup_ts") or 0)
    if not secret or time.time() - setup_ts > 15 * 60:
        session.pop("totp_setup_secret", None)
        session.pop("totp_setup_ts", None)
        return jsonify({
            "error": "Your setup session expired. Start setup again.",
            "code": "setup_expired",
        }), 400
    data = request.get_json(silent=True) or {}
    code = str(data.get("code", "")).strip()
    ok, _step = two_factor.verify_totp(secret, code, last_step=0)
    if not ok:
        return jsonify({
            "error": "That code isn't valid. Check your authenticator app and try again.",
            "code": "invalid_2fa_code",
        }), 400
    recovery_codes = two_factor.generate_recovery_codes()
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE users SET totp_secret = ?, totp_enabled = 1, totp_last_step = 0,
                session_version = session_version + 1
            WHERE id = ? AND is_admin = 1
            """,
            (secret, admin_user["id"]),
        )
        conn.execute("DELETE FROM admin_recovery_codes WHERE user_id = ?", (admin_user["id"],))
        conn.executemany(
            """
            INSERT INTO admin_recovery_codes
                (user_id, code_hash, used, created_at, created_ts)
            VALUES (?, ?, 0, ?, ?)
            """,
            [
                (admin_user["id"], two_factor.hash_recovery_code(code_value), db.now_iso(ts), ts)
                for code_value in recovery_codes
            ],
        )
    session.pop("totp_setup_secret", None)
    session.pop("totp_setup_ts", None)
    # Enabling 2FA revokes every other session; keep this browser signed in.
    refreshed = db.get_user_by_id(conn, admin_user["id"])
    auth.login_session(refreshed["id"], refreshed["session_version"])
    logger.info("Admin 2FA enabled: id=%s (other sessions revoked)", admin_user["id"])
    return jsonify(
        {
            "ok": True,
            "csrf_token": session["csrf_token"],
            "recovery_codes": recovery_codes,
            "status": _two_factor_status(conn, admin_user["id"]),
        }
    )


@admin_bp.post("/2fa/disable")
def two_factor_disable():
    admin_user, error = _require_admin()
    if error:
        return error
    if _step_up_rate_limited(admin_user["id"]):
        return jsonify({"error": STEP_UP_LOCKED_MESSAGE, "code": "rate_limited"}), 429
    data = request.get_json(silent=True) or {}
    password = str(data.get("password", ""))
    code = str(data.get("code", ""))
    if not admin_user["password_hash"] or not check_password_hash(admin_user["password_hash"], password):
        _record_step_up_failure(admin_user["id"])
        return jsonify({
            "error": "Your password is incorrect.",
            "code": "invalid_password",
        }), 403
    conn = db.get_db()
    status = _two_factor_status(conn, admin_user["id"])
    if not status["enabled"]:
        return jsonify({"error": "Two-factor authentication is not enabled."}), 400
    ok, method = _consume_recovery_or_totp(conn, admin_user, code)
    if not ok:
        _record_step_up_failure(admin_user["id"])
        return jsonify({
            "error": "Enter a valid authenticator code or recovery code.",
            "code": "invalid_2fa_code",
        }), 400
    _clear_step_up_failures(admin_user["id"])
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = 0,
                session_version = session_version + 1
            WHERE id = ? AND is_admin = 1
            """,
            (admin_user["id"],),
        )
        conn.execute("DELETE FROM admin_recovery_codes WHERE user_id = ?", (admin_user["id"],))
    logger.warning(
        "Admin 2FA disabled: id=%s method=%s (other sessions revoked)",
        admin_user["id"],
        method,
    )
    # Disabling 2FA revokes every other session; keep this browser signed in.
    refreshed = db.get_user_by_id(conn, admin_user["id"])
    auth.login_session(refreshed["id"], refreshed["session_version"])
    return jsonify({
        "ok": True,
        "csrf_token": session["csrf_token"],
        "status": _two_factor_status(conn, admin_user["id"]),
    })


@admin_bp.post("/2fa/recovery-codes")
def two_factor_regenerate_recovery_codes():
    admin_user, error = _require_admin()
    if error:
        return error
    if _step_up_rate_limited(admin_user["id"]):
        return jsonify({"error": STEP_UP_LOCKED_MESSAGE, "code": "rate_limited"}), 429
    conn = db.get_db()
    status = _two_factor_status(conn, admin_user["id"])
    if not status["enabled"]:
        return jsonify({"error": "Enable two-factor authentication first."}), 400
    data = request.get_json(silent=True) or {}
    ok, method = _consume_recovery_or_totp(conn, admin_user, str(data.get("code", "")))
    if not ok:
        _record_step_up_failure(admin_user["id"])
        return jsonify({
            "error": "Enter a valid authenticator code or recovery code.",
            "code": "invalid_2fa_code",
        }), 400
    _clear_step_up_failures(admin_user["id"])
    recovery_codes = two_factor.generate_recovery_codes()
    ts = time.time()
    with db.transaction(conn):
        conn.execute("DELETE FROM admin_recovery_codes WHERE user_id = ?", (admin_user["id"],))
        conn.executemany(
            """
            INSERT INTO admin_recovery_codes
                (user_id, code_hash, used, created_at, created_ts)
            VALUES (?, ?, 0, ?, ?)
            """,
            [
                (admin_user["id"], two_factor.hash_recovery_code(code_value), db.now_iso(ts), ts)
                for code_value in recovery_codes
            ],
        )
    logger.info("Admin recovery codes regenerated: id=%s method=%s", admin_user["id"], method)
    return jsonify(
        {
            "ok": True,
            "recovery_codes": recovery_codes,
            "status": _two_factor_status(conn, admin_user["id"]),
        }
    )


def _admin_user_payload(row) -> dict:
    keys = row.keys()
    providers = ""
    if "oauth_providers" in keys and row["oauth_providers"]:
        providers = row["oauth_providers"]
    provider_list = [p for p in providers.split(",") if p]
    if row["password_hash"]:
        provider_list.insert(0, "password")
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
        "created_at": row["created_at"],
        "last_login_at": row["last_login_at"],
        "providers": provider_list,
        "generation_count": int(row["generation_count"] or 0),
        "success_count": int(row["success_count"] or 0),
        "tokens_spent": int(row["tokens_spent"] or 0),
        "total_spent_cents": int(row["total_spent_cents"] or 0),
        "last_generation_at": row["last_generation_at"],
        "email_verified": bool(row["email_verified"]) if "email_verified" in keys else False,
        "signup_source": row["signup_source"] if "signup_source" in keys else None,
        "signup_ip": row["signup_ip"] if "signup_ip" in keys else None,
        "signup_subnet": row["signup_subnet"] if "signup_subnet" in keys else None,
        "signup_device": row["signup_device"] if "signup_device" in keys else None,
        "shared_ip_accounts": int(row["shared_ip_accounts"] or 0)
        if "shared_ip_accounts" in keys
        else 0,
        "shared_device_accounts": int(row["shared_device_accounts"] or 0)
        if "shared_device_accounts" in keys
        else 0,
    }


_USER_SELECT = """
SELECT u.*,
    (SELECT GROUP_CONCAT(provider, ',') FROM oauth_accounts oa WHERE oa.user_id = u.id) AS oauth_providers,
    (SELECT COUNT(*) FROM generations g WHERE g.user_id = u.id) AS generation_count,
    (SELECT COUNT(*) FROM generations g WHERE g.user_id = u.id AND g.status = 'success') AS success_count,
    (SELECT COALESCE(SUM(g.tokens_charged), 0) FROM generations g
        WHERE g.user_id = u.id AND g.mode = 'paid' AND g.status = 'success') AS tokens_spent,
    (SELECT COALESCE(SUM(p.amount_cents), 0) FROM purchases p
        WHERE p.user_id = u.id AND p.status = 'paid') AS total_spent_cents,
    (SELECT MAX(g.created_at) FROM generations g WHERE g.user_id = u.id) AS last_generation_at
    ,(SELECT COUNT(*) FROM users u2
        WHERE u2.signup_ip IS NOT NULL AND u2.signup_ip = u.signup_ip AND u2.id != u.id
    ) AS shared_ip_accounts
    ,(SELECT COUNT(*) FROM users u2
        WHERE u2.signup_device IS NOT NULL AND u2.signup_device = u.signup_device AND u2.id != u.id
    ) AS shared_device_accounts
FROM users u
"""


@admin_bp.get("/stats")
def stats():
    _admin, error = _require_admin()
    if error:
        return error
    now = time.time()
    utc_now = datetime.now(timezone.utc)
    today_start = datetime(utc_now.year, utc_now.month, utc_now.day, tzinfo=timezone.utc).timestamp()
    week_ago = now - 7 * 86400
    conn = db.get_db()

    u = conn.execute(
        """
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(is_active), 0) AS active,
            COALESCE(SUM(is_admin), 0) AS admins,
            COALESCE(SUM(CASE WHEN created_ts >= ? THEN 1 ELSE 0 END), 0) AS new_7d,
            COALESCE(SUM(CASE WHEN token_balance > 0 AND is_admin = 0 THEN 1 ELSE 0 END), 0) AS with_tokens,
            COALESCE(SUM(CASE WHEN is_admin = 0 THEN free_generations_remaining ELSE 0 END), 0) AS free_remaining,
            COALESCE(SUM(CASE WHEN is_admin = 0 THEN token_balance ELSE 0 END), 0) AS token_liability
        FROM users
        """,
        (week_ago,),
    ).fetchone()
    paid_users = conn.execute(
        "SELECT COUNT(DISTINCT user_id) AS c FROM purchases WHERE paid_ts IS NOT NULL"
    ).fetchone()["c"]

    g = conn.execute(
        """
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success,
            COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
            COALESCE(SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END), 0) AS processing,
            COALESCE(SUM(CASE WHEN created_ts >= ? THEN 1 ELSE 0 END), 0) AS today,
            COALESCE(SUM(CASE WHEN created_ts >= ? THEN 1 ELSE 0 END), 0) AS last_7d,
            COALESCE(SUM(CASE WHEN mode = 'free' THEN 1 ELSE 0 END), 0) AS free_total,
            COALESCE(SUM(CASE WHEN mode = 'free' AND status = 'success' THEN 1 ELSE 0 END), 0) AS free_success,
            COALESCE(SUM(CASE WHEN mode = 'paid' THEN 1 ELSE 0 END), 0) AS paid_total,
            COALESCE(SUM(CASE WHEN mode = 'paid' AND status = 'success' THEN 1 ELSE 0 END), 0) AS paid_success,
            COALESCE(SUM(CASE WHEN mode = 'admin' THEN 1 ELSE 0 END), 0) AS admin_total,
            COALESCE(SUM(CASE WHEN watermark = 1 AND status = 'success' THEN 1 ELSE 0 END), 0) AS watermarked,
            COALESCE(SUM(CASE WHEN mode = 'paid' AND status = 'success' THEN tokens_charged ELSE 0 END), 0) AS tokens_spent,
            COALESCE(SUM(CASE WHEN mode = 'paid' AND status = 'failed' AND refunded = 1 THEN 1 ELSE 0 END), 0) AS paid_refunds,
            COALESCE(SUM(CASE WHEN cost_usd > 0 THEN cost_usd ELSE 0 END), 0) AS kie_cost_usd,
            COALESCE(SUM(CASE WHEN moderation_status = 'rejected' THEN 1 ELSE 0 END), 0) AS moderation_rejected
        FROM generations
        """,
        (today_start, week_ago),
    ).fetchone()

    rev = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN paid_ts IS NOT NULL THEN amount_cents ELSE 0 END), 0) AS gross_cents,
            COALESCE(SUM(refunded_cents), 0) AS refunded_cents,
            COALESCE(SUM(CASE WHEN paid_ts IS NOT NULL THEN 1 ELSE 0 END), 0) AS paid_purchases,
            COALESCE(SUM(CASE WHEN refunded_cents > 0 THEN 1 ELSE 0 END), 0) AS refunded_purchases,
            COALESCE(SUM(CASE WHEN paid_ts IS NOT NULL THEN tokens ELSE 0 END), 0) AS tokens_sold,
            COALESCE(SUM(CASE WHEN paid_ts IS NOT NULL THEN tax_cents ELSE 0 END), 0) AS tax_cents
        FROM purchases
        """
    ).fetchone()

    gross_usd = round(rev["gross_cents"] / 100.0, 2)
    kie_cost = round(float(g["kie_cost_usd"]), 4)
    gross_margin = round(gross_usd - kie_cost, 2)
    gross_margin_pct = round((gross_margin / gross_usd) * 100, 1) if gross_usd > 0 else None
    token_liability = int(u["token_liability"])
    free_remaining = int(u["free_remaining"])
    limiter = generation._submit_limiter.snapshot()
    worker_stats = generation.worker.stats()
    active = int(g["processing"])
    throughput_per_min = int(
        (60.0 / config.KIE_SUBMIT_WINDOW_SECONDS) * config.KIE_SUBMIT_LIMIT
    )

    return jsonify(
        {
            "users": {
                "total": int(u["total"]),
                "active": int(u["active"]),
                "admins": int(u["admins"]),
                "paid": int(paid_users),
                "new_last_7d": int(u["new_7d"]),
                "with_tokens": int(u["with_tokens"]),
                "free_generations_remaining": free_remaining,
            },
            "generations": {
                "total": int(g["total"]),
                "success": int(g["success"]),
                "failed": int(g["failed"]),
                "processing": active,
                "today": int(g["today"]),
                "last_7d": int(g["last_7d"]),
                "free": int(g["free_success"]),
                "free_attempts": int(g["free_total"]),
                "paid": int(g["paid_success"]),
                "paid_attempts": int(g["paid_total"]),
                "admin": int(g["admin_total"]),
                "watermarked": int(g["watermarked"]),
                "tokens_spent": int(g["tokens_spent"]),
                "refunds": int(g["paid_refunds"]),
                "moderation_rejected": int(g["moderation_rejected"]),
            },
            "revenue": {
                "gross_cents": int(rev["gross_cents"]),
                "gross_usd": gross_usd,
                "refunded_cents": int(rev["refunded_cents"]),
                "refunded_usd": round(int(rev["refunded_cents"]) / 100.0, 2),
                "refunded_purchases": int(rev["refunded_purchases"]),
                "tax_cents": int(rev["tax_cents"]),
                "paid_purchases": int(rev["paid_purchases"]),
                "tokens_sold": int(rev["tokens_sold"]),
                "kie_cost_usd": kie_cost,
                "gross_margin_usd": gross_margin,
                "gross_margin_pct": gross_margin_pct,
                "outstanding_tokens": token_liability,
                "outstanding_token_cost_liability_usd": round(
                    token_liability * config.KIE_COST_PER_IMAGE_USD, 2
                ),
                "free_trial_cost_liability_usd": round(
                    free_remaining * config.KIE_COST_PER_IMAGE_USD, 2
                ),
                "kie_cost_per_image_usd": config.KIE_COST_PER_IMAGE_USD,
                "packs": config.pack_economics(),
                "stripe_fee_percent": config.STRIPE_FEE_PERCENT,
                "stripe_fee_fixed_cents": config.STRIPE_FEE_FIXED_CENTS,
                "image_retention_days": config.KIE_MEDIA_RETENTION_DAYS,
                "image_storage": "temporary_full_res_14_days_plus_showcase",
                "note": (
                    "Gross margin is before Stripe fees and hosting. Per-tier margins "
                    "below deduct estimated Stripe fees (US card, 2.9% + $0.30/checkout)."
                ),
            },
            "capacity": {
                "active_generations": active,
                "max_active_generations": config.MAX_ACTIVE_GENERATIONS,
                "max_active_per_user": config.MAX_ACTIVE_PER_USER,
                "remaining_generation_slots": max(0, config.MAX_ACTIVE_GENERATIONS - active),
                "kie_submit_limit": config.KIE_SUBMIT_LIMIT,
                "kie_submit_window_seconds": config.KIE_SUBMIT_WINDOW_SECONDS,
                "kie_documented_limit_per_10s": config.KIE_DOCUMENTED_SUBMIT_LIMIT,
                "estimated_throughput_per_min": throughput_per_min,
                "kie_documented_concurrency_note": config.KIE_DOCUMENTED_CONCURRENCY_NOTE,
                "kie_documented_latency": "Nano Banana 3: P50 38s / P90 103s (Kie.ai, 7-day)",
                "submit_limiter": limiter,
                "inflight_polls": worker_stats["inflight_polls"],
                "pool_workers": config.POLL_WORKERS,
                "generation_timeout_seconds": config.GENERATION_TIMEOUT_SECONDS,
                "source": "Kie.ai docs: 20 new createTask requests / 10s, no hard running-task cap, ~100+ concurrent tasks typical.",
            },
        }
    )


@admin_bp.get("/analytics")
def marketing_analytics():
    """First-party funnel: visitors -> signups -> generated -> paid."""
    _admin, error = _require_admin()
    if error:
        return error
    days = _int_arg("days", 30, 1, 365)
    return jsonify(analytics.admin_overview(db.get_db(), days))


@admin_bp.get("/users")
def users():
    _admin, error = _require_admin()
    if error:
        return error
    q = str(request.args.get("q", "")).strip()[:100]
    page = _int_arg("page", 1, 1, 100000)
    limit = _int_arg("limit", 25, 1, 100)
    offset = (page - 1) * limit
    like = f"%{q}%"
    conn = db.get_db()
    where = ""
    params: list = []
    if q:
        where = " WHERE u.email LIKE ? OR u.name LIKE ?"
        params = [like, like]
    total = conn.execute(f"SELECT COUNT(*) AS c FROM users u{where}", params).fetchone()["c"]
    rows = conn.execute(
        f"{_USER_SELECT}{where} ORDER BY u.created_ts DESC LIMIT ? OFFSET ?",
        (*params, limit, offset),
    ).fetchall()
    return jsonify(
        {
            "users": [_admin_user_payload(row) for row in rows],
            "total": int(total),
            "page": page,
            "limit": limit,
            "has_more": offset + len(rows) < total,
        }
    )


# ── Showcase moderation / admin controls ──────────────────────────────
def _showcase_error(exc: showcase.ShowcaseError):
    return jsonify({"error": str(exc), "code": exc.code}), exc.status


@admin_bp.get("/showcase")
def admin_showcase_list():
    _admin, error = _require_admin()
    if error:
        return error
    status_filter = str(request.args.get("status", "")).strip().lower()
    return jsonify(showcase.admin_list(db.get_db(), status_filter or None))


@admin_bp.post("/showcase/<entry_id>/approve")
def admin_showcase_approve(entry_id: str):
    admin_user, error = _require_admin()
    if error:
        return error
    try:
        entry, award = showcase.admin_approve(entry_id, admin_user)
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True, "entry": entry, "award": award})


@admin_bp.post("/showcase/<entry_id>/reject")
def admin_showcase_reject(entry_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    try:
        showcase.admin_reject(entry_id)
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True})


@admin_bp.post("/showcase/<entry_id>/publish")
def admin_showcase_publish(entry_id: str):
    admin_user, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    if "published" in data:
        published = bool(data.get("published"))
    else:
        entry = showcase.admin_get(db.get_db(), entry_id)
        if entry is None:
            return jsonify({"error": "Public gallery entry not found.", "code": "not_found"}), 404
        published = entry["status"] != "published"
    try:
        entry, award = showcase.admin_set_published(entry_id, admin_user, published)
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True, "entry": entry, "award": award})


@admin_bp.post("/showcase/<entry_id>/feature")
def admin_showcase_feature(entry_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    if "featured" not in data:
        return jsonify({"error": "Provide featured as true or false."}), 400
    try:
        entry = showcase.admin_set_featured(entry_id, bool(data.get("featured")))
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True, "entry": entry})


@admin_bp.post("/showcase/reorder")
def admin_showcase_reorder():
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        showcase.admin_reorder(data.get("ids"))
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True, **showcase.admin_list(db.get_db())})


@admin_bp.delete("/showcase/<entry_id>")
def admin_showcase_delete(entry_id: str):
    admin_user, error = _require_admin()
    if error:
        return error
    try:
        showcase.admin_delete(entry_id, admin_user)
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True})


@admin_bp.post("/showcase/<entry_id>/watermark")
@admin_bp.post("/showcase/<entry_id>/marketing")
def admin_showcase_watermark(entry_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    raw_cfg = data.get("config") if isinstance(data.get("config"), dict) else data
    try:
        entry = showcase.admin_update_watermark(entry_id, raw_cfg)
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True, "entry": entry})


@admin_bp.post("/showcase/<entry_id>/restore-clean")
def admin_showcase_restore_clean(entry_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    try:
        entry = showcase.admin_restore_clean(entry_id)
    except showcase.ShowcaseError as exc:
        return _showcase_error(exc)
    return jsonify({"ok": True, "entry": entry})


# ── Landing-page demo controls ────────────────────────────────────────
def _landing_demo_error(exc: landing_demo.LandingDemoError):
    return jsonify({"error": str(exc), "code": exc.code}), exc.status


@admin_bp.get("/landing-demo")
def admin_landing_demo_list():
    _admin, error = _require_admin()
    if error:
        return error
    return jsonify(landing_demo.admin_payload(db.get_db()))


@admin_bp.post("/landing-demo/reorder")
def admin_landing_demo_reorder():
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        payload = landing_demo.reorder_items(data.get("ids"))
    except landing_demo.LandingDemoError as exc:
        return _landing_demo_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.post("/landing-demo/from-showcase")
def admin_landing_demo_add_showcase():
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        payload = landing_demo.add_from_showcase(data.get("showcase_entry_id"))
    except landing_demo.LandingDemoError as exc:
        return _landing_demo_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.post("/landing-demo/builtin")
def admin_landing_demo_add_builtin():
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        payload = landing_demo.add_builtin(data.get("sample_id"))
    except landing_demo.LandingDemoError as exc:
        return _landing_demo_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.delete("/landing-demo/<item_id>")
def admin_landing_demo_delete(item_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    try:
        payload = landing_demo.remove_item(item_id)
    except landing_demo.LandingDemoError as exc:
        return _landing_demo_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.post("/landing-demo/<item_id>")
def admin_landing_demo_update(item_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        payload = landing_demo.update_item(item_id, data.get("label"), data.get("note"))
    except landing_demo.LandingDemoError as exc:
        return _landing_demo_error(exc)
    return jsonify({"ok": True, **payload})


# Landing-page "How it works" pipeline images
def _landing_pipeline_error(exc: landing_pipeline.LandingPipelineError):
    return jsonify({"error": str(exc), "code": exc.code}), exc.status


@admin_bp.get("/landing-pipeline")
def admin_landing_pipeline_get():
    _admin, error = _require_admin()
    if error:
        return error
    return jsonify(landing_pipeline.admin_payload(db.get_db()))


@admin_bp.post("/landing-pipeline")
def admin_landing_pipeline_update():
    _admin, error = _require_admin()
    if error:
        return error
    before_file = request.files.get("before")
    after_file = request.files.get("after")
    try:
        if request.is_json:
            payload = landing_pipeline.update_from_showcase(request.get_json(silent=True))
        else:
            payload = landing_pipeline.update_images(before_file, after_file)
    except landing_pipeline.LandingPipelineError as exc:
        return _landing_pipeline_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.delete("/landing-pipeline")
def admin_landing_pipeline_reset():
    _admin, error = _require_admin()
    if error:
        return error
    return jsonify({"ok": True, **landing_pipeline.reset_images()})


# ── Landing-page detail spotlight controls ────────────────────────────
def _landing_detail_error(exc: landing_details.LandingDetailError):
    return jsonify({"error": str(exc), "code": exc.code}), exc.status


@admin_bp.get("/landing-details")
def admin_landing_details_list():
    _admin, error = _require_admin()
    if error:
        return error
    return jsonify(landing_details.admin_payload(db.get_db()))


@admin_bp.post("/landing-details")
def admin_landing_details_create():
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True)
    try:
        payload = landing_details.create_item(data if isinstance(data, dict) else {})
    except landing_details.LandingDetailError as exc:
        return _landing_detail_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.post("/landing-details/reorder")
def admin_landing_details_reorder():
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        payload = landing_details.reorder_items(data.get("ids"))
    except landing_details.LandingDetailError as exc:
        return _landing_detail_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.post("/landing-details/<item_id>")
def admin_landing_details_update(item_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True)
    try:
        payload = landing_details.update_item(item_id, data if isinstance(data, dict) else {})
    except landing_details.LandingDetailError as exc:
        return _landing_detail_error(exc)
    return jsonify({"ok": True, **payload})


@admin_bp.delete("/landing-details/<item_id>")
def admin_landing_details_delete(item_id: str):
    _admin, error = _require_admin()
    if error:
        return error
    try:
        payload = landing_details.remove_item(item_id)
    except landing_details.LandingDetailError as exc:
        return _landing_detail_error(exc)
    return jsonify({"ok": True, **payload})


# ── Promo-watermark font catalog ──────────────────────────────────────
@admin_bp.get("/watermark/fonts")
def admin_watermark_fonts():
    _admin, error = _require_admin()
    if error:
        return error
    query = request.args.get("q", "")
    category = request.args.get("category", "")
    try:
        limit = int(request.args.get("limit", 60))
    except (TypeError, ValueError):
        limit = 60
    try:
        offset = int(request.args.get("offset", 0))
    except (TypeError, ValueError):
        offset = 0
    try:
        result = watermark_fonts.search_fonts(
            query=query, category=category, limit=limit, offset=offset
        )
    except Exception:
        logger.exception("Watermark font catalog search failed")
        return jsonify({"items": [], "total": 0, "categories": []}), 503
    return jsonify(result)


@admin_bp.post("/users/<int:user_id>/tokens")
def adjust_tokens(user_id: int):
    admin_user, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    delta = data.get("delta")
    if isinstance(delta, bool) or not isinstance(delta, int) or delta == 0:
        return jsonify({"error": "Provide a non-zero whole number of tokens."}), 400
    if abs(delta) > 1_000_000:
        return jsonify({"error": "That token adjustment is too large."}), 400
    reason = " ".join(str(data.get("reason", "")).split())[:200] or (
        "Admin token credit" if delta > 0 else "Admin token removal"
    )
    conn = db.get_db()
    ts = time.time()
    try:
        with db.transaction(conn):
            target = db.get_user_by_id(conn, user_id)
            if target is None:
                return jsonify({"error": "User not found."}), 404
            if target["is_admin"]:
                return jsonify({
                    "error": "Admin accounts have unlimited tokens; balance changes do not apply."
                }), 400
            new_balance = int(target["token_balance"]) + delta
            if new_balance < 0:
                return jsonify({
                    "error": f"Cannot remove {abs(delta)} tokens — {target['email']} only has {target['token_balance']}."
                }), 400
            conn.execute(
                "UPDATE users SET token_balance = ? WHERE id = ?", (new_balance, user_id)
            )
            db.record_token_tx(
                conn,
                user_id,
                delta,
                "admin_credit" if delta > 0 else "admin_debit",
                reason=reason,
                actor_user_id=admin_user["id"],
                balance_after=new_balance,
            )
    except Exception:
        logger.exception("Admin token adjustment failed")
        raise
    logger.info(
        "Admin token adjustment: actor=%s target=%s delta=%s reason=%r new_balance=%s",
        admin_user["id"],
        user_id,
        delta,
        reason,
        new_balance,
    )
    row = conn.execute(f"{_USER_SELECT} WHERE u.id = ?", (user_id,)).fetchone()
    return jsonify({"ok": True, "user": _admin_user_payload(row)})


@admin_bp.post("/users/<int:user_id>/status")
def set_user_status(user_id: int):
    admin_user, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    if "is_active" not in data or not isinstance(data["is_active"], bool):
        return jsonify({"error": "Provide is_active as true or false."}), 400
    is_active = data["is_active"]
    if user_id == admin_user["id"]:
        return jsonify({"error": "You cannot disable your own account."}), 400
    conn = db.get_db()
    with db.transaction(conn):
        target = db.get_user_by_id(conn, user_id)
        if target is None:
            return jsonify({"error": "User not found."}), 404
        if target["is_admin"]:
            return jsonify({"error": "Admin accounts cannot be disabled from the panel."}), 400
        new_active = 1 if is_active else 0
        if int(target["is_active"] or 0) != new_active:
            conn.execute(
                "UPDATE users SET is_active = ?, "
                "session_version = session_version + 1 WHERE id = ?",
                (new_active, user_id),
            )
        else:
            conn.execute(
                "UPDATE users SET is_active = ? WHERE id = ?", (new_active, user_id)
            )
    logger.info(
        "Admin changed user status: actor=%s target=%s is_active=%s",
        admin_user["id"],
        user_id,
        is_active,
    )
    row = conn.execute(f"{_USER_SELECT} WHERE u.id = ?", (user_id,)).fetchone()
    return jsonify({"ok": True, "user": _admin_user_payload(row)})


@admin_bp.get("/generations")
def generations():
    _admin, error = _require_admin()
    if error:
        return error
    page = _int_arg("page", 1, 1, 100000)
    limit = _int_arg("limit", 25, 1, 100)
    offset = (page - 1) * limit
    status = str(request.args.get("status", "")).strip().lower()
    mode = str(request.args.get("mode", "")).strip().lower()
    q = str(request.args.get("q", "")).strip()[:100]
    user_id_raw = request.args.get("user_id")
    clauses = []
    params: list = []
    if status in ("processing", "success", "failed"):
        clauses.append("g.status = ?")
        params.append(status)
    if mode in ("free", "paid", "admin"):
        clauses.append("g.mode = ?")
        params.append(mode)
    moderation = str(request.args.get("moderation", "")).strip().lower()
    if moderation in ("clear", "rejected"):
        clauses.append("g.moderation_status = ?")
        params.append(moderation)
    if q:
        clauses.append("(u.email LIKE ? OR u.name LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    if user_id_raw:
        try:
            clauses.append("g.user_id = ?")
            params.append(int(user_id_raw))
        except ValueError:
            return jsonify({"error": "Invalid user_id."}), 400
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    conn = db.get_db()
    total = conn.execute(
        f"SELECT COUNT(*) AS c FROM generations g JOIN users u ON u.id = g.user_id{where}",
        params,
    ).fetchone()["c"]
    rows = conn.execute(
        f"""
        SELECT g.*, u.email AS user_email, u.name AS user_name
        FROM generations g JOIN users u ON u.id = g.user_id
        {where}
        ORDER BY g.created_ts DESC LIMIT ? OFFSET ?
        """,
        (*params, limit, offset),
    ).fetchall()
    items = []
    for row in rows:
        item = generation.serialize_generation(row, include_admin=True)
        item["user_name"] = row["user_name"] or ""
        items.append(item)
    return jsonify(
        {
            "generations": items,
            "total": int(total),
            "page": page,
            "limit": limit,
            "has_more": offset + len(rows) < total,
        }
    )


@admin_bp.get("/purchases")
def purchases():
    _admin, error = _require_admin()
    if error:
        return error
    page = _int_arg("page", 1, 1, 100000)
    limit = _int_arg("limit", 25, 1, 100)
    offset = (page - 1) * limit
    conn = db.get_db()
    total = conn.execute("SELECT COUNT(*) AS c FROM purchases").fetchone()["c"]
    rows = conn.execute(
        """
        SELECT p.*, u.email AS user_email, u.name AS user_name
        FROM purchases p LEFT JOIN users u ON u.id = p.user_id
        ORDER BY p.created_ts DESC LIMIT ? OFFSET ?
        """,
        (limit, offset),
    ).fetchall()
    items = [
        {
            "id": row["id"],
            "user_id": row["user_id"],
            "user_email": (
                row["user_email"]
                if row["user_email"] is not None
                else ("Deleted account" if row["user_id"] is None else "")
            ),
            "user_name": row["user_name"] or "",
            "pack_id": row["pack_id"],
            "amount_cents": int(row["amount_cents"]),
            "tokens": int(row["tokens"]),
            "currency": row["currency"],
            "status": row["status"],
            "stripe_session_id": row["stripe_session_id"],
            "stripe_payment_intent": row["stripe_payment_intent"],
            "tax_cents": int(row["tax_cents"] or 0),
            "refunded_cents": int(row["refunded_cents"] or 0),
            "refunded_at": row["refunded_at"],
            "refund_reason": row["refund_reason"] or "",
            "stripe_refund_id": row["stripe_refund_id"],
            "tokens_clawed": bool(row["tokens_clawed"]),
            "created_at": row["created_at"],
            "paid_at": row["paid_at"],
        }
        for row in rows
    ]
    return jsonify(
        {
            "purchases": items,
            "total": int(total),
            "page": page,
            "limit": limit,
            "has_more": offset + len(rows) < total,
        }
    )


@admin_bp.get("/users/<int:user_id>/transactions")
def user_transactions(user_id: int):
    _admin, error = _require_admin()
    if error:
        return error
    page = _int_arg("page", 1, 1, 100000)
    limit = _int_arg("limit", 50, 1, 200)
    offset = (page - 1) * limit
    conn = db.get_db()
    target = db.get_user_by_id(conn, user_id)
    if target is None:
        return jsonify({"error": "User not found."}), 404
    total = conn.execute(
        "SELECT COUNT(*) AS c FROM token_transactions WHERE user_id = ?", (user_id,)
    ).fetchone()["c"]
    rows = conn.execute(
        """
        SELECT * FROM token_transactions WHERE user_id = ?
        ORDER BY created_ts DESC, id DESC LIMIT ? OFFSET ?
        """,
        (user_id, limit, offset),
    ).fetchall()
    items = [
        {
            "id": row["id"],
            "delta": int(row["delta"]),
            "type": row["type"],
            "reason": row["reason"] or "",
            "generation_id": row["generation_id"],
            "purchase_id": row["purchase_id"],
            "actor_user_id": row["actor_user_id"],
            "balance_after": row["balance_after"],
            "created_at": row["created_at"],
        }
        for row in rows
    ]
    return jsonify(
        {
            "user": {
                "id": target["id"],
                "email": target["email"],
                "name": target["name"] or "",
                "token_balance": int(target["token_balance"]),
                "is_admin": bool(target["is_admin"]),
            },
            "transactions": items,
            "total": int(total),
            "page": page,
            "limit": limit,
            "has_more": offset + len(rows) < total,
        }
    )


@admin_bp.post("/purchases/<int:purchase_id>/refund")
def refund_purchase(purchase_id: int):
    """Refund the remaining amount of a paid Stripe purchase."""
    admin_user, error = _require_admin()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    reason = " ".join(str(data.get("reason", "")).split())[:300]
    revoke_tokens = data.get("revoke_tokens", True)
    if not isinstance(revoke_tokens, bool):
        return jsonify({"error": "revoke_tokens must be true or false."}), 400
    try:
        result = billing.refund_purchase(
            purchase_id,
            reason=reason,
            revoke_tokens=revoke_tokens,
            actor_user_id=admin_user["id"],
        )
    except billing.RefundError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    row = db.get_db().execute(
        """
        SELECT p.*, u.email AS user_email, u.name AS user_name, u.token_balance AS user_token_balance
        FROM purchases p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?
        """,
        (purchase_id,),
    ).fetchone()
    logger.info(
        "Admin refund: actor=%s purchase=%s reason=%r revoke_tokens=%s result=%s",
        admin_user["id"],
        purchase_id,
        reason,
        revoke_tokens,
        result,
    )
    return jsonify(
        {
            "ok": True,
            "refund": result,
            "purchase": {
                "id": row["id"],
                "user_id": row["user_id"],
                "user_email": (
                    row["user_email"]
                    if row["user_email"] is not None
                    else ("Deleted account" if row["user_id"] is None else "")
                ),
                "user_name": row["user_name"] or "",
                "pack_id": row["pack_id"],
                "amount_cents": int(row["amount_cents"]),
                "tax_cents": int(row["tax_cents"] or 0),
                "tokens": int(row["tokens"]),
                "currency": row["currency"],
                "status": row["status"],
                "stripe_session_id": row["stripe_session_id"],
                "stripe_payment_intent": row["stripe_payment_intent"],
                "refunded_cents": int(row["refunded_cents"] or 0),
                "refunded_at": row["refunded_at"],
                "refund_reason": row["refund_reason"] or "",
                "stripe_refund_id": row["stripe_refund_id"],
                "tokens_clawed": bool(row["tokens_clawed"]),
                "created_at": row["created_at"],
                "paid_at": row["paid_at"],
            },
        }
    )
