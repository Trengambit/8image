"""8image SaaS server entrypoint (Flask + Waitress).

Run with `python app.py` (or `start.bat`). In production set SAAS_MODE=1,
PUBLIC_BASE_URL, SECRET_KEY, Stripe keys, OAuth keys and serve behind HTTPS.
"""

import logging
import os
import threading
import time
import webbrowser
from datetime import timedelta
from html import escape as html_escape
from logging.handlers import RotatingFileHandler
from threading import Timer
from xml.sax.saxutils import escape as xml_escape

from flask import Flask, Response, jsonify, redirect, request, send_from_directory
from waitress import serve
from werkzeug.middleware.proxy_fix import ProxyFix

import config
import db
import auth
import analytics
import admin
import account
import billing
import generation
import landing_demo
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
auth.seed_admin()
generation.purge_legacy_local_images()
if os.environ.get("DISABLE_WORKER", "").strip() != "1":
    generation.worker.start()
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
        return _render_index()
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
    global _bye_at
    with _shutdown_lock:
        _bye_at = time.time()
    logger.info("Browser tab closing — scheduling shutdown in %.0fs.", GRACE_AFTER_BYE)
    return "", 204


@app.route("/client-log", methods=["POST"])
def client_log():
    data = request.get_json(silent=True) or {}
    level = str(data.get("level", "info")).lower()
    message = " ".join(str(data.get("message", "")).splitlines())[:2000]
    if level == "error":
        logger.error("[client] %s", message)
    elif level in ("warn", "warning"):
        logger.warning("[client] %s", message)
    else:
        logger.info("[client] %s", message)
    return "", 204


# ── Health & frontend serving ─────────────────────────────────────────
@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "8image", "time": int(time.time())})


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
}

FAQ_ITEMS = [
    (
        "What does 8image do?",
        "8image enhances a photo you upload with Nano Banana 3 so it looks like it "
        "was shot on a high-end full-frame camera, then delivers a true 8K PNG. "
        "Faces, objects and composition stay the same.",
    ),
    (
        "How much does it cost?",
        f"You get {config.FREE_GENERATIONS} free enhancements to start, with no credit card required. After "
        "that, each successful image costs 1 token. Prepaid packs start at $1 for 2 "
        "images, with lower per-image prices in larger packs. There is no subscription.",
    ),
    (
        "Do the free trial images have a watermark?",
        "Yes. Free trial results include an image.8thfloorhq.com watermark. Paid generations "
        "default to clean, unwatermarked 8K PNGs.",
    ),
    (
        "Is the free trial limited?",
        "Yes. Free trial enhancements are limited per account, device and network to "
        "prevent abuse. If the free trial isn't available for your account, you can "
        "still enhance images from $1. Contact support if you think this is a mistake.",
    ),
    (
        "What resolution and file format do I get?",
        "Paid generations are delivered as 8K PNG files. You can crop and rotate them "
        "for Instagram, YouTube, Shorts, stories and other formats before downloading.",
    ),
    (
        "Will 8image change my face or the scene?",
        "No. The enhancement prompt is constrained to lighting, color, clarity and "
        "texture while preserving identity, objects, text and composition. AI output "
        "can still be imperfect, so always check your result before using it.",
    ),
    (
        "How long are my images kept?",
        "Paid and admin results keep the full-resolution original and 8K PNG on 8image "
        "for 14 days (free trial results are not stored at full resolution). Results "
        "older than 14 days can no longer be downloaded. Approved public showcase "
        "entries are kept permanently under the showcase terms.",
    ),
    (
        "Is 8image private?",
        "Images are sent to Kie.ai for processing. Paid/admin full-resolution files are "
        "stored temporarily on 8image for 14 days and deleted automatically unless you "
        "choose to submit an approved result to the public showcase. We use first-party, "
        "cookie-less analytics. Read the Privacy Policy for details.",
    ),
    (
        "Can I use the showcase images?",
        "Yes. Approved showcase entries are public: anyone can view, download the "
        "full-resolution original and 8K result, share, modify and use them for any "
        "purpose including commercially, with no attribution. Only submit photos you "
        "own or have rights to.",
    ),
]


def _json_ld(base_url: str) -> str:
    """Structured data for rich search results (offers + FAQ)."""
    packs = config.topup_packs()
    graph = {
        "@context": "https://schema.org",
        "@graph": [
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
                    for question, answer in FAQ_ITEMS
                ],
            },
        ],
    }
    import json

    return json.dumps(graph, ensure_ascii=True, separators=(",", ":")).replace("</", "<\\/")


def _render_index():
    """Serve the SPA shell with route-aware canonical, robots and social meta."""
    index_path = os.path.join(DIST_DIR, "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as fh:
            document = fh.read()
        base = config.public_base_url(request)
        path = request.path or "/"
        indexable = path in PUBLIC_INDEX_PATHS
        canonical = f"{base}{path if indexable else '/'}"
        robots = "index,follow" if indexable else "noindex,nofollow"
        json_ld = (
            f'<script type="application/ld+json">{_json_ld(base)}</script>'
            if indexable
            else ""
        )
        document = (
            document.replace("{{CANONICAL_URL}}", html_escape(canonical, quote=True))
            .replace("{{OG_IMAGE_URL}}", html_escape(f"{base}/og-image.png", quote=True))
            .replace("{{ROBOTS_META}}", f'<meta name="robots" content="{robots}" />')
            .replace("{{JSON_LD}}", json_ld)
        )
        response = Response(document, mimetype="text/html")
        response.headers["Cache-Control"] = "no-cache"
        return response
    return (
        "<h1>8image backend is running</h1>"
        "<p>Frontend build not found. Run <code>cd frontend && npm install && npm run build</code>.</p>"
    )


def _send_index():
    return _render_index()


@app.route("/")
def index():
    return _send_index()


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
    today = time.strftime("%Y-%m-%d", time.gmtime())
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
    ]
    urls = "".join(
        "  <url>\n"
        f"    <loc>{xml_escape(base + path)}</loc>\n"
        f"    <lastmod>{today}</lastmod>\n"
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
        return _send_index()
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
    return _send_index()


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
