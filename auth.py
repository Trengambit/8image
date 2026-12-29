"""Authentication: email/password, signed sessions, CSRF and OAuth 2.0 logins.

Supported OAuth providers: Google, GitHub, X (Twitter), TikTok, Facebook and
Instagram (Instagram API with Instagram Login; professional accounts only, and
Instagram does not return an email address). TikTok Login Kit returns the
display name and avatar but no email, so TikTok accounts also use a stable
local placeholder address.
"""

import base64
import hashlib
import hmac
import logging
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
from urllib.parse import quote, urlencode

import requests
from flask import Blueprint, g, jsonify, redirect, request, session
from werkzeug.security import check_password_hash, generate_password_hash

import config
import db
import abuse
import email_service
import captcha
import two_factor
import analytics

logger = logging.getLogger(__name__)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_DUMMY_HASH = generate_password_hash("8image-dummy-password-for-timing")
_login_failures: dict[str, deque] = defaultdict(deque)
_login_ip_failures: dict[str, deque] = defaultdict(deque)
_two_factor_failures: dict[str, deque] = defaultdict(deque)
_signup_attempts: dict[str, deque] = defaultdict(deque)
_reset_requests: dict[str, deque] = defaultdict(deque)
_verify_resend_requests: dict[str, deque] = defaultdict(deque)
_rate_lock = threading.Lock()
LOGIN_FAILURE_LIMIT = 12
LOGIN_FAILURE_WINDOW = 10 * 60
LOGIN_IP_FAILURE_LIMIT = 40
PASSWORD_CHANGE_FAILURE_LIMIT = 8
SIGNUP_LIMIT = 20
SIGNUP_WINDOW = 60 * 60
RESET_REQUEST_IP_LIMIT = 8
RESET_REQUEST_EMAIL_LIMIT = 3
RESET_REQUEST_WINDOW = 60 * 60
VERIFY_RESEND_LIMIT = 5
VERIFY_RESEND_WINDOW = 60 * 60


class OAuthError(Exception):
    pass


# ── Session / current user helpers ────────────────────────────────────
def ensure_csrf_token() -> str:
    token = session.get("csrf_token")
    if not token:
        token = secrets.token_urlsafe(32)
        session["csrf_token"] = token
    return token


def login_session(user_id: int, session_version: int = 1) -> None:
    session.clear()
    session["user_id"] = user_id
    session["sv"] = int(session_version)
    session["csrf_token"] = secrets.token_urlsafe(32)
    session.permanent = True


def get_current_user():
    """Return the active user row for this request, or None."""
    if "user_id" not in session:
        return None
    if hasattr(g, "_current_user"):
        return g._current_user
    conn = db.get_db()
    row = db.get_user_by_id(conn, session["user_id"])
    # Server-side session version: changing a password, resetting it, signing
    # out other devices or disabling an account invalidates every older cookie
    # even if an attacker kept a copy of it.
    if (
        row is None
        or not row["is_active"]
        or int(session.get("sv") or 0) != int(row["session_version"])
    ):
        session.clear()
        row = None
    g._current_user = row
    return row


def enforce_csrf():
    """Reject state-changing API calls without the session CSRF token.

    The Stripe webhook is authenticated by its Stripe signature instead.
    """
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    if not request.path.startswith("/api/"):
        return None
    if request.path == "/api/stripe/webhook":
        return None
    expected = session.get("csrf_token")
    provided = request.headers.get("X-CSRF-Token", "")
    try:
        csrf_ok = bool(expected and provided) and hmac.compare_digest(
            str(expected).encode("utf-8"), str(provided).encode("utf-8")
        )
    except (TypeError, ValueError):
        csrf_ok = False
    if not csrf_ok:
        return (
            jsonify(
                {
                    "error": "Your session expired or the request was blocked. Refresh and try again.",
                    "code": "csrf_failed",
                }
            ),
            403,
        )
    return None


def _client_ip() -> str:
    return abuse.client_ip(request)


def _check_rate(bucket: dict, key: str, limit: int, window: float) -> bool:
    now = time.time()
    with _rate_lock:
        if len(bucket) > 4096:
            for stale_key in list(bucket.keys()):
                q = bucket[stale_key]
                while q and now - q[0] > window:
                    q.popleft()
                if not q:
                    bucket.pop(stale_key, None)
        q = bucket[key]
        while q and now - q[0] > window:
            q.popleft()
        return len(q) < limit


def _record_attempt(bucket: dict, key: str) -> None:
    with _rate_lock:
        bucket[key].append(time.time())


def _clear_attempts(bucket: dict, key: str) -> None:
    with _rate_lock:
        bucket.pop(key, None)


def auth_payload(row, conn) -> dict:
    packs = config.topup_packs()
    free_remaining = int(row["free_generations_remaining"] or 0) if row is not None else 0
    return {
        "user": db.public_user(row, conn) if row is not None else None,
        "csrf_token": ensure_csrf_token(),
        "oauth": config.oauth_status(),
        "stripe_enabled": config.STRIPE_ENABLED,
        "email_enabled": config.EMAIL_ENABLED,
        "token_packs": packs,
        "best_unit_price_usd": min((p["unit_price_usd"] for p in packs), default=0),
        "free_generations_per_account": config.FREE_GENERATIONS,
        "history_retention_days": config.HISTORY_RETENTION_DAYS,
        "image_retention_days": config.KIE_MEDIA_RETENTION_DAYS,
        "max_upload_mb": config.MAX_UPLOAD_MB,
        "captcha": captcha.public_config(),
        "two_factor_pending": bool(session.get("pending_2fa_user_id")),
        "email_verification_required": bool(
            config.EMAIL_ENABLED and config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL
        ),
        "saas_mode": bool(config.SAAS_MODE),
        "auto_shutdown": not bool(config.SAAS_MODE),
        "free_trial_available_hint": (
            "Free trial credits aren't available for this account, but you can still "
            "enhance images from $1."
            if row is not None and not row["is_admin"] and free_remaining == 0
            else None
        ),
        "analytics_enabled": bool(config.ANALYTICS_ENABLED),
    }


def _error(message: str, status: int = 400, code: str | None = None, **extra):
    payload = {"error": message}
    if code:
        payload["code"] = code
    payload.update(extra)
    return jsonify(payload), status


def _valid_email(email: str) -> bool:
    return bool(email) and len(email) <= 254 and bool(EMAIL_RE.match(email))


def _reserved_admin_email(email: str) -> bool:
    admin_email, _ = config.admin_credentials()
    return bool(admin_email) and abuse.canonical_email(email) == abuse.canonical_email(
        admin_email.strip().lower()
    )


def _email_available(email: str) -> bool:
    """Admin addresses and internal OAuth placeholders cannot be self-registered."""
    if email.endswith("@oauth.local"):
        return False
    if _reserved_admin_email(email):
        return False
    return True


def _is_disposable_email(email: str) -> bool:
    domain = email.rsplit("@", 1)[-1].strip().lower()
    return domain in config.DISPOSABLE_EMAIL_DOMAINS


def _clean_attr(value, limit: int = 120) -> str:
    return " ".join(str(value or "").split())[:limit]


def _parse_attribution(data: dict) -> dict:
    """Extract first-touch marketing attribution sent by the browser."""
    raw = data.get("attribution") if isinstance(data.get("attribution"), dict) else {}
    source = _clean_attr(raw.get("source") or data.get("utm_source"), 80) or None
    medium = _clean_attr(raw.get("medium") or data.get("utm_medium"), 80) or None
    campaign = _clean_attr(raw.get("campaign") or data.get("utm_campaign"), 80) or None
    referrer = _clean_attr(raw.get("referrer"), 120) or None
    return {
        "source": source,
        "medium": medium,
        "campaign": campaign,
        "referrer": referrer,
    }


def _issue_email_verification(conn, user_id: int) -> str:
    """Create a fresh one-time verification token, invalidating older ones."""
    token = secrets.token_urlsafe(32)
    now = time.time()
    expires = now + config.EMAIL_VERIFICATION_TTL_HOURS * 3600
    with db.transaction(conn):
        conn.execute(
            "UPDATE email_verifications SET used = 1 WHERE user_id = ? AND used = 0",
            (user_id,),
        )
        conn.execute(
            """
            INSERT INTO email_verifications
                (user_id, token_hash, expires_ts, used, created_at, created_ts)
            VALUES (?, ?, ?, 0, ?, ?)
            """,
            (user_id, _hash_reset_token(token), expires, db.now_iso(now), now),
        )
    return token


def _send_verification_email(user_row, token: str, *, include_trial: bool = True) -> bool:
    verify_url = (
        f"{config.public_base_url(request)}/verify-email?token={token}"
    )
    try:
        return email_service.send_verification_email(
            user_row["email"],
            verify_url,
            config.EMAIL_VERIFICATION_TTL_HOURS,
            include_trial=include_trial,
        )
    except Exception:  # noqa: BLE001 - SMTP must not break signup/resend
        logger.exception("Could not send verification email for user %s", user_row["id"])
        return False


# ── Email / password ──────────────────────────────────────────────────
@auth_bp.get("/me")
def me():
    conn = db.get_db()
    user = get_current_user()
    return jsonify(auth_payload(user, conn))


@auth_bp.post("/register")
def register():
    ip = _client_ip()
    ip_info = abuse.normalize_ip(ip)
    if not _check_rate(_signup_attempts, ip, SIGNUP_LIMIT, SIGNUP_WINDOW):
        return _error("Too many sign-up attempts. Please try again later.", 429, "rate_limited")
    _record_attempt(_signup_attempts, ip)

    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    name = " ".join(str(data.get("name", "")).split())[:80]

    if not _valid_email(email):
        return _error("Enter a valid email address.", 400, "invalid_email")
    if not _email_available(email):
        return _error("This email address is not available. Please use another email.", 409, "email_unavailable")
    if _is_disposable_email(email):
        return _error(
            "Please sign up with a permanent email address. Disposable email addresses are not supported.",
            400,
            "disposable_email",
        )
    if captcha.enabled():
        if not captcha.verify_token(str(data.get("captcha_token", "")), ip):
            return _error(
                "Please complete the human verification and try again.",
                400,
                "captcha_failed",
            )
    policy_error = password_policy_error(password)
    if policy_error:
        return _error(policy_error, 400, "weak_password")

    device_hash = abuse.hash_device_token(data.get("device_token"))
    canonical = abuse.canonical_email(email)
    conn = db.get_db()
    if db.get_user_by_email(conn, email) or db.get_user_by_canonical_email(conn, canonical):
        return _error("An account with this email already exists. Try signing in.", 409, "email_taken")

    ts = time.time()
    password_hash = generate_password_hash(password)
    attribution = _parse_attribution(data)
    visitor_id = _clean_attr(data.get("visitor_id"), 64) or None
    user_id = None
    free_granted = 0
    try:
        with db.transaction(conn):
            # Re-check inside the serialized write transaction so concurrent
            # requests cannot race past duplicate or abuse checks.
            if db.get_user_by_email(conn, email) or db.get_user_by_canonical_email(
                conn, canonical
            ):
                return _error(
                    "An account with this email already exists. Try signing in.",
                    409,
                    "email_taken",
                )
            block_reason = abuse.signup_block_reason(conn, ip_info, device_hash, ts)
            if block_reason:
                logger.warning(
                    "Signup over free-trial cap (account still created, 0 credits): "
                    "reason=%s ip=%s device=%s email=%s",
                    block_reason,
                    ip,
                    bool(device_hash),
                    email,
                )
                free_granted = 0
            else:
                free_granted = abuse.grant_free_trial(conn, ip_info, device_hash, ts=ts)
            cur = conn.execute(
                """
                INSERT INTO users
                    (email, email_canonical, password_hash, name,
                     free_generations_remaining, signup_ip, signup_subnet,
                     signup_device, signup_source, signup_medium, signup_campaign,
                     signup_referrer, email_verified, created_at, created_ts,
                     last_login_at, last_login_ts)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
                """,
                (
                    email,
                    canonical,
                    password_hash,
                    name or email.split("@")[0],
                    free_granted,
                    ip_info["raw"],
                    ip_info["subnet_key"],
                    device_hash,
                    attribution["source"],
                    attribution["medium"],
                    attribution["campaign"],
                    attribution["referrer"],
                    db.now_iso(ts),
                    ts,
                    db.now_iso(ts),
                    ts,
                ),
            )
            user_id = cur.lastrowid
            abuse.record_signup(conn, ip_info, device_hash, ts=ts, user_id=user_id)
            analytics.record_event(
                conn,
                "signup",
                user_id=user_id,
                visitor_id=visitor_id,
                path="/signup",
                referrer=attribution["referrer"],
                utm_source=attribution["source"],
                utm_medium=attribution["medium"],
                utm_campaign=attribution["campaign"],
                meta={"method": "password"},
            )
    except Exception as exc:  # sqlite3.IntegrityError on duplicate
        if "UNIQUE" in str(exc).upper():
            return _error("An account with this email already exists. Try signing in.", 409, "email_taken")
        raise

    row = db.get_user_by_id(conn, user_id)
    verification_sent = False
    if config.EMAIL_ENABLED:
        try:
            token = _issue_email_verification(conn, user_id)
            verification_sent = _send_verification_email(
                row, token, include_trial=free_granted > 0
            )
        except Exception:  # noqa: BLE001
            logger.exception("Could not queue verification email for user %s", user_id)
    login_session(user_id, row["session_version"])
    logger.info(
        "New account registered: id=%s email=%s verification_sent=%s free_granted=%s",
        user_id,
        email,
        verification_sent,
        free_granted,
    )
    payload = auth_payload(row, conn)
    payload["verification_email_sent"] = bool(verification_sent)
    return jsonify(payload), 201


@auth_bp.post("/verify-email")
def verify_email():
    """Consume an email verification link token."""
    data = request.get_json(silent=True) or {}
    token = str(data.get("token", "")).strip()
    if not token or len(token) > 256:
        return _error("This verification link is invalid or has expired.", 400, "invalid_token")
    token_hash = _hash_reset_token(token)
    now = time.time()
    conn = db.get_db()
    with db.transaction(conn):
        record = conn.execute(
            "SELECT * FROM email_verifications WHERE token_hash = ?", (token_hash,)
        ).fetchone()
        if record is None or record["used"] or float(record["expires_ts"]) < now:
            return _error(
                "This verification link is invalid or has expired.",
                400,
                "invalid_token",
            )
        user = db.get_user_by_id(conn, record["user_id"])
        if user is None or not user["is_active"]:
            return _error(
                "This verification link is invalid or has expired.",
                400,
                "invalid_token",
            )
        if not user["email_verified"]:
            conn.execute(
                "UPDATE users SET email_verified = 1, email_verified_at = ? WHERE id = ?",
                (db.now_iso(now), user["id"]),
            )
        conn.execute(
            "UPDATE email_verifications SET used = 1 WHERE user_id = ? AND used = 0",
            (user["id"],),
        )
    logger.info("Email verified: user_id=%s", user["id"])
    return jsonify({
        "ok": True,
        "email_verified": True,
        "message": "Your email address is verified.",
    })


@auth_bp.post("/verify-email/resend")
def resend_verification_email():
    """Send a fresh verification email to the signed-in user."""
    user = get_current_user()
    if user is None:
        return _error("Please sign in to continue.", 401, "auth_required")
    if user["email_verified"]:
        return jsonify({"ok": True, "already_verified": True, "message": "Your email is already verified."})
    if not config.EMAIL_ENABLED:
        return _error(
            "Email delivery is not configured on this server yet. Contact support for help.",
            400,
            "email_not_configured",
        )
    rate_key = f"user:{user['id']}"
    if not _check_rate(
        _verify_resend_requests, rate_key, VERIFY_RESEND_LIMIT, VERIFY_RESEND_WINDOW
    ):
        return _error(
            "Too many verification emails requested. Please wait a few minutes.",
            429,
            "rate_limited",
        )
    _record_attempt(_verify_resend_requests, rate_key)
    conn = db.get_db()
    token = _issue_email_verification(conn, user["id"])
    sent = _send_verification_email(
        user, token, include_trial=int(user["free_generations_remaining"] or 0) > 0
    )
    if not sent:
        return _error(
            "We could not send the verification email right now. Please try again shortly.",
            502,
            "email_send_failed",
        )
    return jsonify({
        "ok": True,
        "email_enabled": True,
        "message": f"Verification email sent to {user['email']}. Check your inbox and spam folder.",
    })


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    if not email or not password:
        return _error("Email and password are required.", 400, "missing_credentials")

    ip = _client_ip()
    ip_key = f"ip:{ip}"
    if not _check_rate(
        _login_ip_failures, ip_key, LOGIN_IP_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW
    ):
        return _error("Too many failed sign-in attempts. Please wait a few minutes.", 429, "rate_limited")
    rate_key = f"{ip}:{email}"
    if not _check_rate(_login_failures, rate_key, LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW):
        return _error("Too many failed sign-in attempts. Please wait a few minutes.", 429, "rate_limited")

    conn = db.get_db()
    row = db.get_user_by_email(conn, email)
    valid = False
    if row is not None and row["password_hash"]:
        valid = check_password_hash(row["password_hash"], password)
    else:
        check_password_hash(_DUMMY_HASH, password)

    if not valid:
        _record_attempt(_login_failures, rate_key)
        _record_attempt(_login_ip_failures, ip_key)
        return _error("Invalid email or password.", 401, "invalid_credentials")
    if not row["is_active"]:
        return _error("This account has been disabled. Contact support.", 403, "account_disabled")

    if row["is_admin"] and row["totp_enabled"]:
        # Password verified, but admins with 2FA enabled need a second factor
        # before a full session is created.
        session.clear()
        session["pending_2fa_user_id"] = int(row["id"])
        session["pending_2fa_ts"] = time.time()
        session["pending_2fa_attempts"] = 0
        session["csrf_token"] = secrets.token_urlsafe(32)
        session.permanent = True
        logger.info("Admin 2FA challenge started: id=%s", row["id"])
        return jsonify(
            {
                "two_factor_required": True,
                "csrf_token": session["csrf_token"],
                "message": "Enter the 6-digit code from your authenticator app.",
            }
        )

    _clear_attempts(_login_failures, rate_key)
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            "UPDATE users SET last_login_at = ?, last_login_ts = ? WHERE id = ?",
            (db.now_iso(ts), ts, row["id"]),
        )
    row = db.get_user_by_id(conn, row["id"])
    login_session(row["id"], row["session_version"])
    logger.info("Login: id=%s email=%s", row["id"], row["email"])
    return jsonify(auth_payload(row, conn))


# ── Admin two-factor login challenge ──────────────────────────────────
TWO_FACTOR_CHALLENGE_TTL_SECONDS = 10 * 60
TWO_FACTOR_MAX_ATTEMPTS = 5
TWO_FACTOR_FAILURE_LIMIT = 10
TWO_FACTOR_FAILURE_WINDOW = 10 * 60


def _clear_pending_2fa() -> None:
    for key in ("pending_2fa_user_id", "pending_2fa_ts", "pending_2fa_attempts"):
        session.pop(key, None)


@auth_bp.post("/2fa/verify")
def verify_two_factor():
    """Complete an admin login challenge with a TOTP or recovery code."""
    pending_user_id = session.get("pending_2fa_user_id")
    if not pending_user_id:
        return _error("Your sign-in session expired. Please sign in again.", 401, "two_factor_expired")
    started = float(session.get("pending_2fa_ts") or 0)
    attempts = int(session.get("pending_2fa_attempts") or 0)
    if time.time() - started > TWO_FACTOR_CHALLENGE_TTL_SECONDS:
        _clear_pending_2fa()
        return _error("Your sign-in session expired. Please sign in again.", 401, "two_factor_expired")
    if attempts >= TWO_FACTOR_MAX_ATTEMPTS:
        _clear_pending_2fa()
        return _error("Too many incorrect codes. Please sign in again.", 429, "two_factor_locked")
    rate_key = f"2fa:{pending_user_id}"
    if not _check_rate(
        _two_factor_failures, rate_key, TWO_FACTOR_FAILURE_LIMIT, TWO_FACTOR_FAILURE_WINDOW
    ):
        _clear_pending_2fa()
        return _error(
            "Too many incorrect codes. Please wait a few minutes and sign in again.",
            429,
            "two_factor_locked",
        )

    data = request.get_json(silent=True) or {}
    code = str(data.get("code", "")).strip()
    if not code or len(code) > 64:
        return _error("Enter the code from your authenticator app.", 400, "missing_2fa_code")

    conn = db.get_db()
    row = db.get_user_by_id(conn, int(pending_user_id))
    if row is None or not row["is_active"] or not row["totp_enabled"] or not row["totp_secret"]:
        _clear_pending_2fa()
        return _error("Your sign-in session expired. Please sign in again.", 401, "two_factor_expired")

    verified = False
    matched_step = 0
    digits = "".join(ch for ch in code if ch.isdigit())
    if len(digits) == 6 and len(code.replace(" ", "")) == 6:
        verified, matched_step = two_factor.verify_totp(
            row["totp_secret"], digits, last_step=int(row["totp_last_step"] or 0)
        )
    if not verified:
        # Recovery code (XXXX-XXXX, single use)
        normalized = two_factor.normalize_recovery_code(code)
        if len(normalized) == 8:
            code_hash = two_factor.hash_recovery_code(normalized)
            ts = time.time()
            with db.transaction(conn):
                consumed = conn.execute(
                    """
                    UPDATE admin_recovery_codes SET used = 1, used_at = ?
                    WHERE user_id = ? AND code_hash = ? AND used = 0
                    """,
                    (db.now_iso(ts), row["id"], code_hash),
                )
                if consumed.rowcount == 1:
                    verified = True
                    conn.execute(
                        "UPDATE users SET last_login_at = ?, last_login_ts = ? WHERE id = ?",
                        (db.now_iso(ts), ts, row["id"]),
                    )
                    logger.info("Admin 2FA recovery code used: id=%s", row["id"])

    if not verified:
        _record_attempt(_two_factor_failures, rate_key)
        attempts += 1
        session["pending_2fa_attempts"] = attempts
        if attempts >= TWO_FACTOR_MAX_ATTEMPTS:
            _clear_pending_2fa()
            return _error("Too many incorrect codes. Please sign in again.", 429, "two_factor_locked")
        return _error(
            "That code isn't valid. Check your authenticator app and try again.",
            401,
            "invalid_2fa_code",
            attempts_remaining=TWO_FACTOR_MAX_ATTEMPTS - attempts,
        )

    _clear_attempts(_two_factor_failures, rate_key)
    ts = time.time()
    if matched_step:
        with db.transaction(conn):
            conn.execute(
                "UPDATE users SET totp_last_step = ?, last_login_at = ?, last_login_ts = ? WHERE id = ?",
                (matched_step, db.now_iso(ts), ts, row["id"]),
            )
    row = db.get_user_by_id(conn, row["id"])
    _clear_pending_2fa()
    login_session(row["id"], row["session_version"])
    logger.info("Admin 2FA login: id=%s", row["id"])
    return jsonify(auth_payload(row, conn))


@auth_bp.post("/logout")
def logout():
    user_id = session.get("user_id")
    session.clear()
    ensure_csrf_token()
    logger.info("Logout: user_id=%s", user_id)
    return jsonify({"ok": True, "csrf_token": session["csrf_token"]})


# ── Password management ───────────────────────────────────────────────
def _hash_reset_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _password_error(message: str, code: str, status: int = 400):
    return _error(message, status, code)


def password_policy_error(password: str) -> str | None:
    """Return a user-facing error when a password fails the policy, else None.

    Policy: at least 8 characters (max 128) with a lowercase letter, an
    uppercase letter, a number and a symbol. Applied to signup, password reset
    and password change. Existing accounts can still sign in unchanged.
    """
    value = str(password or "")
    if len(value) < 8:
        return "Password must be at least 8 characters."
    if len(value) > 128:
        return "Password is too long (max 128 characters)."
    missing = []
    if not re.search(r"[a-z]", value):
        missing.append("a lowercase letter")
    if not re.search(r"[A-Z]", value):
        missing.append("an uppercase letter")
    if not re.search(r"[0-9]", value):
        missing.append("a number")
    if not re.search(r"[^A-Za-z0-9]", value):
        missing.append("a symbol")
    if missing:
        return "Password must include " + ", ".join(missing) + "."
    return None


@auth_bp.post("/password")
def change_password():
    """Set or change the signed-in user's password.

    Accounts with a password must confirm the current one. OAuth-only accounts
    can add a password (they still have to be signed in). A successful change
    bumps session_version, signing out every other browser, then refreshes the
    current session so this browser stays signed in.
    """
    user = get_current_user()
    if user is None:
        return _password_error("Please sign in to continue.", "auth_required", 401)
    data = request.get_json(silent=True) or {}
    current_password = str(data.get("current_password", ""))
    new_password = str(data.get("new_password", ""))
    policy_error = password_policy_error(new_password)
    if policy_error:
        return _password_error(policy_error, "weak_password")
    if user["password_hash"]:
        rate_key = f"password:{user['id']}"
        if not _check_rate(
            _login_failures, rate_key, PASSWORD_CHANGE_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW
        ):
            return _password_error(
                "Too many failed password attempts. Please wait a few minutes.",
                "rate_limited",
                429,
            )
        if not current_password or not check_password_hash(user["password_hash"], current_password):
            _record_attempt(_login_failures, rate_key)
            return _password_error(
                "Your current password is incorrect.", "invalid_current_password", 403
            )
        _clear_attempts(_login_failures, rate_key)
    ts = time.time()
    conn = db.get_db()
    with db.transaction(conn):
        conn.execute(
            "UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?",
            (generate_password_hash(new_password), user["id"]),
        )
        conn.execute("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (user["id"],))
    row = db.get_user_by_id(conn, user["id"])
    login_session(row["id"], row["session_version"])
    logger.info(
        "Password %s: user_id=%s", "set" if not user["password_hash"] else "changed", user["id"]
    )
    payload = auth_payload(row, conn)
    payload["password_updated"] = True
    return jsonify(payload)


@auth_bp.post("/sessions/revoke")
def revoke_other_sessions():
    """Invalidate every other signed-in browser while keeping this one."""
    user = get_current_user()
    if user is None:
        return _password_error("Please sign in to continue.", "auth_required", 401)
    conn = db.get_db()
    with db.transaction(conn):
        conn.execute(
            "UPDATE users SET session_version = session_version + 1 WHERE id = ?",
            (user["id"],),
        )
    row = db.get_user_by_id(conn, user["id"])
    login_session(row["id"], row["session_version"])
    logger.info("Other sessions revoked: user_id=%s", user["id"])
    payload = auth_payload(row, conn)
    payload["sessions_revoked"] = True
    return jsonify(payload)


@auth_bp.post("/password/forgot")
def forgot_password():
    """Email a one-time reset link. Always returns the same response shape."""
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    ip_key = f"ip:{_client_ip()}"
    email_key = f"email:{email}"
    if not _check_rate(
        _reset_requests, ip_key, RESET_REQUEST_IP_LIMIT, RESET_REQUEST_WINDOW
    ) or not _check_rate(
        _reset_requests, email_key, RESET_REQUEST_EMAIL_LIMIT, RESET_REQUEST_WINDOW
    ):
        return _password_error(
            "Too many reset requests. Please try again later.", "rate_limited", 429
        )
    _record_attempt(_reset_requests, ip_key)
    _record_attempt(_reset_requests, email_key)

    generic = {
        "ok": True,
        "email_enabled": config.EMAIL_ENABLED,
        "message": "If that address has an 8image account with a password, a reset link is on its way.",
    }
    if not _valid_email(email) or not config.EMAIL_ENABLED:
        return jsonify(generic)
    conn = db.get_db()
    user = db.get_user_by_email(conn, email)
    if user is None or not user["is_active"] or not user["password_hash"]:
        return jsonify(generic)

    token = secrets.token_urlsafe(32)
    now = time.time()
    expires = now + config.PASSWORD_RESET_TTL_MINUTES * 60
    with db.transaction(conn):
        conn.execute("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (user["id"],))
        conn.execute(
            """
            INSERT INTO password_resets (user_id, token_hash, expires_ts, used, created_at, created_ts)
            VALUES (?, ?, ?, 0, ?, ?)
            """,
            (user["id"], _hash_reset_token(token), expires, db.now_iso(now), now),
        )
    reset_url = f"{config.public_base_url(request)}/reset-password?token={token}"
    sent = email_service.send_password_reset(
        user["email"], reset_url, config.PASSWORD_RESET_TTL_MINUTES
    )
    logger.info(
        "Password reset requested: user_id=%s email_sent=%s", user["id"], bool(sent)
    )
    return jsonify(generic)


@auth_bp.post("/password/reset")
def reset_password():
    data = request.get_json(silent=True) or {}
    token = str(data.get("token", "")).strip()
    new_password = str(data.get("new_password", ""))
    if not token or len(token) > 256:
        return _password_error("This reset link is invalid or has expired.", "invalid_token")
    policy_error = password_policy_error(new_password)
    if policy_error:
        return _password_error(policy_error, "weak_password")

    token_hash = _hash_reset_token(token)
    now = time.time()
    conn = db.get_db()
    with db.transaction(conn):
        reset = conn.execute(
            "SELECT * FROM password_resets WHERE token_hash = ?", (token_hash,)
        ).fetchone()
        if reset is None or reset["used"] or float(reset["expires_ts"]) < now:
            return _password_error("This reset link is invalid or has expired.", "invalid_token")
        user = db.get_user_by_id(conn, reset["user_id"])
        if user is None or not user["is_active"]:
            return _password_error("This reset link is invalid or has expired.", "invalid_token")
        conn.execute(
            "UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?",
            (generate_password_hash(new_password), user["id"]),
        )
        conn.execute(
            "UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (user["id"],)
        )
    logger.info("Password reset completed: user_id=%s", user["id"])
    return jsonify({"ok": True, "message": "Your password has been updated. You can sign in now."})


# ── OAuth 2.0 ─────────────────────────────────────────────────────────
def _sanitize_next(value: str | None) -> str:
    value = (value or "/").strip()
    if (
        not value.startswith("/")
        or value.startswith("//")
        or "\\" in value
        or len(value) > 512
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in value)
    ):
        return "/"
    return value


def _redirect_uri(provider: str) -> str:
    return f"{config.public_base_url(request)}/api/auth/oauth/{provider}/callback"


def _oauth_fail(message: str):
    return redirect(f"/?auth_error={quote(message)}")


def _request_json(resp: requests.Response, label: str) -> dict:
    try:
        data = resp.json()
    except ValueError as exc:
        raise OAuthError(f"{label} returned an invalid response.") from exc
    if not resp.ok or not isinstance(data, dict):
        detail = data.get("error_description") or data.get("error") or "request failed"
        raise OAuthError(f"{label} failed: {detail}")
    return data


def _exchange_google(code: str, redirect_uri: str, client_id: str, client_secret: str) -> dict:
    token_resp = requests.post(
        "https://oauth2.googleapis.com/token",
        data={
            "code": code,
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        },
        timeout=25,
    )
    token = _request_json(token_resp, "Google token exchange")
    access_token = token.get("access_token")
    if not access_token:
        raise OAuthError("Google did not return an access token.")
    info_resp = requests.get(
        "https://openidconnect.googleapis.com/v1/userinfo",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=25,
    )
    info = _request_json(info_resp, "Google profile request")
    sub = str(info.get("sub") or "")
    if not sub:
        raise OAuthError("Google did not return an account id.")
    real_email = str(info.get("email") or "").strip().lower()
    email_verified = info.get("email_verified") is True
    email_is_real = bool(real_email and email_verified)
    email = real_email if email_is_real else f"google_{sub}@oauth.local"
    return {
        "provider": "google",
        "provider_user_id": sub,
        "email": email,
        "email_is_real": email_is_real,
        "name": info.get("name") or "",
        "avatar_url": info.get("picture"),
        "username": email.split("@")[0],
    }


def _exchange_github(code: str, redirect_uri: str, client_id: str, client_secret: str) -> dict:
    token_resp = requests.post(
        "https://github.com/login/oauth/access_token",
        headers={"Accept": "application/json"},
        data={
            "code": code,
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
        },
        timeout=25,
    )
    token = _request_json(token_resp, "GitHub token exchange")
    if token.get("error"):
        raise OAuthError(f"GitHub token exchange failed: {token.get('error_description') or token.get('error')}")
    access_token = token.get("access_token")
    if not access_token:
        raise OAuthError("GitHub did not return an access token.")
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    user_resp = requests.get("https://api.github.com/user", headers=headers, timeout=25)
    info = _request_json(user_resp, "GitHub profile request")
    uid = str(info.get("id") or "")
    if not uid:
        raise OAuthError("GitHub did not return an account id.")

    email = ""
    try:
        emails_resp = requests.get("https://api.github.com/user/emails", headers=headers, timeout=25)
        emails = emails_resp.json() if emails_resp.ok else []
        if isinstance(emails, list):
            verified = [e for e in emails if isinstance(e, dict) and e.get("verified") and e.get("email")]
            primary = [e for e in verified if e.get("primary")]
            chosen = (primary or verified or [None])[0]
            if chosen:
                email = str(chosen["email"]).strip().lower()
    except (requests.RequestException, ValueError):
        logger.warning("Could not read GitHub email list; falling back to public email.")

    email_is_real = bool(email)
    if not email:
        public_email = str(info.get("email") or "").strip().lower()
        # Only emails from GitHub's /user/emails endpoint are treated as
        # verified. A public profile email is not proof of ownership, so it is
        # never used to auto-link to an existing 8image account.
        email = f"github_{uid}@oauth.local"
        if public_email:
            logger.info("GitHub user %s has no verified email; using placeholder account", uid)

    return {
        "provider": "github",
        "provider_user_id": uid,
        "email": email,
        "email_is_real": email_is_real,
        "name": info.get("name") or info.get("login") or "",
        "avatar_url": info.get("avatar_url"),
        "username": info.get("login") or "",
    }


def _exchange_facebook(code: str, redirect_uri: str, client_id: str, client_secret: str) -> dict:
    token_resp = requests.get(
        "https://graph.facebook.com/v25.0/oauth/access_token",
        params={
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
            "code": code,
        },
        timeout=25,
    )
    token = _request_json(token_resp, "Facebook token exchange")
    access_token = token.get("access_token")
    if not access_token:
        raise OAuthError("Facebook did not return an access token.")
    me_resp = requests.get(
        "https://graph.facebook.com/v25.0/me",
        params={"fields": "id,name,email,picture.type(large)", "access_token": access_token},
        timeout=25,
    )
    info = _request_json(me_resp, "Facebook profile request")
    uid = str(info.get("id") or "")
    if not uid:
        raise OAuthError("Facebook did not return an account id.")
    real_email = str(info.get("email") or "").strip().lower()
    email_is_real = bool(real_email)
    email = real_email if email_is_real else f"facebook_{uid}@oauth.local"
    avatar = ((info.get("picture") or {}).get("data") or {}).get("url")
    return {
        "provider": "facebook",
        "provider_user_id": uid,
        "email": email,
        "email_is_real": email_is_real,
        "name": info.get("name") or "",
        "avatar_url": avatar,
        "username": email.split("@")[0],
    }


def _exchange_instagram(code: str, redirect_uri: str, client_id: str, client_secret: str) -> dict:
    token_resp = requests.post(
        "https://api.instagram.com/oauth/access_token",
        data={
            "client_id": client_id,
            "client_secret": client_secret,
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri,
            "code": code,
        },
        timeout=25,
    )
    payload = token_resp.json()
    if not token_resp.ok or not isinstance(payload, dict):
        detail = payload.get("error_message") if isinstance(payload, dict) else None
        raise OAuthError(f"Instagram token exchange failed: {detail or 'request failed'}")
    if isinstance(payload.get("data"), list) and payload["data"]:
        payload = payload["data"][0]
    access_token = payload.get("access_token")
    uid = str(payload.get("user_id") or payload.get("id") or "")
    if not access_token or not uid:
        raise OAuthError("Instagram did not return an access token.")
    me_resp = requests.get(
        "https://graph.instagram.com/me",
        params={
            "fields": "id,username,account_type,profile_picture_url",
            "access_token": access_token,
        },
        timeout=25,
    )
    try:
        info = me_resp.json() if me_resp.ok else {}
    except ValueError:
        info = {}
    uid = str(info.get("id") or uid)
    username = info.get("username") or f"instagram_{uid}"
    # Instagram Login does not return an email address. Use a stable local
    # placeholder; the account signs in with Instagram.
    return {
        "provider": "instagram",
        "provider_user_id": uid,
        "email": f"instagram_{uid}@oauth.local",
        "email_is_real": False,
        "name": username,
        "avatar_url": info.get("profile_picture_url"),
        "username": username,
    }


def _exchange_x(
    code: str,
    redirect_uri: str,
    client_id: str,
    client_secret: str,
    code_verifier: str | None = None,
) -> dict:
    if not code_verifier:
        raise OAuthError("X sign-in session is missing its PKCE verifier.")
    token_resp = requests.post(
        "https://api.x.com/2/oauth2/token",
        auth=(client_id, client_secret),
        data={
            "code": code,
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri,
            "code_verifier": code_verifier,
        },
        timeout=25,
    )
    token = _request_json(token_resp, "X token exchange")
    access_token = token.get("access_token")
    if not access_token:
        raise OAuthError("X did not return an access token.")
    info_resp = requests.get(
        "https://api.x.com/2/users/me",
        params={"user.fields": "profile_image_url,confirmed_email"},
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=25,
    )
    payload = _request_json(info_resp, "X profile request")
    info = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    uid = str(info.get("id") or "")
    if not uid:
        raise OAuthError("X did not return an account id.")
    username = str(info.get("username") or "").strip()
    real_email = str(info.get("confirmed_email") or "").strip().lower()
    email_is_real = bool(real_email)
    email = real_email if email_is_real else f"x_{uid}@oauth.local"
    return {
        "provider": "x",
        "provider_user_id": uid,
        "email": email,
        "email_is_real": email_is_real,
        "name": info.get("name") or username,
        "avatar_url": info.get("profile_image_url"),
        "username": username,
    }


def _tiktok_error_detail(payload: dict) -> str:
    """Extract a human-readable error from TikTok's string or nested error shapes."""
    error = payload.get("error")
    if isinstance(error, dict):
        code = str(error.get("code") or "").strip()
        if code and code.lower() != "ok":
            return str(error.get("message") or code)
    elif isinstance(error, str) and error.strip() and error.strip().lower() != "ok":
        return str(payload.get("error_description") or payload.get("error_message") or error)
    description = payload.get("error_description") or payload.get("error_message")
    return str(description) if description else ""


def _exchange_tiktok(
    code: str,
    redirect_uri: str,
    client_key: str,
    client_secret: str,
    code_verifier: str | None = None,
) -> dict:
    if not code_verifier:
        raise OAuthError("TikTok sign-in session is missing its PKCE verifier.")
    token_resp = requests.post(
        "https://open.tiktokapis.com/v2/oauth/token/",
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Cache-Control": "no-cache",
        },
        data={
            "client_key": client_key,
            "client_secret": client_secret,
            "code": code,
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri,
            "code_verifier": code_verifier,
        },
        timeout=25,
    )
    try:
        token = token_resp.json()
    except ValueError as exc:
        raise OAuthError("TikTok token exchange returned an invalid response.") from exc
    if not isinstance(token, dict):
        raise OAuthError("TikTok token exchange returned an invalid response.")
    detail = _tiktok_error_detail(token)
    if detail or not token_resp.ok:
        raise OAuthError(f"TikTok token exchange failed: {detail or 'request failed'}")
    access_token = token.get("access_token")
    token_open_id = str(token.get("open_id") or "").strip()
    if not access_token or not token_open_id:
        raise OAuthError("TikTok did not return an access token.")

    # user.info.basic exposes open_id, union_id, avatar_url and display_name.
    # The token response already contains the authenticated open_id, so a
    # profile endpoint hiccup must not block an otherwise valid login.
    user = {}
    try:
        info_resp = requests.get(
            "https://open.tiktokapis.com/v2/user/info/",
            params={"fields": "open_id,union_id,avatar_url,display_name"},
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=25,
        )
        payload = info_resp.json()
        if isinstance(payload, dict) and not _tiktok_error_detail(payload) and info_resp.ok:
            data = payload.get("data")
            if isinstance(data, dict) and isinstance(data.get("user"), dict):
                user = data["user"]
        else:
            logger.warning("TikTok profile request failed; using token identity.")
    except (requests.RequestException, ValueError):
        logger.warning("TikTok profile request failed; using token identity.")

    open_id = str(user.get("open_id") or token_open_id).strip()
    display_name = str(user.get("display_name") or "").strip()
    # TikTok Login Kit's basic scope does not return an email address or a
    # unique @username; use a stable placeholder address and display name.
    return {
        "provider": "tiktok",
        "provider_user_id": open_id,
        "email": f"tiktok_{open_id}@oauth.local",
        "email_is_real": False,
        "name": display_name or f"tiktok_{open_id}",
        "avatar_url": user.get("avatar_url"),
        "username": display_name or f"tiktok_{open_id}",
    }


_EXCHANGERS = {
    "google": _exchange_google,
    "github": _exchange_github,
    "x": _exchange_x,
    "tiktok": _exchange_tiktok,
    "facebook": _exchange_facebook,
    "instagram": _exchange_instagram,
}


def _authorize_url(
    provider: str,
    state: str,
    redirect_uri: str,
    client_id: str,
    code_challenge: str | None = None,
) -> str:
    if provider == "google":
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "prompt": "select_account",
        }
        return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"
    if provider == "github":
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "read:user user:email",
            "state": state,
        }
        return f"https://github.com/login/oauth/authorize?{urlencode(params)}"
    if provider == "x":
        if not code_challenge:
            raise OAuthError("X sign-in requires a PKCE challenge.")
        params = {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "tweet.read users.read users.email",
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
        return f"https://x.com/i/oauth2/authorize?{urlencode(params)}"
    if provider == "tiktok":
        if not code_challenge:
            raise OAuthError("TikTok sign-in requires a PKCE challenge.")
        params = {
            "client_key": client_id,
            "response_type": "code",
            "scope": "user.info.basic",
            "redirect_uri": redirect_uri,
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            # Always show TikTok's consent screen instead of silently
            # reusing an existing TikTok browser session. This also makes the
            # Login Kit grant visible during app review demos.
            "disable_auto_auth": "1",
        }
        return f"https://www.tiktok.com/v2/auth/authorize/?{urlencode(params)}"
    if provider == "facebook":
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "email public_profile",
            "state": state,
        }
        return f"https://www.facebook.com/v25.0/dialog/oauth?{urlencode(params)}"
    if provider == "instagram":
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "instagram_business_basic",
            "state": state,
            "enable_fb_login": "false",
        }
        return f"https://www.instagram.com/oauth/authorize?{urlencode(params)}"
    raise OAuthError("Unknown OAuth provider.")


@auth_bp.get("/oauth/<provider>/start")
def oauth_start(provider: str):
    if provider not in config.OAUTH_PROVIDERS:
        return _oauth_fail("Unknown sign-in provider.")
    creds = config.oauth_credentials(provider)
    if not creds:
        label = config.OAUTH_PROVIDERS[provider]["label"]
        return _oauth_fail(f"{label} sign-in is not configured yet.")
    client_id, _ = creds
    state = secrets.token_urlsafe(32)
    code_challenge = None
    code_verifier = None
    if provider in ("x", "tiktok"):
        # X OAuth 2.0 requires PKCE S256; TikTok also enforces PKCE (even
        # though its Web docs omit it). Keep the verifier in the signed session
        # so the callback can prove it started this authorization. X expects
        # the RFC 7636 base64url challenge; TikTok's S256 verifier expects the
        # lowercase hex SHA-256 digest instead.
        code_verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
        if provider == "x":
            code_challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
        else:
            code_challenge = digest.hex()
    next_path = _sanitize_next(request.args.get("next"))
    device_hash = session.pop("oauth_device_hash", None)
    device_ts = session.pop("oauth_device_ts", None)
    if device_hash and (
        not device_ts or time.time() - float(device_ts) > 15 * 60
    ):
        device_hash = None
    session["oauth_state"] = {
        "state": state,
        "provider": provider,
        "next": next_path,
        "device_hash": device_hash,
        "code_verifier": code_verifier,
        "ts": time.time(),
    }
    redirect_uri = _redirect_uri(provider)
    return redirect(
        _authorize_url(provider, state, redirect_uri, client_id, code_challenge=code_challenge)
    )


@auth_bp.post("/oauth/device")
def oauth_device():
    """Remember the browser device hash across an OAuth redirect."""
    data = request.get_json(silent=True) or {}
    device_hash = abuse.hash_device_token(data.get("device_token"))
    if device_hash:
        session["oauth_device_hash"] = device_hash
        session["oauth_device_ts"] = time.time()
    else:
        session.pop("oauth_device_hash", None)
        session.pop("oauth_device_ts", None)
    return jsonify({"ok": True, "tracked": bool(device_hash)})


@auth_bp.get("/oauth/<provider>/callback")
def oauth_callback(provider: str):
    if provider not in config.OAUTH_PROVIDERS:
        return _oauth_fail("Unknown sign-in provider.")
    saved = session.pop("oauth_state", None) or {}
    next_path = _sanitize_next(saved.get("next"))

    provider_error = request.args.get("error") or request.args.get("error_reason")
    if provider_error:
        description = request.args.get("error_description") or request.args.get("error_message") or provider_error
        logger.info("OAuth provider %s returned error: %s", provider, description)
        return _oauth_fail("Sign-in was cancelled or denied.")

    state = request.args.get("state") or ""
    code = request.args.get("code") or ""
    if (
        not state
        or not code
        or saved.get("provider") != provider
        or not hmac.compare_digest(
            str(saved.get("state") or "").encode("utf-8"), str(state).encode("utf-8")
        )
        or time.time() - float(saved.get("ts") or 0) > 15 * 60
    ):
        logger.warning("OAuth state validation failed for provider=%s", provider)
        return _oauth_fail("Sign-in session expired. Please try again.")

    creds = config.oauth_credentials(provider)
    if not creds:
        return _oauth_fail("This sign-in provider is not configured.")

    client_id, client_secret = creds
    redirect_uri = _redirect_uri(provider)
    try:
        if provider in ("x", "tiktok"):
            profile = _EXCHANGERS[provider](
                code,
                redirect_uri,
                client_id,
                client_secret,
                code_verifier=saved.get("code_verifier"),
            )
        else:
            profile = _EXCHANGERS[provider](code, redirect_uri, client_id, client_secret)
    except OAuthError as exc:
        logger.warning("OAuth exchange failed for %s: %s", provider, exc)
        return _oauth_fail("Could not sign in with that provider. Please try again.")
    except requests.RequestException:
        logger.exception("OAuth network error for %s", provider)
        return _oauth_fail("Could not reach the sign-in provider. Please try again.")

    try:
        user_id = _provision_oauth_user(
            profile,
            client_ip=_client_ip(),
            device_hash=saved.get("device_hash"),
        )
    except OAuthError as exc:
        return _oauth_fail(str(exc))
    except Exception:
        logger.exception("OAuth provisioning failed for %s", provider)
        return _oauth_fail("Could not finish creating your account. Please try again.")

    with db.db_connection() as conn:
        row = db.get_user_by_id(conn, user_id)
        if row is None or not row["is_active"]:
            return _oauth_fail("This account has been disabled. Contact support.")
        login_session(row["id"], row["session_version"])
    logger.info("OAuth login: provider=%s user_id=%s", provider, user_id)
    return redirect(next_path)


def _provision_oauth_user(
    profile: dict, client_ip: str | None = None, device_hash: str | None = None
) -> int:
    admin_email, _ = config.admin_credentials()
    profile_email = str(profile.get("email") or "").strip().lower()
    if admin_email and abuse.canonical_email(profile_email) == abuse.canonical_email(
        admin_email.strip().lower()
    ):
        # The configured admin address is reserved for password sign-in. No
        # OAuth identity may claim it, even if a provider reports it verified.
        raise OAuthError("Admin accounts must sign in with email and password.")

    ts = time.time()
    ip_info = abuse.normalize_ip(client_ip)
    canonical = abuse.canonical_email(profile_email)
    with db.db_connection() as conn:
        with db.transaction(conn):
            linked = conn.execute(
                """
                SELECT u.* FROM oauth_accounts oa
                JOIN users u ON u.id = oa.user_id
                WHERE oa.provider = ? AND oa.provider_user_id = ?
                """,
                (profile["provider"], profile["provider_user_id"]),
            ).fetchone()
            if linked is not None:
                if not linked["is_active"]:
                    raise OAuthError("This account has been disabled. Contact support.")
                if linked["is_admin"]:
                    raise OAuthError("Admin accounts must sign in with email and password.")
                conn.execute(
                    """
                    UPDATE users SET
                        last_login_at = ?, last_login_ts = ?,
                        avatar_url = COALESCE(avatar_url, ?),
                        name = CASE WHEN name IS NULL OR name = '' THEN ? ELSE name END
                    WHERE id = ?
                    """,
                    (db.now_iso(ts), ts, profile.get("avatar_url"), profile.get("name"), linked["id"]),
                )
                return int(linked["id"])

            existing = None
            if profile.get("email_is_real"):
                existing = db.get_user_by_email(
                    conn, profile["email"]
                ) or db.get_user_by_canonical_email(conn, canonical)

            if existing is not None:
                if not existing["is_active"]:
                    raise OAuthError("This account has been disabled. Contact support.")
                if existing["is_admin"]:
                    # Never auto-link a social identity into an admin account
                    # by matching its email address.
                    raise OAuthError("Admin accounts must sign in with email and password.")
                if not existing["email_verified"]:
                    # Never auto-link into an account whose email was never
                    # verified: an attacker could pre-register a victim's
                    # address with a password and wait for the real owner to
                    # sign in with Google/GitHub.
                    raise OAuthError(
                        "An account with this email already exists. Sign in with your "
                        "password and verify your email first."
                    )
                user_id = int(existing["id"])
                conn.execute(
                    """
                    UPDATE users SET
                        last_login_at = ?, last_login_ts = ?,
                        avatar_url = COALESCE(avatar_url, ?),
                        name = CASE WHEN name IS NULL OR name = '' THEN ? ELSE name END,
                        email_canonical = COALESCE(email_canonical, ?)
                    WHERE id = ?
                    """,
                    (
                        db.now_iso(ts),
                        ts,
                        profile.get("avatar_url"),
                        profile.get("name"),
                        canonical,
                        user_id,
                    ),
                )
            else:
                block_reason = abuse.signup_block_reason(conn, ip_info, device_hash, ts)
                if block_reason:
                    logger.warning(
                        "OAuth signup over free-trial cap (account still created, 0 credits): "
                        "reason=%s provider=%s ip=%s device=%s email=%s",
                        block_reason,
                        profile["provider"],
                        client_ip,
                        bool(device_hash),
                        profile_email,
                    )
                    free_granted = 0
                else:
                    free_granted = abuse.grant_free_trial(
                        conn, ip_info, device_hash, ts=ts
                    )
                cur = conn.execute(
                    """
                    INSERT INTO users
                        (email, email_canonical, password_hash, name, avatar_url,
                         free_generations_remaining, signup_ip, signup_subnet,
                         signup_device, email_verified, email_verified_at,
                         created_at, created_ts, last_login_at, last_login_ts)
                    VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
                    """,
                    (
                        profile["email"].lower(),
                        canonical,
                        (profile.get("name") or profile.get("username") or "").strip()[:80]
                        or profile["email"].split("@")[0],
                        profile.get("avatar_url"),
                        free_granted,
                        ip_info["raw"],
                        ip_info["subnet_key"],
                        device_hash,
                        db.now_iso(ts),
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                    ),
                )
                user_id = int(cur.lastrowid)
                abuse.record_signup(conn, ip_info, device_hash, ts=ts, user_id=user_id)
                analytics.record_event(
                    conn,
                    "signup",
                    user_id=user_id,
                    path="/signup",
                    meta={"method": f"oauth_{profile['provider']}"},
                )
                logger.info(
                    "New OAuth account: id=%s provider=%s email=%s",
                    user_id,
                    profile["provider"],
                    profile["email"],
                )

            conn.execute(
                """
                INSERT INTO oauth_accounts
                    (user_id, provider, provider_user_id, provider_email,
                     provider_username, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    profile["provider"],
                    profile["provider_user_id"],
                    profile.get("email"),
                    profile.get("username"),
                    db.now_iso(ts),
                ),
            )
            return user_id


# ── Admin seeding ─────────────────────────────────────────────────────
def seed_admin() -> None:
    email, password = config.admin_credentials()
    if not email or not password:
        logger.warning(
            "ADMIN_EMAIL / ADMIN_PASSWORD not both set — no admin account seeded. "
            "Set them in .env and restart."
        )
        return
    email = email.strip().lower()
    with db.db_connection() as conn:
        existing = db.get_user_by_email(conn, email)
        if existing is not None:
            if existing["is_admin"]:
                if os.environ.get("RESET_ADMIN_2FA", "").strip().lower() in ("1", "true", "yes", "on"):
                    with db.transaction(conn):
                        conn.execute(
                            "UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = 0 WHERE id = ?",
                            (existing["id"],),
                        )
                        conn.execute(
                            "DELETE FROM admin_recovery_codes WHERE user_id = ?", (existing["id"],)
                        )
                    logger.warning("RESET_ADMIN_2FA set — admin two-factor authentication disabled: %s", email)
                password_matches = bool(existing["password_hash"]) and check_password_hash(
                    existing["password_hash"], password
                )
                if not password_matches or not existing["is_active"]:
                    with db.transaction(conn):
                        conn.execute(
                            """
                            UPDATE users SET password_hash = ?, is_active = 1,
                                session_version = session_version + 1
                            WHERE id = ?
                            """,
                            (
                                existing["password_hash"]
                                if password_matches
                                else generate_password_hash(password),
                                existing["id"],
                            ),
                        )
                    logger.info(
                        "Admin account synced from .env (old sessions revoked): %s", email
                    )
                else:
                    logger.info("Admin account ready: %s", email)
            else:
                logger.warning(
                    "ADMIN_EMAIL %s already belongs to a non-admin user; not promoting it.",
                    email,
                )
            return
        ts = time.time()
        with db.transaction(conn):
            conn.execute(
                """
                INSERT INTO users
                    (email, password_hash, name, is_admin, is_active, token_balance,
                     free_generations_remaining, email_verified, email_verified_at,
                     created_at, created_ts)
                VALUES (?, ?, ?, 1, 1, 0, 0, 1, ?, ?, ?)
                """,
                (
                    email,
                    generate_password_hash(password),
                    "8image Admin",
                    db.now_iso(ts),
                    db.now_iso(ts),
                    ts,
                ),
            )
        logger.info("Seeded admin account: %s", email)
