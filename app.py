"""8image SaaS server entrypoint (Flask + Waitress).

Run with `python app.py` (or `start.bat`). In production set SAAS_MODE=1,
PUBLIC_BASE_URL, SECRET_KEY, Stripe keys, OAuth keys and serve behind HTTPS.
"""

import logging
import json
import os
import inspect
import re
import secrets
import threading
import time
import webbrowser
from collections import defaultdict, deque
from datetime import timedelta
from html import escape as html_escape
from logging.handlers import RotatingFileHandler
from threading import Timer
from xml.sax.saxutils import escape as xml_escape

from flask import Flask, Response, jsonify, redirect, request, send_from_directory
from waitress import serve
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash

import config
import db
import auth
import abuse
import analytics
import admin
import account
import billing
import branding
import generation
import email_service
import font_api
import landing_demo
import landing_details
import landing_pipeline
import showcase

BASE_DIR = config.BASE_DIR
DIST_DIR = config.DIST_DIR
LOG_FILE = config.LOG_FILE


def setup_logging():
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    fmt = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    log_dir = os.path.dirname(LOG_FILE)
    if log_dir:
        os.makedirs(log_dir, exist_ok=True)
    file_handler = RotatingFileHandler(
        LOG_FILE, maxBytes=5 * 1024 * 1024, backupCount=3, encoding="utf-8"
    )
    file_handler.setFormatter(fmt)
    console_handler = logging.StreamHandler()
    console_handler.setFormatter(fmt)
    root.handlers.clear()
    root.addHandler(file_handler)
    root.addHandler(console_handler)
    logging.getLogger("waitress").setLevel(logging.INFO)
    logging.getLogger("werkzeug").setLevel(logging.WARNING)
    return root


logger = setup_logging()
if getattr(config, "MEDIA_RETENTION_OVERRIDE_IGNORED", False):
    logger.warning(
        "MEDIA_RETENTION_DAYS is ignored: temporary paid/admin media and pending "
        "public-gallery submissions use the fixed %s-day retention window "
        "(HISTORY_RETENTION_DAYS) aligned with Kie.",
        config.HISTORY_RETENTION_DAYS,
    )
if config.SECRET_KEY == "dev-insecure-change-me":
    logger.warning(
        "SECRET_KEY is not set — using an insecure development key. "
        "Set SECRET_KEY in .env before exposing this server."
    )
elif config.SECRET_KEY in ("change_me_to_a_long_random_value",) or len(config.SECRET_KEY) < 32:
    logger.warning(
        "SECRET_KEY looks weak or like a placeholder — use a long random value in .env."
    )
if config.SAAS_MODE and not config.PUBLIC_BASE_URL:
    logger.warning(
        "PUBLIC_BASE_URL is not set — links, OAuth callbacks and Stripe redirects "
        "will use the request Host header. Set it in production."
    )
if config.STRIPE_ENABLED and not config.STRIPE_WEBHOOK_SECRET:
    logger.warning(
        "STRIPE_SECRET_KEY is set but STRIPE_WEBHOOK_SECRET is missing — Stripe "
        "webhooks will be rejected. Set the webhook signing secret."
    )


_APP_STARTED_TS = time.time()
_WEAK_SECRET_KEYS = {
    "dev-insecure-change-me",
    "change_me_to_a_long_random_value",
    "changeme",
    "change-me",
    "secret",
    "8image",
}
_PLACEHOLDER_ADMIN_PASSWORDS = {
    "change_this_to_a_strong_password",
    "change_me_to_a_long_random_value",
    "changeme",
    "password",
    "admin",
    "admin123",
    "8image",
}


def validate_production_config() -> None:
    """Fail closed when SaaS mode starts with placeholder secrets/admin password.

    This function always validates when called; the import-time enforcement
    below skips it for SAAS_MODE=0 and for the test harness (DISABLE_WORKER=1).
    """
    problems: list[str] = []
    secret = str(config.SECRET_KEY or "")
    normalized_secret = secret.strip().lower()
    if (
        not secret
        or len(secret) < 32
        or normalized_secret in _WEAK_SECRET_KEYS
        or "change_me_to" in normalized_secret
    ):
        problems.append(
            "SECRET_KEY is missing, a known placeholder, or shorter than 32 characters"
        )
    admin_email, _ = config.admin_credentials()
    if admin_email:
        with db.db_connection() as conn:
            admin_row = db.get_user_by_email(conn, admin_email)
        if (
            admin_row is not None
            and admin_row["is_admin"]
            and admin_row["password_hash"]
            and any(
                check_password_hash(admin_row["password_hash"], candidate)
                for candidate in _PLACEHOLDER_ADMIN_PASSWORDS
            )
        ):
            problems.append(
                "the seeded admin account still uses a placeholder ADMIN_PASSWORD"
            )
    if problems:
        raise RuntimeError(
            "Unsafe production configuration (SAAS_MODE=1): "
            + "; ".join(problems)
            + ". Update .env and restart."
        )


MAINTENANCE_INTERVAL_SECONDS = 6 * 3600
_maintenance_lock = threading.Lock()
_maintenance_started = False


def _run_maintenance_once() -> None:
    """Prune expired operational rows and run showcase file cleanup."""
    try:
        with db.db_connection() as conn:
            counts = db.prune_old_data(conn)
        logger.info("Maintenance cleanup complete: %s", counts)
    except Exception:
        logger.exception("Maintenance data prune failed")
    try:
        candidates = []
        for name in (
            "cleanup_expired_pending_entries",
            "cleanup_expired_showcase_entries",
        ):
            fn = getattr(showcase, name, None)
            if callable(fn):
                candidates.append((name, fn))
        if candidates:
            with db.db_connection() as conn:
                for name, fn in candidates:
                    try:
                        params = list(inspect.signature(fn).parameters.values())
                        accepts_conn = [
                            p
                            for p in params
                            if p.kind
                            in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD)
                        ]
                        # Pass the open connection whenever the helper accepts a
                        # positional argument, even if it is optional: these
                        # helpers fall back to db.get_db() (request/app context)
                        # when called with no argument, which fails in this
                        # background thread.
                        result = fn(conn) if accepts_conn else fn()
                        if result:
                            logger.info("Maintenance showcase cleanup (%s): %s", name, result)
                    except Exception:
                        logger.exception("Maintenance showcase cleanup failed (%s)", name)
    except Exception:
        logger.exception("Maintenance showcase cleanup failed")


def _maintenance_loop() -> None:
    while True:
        _run_maintenance_once()
        time.sleep(MAINTENANCE_INTERVAL_SECONDS)


def _start_maintenance_thread() -> None:
    global _maintenance_started
    with _maintenance_lock:
        if _maintenance_started:
            return
        _maintenance_started = True
    thread = threading.Thread(
        target=_maintenance_loop, name="8image-maintenance", daemon=True
    )
    thread.start()
    logger.info(
        "Background maintenance thread started (every %.1f hours).",
        MAINTENANCE_INTERVAL_SECONDS / 3600.0,
    )

# Static files are served by static_proxy() below so /index.html goes through
# the same meta/JSON-LD renderer as the SPA routes.
app = Flask(__name__, static_folder=None)
if config.TRUST_PROXY:
    # Honour X-Forwarded-For/Proto/Host from one trusted reverse proxy so rate
    # limits, OAuth/Stripe URLs and logs see the real client/origin.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.config.update(
    SECRET_KEY=config.SECRET_KEY,
    MAX_CONTENT_LENGTH=config.MAX_CONTENT_LENGTH,
    SESSION_COOKIE_NAME="8image_session",
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=config.COOKIE_SECURE,
    PERMANENT_SESSION_LIFETIME=timedelta(days=config.SESSION_DAYS),
)

# Database, admin seed and background worker start for any WSGI server.
db.init_db()
showcase.restore_legacy_modified_entries()
auth.seed_admin()
if config.SAAS_MODE and os.environ.get("DISABLE_WORKER", "").strip() != "1":
    validate_production_config()
generation.purge_legacy_local_images()
if os.environ.get("DISABLE_WORKER", "").strip() != "1":
    generation.worker.start()
    _start_maintenance_thread()
else:
    logger.info("Background generation worker disabled (DISABLE_WORKER=1).")

app.register_blueprint(auth.auth_bp)
app.register_blueprint(generation.generation_bp)
app.register_blueprint(billing.billing_bp)
app.register_blueprint(billing.stripe_bp)
app.register_blueprint(admin.admin_bp)
app.register_blueprint(account.account_bp)
app.register_blueprint(analytics.analytics_bp)
app.register_blueprint(showcase.showcase_bp)
app.register_blueprint(landing_demo.landing_demo_bp)
app.register_blueprint(landing_details.landing_details_bp)
app.register_blueprint(landing_pipeline.landing_pipeline_bp)
app.register_blueprint(font_api.font_api_bp)
app.register_blueprint(branding.branding_bp)


# ── Request hooks ─────────────────────────────────────────────────────
@app.before_request
def csrf_guard():
    return auth.enforce_csrf()


@app.before_request
def json_body_guard():
    """Reject non-object JSON bodies on API routes instead of raising 500s."""
    if (
        request.method in ("POST", "PUT", "PATCH")
        and request.path.startswith("/api/")
        and request.path != "/api/stripe/webhook"
        and request.is_json
    ):
        data = request.get_json(silent=True)
        if data is not None and not isinstance(data, dict):
            return jsonify({"error": "Invalid JSON body."}), 400
    return None


@app.after_request
def security_headers(response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if (
        config.COOKIE_SECURE
        or config.PUBLIC_BASE_URL.lower().startswith("https://")
        or request.is_secure
    ):
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    if request.path.startswith("/api/") and request.path != "/api/stripe/webhook":
        # User-owned image proxies opt into a short private browser cache;
        # every other API response (including admin) must never be cached.
        if not (
            request.path.startswith("/api/generations/")
            and (
                request.path.endswith("/file")
                or request.path.endswith("/thumb")
                or request.path.endswith("/original")
            )
            and response.headers.get("Cache-Control", "").startswith("private")
        ) and not (
            request.path.startswith("/api/showcase/")
            and response.headers.get("Cache-Control", "").startswith("public")
        ):
            response.headers["Cache-Control"] = "no-store"
    elif response.mimetype == "text/html":
        response.headers["Cache-Control"] = "no-cache"
        if "Content-Security-Policy" not in response.headers:
            response.headers["Content-Security-Policy"] = _content_security_policy()
    return response


@app.teardown_appcontext
def _teardown_db(exc):
    db.close_db(exc)


@app.errorhandler(413)
def too_large(_err):
    return jsonify({
        "error": f"Upload is too large. Maximum image size is {config.MAX_UPLOAD_MB} MB."
    }), 413


@app.errorhandler(404)
def not_found(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Not found."}), 404
    index_path = os.path.join(DIST_DIR, "index.html")
    if os.path.exists(index_path):
        return _render_index(status_code=404, force_noindex=True)
    return "Not found", 404


@app.errorhandler(405)
def method_not_allowed(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Method not allowed."}), 405
    return "Method not allowed", 405


@app.errorhandler(500)
def internal_error(_err):
    logger.exception("Unhandled server error on %s %s", request.method, request.path)
    if request.path.startswith("/api/"):
        return jsonify({"error": "Internal server error."}), 500
    return "Internal server error", 500


# ── Auto-shutdown (SAAS_MODE=0, local-only use) ───────────────────────
_shutdown_lock = threading.Lock()
_last_heartbeat = None
_bye_at = None
GRACE_AFTER_BYE = 8.0
CRASH_FALLBACK = 900.0


def _auto_shutdown_loop():
    global _bye_at
    while True:
        time.sleep(1)
        now = time.time()
        with _shutdown_lock:
            if _bye_at is not None and now - _bye_at > GRACE_AFTER_BYE:
                logger.info("Browser closed — shutting down server.")
                logging.shutdown()
                os._exit(0)
            if _last_heartbeat is not None and now - _last_heartbeat > CRASH_FALLBACK:
                logger.info("No heartbeat for %.0f minutes — shutting down server.", CRASH_FALLBACK / 60.0)
                logging.shutdown()
                os._exit(0)


@app.route("/heartbeat", methods=["POST"])
def heartbeat():
    if config.SAAS_MODE:
        return "", 204
    global _last_heartbeat, _bye_at
    with _shutdown_lock:
        now = time.time()
        first = _last_heartbeat is None
        resumed = _bye_at is not None
        _last_heartbeat = now
        _bye_at = None
    if first:
        logger.info("Browser connected (first heartbeat).")
    elif resumed:
        logger.info("Page refreshed — shutdown cancelled.")
    return "", 204


@app.route("/bye", methods=["POST"])
def bye():
    if config.SAAS_MODE:
        return "", 204
    global _bye_at
    with _shutdown_lock:
        _bye_at = time.time()
    logger.info("Browser tab closing — scheduling shutdown in %.0fs.", GRACE_AFTER_BYE)
    return "", 204


_client_log_attempts: dict[str, deque] = defaultdict(deque)
_client_log_lock = threading.Lock()
CLIENT_LOG_RATE_LIMIT = 60
CLIENT_LOG_RATE_WINDOW = 60.0


def _client_log_allowed(ip: str) -> bool:
    now = time.time()
    with _client_log_lock:
        if len(_client_log_attempts) > 4096:
            for key in list(_client_log_attempts.keys()):
                q = _client_log_attempts[key]
                while q and now - q[0] > CLIENT_LOG_RATE_WINDOW:
                    q.popleft()
                if not q:
                    _client_log_attempts.pop(key, None)
        q = _client_log_attempts[ip]
        while q and now - q[0] > CLIENT_LOG_RATE_WINDOW:
            q.popleft()
        if len(q) >= CLIENT_LOG_RATE_LIMIT:
            return False
        q.append(now)
        return True


@app.route("/client-log", methods=["POST"])
def client_log():
    ip = abuse.client_ip(request)
    if not _client_log_allowed(ip):
        return "", 204
    data = request.get_json(silent=True) or {}
    level = str(data.get("level", "info")).lower()
    message = " ".join(str(data.get("message", "")).splitlines())[:1000]
    if level in ("error", "warn", "warning"):
        # User-side network/JS noise should not trigger production ERROR alerts.
        logger.warning("[client] %s", message)
    else:
        logger.info("[client] %s", message)
    return "", 204


# ── Health & frontend serving ─────────────────────────────────────────
@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "8image", "time": int(time.time())})


_CONTACT_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_contact_attempts: dict[str, deque] = defaultdict(deque)
_contact_lock = threading.Lock()
CONTACT_RATE_LIMIT = 5
CONTACT_RATE_WINDOW = 60 * 60


def _contact_rate_allowed(ip: str) -> bool:
    now = time.time()
    with _contact_lock:
        if len(_contact_attempts) > 4096:
            for key in list(_contact_attempts.keys()):
                q = _contact_attempts[key]
                while q and now - q[0] > CONTACT_RATE_WINDOW:
                    q.popleft()
                if not q:
                    _contact_attempts.pop(key, None)
        q = _contact_attempts[ip]
        while q and now - q[0] > CONTACT_RATE_WINDOW:
            q.popleft()
        if len(q) >= CONTACT_RATE_LIMIT:
            return False
        q.append(now)
        return True


def _clean_contact_field(value, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _clean_contact_message(value, limit: int) -> str:
    text = str(value or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    return text[:limit]


@app.post("/api/contact")
def contact():
    """Store a contact/report-abuse message and notify support by email."""
    ip = abuse.client_ip(request)
    if not _contact_rate_allowed(ip):
        return jsonify({
            "error": "Too many messages sent from this network. Please try again later.",
            "code": "rate_limited",
        }), 429
    data = request.get_json(silent=True) or {}
    name = _clean_contact_field(data.get("name"), 120)
    email = _clean_contact_field(data.get("email"), 254).lower()
    topic = _clean_contact_field(data.get("topic"), 80) or "general"
    message = _clean_contact_message(data.get("message"), 5000)
    if not name:
        return jsonify({"error": "Please enter your name.", "code": "invalid_name"}), 400
    if not email or not _CONTACT_EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address.", "code": "invalid_email"}), 400
    if not message:
        return jsonify({"error": "Please enter a message.", "code": "invalid_message"}), 400
    if len(message) < 2:
        return jsonify({"error": "Please enter a longer message.", "code": "invalid_message"}), 400
    ts = time.time()
    try:
        conn = db.get_db()
        with db.transaction(conn):
            cur = conn.execute(
                """
                INSERT INTO contact_messages
                    (name, email, topic, message, ip, email_sent, created_at, created_ts)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (name, email, topic, message, ip, db.now_iso(ts), ts),
            )
            message_id = int(cur.lastrowid)
    except Exception:
        logger.exception("Could not store contact message")
        return jsonify({
            "error": "Could not send your message right now. Please try again later.",
            "code": "contact_failed",
        }), 500

    email_sent = False
    if config.EMAIL_ENABLED:
        try:
            subject = f"[8image contact] {topic} — {name}"
            text_body = (
                "New message from the 8image contact / report-abuse form.\n\n"
                f"Name: {name}\n"
                f"Email: {email}\n"
                f"Topic: {topic}\n"
                f"IP: {ip}\n\n"
                f"Message:\n{message}\n"
            )
            safe_message = html_escape(message).replace("\n", "<br />")
            html_body = (
                "<p>New message from the 8image contact / report-abuse form.</p>"
                "<p>"
                f"<strong>Name:</strong> {html_escape(name)}<br />"
                f"<strong>Email:</strong> {html_escape(email)}<br />"
                f"<strong>Topic:</strong> {html_escape(topic)}<br />"
                f"<strong>IP:</strong> {html_escape(str(ip))}"
                "</p>"
                f"<p><strong>Message:</strong><br />{safe_message}</p>"
            )
            email_sent = bool(
                email_service.send_email(config.CONTACT_EMAIL, subject, text_body, html_body)
            )
            if email_sent:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE contact_messages SET email_sent = 1 WHERE id = ?",
                        (message_id,),
                    )
        except Exception:
            logger.exception("Could not send contact notification (id=%s)", message_id)
            email_sent = False
    logger.info(
        "Contact message stored: id=%s topic=%s email_sent=%s",
        message_id,
        topic[:40],
        email_sent,
    )
    return jsonify({"ok": True, "email_sent": bool(email_sent)})


# Public routes that search engines may index. Signed-in app pages are noindex.
PUBLIC_INDEX_PATHS = {
    "/",
    "/login",
    "/signup",
    "/contact",
    "/report-abuse",
    "/terms",
    "/privacy",
    "/refunds",
    "/acceptable-use",
    "/showcase",
    "/help",
}

KNOWN_ROUTES = {
    "/",
    "/landing",
    "/login",
    "/signup",
    "/contact",
    "/report-abuse",
    "/verify-email",
    "/history",
    "/billing",
    "/account",
    "/admin",
    "/reset-password",
    "/showcase",
    "/testimonials",
    "/help",
    "/terms",
    "/privacy",
    "/refunds",
    "/acceptable-use",
}

_LANDING_DESCRIPTION = (
    "Turn phone photos into DSLR-quality 8K PNGs with 8image. 2 free watermarked "
    "enhancements (limited per account, device and network), no credit card, no "
    "subscription — then prepaid packs from $1. Browse real before/after "
    "photos in the Community and download full-resolution results."
)
_LANDING_OG_DESCRIPTION = (
    "Upload a phone photo and get a DSLR-quality 8K PNG in minutes. 2 free "
    "watermarked enhancements, no credit card, no subscription — prepaid packs "
    "from $1. See real customer results in the Community."
)

ROUTE_META = {
    "/": {
        "title": "8image — Turn phone photos into DSLR-quality 8K images",
        "description": _LANDING_DESCRIPTION,
        "og_title": "8image — Your phone photos, rebuilt at 8K.",
        "og_description": _LANDING_OG_DESCRIPTION,
    },
    "/landing": {
        "title": "8image — Turn phone photos into DSLR-quality 8K images",
        "description": _LANDING_DESCRIPTION,
        "og_title": "8image — Your phone photos, rebuilt at 8K.",
        "og_description": _LANDING_OG_DESCRIPTION,
    },
    "/showcase": {
        "title": "Community — Real 8image before & after results",
        "description": "Browse real 8image before/after results shared in the Community. Free to use, no attribution required — download the full-resolution original, raw 8K or final edit.",
        "og_title": "Community — 8image before & after results",
        "og_description": "See real before/after results enhanced with 8image and explore the Community.",
    },
    "/help": {
        "title": "Help & tutorials — How to use 8image",
        "description": (
            "Learn 8image step by step: upload a photo, enhance it to 8K, crop, adjust, "
            "add branding, download and share with the Community — with desktop and phone "
            "demo videos, transcripts and a full control reference."
        ),
        "og_title": "Help & tutorials — How to use 8image",
        "og_description": (
            "Watch real desktop and phone demos, follow the written steps and look up "
            "every button in the 8image editor, My photos and the Community."
        ),
    },
    "/login": {
        "title": "Sign in — 8image",
        "description": "Sign in to your 8image account to enhance photos to 8K, view your photos and manage your tokens.",
        "og_title": "Sign in — 8image",
        "og_description": "Sign in to your 8image account.",
    },
    "/signup": {
        "title": "Create your 8image account — 8image",
        "description": "Create a free 8image account to turn phone photos into DSLR-quality 8K PNGs. Free trial enhancements are limited per account, device and network; email verification may be required.",
        "og_title": "Create your 8image account — 8image",
        "og_description": "Turn phone photos into DSLR-quality 8K PNGs with 8image.",
    },
    "/contact": {
        "title": "Contact 8image support — 8image",
        "description": "Contact 8image support with questions about enhancements, billing, accounts or privacy.",
        "og_title": "Contact 8image support",
        "og_description": "Get help with 8image enhancements, billing, accounts or privacy.",
    },
    "/report-abuse": {
        "title": "Report abuse — 8image",
        "description": "Report abuse, infringing content or safety concerns about 8image or its Community.",
        "og_title": "Report abuse — 8image",
        "og_description": "Report abuse or safety concerns about 8image.",
    },
    "/terms": {
        "title": "Terms of Service — 8image",
        "description": "Terms of Service for 8image, the AI photo enhancement service operated by 8thfloorhq.",
        "og_title": "Terms of Service — 8image",
        "og_description": "Terms of Service for 8image.",
    },
    "/privacy": {
        "title": "Privacy Policy — 8image",
        "description": "How 8image handles personal data, images, analytics and third-party processors.",
        "og_title": "Privacy Policy — 8image",
        "og_description": "How 8image handles personal data and images.",
    },
    "/refunds": {
        "title": "Refund Policy — 8image",
        "description": "Refund Policy for 8image token packs and free trial enhancements.",
        "og_title": "Refund Policy — 8image",
        "og_description": "Refund Policy for 8image.",
    },
    "/acceptable-use": {
        "title": "Acceptable Use Policy — 8image",
        "description": "Acceptable Use Policy for 8image photo enhancement and the Community.",
        "og_title": "Acceptable Use Policy — 8image",
        "og_description": "Acceptable Use Policy for 8image.",
    },
    "/verify-email": {
        "title": "Verify your email — 8image",
        "description": "Verify your 8image email address.",
    },
    "/history": {
        "title": "My photos — 8image",
        "description": "View and download your recent 8image enhancements.",
    },
    "/billing": {
        "title": "Billing & tokens — 8image",
        "description": "Manage your 8image token balance and purchases.",
    },
    "/account": {
        "title": "Your account — 8image",
        "description": "Manage your 8image profile and security, tokens and billing, help and sign out.",
    },
    "/admin": {
        "title": "Admin — 8image",
        "description": "8image administration.",
    },
    "/reset-password": {
        "title": "Reset your password — 8image",
        "description": "Reset your 8image account password.",
    },
    "/testimonials": {
        "title": "Community — Real 8image before & after results",
        "description": "Browse real 8image before/after results shared in the Community.",
        "og_title": "Community — 8image before & after results",
        "og_description": "See real before/after results enhanced with 8image in the Community.",
    },
    "__not_found__": {
        "title": "Page not found — 8image",
        "description": "The page you requested could not be found on 8image.",
    },
}


def _route_meta(path: str) -> dict:
    meta = ROUTE_META.get(path) or ROUTE_META["__not_found__"]
    return {
        "title": meta.get("title") or _LANDING_DESCRIPTION,
        "description": meta.get("description") or _LANDING_DESCRIPTION,
        "og_title": meta.get("og_title") or meta.get("title") or "8image",
        "og_description": meta.get("og_description")
        or meta.get("description")
        or _LANDING_DESCRIPTION,
    }


def _content_security_policy(nonce: str | None = None) -> str:
    script_src = "'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com"
    if nonce:
        script_src = (
            "'self' "
            f"'nonce-{nonce}' "
            "'wasm-unsafe-eval' "
            "https://challenges.cloudflare.com"
        )
    return (
        "default-src 'self'; "
        f"script-src {script_src}; "
        "worker-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob: https:; "
        "connect-src 'self' https:; "
        "font-src 'self'; "
        "frame-src https://challenges.cloudflare.com; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none'"
    )


def _faq_items() -> list[tuple[str, str]]:
    """FAQ content kept in sync with the landing page, using live config values."""
    free = int(config.FREE_GENERATIONS)
    retention = int(config.HISTORY_RETENTION_DAYS)
    email_required = bool(
        config.EMAIL_ENABLED and config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL
    )
    images_word = "image" if free == 1 else "images"
    verify_phrase = " after verifying your email" if email_required else ""
    if free > 0:
        trial_start = (
            f"You get {free} free enhancement{'s' if free != 1 else ''} to start"
            f"{verify_phrase} — no credit card required — though free-trial availability "
            "is limited per account, device and network and isn't guaranteed."
        )
    else:
        trial_start = (
            "Free-trial capacity is limited per account, device and network and may "
            "not be available for your account."
        )
    packs = config.topup_packs()
    if packs:
        entry = packs[0]
        entry_price = f"${entry['amount_usd']}"
        entry_tokens = int(entry["tokens"])
        entry_tokens_word = "image" if entry_tokens == 1 else "images"
        best_price = config.token_price_display()
        pricing = (
            f"{trial_start} After that, each successful image costs 1 token. Prepaid "
            f"packs start at {entry_price} for {entry_tokens} {entry_tokens_word}, with "
            f"lower per-image prices in larger packs (down to {best_price} per image). "
            "There is no subscription. Approved customer Community entries also earn a "
            "quarter credit each, and 4 credits add 1 token to your account."
        )
    else:
        entry_price = "$1"
        best_price = config.token_price_display()
        pricing = (
            f"{trial_start} After that, each successful image costs 1 token. There is "
            "no subscription."
        )
    if email_required:
        trial_limit = (
            "Yes. Email verification is required to unlock the free trial. Free trial "
            "credits belong to your account, but the free trial is still capped per "
            "account, device and network to prevent abuse, and availability isn't "
            f"guaranteed. If the free trial isn't available for your account, you can "
            f"still enhance images from {entry_price}. Contact support if you think this "
            "is a mistake."
        )
        final_faq = (
            "Do I need to verify my email for the free trial?",
            "Yes. When you create an email/password account we send a verification link; "
            "confirm it to unlock the free trial. OAuth sign-ups are treated as verified. "
            f"Up to {free} free watermarked {images_word} are available subject to "
            "per-account, device and network limits, and you can buy tokens or use paid "
            "credits without verifying.",
        )
    else:
        trial_limit = (
            "Yes. Free trial credits belong to your account, but the free trial is still "
            "capped per account, device and network to prevent abuse, and availability "
            "isn't guaranteed. If the free trial isn't available for your account, you "
            f"can still enhance images from {entry_price}. Contact support if you think "
            "this is a mistake."
        )
        final_faq = (
            "How do I get started?",
            "Create an account, upload a photo, and run your first enhancement. "
            f"Up to {free} free watermarked {images_word} are available subject to "
            "per-account, device and network limits, and prepaid packs are available "
            f"from {entry_price}.",
        )
    return [
        (
            "What does 8image do?",
            "8image enhances a photo you upload with Nano Banana 3 so it looks like it "
            "was shot on a high-end full-frame camera, then delivers a true 8K PNG. "
            "Faces, objects and composition stay the same.",
        ),
        ("How much does it cost?", pricing),
        (
            "Do the free trial images have a watermark?",
            "Yes. Free trial results include an image.8thfloorhq.com watermark. Paid "
            "generations default to clean, unwatermarked 8K PNGs.",
        ),
        (
            "Is the free trial limited?",
            trial_limit,
        ),
        (
            "What resolution and file format do I get?",
            f"Paid generations are delivered as 8K PNG files, and paid/admin full-resolution "
            f"files stay downloadable from My photos for {retention} days. Images shown "
            "on the website (demo images and Community previews) are downscaled compressed "
            "previews so pages load quickly; full 8K resolution is available through Download "
            "only. You can crop and rotate downloads for Instagram, YouTube, Shorts, stories "
            "and other formats.",
        ),
        (
            "Are the images displayed on the website full resolution?",
            "No. Demo images and Community previews are downscaled so the site loads quickly "
            "— displaying full-resolution files directly would be too heavy for normal browsing. "
            "Full resolution is download-only: the Community viewer offers the original, the raw "
            "8K and the creator's final edit for any entry. For your own paid or admin results, "
            "open Edit & finalize and press Finalize to download the Original, Raw 8K or final "
            "image; free-trial results keep their direct watermarked download. Built-in demo "
            "images are illustrative previews; download real results from the Community or from "
            "your own finalized results.",
        ),
        (
            "Will 8image change my face or the scene?",
            "No. The enhancement prompt is constrained to lighting, color, clarity and "
            "texture while preserving identity, objects, text and composition. AI output "
            "can still be imperfect, so always check your result before using it.",
        ),
        (
            "What is the Community?",
            "It's a community of real 8image results that customers chose to share and our "
            "team approved. Successful paid or admin results can be shared while their "
            "full-resolution files are still available; free trial results aren't eligible. "
            "Approved customer entries earn a quarter Community credit, and 4 credits add 1 "
            "token to your account. Photographers can also see downloads and optional use "
            "notes on their posts under Community → Your Community posts. You can ask support "
            "to remove an entry: that stops future listing on 8image, but copies already "
            "downloaded can't be recalled.",
        ),
        (
            "Can I use images from the Community?",
            "Yes. Approved Community photos are public and permanent: anyone can view, "
            "download the full-resolution original, raw 8K and final edit, share, modify and "
            "use them for any purpose including commercially, with no attribution. No credit "
            "is required — but you can copy a credit line from any post if you'd like to thank "
            "the photographer. Only submit photos you own or have the rights to use.",
        ),
        (
            "How long are my images kept?",
            f"Paid and admin results keep the full-resolution original and 8K PNG on 8image "
            f"for {retention} days, so you can re-crop and download them in that window (free "
            "trial results are not stored at full resolution). After that, those files are "
            "deleted and can no longer be downloaded. Approved Community posts are "
            "kept permanently under the Community terms.",
        ),
        (
            "Is 8image private?",
            "Your images stay private unless you choose to share them. Images are sent to "
            "Kie.ai for processing. Paid and admin full-resolution files are stored temporarily "
            f"on 8image for {retention} days and deleted automatically; free trial results are "
            "not stored at full resolution. Files only become public if you share an eligible "
            "result with the Community and it is approved. Approved posts stay public permanently "
            "— removal via support stops future listing on 8image, but copies already downloaded "
            "can't be recalled. We use first-party, cookie-less analytics. Read the Privacy "
            "Policy for details.",
        ),
        final_faq,
    ]


FAQ_ITEMS = _faq_items()


def _json_ld(
    base_url: str,
    path: str = "/",
    meta: dict | None = None,
    nonce: str | None = None,
) -> str:
    """Route-aware structured data (rich offers + FAQ only on the landing page)."""
    meta = meta or _route_meta(path)
    packs = config.topup_packs()
    if path == "/":
        graph_items = [
            {
                "@type": "WebSite",
                "@id": f"{base_url}/#website",
                "url": f"{base_url}/",
                "name": "8image",
                "description": "Turn phone photos into DSLR-quality 8K PNG images.",
            },
            {
                "@type": "SoftwareApplication",
                "name": "8image",
                "applicationCategory": "PhotographyApplication",
                "operatingSystem": "Web",
                "url": f"{base_url}/",
                "description": (
                    "AI photo enhancement that turns everyday phone photos into "
                    f"DSLR-quality 8K PNG images with {config.FREE_GENERATIONS} free enhancements."
                ),
                "offers": [
                    {
                        "@type": "Offer",
                        "name": f"{pack['label']} pack: {pack['tokens']} tokens",
                        "price": str(pack["amount_usd"]),
                        "priceCurrency": "USD",
                        "url": f"{base_url}/signup",
                        "availability": "https://schema.org/InStock",
                    }
                    for pack in packs
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": question,
                        "acceptedAnswer": {"@type": "Answer", "text": answer},
                    }
                    for question, answer in _faq_items()
                ],
            },
        ]
    else:
        graph_items = [
            {
                "@type": "WebPage",
                "name": meta["title"],
                "url": f"{base_url}{path}",
                "description": meta["description"],
                "isPartOf": {
                    "@type": "WebSite",
                    "name": "8image",
                    "url": f"{base_url}/",
                },
            }
        ]
    graph = {"@context": "https://schema.org", "@graph": graph_items}
    import json

    payload = json.dumps(graph, ensure_ascii=True, separators=(",", ":")).replace(
        "</", "<\\/"
    )
    nonce_attr = f' nonce="{html_escape(nonce, quote=True)}"' if nonce else ""
    return f'<script type="application/ld+json"{nonce_attr}>{payload}</script>'


def _render_index(
    path: str | None = None,
    status_code: int = 200,
    force_noindex: bool = False,
):
    """Serve the SPA shell with route-aware meta, canonical, robots and JSON-LD."""
    index_path = os.path.join(DIST_DIR, "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as fh:
            document = fh.read()
        base = config.public_base_url(request)
        raw_path = path if path is not None else (request.path or "/")
        if raw_path == "/index.html":
            raw_path = "/"
        route_path = raw_path if raw_path == "/" else raw_path.rstrip("/")
        if not route_path:
            route_path = "/"
        known = route_path in KNOWN_ROUTES
        meta = _route_meta(route_path if known else "__not_found__")
        indexable = (
            known and route_path in PUBLIC_INDEX_PATHS and not force_noindex
        )
        canonical = f"{base}{(route_path if indexable else '/')}"
        robots = "index,follow" if indexable else "noindex,nofollow"
        nonce = secrets.token_urlsafe(16)
        json_ld = _json_ld(base, route_path, meta, nonce) if indexable else ""
        # Inline the curated landing demo with the SPA shell so the hero paints
        # the admin-ordered first image immediately instead of flashing the
        # built-in fallback before /api/landing/demo resolves.
        landing_demo_json = _landing_demo_bootstrap()
        document = (
            document.replace("{{PAGE_TITLE}}", html_escape(meta["title"]))
            .replace(
                "{{PAGE_DESCRIPTION}}",
                html_escape(meta["description"], quote=True),
            )
            .replace("{{OG_TITLE}}", html_escape(meta["og_title"], quote=True))
            .replace(
                "{{OG_DESCRIPTION}}",
                html_escape(meta["og_description"], quote=True),
            )
            .replace("{{TWITTER_TITLE}}", html_escape(meta["og_title"], quote=True))
            .replace(
                "{{TWITTER_DESCRIPTION}}",
                html_escape(meta["og_description"], quote=True),
            )
            .replace("{{CANONICAL_URL}}", html_escape(canonical, quote=True))
            .replace("{{OG_IMAGE_URL}}", html_escape(f"{base}/og-image.png", quote=True))
            .replace("{{ROBOTS_META}}", f'<meta name="robots" content="{robots}" />')
            .replace("{{JSON_LD}}", json_ld)
        )
        if landing_demo_json:
            bootstrap = (
                '<script id="landing-demo-bootstrap" type="application/json" '
                f'nonce="{html_escape(nonce, quote=True)}">{landing_demo_json}</script>\n'
            )
            if "</body>" in document:
                document = document.replace("</body>", bootstrap + "</body>", 1)
            else:
                document += bootstrap
        response = Response(document, status=status_code, mimetype="text/html")
        response.headers["Cache-Control"] = "no-cache"
        response.headers["Content-Security-Policy"] = _content_security_policy(nonce)
        return response
    return (
        "<h1>8image backend is running</h1>"
        "<p>Frontend build not found. Run <code>cd frontend && npm install && npm run build</code>.</p>"
    )


def _landing_demo_bootstrap() -> str:
    """Serialize the public landing demo for the initial HTML render."""
    try:
        with db.db_connection() as conn:
            items = landing_demo.public_items(conn)
            pipeline = landing_pipeline.public_payload(conn)
    except Exception:
        logger.debug("Could not build landing demo bootstrap payload", exc_info=True)
        return ""
    if not items:
        return ""
    payload = json.dumps(
        {"items": items, "how_it_works": pipeline},
        ensure_ascii=True,
        separators=(",", ":"),
    )
    return payload.replace("</", "<\\/")


def _send_index(path: str | None = None):
    return _render_index(path=path)


@app.route("/")
def index():
    return _send_index("/")


@app.get("/testimonials")
def legacy_showcase_redirect():
    target = "/showcase"
    if request.query_string:
        target += "?" + request.query_string.decode("utf-8", "replace")
    return redirect(target, code=301)


@app.get("/robots.txt")
def robots_txt():
    base = config.public_base_url(request)
    body = "\n".join(
        [
            "User-agent: *",
            "Allow: /",
            "Disallow: /api/",
            "Disallow: /admin",
            "Disallow: /account",
            "Disallow: /billing",
            "Disallow: /history",
            "Disallow: /reset-password",
            "Disallow: /verify-email",
            "",
            f"Sitemap: {base}/sitemap.xml",
            "",
        ]
    )
    return Response(body, mimetype="text/plain")


@app.get("/sitemap.xml")
def sitemap_xml():
    base = config.public_base_url(request)
    latest_ts = None
    try:
        with db.db_connection() as conn:
            row = conn.execute(
                "SELECT MAX(updated_ts) AS latest FROM showcase_entries"
            ).fetchone()
        if row is not None and row["latest"] is not None:
            latest_ts = float(row["latest"])
    except Exception:
        logger.debug("Could not read showcase timestamp for sitemap", exc_info=True)
    if latest_ts is None:
        try:
            latest_ts = os.path.getmtime(os.path.join(DIST_DIR, "index.html"))
        except OSError:
            latest_ts = _APP_STARTED_TS
    lastmod = time.strftime("%Y-%m-%d", time.gmtime(latest_ts))
    entries = [
        ("/", "1.0", "weekly"),
        ("/signup", "0.9", "monthly"),
        ("/login", "0.4", "monthly"),
        ("/contact", "0.4", "yearly"),
        ("/report-abuse", "0.3", "yearly"),
        ("/terms", "0.3", "yearly"),
        ("/privacy", "0.3", "yearly"),
        ("/refunds", "0.3", "yearly"),
        ("/acceptable-use", "0.3", "yearly"),
        ("/showcase", "0.7", "weekly"),
        ("/help", "0.6", "monthly"),
    ]
    urls = "".join(
        "  <url>\n"
        f"    <loc>{xml_escape(base + path)}</loc>\n"
        f"    <lastmod>{lastmod}</lastmod>\n"
        f"    <changefreq>{freq}</changefreq>\n"
        f"    <priority>{priority}</priority>\n"
        "  </url>\n"
        for path, priority, freq in entries
    )
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{urls}"
        "</urlset>\n"
    )
    return Response(body, mimetype="application/xml")


@app.route("/<path:path>")
def static_proxy(path):
    if path == "api" or path.startswith("api/"):
        return jsonify({"error": "Not found."}), 404
    if path == "index.html":
        return _send_index("/")
    dist_real = os.path.realpath(DIST_DIR)
    candidate = os.path.realpath(os.path.join(DIST_DIR, path))
    try:
        inside = os.path.commonpath([candidate, dist_real]) == dist_real
    except ValueError:
        inside = False
    if inside and os.path.isfile(candidate):
        return send_from_directory(DIST_DIR, path)
    last_segment = path.rsplit("/", 1)[-1]
    if path.startswith("assets/") or "." in last_segment:
        return jsonify({"error": "Not found."}), 404
    route_path = "/" + path.rstrip("/")
    if route_path in KNOWN_ROUTES:
        return _send_index(route_path)
    return _render_index(path=route_path, status_code=404, force_noindex=True)


def open_browser():
    host = "127.0.0.1" if config.HOST in ("0.0.0.0", "::") else config.HOST
    webbrowser.open_new(f"http://{host}:{config.PORT}")


if __name__ == "__main__":
    logger.info("Starting 8image server… log file: %s", LOG_FILE)
    logger.info("Data directory: %s", config.DATA_DIR)
    if not config.KIE_API_KEY:
        logger.warning("KIE_API_KEY is not configured in .env")
        print("\n[8image] WARNING: KIE_API_KEY is missing in .env\n")

    if not config.SAAS_MODE:
        threading.Thread(target=_auto_shutdown_loop, daemon=True).start()
        logger.info(
            "SAAS_MODE=0 (local only): auto-shutdown enabled "
            "(grace %.0fs, crash fallback %.0f min).",
            GRACE_AFTER_BYE,
            CRASH_FALLBACK / 60.0,
        )
    else:
        logger.info("SAAS_MODE=1 (SaaS on): auto-shutdown disabled.")

    local_host = config.HOST in ("127.0.0.1", "localhost", "0.0.0.0", "::")
    if local_host and os.environ.get("OPEN_BROWSER", "1") != "0":
        Timer(1.2, open_browser).start()

    logger.info(
        "Production server running at http://%s:%s (Waitress, threads=%s)",
        config.HOST,
        config.PORT,
        os.environ.get("WAITRESS_THREADS", "32"),
    )
    try:
        serve(
            app,
            host=config.HOST,
            port=config.PORT,
            threads=int(os.environ.get("WAITRESS_THREADS", "32")),
        )
    except Exception:
        logger.exception("Server failed to start (is port %s already in use?)", config.PORT)
        raise
