"""Optional Cloudflare Turnstile CAPTCHA verification.

Sign-up and free-trial generations require a Turnstile token when both
TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are configured. Without keys the
app stays fully functional (useful for local development and tests).
"""

import logging

import requests

import config

logger = logging.getLogger(__name__)

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def enabled() -> bool:
    return bool(config.TURNSTILE_SITE_KEY and config.TURNSTILE_SECRET_KEY)


def public_config() -> dict:
    is_enabled = enabled()
    return {
        "enabled": is_enabled,
        "provider": "turnstile" if is_enabled else None,
        "site_key": config.TURNSTILE_SITE_KEY if is_enabled else "",
    }


def verify_token(token: str | None, remote_ip: str | None = None) -> bool:
    """Validate a Turnstile token with Cloudflare. Fails closed if enabled."""
    if not enabled():
        return True
    token = (token or "").strip()
    if not token or len(token) > 4096:
        return False
    payload = {
        "secret": config.TURNSTILE_SECRET_KEY,
        "response": token,
    }
    if remote_ip:
        payload["remoteip"] = remote_ip
    try:
        resp = requests.post(SITEVERIFY_URL, data=payload, timeout=8)
        data = resp.json()
    except (requests.RequestException, ValueError):
        logger.warning("Turnstile verification request failed")
        return False
    if not isinstance(data, dict) or not data.get("success"):
        logger.info(
            "Turnstile rejected a token: %s",
            ",".join(str(e) for e in (data.get("error-codes") or [])) if isinstance(data, dict) else "bad response",
        )
        return False
    return True
