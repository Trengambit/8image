"""Central configuration for 8image.

Loads the local .env without overriding variables that are already present in
the process environment (so test harnesses, systemd Environment= entries and
explicit shell overrides always win), then exposes typed settings and helper
functions.
"""

import logging
import os
from decimal import Decimal, ROUND_HALF_UP

from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
try:
    load_dotenv(os.environ.get("ENV_FILE") or os.path.join(BASE_DIR, ".env"), override=False)
except OSError:
    # The .env file can be unreadable to an unprivileged user (for example a
    # CI/deploy test gate running outside the service group). Values already
    # present in the process environment apply; production validation still
    # fails closed when required secrets are missing.
    pass


def env_str(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def env_int(name: str, default: int) -> int:
    raw = env_str(name)
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def env_float(name: str, default: float) -> float:
    raw = env_str(name)
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


# ── Paths ─────────────────────────────────────────────────────────────
DIST_DIR = os.path.join(BASE_DIR, "frontend", "dist")
DATA_DIR = env_str("DATA_DIR") or os.path.join(BASE_DIR, "instance")
# Logs live inside DATA_DIR (writable under the production systemd sandbox)
# unless overridden with LOG_FILE.
LOG_FILE = env_str("LOG_FILE") or os.path.join(DATA_DIR, "8image-log.txt")
DB_PATH = os.path.join(DATA_DIR, "8image.db")
LEGACY_GENERATIONS_DIR = os.path.join(DATA_DIR, "generations")
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
# Full-resolution media (temporary generation masters + permanent showcase
# files) lives under DATA_DIR so it is covered by the service sandbox and the
# media-aware backup script. Quality is never reduced to save space.
MEDIA_DIR = env_str("MEDIA_DIR") or os.path.join(DATA_DIR, "media")
FONT_CACHE_DIR = env_str("FONT_CACHE_DIR") or os.path.join(DATA_DIR, "fonts")
SHOWCASE_DIR_NAME = "showcase"
TEMP_MEDIA_DIR_NAME = "temp"
SHOWCASE_DISPLAY_MAX_DIM = env_int("SHOWCASE_DISPLAY_MAX_DIM", 2560)
SHOWCASE_THUMB_MAX_DIM = env_int("SHOWCASE_THUMB_MAX_DIM", 800)

# ── Server / security ─────────────────────────────────────────────────
HOST = env_str("HOST", "127.0.0.1")
PORT = env_int("PORT", 5000)
SECRET_KEY = env_str("SECRET_KEY") or "dev-insecure-change-me"
PUBLIC_BASE_URL = env_str("PUBLIC_BASE_URL").rstrip("/")
COOKIE_SECURE = env_str("COOKIE_SECURE", "").lower() in ("1", "true", "yes") or (
    PUBLIC_BASE_URL.startswith("https://")
)
TRUST_PROXY = env_str("TRUST_PROXY", "").lower() in ("1", "true", "yes")
# Prefer Cloudflare's CF-Connecting-IP header when behind a trusted proxy.
# None means "auto" (follow TRUST_PROXY). Set to 0 behind a non-Cloudflare
# proxy that does not strip or overwrite CF-Connecting-IP, otherwise clients
# could spoof their IP.
_trust_cf_env = env_str("TRUST_CLOUDFLARE_IP", "auto").lower()
if _trust_cf_env in ("1", "true", "yes", "on"):
    TRUST_CLOUDFLARE_IP = True
elif _trust_cf_env in ("0", "false", "no", "off"):
    TRUST_CLOUDFLARE_IP = False
else:
    TRUST_CLOUDFLARE_IP = None


def trust_cloudflare_ip() -> bool:
    """Whether CF-Connecting-IP is trusted (auto follows TRUST_PROXY)."""
    value = TRUST_PROXY if TRUST_CLOUDFLARE_IP is None else TRUST_CLOUDFLARE_IP
    return bool(TRUST_PROXY and value)
SESSION_DAYS = env_int("SESSION_DAYS", 30)
MAX_UPLOAD_MB = env_int("MAX_UPLOAD_MB", 50)
MAX_CONTENT_LENGTH = (MAX_UPLOAD_MB + 2) * 1024 * 1024  # multipart headroom

# ── Kie.ai ────────────────────────────────────────────────────────────
KIE_API_KEY = env_str("KIE_API_KEY")
KIE_API_BASE = "https://api.kie.ai/api/v1"
KIE_UPLOAD_BASE = "https://kieai.redpandaai.co"
KIE_MODEL = "nano-banana-3"
KIE_RESOLUTION = env_str("KIE_RESOLUTION", "8K") or "8K"
KIE_OUTPUT_FORMAT = "png"
KIE_BACKGROUND = "auto"
KIE_ASPECT_RATIO = "auto"
KIE_UPLOAD_PATH = "images/user-uploads"

# Kie.ai published pricing (Nano Banana 3, Dec 2026): 18 credits for 8K.
# 1 credit ≈ $0.005 USD → $0.09 per 8K generation. Override via env if Kie
# changes pricing or if you negotiate a different rate.
KIE_CREDITS_PER_IMAGE = env_float("KIE_CREDITS_PER_IMAGE", 18.0)
KIE_CREDIT_USD_VALUE = env_float("KIE_CREDIT_USD_VALUE", 0.005)
KIE_COST_PER_IMAGE_USD = env_float(
    "KIE_COST_PER_IMAGE_USD", KIE_CREDITS_PER_IMAGE * KIE_CREDIT_USD_VALUE
)

# ── Pricing / tokens ──────────────────────────────────────────────────
# Every generated image is funded by exactly one token. Tokens are sold in
# fixed prepaid packs with volume pricing (cheaper per image in bulk).
# Override the whole map with TOKEN_PACKS="1:2,5:15,10:40,20:90,50:250,200:1200".
DEFAULT_TOKEN_PACKS: dict[int, int] = {1: 2, 5: 15, 10: 40, 20: 90, 50: 250, 200: 1200}
FREE_GENERATIONS = env_int("FREE_GENERATIONS_PER_USER", 2)

_PACK_LABELS = {
    1: "Trial",
    5: "Starter",
    10: "Creator",
    20: "Growth",
    50: "Pro",
    200: "Studio",
}
_PACK_BADGES = {
    50: "Most popular",
    200: "Lowest per image",
}
# Stripe processing fee assumptions used for the admin margin view. These do
# not affect what Stripe actually charges; they are estimates for US cards.
STRIPE_FEE_PERCENT = env_float("STRIPE_FEE_PERCENT", 2.9)
STRIPE_FEE_FIXED_CENTS = env_int("STRIPE_FEE_FIXED_CENTS", 30)


def _parse_token_packs() -> list[tuple[int, int]]:
    raw = env_str("TOKEN_PACKS")
    if not raw:
        return sorted(DEFAULT_TOKEN_PACKS.items())
    values: list[tuple[int, int]] = []
    seen: set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        sep = ":" if ":" in part else "="
        if sep not in part:
            continue
        dollars_raw, tokens_raw = part.split(sep, 1)
        try:
            dollars, tokens = int(dollars_raw.strip()), int(tokens_raw.strip())
        except ValueError:
            continue
        if dollars > 0 and tokens > 0 and dollars not in seen:
            seen.add(dollars)
            values.append((dollars, tokens))
    return sorted(values) or sorted(DEFAULT_TOKEN_PACKS.items())


def topup_packs() -> list[dict]:
    """Public top-up pack catalog (safe to send to the browser)."""
    parsed = _parse_token_packs()
    if not parsed:
        return []
    entry_unit_cents = parsed[0][0] * 100 / parsed[0][1]
    packs: list[dict] = []
    for dollars, tokens in parsed:
        amount_cents = dollars * 100
        unit_price_usd = dollars / tokens
        savings_pct = (
            max(0, int(round((1 - (unit_price_usd * 100) / entry_unit_cents) * 100)))
            if len(parsed) > 1
            else 0
        )
        packs.append(
            {
                "id": f"pack_{dollars}",
                "amount_usd": dollars,
                "amount_cents": amount_cents,
                "tokens": tokens,
                "label": _PACK_LABELS.get(dollars, "Top-up"),
                "badge": _PACK_BADGES.get(dollars),
                "unit_price_usd": round(unit_price_usd, 4),
                "savings_pct": savings_pct,
            }
        )
    return packs


def get_pack(pack_id: str) -> dict | None:
    for pack in topup_packs():
        if pack["id"] == pack_id:
            return pack
    return None


def pack_economics() -> list[dict]:
    """Admin-only per-pack unit economics: Kie cost, gross and net margins.

    Stripe fees are estimated as STRIPE_FEE_PERCENT % + STRIPE_FEE_FIXED_CENTS
    per checkout (US card, domestic). Hosting, refunds, tax and FX fees are not
    included. Net margins are expressed both as a share of the amount the
    customer pays (`after_stripe_margin_pct`) and of Stripe net revenue
    (`after_stripe_of_net_pct`).
    """
    def money(value: float) -> float:
        return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))

    packs: list[dict] = []
    for pack in topup_packs():
        dollars = pack["amount_usd"]
        tokens = pack["tokens"]
        kie_cost = tokens * KIE_COST_PER_IMAGE_USD
        gross_profit = dollars - kie_cost
        stripe_fee = float(
            Decimal(str(dollars)) * Decimal(str(STRIPE_FEE_PERCENT)) / Decimal(100)
            + Decimal(STRIPE_FEE_FIXED_CENTS) / Decimal(100)
        )
        net_revenue = dollars - stripe_fee
        net_profit = net_revenue - kie_cost
        packs.append(
            {
                **pack,
                "unit_price_cents": round(dollars * 100 / tokens, 2),
                "kie_cost_per_image_usd": KIE_COST_PER_IMAGE_USD,
                "kie_cost_usd": money(kie_cost),
                "gross_profit_usd": money(gross_profit),
                "gross_margin_pct": round(gross_profit / dollars * 100, 1),
                "gross_profit_per_token_usd": round(gross_profit / tokens, 4),
                "stripe_fee_usd": money(stripe_fee),
                "net_revenue_usd": money(net_revenue),
                "net_profit_usd": money(net_profit),
                "after_stripe_margin_pct": round(net_profit / dollars * 100, 1),
                "after_stripe_of_net_pct": round(net_profit / net_revenue * 100, 1),
            }
        )
    return packs


# ── Generation worker / capacity ──────────────────────────────────────
POLL_INTERVAL_SECONDS = env_float("POLL_INTERVAL_SECONDS", 2.5)
POLL_WORKERS = env_int("POLL_WORKERS", 8)
GENERATION_TIMEOUT_SECONDS = env_int("GENERATION_TIMEOUT_SECONDS", 480)
KIE_SUBMIT_LIMIT = env_int("KIE_SUBMIT_LIMIT", 18)  # per window (Kie limit 20)
KIE_SUBMIT_WINDOW_SECONDS = env_float("KIE_SUBMIT_WINDOW_SECONDS", 10.0)
KIE_DOCUMENTED_SUBMIT_LIMIT = 20
KIE_DOCUMENTED_CONCURRENCY_NOTE = "No hard running-task cap; Kie says 100+ concurrent tasks"
MAX_ACTIVE_GENERATIONS = env_int("MAX_ACTIVE_GENERATIONS", 100)
MAX_ACTIVE_PER_USER = env_int("MAX_ACTIVE_PER_USER", 2)

# ── Image retention ───────────────────────────────────────────────────
# Kie.ai keeps task media for 14 days, so history access ends 14 days after
# completion (intentionally fixed to match Kie's retention). Paid/admin
# originals and results are also kept temporarily under MEDIA_DIR/temp, and
# pending public-gallery submissions are kept, for the same fixed window;
# free-trial media stays Kie-only and approved public-gallery copies are
# permanent. MEDIA_RETENTION_DAYS remains a compatibility alias only: a
# differing env value used to silently diverge temporary-media/pending cleanup
# from the fixed 14-day History/Kie clock, so it is now ignored with a warning.
KIE_MEDIA_RETENTION_DAYS = 14
HISTORY_RETENTION_DAYS = KIE_MEDIA_RETENTION_DAYS


def resolve_media_retention_days(requested: int | None = None) -> int:
    """Return the fixed temporary-media / pending-submission cleanup window.

    The window always equals ``HISTORY_RETENTION_DAYS`` (14, matching Kie), so
    temporary files cannot be deleted while History still offers them and
    cannot outlive History either. Any other requested value (for example a
    legacy ``MEDIA_RETENTION_DAYS`` environment override) is ignored with a
    warning instead of creating a second, diverging retention clock.
    """
    if requested is None:
        requested = env_int("MEDIA_RETENTION_DAYS", HISTORY_RETENTION_DAYS)
    try:
        requested = int(requested)
    except (TypeError, ValueError):
        requested = HISTORY_RETENTION_DAYS
    if requested != HISTORY_RETENTION_DAYS:
        logging.getLogger(__name__).warning(
            "MEDIA_RETENTION_DAYS=%s is ignored: temporary media and pending "
            "public-gallery submission cleanup use the fixed %s-day retention "
            "window (HISTORY_RETENTION_DAYS) aligned with Kie.",
            requested,
            HISTORY_RETENTION_DAYS,
        )
    return HISTORY_RETENTION_DAYS


_MEDIA_RETENTION_ENV = env_int("MEDIA_RETENTION_DAYS", HISTORY_RETENTION_DAYS)
MEDIA_RETENTION_OVERRIDE_IGNORED = _MEDIA_RETENTION_ENV != HISTORY_RETENTION_DAYS
MEDIA_RETENTION_DAYS = resolve_media_retention_days(_MEDIA_RETENTION_ENV)

# ── Stripe ────────────────────────────────────────────────────────────
STRIPE_SECRET_KEY = env_str("STRIPE_SECRET_KEY")
STRIPE_WEBHOOK_SECRET = env_str("STRIPE_WEBHOOK_SECRET")
STRIPE_ENABLED = bool(STRIPE_SECRET_KEY)
# Optional Stripe Billing Portal configuration id (created in the Stripe
# dashboard under Settings → Billing → Customer portal). If unset, Stripe uses
# the account's default portal configuration.
STRIPE_PORTAL_CONFIGURATION_ID = env_str("STRIPE_PORTAL_CONFIGURATION_ID")
# Stripe Tax is opt-in because it must be activated in the Stripe dashboard and
# can add per-transaction fees. When enabled, Checkout collects a billing
# address and adds applicable tax; the tax amount is stored separately from
# token revenue.
STRIPE_TAX_ENABLED = env_str("STRIPE_TAX_ENABLED", "0").lower() in ("1", "true", "yes", "on")

# ── CAPTCHA / free-trial abuse controls ───────────────────────────────
# Cloudflare Turnstile (free): https://developers.cloudflare.com/turnstile/
# When both keys are configured, the sign-up form and free-trial generations
# require a Turnstile token. Paid generations never require a CAPTCHA.
TURNSTILE_SITE_KEY = env_str("TURNSTILE_SITE_KEY")
TURNSTILE_SECRET_KEY = env_str("TURNSTILE_SECRET_KEY")
CAPTCHA_ENABLED = bool(TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY)
# Free trial abuse limits. Counters are persisted in the abuse_events table and
# survive account deletion. A "free generation" is counted even if it later
# fails, so retrying a failed free generation cannot bypass the caps.
# Per-IP/per-device limits are rolling windows (ABUSE_ROLLING_WINDOW_DAYS,
# default 30 days); subnet limits are rolling 24h. Signup is never refused on
# these signals: accounts over a cap simply receive 0 free-trial credits.
# Set any limit to 0 to disable it.
SIGNUPS_PER_IP_LIMIT = env_int("SIGNUPS_PER_IP_LIMIT", 2)
SIGNUPS_PER_DEVICE_LIMIT = env_int("SIGNUPS_PER_DEVICE_LIMIT", 2)
SIGNUPS_PER_SUBNET_DAILY_LIMIT = env_int("SIGNUPS_PER_SUBNET_DAILY_LIMIT", 6)
FREE_TRIAL_IP_LIMIT = env_int("FREE_TRIAL_IP_LIMIT", 2)
FREE_TRIAL_DEVICE_LIMIT = env_int("FREE_TRIAL_DEVICE_LIMIT", 2)
FREE_TRIAL_PER_SUBNET_DAILY_LIMIT = env_int("FREE_TRIAL_PER_SUBNET_DAILY_LIMIT", 4)
ABUSE_ROLLING_WINDOW_DAYS = max(1, env_int("ABUSE_ROLLING_WINDOW_DAYS", 30))
# Deprecated: kept for backwards-compatible config reads. Account creation is
# never refused because a device already spent a free trial; such accounts are
# simply granted 0 free-trial credits by the normal per-device budget.
DEVICE_TRIAL_BLOCK_SIGNUP = env_str("DEVICE_TRIAL_BLOCK_SIGNUP", "0").lower() not in (
    "0",
    "false",
    "no",
    "off",
)
_DEFAULT_DISPOSABLE_DOMAINS = {
    "10minutemail.com",
    "burnermail.io",
    "discard.email",
    "dispostable.com",
    "emailondeck.com",
    "fakeinbox.com",
    "getairmail.com",
    "getnada.com",
    "guerrillamail.com",
    "guerrillamail.net",
    "maildrop.cc",
    "mailinator.com",
    "mailnesia.com",
    "mintemail.com",
    "mohmal.com",
    "mytrashmail.com",
    "sharklasers.com",
    "spamgourmet.com",
    "temp-mail.org",
    "tempmail.com",
    "tempr.email",
    "throwawaymail.com",
    "trash-mail.com",
    "trashmail.com",
    "yopmail.com",
}
_env_disposable = {
    item.strip().lower()
    for item in env_str("DISPOSABLE_EMAIL_DOMAINS").split(",")
    if item.strip()
}
# Setting DISPOSABLE_EMAIL_DOMAINS=off disables the built-in list while still
# honouring any explicit comma-separated additions (format: "off,foo.com").
if "off" in _env_disposable:
    _env_disposable.discard("off")
    DISPOSABLE_EMAIL_DOMAINS: set[str] = set(_env_disposable)
else:
    DISPOSABLE_EMAIL_DOMAINS = _DEFAULT_DISPOSABLE_DOMAINS | _env_disposable

# ── Admin two-factor authentication ───────────────────────────────────
TOTP_ISSUER = env_str("TOTP_ISSUER", "8image")
TOTP_WINDOW_STEPS = 1  # accept the previous/current/next 30-second step
RECOVERY_CODE_COUNT = 8

# ── Content moderation ────────────────────────────────────────────────
# Optional external image moderation. "openai" uses OpenAI's omni-moderation
# endpoint (requires OPENAI_API_KEY); blank means only Kie.ai's built-in
# content filters and local upload checks are used.
MODERATION_PROVIDER = env_str("MODERATION_PROVIDER", "").lower()
OPENAI_API_KEY = env_str("OPENAI_API_KEY")
OPENAI_MODERATION_MODEL = env_str("OPENAI_MODERATION_MODEL", "omni-moderation-latest")
OPENAI_MODERATION_URL = "https://api.openai.com/v1/moderations"

# ── Media delivery / thumbnails ───────────────────────────────────────
# Full-resolution originals/results live under MEDIA_DIR; small preview
# thumbnails are stored in SQLite so History does not download 120 MB 8K PNGs
# for every card.
THUMBNAIL_MAX_DIM = env_int("THUMBNAIL_MAX_DIM", 1280)
THUMBNAIL_UPLOAD_MAX_BYTES = 2 * 1024 * 1024

# ── OAuth providers ───────────────────────────────────────────────────
# Providers whose credentials are present can be hidden or rejected without
# deleting their env vars or code, e.g. OAUTH_DISABLED_PROVIDERS=facebook,instagram.
OAUTH_DISABLED_PROVIDERS = {
    item.strip().lower()
    for item in env_str("OAUTH_DISABLED_PROVIDERS").split(",")
    if item.strip()
}

OAUTH_PROVIDERS = {
    "google": {
        "label": "Google",
        "client_id_env": "GOOGLE_CLIENT_ID",
        "client_secret_env": "GOOGLE_CLIENT_SECRET",
    },
    "github": {
        "label": "GitHub",
        "client_id_env": "GITHUB_CLIENT_ID",
        "client_secret_env": "GITHUB_CLIENT_SECRET",
    },
    "x": {
        "label": "X",
        "client_id_env": "X_CLIENT_ID",
        "client_secret_env": "X_CLIENT_SECRET",
    },
    "tiktok": {
        "label": "TikTok",
        "client_id_env": "TIKTOK_CLIENT_KEY",
        "client_secret_env": "TIKTOK_CLIENT_SECRET",
    },
    "facebook": {
        "label": "Facebook",
        "client_id_env": "FACEBOOK_CLIENT_ID",
        "client_secret_env": "FACEBOOK_CLIENT_SECRET",
    },
    "instagram": {
        "label": "Instagram",
        "client_id_env": "INSTAGRAM_CLIENT_ID",
        "client_secret_env": "INSTAGRAM_CLIENT_SECRET",
    },
}


def oauth_credentials(provider: str) -> tuple[str, str] | None:
    meta = OAUTH_PROVIDERS.get(provider)
    if not meta or provider in OAUTH_DISABLED_PROVIDERS:
        return None
    client_id = env_str(meta["client_id_env"])
    client_secret = env_str(meta["client_secret_env"])
    if client_id and client_secret:
        return client_id, client_secret
    return None


def oauth_status() -> dict[str, bool]:
    return {name: oauth_credentials(name) is not None for name in OAUTH_PROVIDERS}


def public_base_url(request=None) -> str:
    if PUBLIC_BASE_URL:
        return PUBLIC_BASE_URL
    if request is not None:
        return request.url_root.rstrip("/")
    return f"http://127.0.0.1:{PORT}"


def admin_credentials() -> tuple[str, str]:
    return env_str("ADMIN_EMAIL").lower(), env_str("ADMIN_PASSWORD")


# ── SaaS mode / local auto-shutdown ───────────────────────────────────
# SAAS_MODE=1 (on): normal SaaS operation. Background jobs, polling and Stripe
#   webhooks keep running even when nobody has a browser tab open.
# SAAS_MODE=0 (off): local-only use. The server shuts down shortly after the
#   last browser tab closes (and after a 15-minute heartbeat crash fallback).
# Default is 1 (SaaS on) so a deployment never silently exits; set SAAS_MODE=0
# explicitly for local-only desktop use.
SAAS_MODE = env_str("SAAS_MODE", "1").lower() not in ("0", "false", "no", "off")


# ── Analytics ─────────────────────────────────────────────────────────
# Privacy-friendly, first-party event analytics (no cookies, no raw IPs and
# no third-party scripts). Set ANALYTICS_ENABLED=0 to disable collection.
ANALYTICS_ENABLED = env_str("ANALYTICS_ENABLED", "1").lower() not in (
    "0",
    "false",
    "no",
    "off",
)
ANALYTICS_EVENT_IP_LIMIT = env_int("ANALYTICS_EVENT_IP_LIMIT", 120)
ANALYTICS_EVENT_WINDOW_SECONDS = 60.0
ABUSE_EVENT_RETENTION_DAYS = env_int("ABUSE_EVENT_RETENTION_DAYS", 180)
ANALYTICS_EVENT_RETENTION_DAYS = env_int("ANALYTICS_EVENT_RETENTION_DAYS", 730)

# ── Transactional email (password reset / receipts) ───────────────────
SMTP_HOST = env_str("SMTP_HOST")
SMTP_PORT = env_int("SMTP_PORT", 587)
SMTP_USERNAME = env_str("SMTP_USERNAME")
SMTP_PASSWORD = env_str("SMTP_PASSWORD")
SMTP_FROM = env_str("SMTP_FROM")
SMTP_STARTTLS = env_str("SMTP_STARTTLS", "1").lower() not in ("0", "false", "no", "off")
SMTP_SSL = env_str("SMTP_SSL", "0").lower() in ("1", "true", "yes", "on")
EMAIL_ENABLED = bool(SMTP_HOST and SMTP_FROM)
PASSWORD_RESET_TTL_MINUTES = env_int("PASSWORD_RESET_TTL_MINUTES", 30)
# Email verification is active whenever SMTP is configured. When required for
# the free trial, unverified email/password accounts still sign in and can buy
# tokens, but must verify their address before spending free trial credits.
EMAIL_VERIFICATION_TTL_HOURS = env_int("EMAIL_VERIFICATION_TTL_HOURS", 48)
EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL = env_str(
    "EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL", "1"
).lower() not in ("0", "false", "no", "off")
CONTACT_EMAIL = (
    env_str("CONTACT_EMAIL")
    or env_str("ADMIN_EMAIL")
    or "support@8thfloorhq.com"
)


def token_price_display() -> str:
    """Human-friendly reference price (the cheapest per-token rate available)."""
    packs = topup_packs()
    if not packs:
        return "$0.00"
    best = min(packs, key=lambda p: p["unit_price_usd"])
    value = f"{best['unit_price_usd']:.3f}".rstrip("0")
    if value.endswith("."):
        value += "00"
    elif len(value.split(".")[1]) < 2:
        value += "0"
    return f"${value}"


def entry_pack() -> dict | None:
    packs = topup_packs()
    return packs[0] if packs else None


def image_cost_display() -> str:
    return f"${KIE_COST_PER_IMAGE_USD:.4f}".rstrip("0").rstrip(".")


assert topup_packs(), "At least one token pack must be configured"
