"""Free-trial abuse prevention.

Signals and persistent counters used to keep the free trial from being farmed
while leaving paid generations and token purchases untouched:

* Canonical email addresses (Gmail dots / ``+tag`` aliases deduplicated).
* Per-IP and per-device hashes for accounts and free-trial usage.
* Small subnet (/24 IPv4, /64 IPv6 for per-IP, /48 for daily subnet velocity).
* A persistent ``abuse_events`` ledger that survives account deletion.

Device fingerprints are computed in the browser from stable browser
characteristics and sent as a hex digest. The server hashes that digest again
with ``SECRET_KEY`` before storing it, so the database never contains the raw
client value. Like any client-side signal it can be spoofed by a determined
attacker; it is one layer on top of IP/subnet caps, email verification,
Turnstile and per-IP account limits.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import re
import time

import config

DEVICE_TOKEN_RE = re.compile(r"^[0-9a-f]{16,128}$")
_GMAIL_DOMAINS = {"gmail.com", "googlemail.com"}

SIGNUP_BLOCKED_MESSAGE = (
    "Free trial credits aren't available for this network or device, but you can "
    "still create an account and enhance images from $1. "
    "If you think this is a mistake, please contact support at support@8thfloorhq.com."
)
FREE_TRIAL_UNAVAILABLE_MESSAGE = (
    "The free trial isn't available for this account, device or network. "
    "You can still enhance images from $1. "
    "If you think this is a mistake, please contact support at support@8thfloorhq.com."
)


# ── Identity normalization ────────────────────────────────────────────
def canonical_email(email: str) -> str:
    """Return a canonical form used only for duplicate detection.

    Gmail ignores dots and everything after ``+`` in the local part. Other
    providers commonly ignore ``+tag`` suffixes as well. Dots are only removed
    for Gmail/Googlemail, because they are significant on most other domains.
    The original address is still stored and used for email delivery.
    """
    value = (email or "").strip().lower()
    if "@" not in value:
        return value
    local, domain = value.rsplit("@", 1)
    local = local.split("+", 1)[0]
    if domain in _GMAIL_DOMAINS:
        local = local.replace(".", "")
    return f"{local}@{domain}"


def hash_device_token(raw: object) -> str | None:
    """Validate a client device digest and return its server-side HMAC."""
    token = str(raw or "").strip().lower()
    if not DEVICE_TOKEN_RE.fullmatch(token):
        return None
    key = (config.SECRET_KEY or "8image-device-key").encode("utf-8")
    return hmac.new(
        key, b"8image-device-v1:" + token.encode("ascii"), hashlib.sha256
    ).hexdigest()


def client_ip(req) -> str:
    """Real client IP, preferring Cloudflare's header behind a trusted proxy.

    In production the app listens on localhost behind a Cloudflare Tunnel.
    Cloudflare sets ``CF-Connecting-IP`` at the edge (overwriting any client
    supplied value), so trusting it when both ``TRUST_PROXY`` and
    ``TRUST_CLOUDFLARE_IP`` are enabled avoids every visitor sharing the
    tunnel's loopback address even if ``X-Forwarded-For`` is absent. Deployments
    behind Nginx/Caddy or another proxy must set ``TRUST_CLOUDFLARE_IP=0`` (or
    make that proxy strip/overwrite ``CF-Connecting-IP``).
    """
    if config.trust_cloudflare_ip():
        cf_ip = str(req.headers.get("CF-Connecting-IP") or "").strip()
        if cf_ip:
            try:
                ipaddress.ip_address(cf_ip)
                return cf_ip
            except ValueError:
                pass
    return req.remote_addr or "unknown"


def normalize_ip(raw_ip: str | None) -> dict:
    """Normalize an IP for counter keys.

    IPv4 uses the exact address for per-IP limits and /24 for subnet velocity.
    IPv6 uses /64 for per-IP limits (subscribers usually control a /64, while
    /128 addresses rotate) and /48 for subnet velocity. Invalid/unknown values
    return ``None`` keys so callers can fail closed or skip cleanly.
    """
    raw = (raw_ip or "").strip()
    try:
        addr = ipaddress.ip_address(raw)
    except ValueError:
        return {"raw": raw or None, "ip_key": None, "subnet_key": None}
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    if isinstance(addr, ipaddress.IPv4Address):
        return {
            "raw": str(addr),
            "ip_key": str(addr),
            "subnet_key": str(ipaddress.ip_network(f"{addr}/24", strict=False)),
        }
    return {
        "raw": str(addr),
        "ip_key": str(ipaddress.ip_network(f"{addr}/64", strict=False)),
        "subnet_key": str(ipaddress.ip_network(f"{addr}/48", strict=False)),
    }


# ── Persistent event ledger ───────────────────────────────────────────
def _sum_events(
    conn, kind: str, scope: str, key: str | None, since_ts: float | None = None
) -> int:
    if not key:
        return 0
    sql = (
        "SELECT COALESCE(SUM(amount), 0) AS total FROM abuse_events "
        "WHERE kind = ? AND scope = ? AND key = ?"
    )
    params: list = [kind, scope, key]
    if since_ts is not None:
        sql += " AND ts >= ?"
        params.append(since_ts)
    return int(conn.execute(sql, params).fetchone()["total"] or 0)


def record_event(
    conn,
    kind: str,
    scope: str,
    key: str | None,
    *,
    amount: int = 1,
    ts: float | None = None,
    user_id: int | None = None,
    generation_id: str | None = None,
) -> None:
    key = str(key or "").strip()
    if not key or amount <= 0:
        return
    conn.execute(
        "INSERT INTO abuse_events (kind, scope, key, amount, user_id, generation_id, ts) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (
            kind,
            scope,
            key,
            int(amount),
            user_id,
            generation_id,
            ts if ts is not None else time.time(),
        ),
    )


def _budget_left(limit: int, used: int) -> int:
    if limit <= 0:  # 0 disables the limit
        return 10**9
    return max(0, limit - used)


def _rolling_window_start(ts: float) -> float:
    days = max(1, int(getattr(config, "ABUSE_ROLLING_WINDOW_DAYS", 30) or 30))
    return ts - days * 86400


# ── Signup admission ──────────────────────────────────────────────────
def signup_block_reason(
    conn, ip_info: dict, device_hash: str | None, ts: float | None = None
) -> str | None:
    """Return a private reason code when a new account is over a trial cap.

    Account creation is never refused on these signals; auth uses the reason
    only for logging/observability and to grant 0 free-trial credits.
    """
    ts = ts if ts is not None else time.time()
    window_start = _rolling_window_start(ts)
    ip_key = ip_info.get("ip_key")
    subnet_key = ip_info.get("subnet_key")
    if ip_key and config.SIGNUPS_PER_IP_LIMIT > 0:
        if (
            _sum_events(conn, "signup", "ip", ip_key, window_start)
            >= config.SIGNUPS_PER_IP_LIMIT
        ):
            return "ip_accounts"
    if subnet_key and config.SIGNUPS_PER_SUBNET_DAILY_LIMIT > 0:
        if (
            _sum_events(conn, "signup", "subnet", subnet_key, ts - 86400)
            >= config.SIGNUPS_PER_SUBNET_DAILY_LIMIT
        ):
            return "subnet_velocity"
    if device_hash:
        if config.SIGNUPS_PER_DEVICE_LIMIT > 0:
            if (
                _sum_events(conn, "signup", "device", device_hash, window_start)
                >= config.SIGNUPS_PER_DEVICE_LIMIT
            ):
                return "device_accounts"
    return None


def record_signup(
    conn,
    ip_info: dict,
    device_hash: str | None,
    *,
    ts: float | None = None,
    user_id: int | None = None,
) -> None:
    ts = ts if ts is not None else time.time()
    record_event(conn, "signup", "ip", ip_info.get("ip_key"), ts=ts, user_id=user_id)
    record_event(
        conn, "signup", "subnet", ip_info.get("subnet_key"), ts=ts, user_id=user_id
    )
    if device_hash:
        record_event(
            conn, "signup", "device", device_hash, ts=ts, user_id=user_id
        )


def grant_free_trial(
    conn,
    ip_info: dict,
    device_hash: str | None,
    *,
    ts: float | None = None,
    user_id: int | None = None,
) -> int:
    """Reserve and return free-trial credits for a new account.

    A device (and an IP) can only fund a limited number of free-trial credits
    within the rolling abuse window. Missing device tokens get no free credits,
    so leaving out the fingerprint cannot be used to bypass the device budget.
    """
    ts = ts if ts is not None else time.time()
    if config.FREE_GENERATIONS <= 0 or not device_hash:
        return 0
    ip_key = ip_info.get("ip_key")
    if not ip_key:
        return 0
    window_start = _rolling_window_start(ts)
    ip_used = _sum_events(conn, "trial_grant", "ip", ip_key, window_start)
    device_used = _sum_events(conn, "trial_grant", "device", device_hash, window_start)
    granted = min(
        int(config.FREE_GENERATIONS),
        _budget_left(config.FREE_TRIAL_IP_LIMIT, ip_used),
        _budget_left(config.FREE_TRIAL_DEVICE_LIMIT, device_used),
    )
    if granted > 0:
        record_event(
            conn,
            "trial_grant",
            "ip",
            ip_key,
            amount=granted,
            ts=ts,
            user_id=user_id,
        )
        record_event(
            conn,
            "trial_grant",
            "device",
            device_hash,
            amount=granted,
            ts=ts,
            user_id=user_id,
        )
    return int(granted)


# ── Free-trial generation admission ───────────────────────────────────
def free_trial_block_reason(
    conn,
    user,
    ip_info: dict,
    device_hash: str | None,
    *,
    ts: float | None = None,
) -> str | None:
    """Return a private reason code when free-trial credits may not be spent.

    Trial credits belong to the account and work from any browser or device.
    The per-IP/device rolling-window and /24 or /48 daily caps still apply.
    """
    ts = ts if ts is not None else time.time()
    window_start = _rolling_window_start(ts)
    if not device_hash:
        return "device_missing"
    ip_key = ip_info.get("ip_key")
    if not ip_key:
        return "ip_unknown"
    if config.FREE_TRIAL_IP_LIMIT > 0:
        if (
            _sum_events(conn, "free_gen", "ip", ip_key, window_start)
            >= config.FREE_TRIAL_IP_LIMIT
        ):
            return "ip_trial_limit"
    if config.FREE_TRIAL_DEVICE_LIMIT > 0:
        if (
            _sum_events(conn, "free_gen", "device", device_hash, window_start)
            >= config.FREE_TRIAL_DEVICE_LIMIT
        ):
            return "device_trial_limit"
    subnet_key = ip_info.get("subnet_key")
    if subnet_key and config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT > 0:
        if (
            _sum_events(conn, "free_gen", "subnet", subnet_key, ts - 86400)
            >= config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT
        ):
            return "subnet_velocity"
    return None


def bind_legacy_device(
    conn,
    user,
    ip_info: dict,
    device_hash: str,
    *,
    ts: float | None = None,
) -> None:
    """Bind a device to a pre-existing account that has no stored device yet.

    Accounts created before device tracking keep their credits, but the first
    free-trial generation binds them to a device and records the trial budget
    so the device/IP counters stay accurate.
    """
    ts = ts if ts is not None else time.time()
    user_id = int(user["id"])
    conn.execute(
        "UPDATE users SET signup_device = COALESCE(signup_device, ?) WHERE id = ?",
        (device_hash, user_id),
    )
    if _sum_events(conn, "trial_grant", "device", device_hash, _rolling_window_start(ts)) == 0:
        remaining = int(user["free_generations_remaining"] or 0)
        if remaining > 0:
            record_event(
                conn,
                "trial_grant",
                "device",
                device_hash,
                amount=remaining,
                ts=ts,
                user_id=user_id,
            )
            record_event(
                conn,
                "trial_grant",
                "ip",
                ip_info.get("ip_key"),
                amount=remaining,
                ts=ts,
                user_id=user_id,
            )


def record_free_trial_use(
    conn,
    ip_info: dict,
    device_hash: str | None,
    *,
    ts: float | None = None,
    user_id: int | None = None,
    generation_id: str | None = None,
) -> None:
    ts = ts if ts is not None else time.time()
    record_event(
        conn,
        "free_gen",
        "ip",
        ip_info.get("ip_key"),
        ts=ts,
        user_id=user_id,
        generation_id=generation_id,
    )
    record_event(
        conn,
        "free_gen",
        "subnet",
        ip_info.get("subnet_key"),
        ts=ts,
        user_id=user_id,
        generation_id=generation_id,
    )
    if device_hash:
        record_event(
            conn,
            "free_gen",
            "device",
            device_hash,
            ts=ts,
            user_id=user_id,
            generation_id=generation_id,
        )


def release_free_trial_use(conn, generation_id: str | None) -> None:
    """Undo a free-trial usage event when that generation is refunded.

    A failed free-trial generation restores the user's free credit; releasing
    its ledger rows keeps the per-IP/device/subnet trial caps in sync so the
    restored credit can actually be spent on a retry.
    """
    if not generation_id:
        return
    conn.execute(
        "DELETE FROM abuse_events WHERE kind = 'free_gen' AND generation_id = ?",
        (generation_id,),
    )
