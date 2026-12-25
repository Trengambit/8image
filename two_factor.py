"""TOTP (RFC 6238) two-factor authentication and recovery-code helpers.

Implemented with the Python standard library so admin 2FA does not add an
authentication dependency. QR rendering uses the optional `qrcode` package.
"""

import base64
import hashlib
import hmac
import io
import secrets
import struct
import time
from urllib.parse import quote, urlencode

import config

TOTP_PERIOD = 30
TOTP_DIGITS = 6
_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _decode_secret(secret: str) -> bytes:
    raw = (secret or "").strip().upper().replace(" ", "")
    padding = "=" * ((8 - len(raw) % 8) % 8)
    return base64.b32decode(raw + padding, casefold=True)


def step_for(timestamp: float | None = None) -> int:
    return int((time.time() if timestamp is None else timestamp) // TOTP_PERIOD)


def totp_code(secret: str, step: int) -> str:
    digest = hmac.new(_decode_secret(secret), struct.pack(">Q", int(step)), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(value % (10 ** TOTP_DIGITS)).zfill(TOTP_DIGITS)


def verify_totp(
    secret: str,
    code: str,
    *,
    last_step: int = 0,
    now: float | None = None,
) -> tuple[bool, int]:
    """Verify a 6-digit code within the configured clock window.

    Returns (ok, matched_step). A code whose step is <= last_step is rejected
    so an observed code cannot be replayed within its 30-second window.
    """
    code = "".join(ch for ch in str(code or "") if ch.isdigit())
    if not secret or len(code) != TOTP_DIGITS:
        return False, 0
    current = step_for(now)
    window = max(0, int(config.TOTP_WINDOW_STEPS))
    # Prefer the current step, then earlier steps, then the next step.
    candidates = [current]
    for offset in range(1, window + 1):
        candidates.extend([current - offset, current + offset])
    for step in candidates:
        if step < 0 or step <= int(last_step or 0):
            continue
        expected = totp_code(secret, step)
        if hmac.compare_digest(expected, code):
            return True, step
    return False, 0


def provisioning_uri(secret: str, account_email: str) -> str:
    label = quote(f"{config.TOTP_ISSUER}:{account_email}", safe="")
    params = urlencode(
        {
            "secret": secret,
            "issuer": config.TOTP_ISSUER,
            "algorithm": "SHA1",
            "digits": TOTP_DIGITS,
            "period": TOTP_PERIOD,
        }
    )
    return f"otpauth://totp/{label}?{params}"


def qr_data_url(uri: str) -> str | None:
    """Render an otpauth URI as a PNG data URL for the admin setup screen."""
    try:
        import qrcode
        from qrcode.constants import ERROR_CORRECT_M

        qr = qrcode.QRCode(
            version=None,
            error_correction=ERROR_CORRECT_M,
            box_size=6,
            border=2,
        )
        qr.add_data(uri)
        qr.make(fit=True)
        image = qr.make_image(fill_color="black", back_color="white")
        buf = io.BytesIO()
        image.save(buf, format="PNG")
        encoded = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/png;base64,{encoded}"
    except Exception:
        return None


def generate_recovery_codes(count: int | None = None) -> list[str]:
    total = config.RECOVERY_CODE_COUNT if count is None else count
    codes: list[str] = []
    for _ in range(total):
        raw = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(8))
        codes.append(f"{raw[:4]}-{raw[4:]}")
    return codes


def normalize_recovery_code(code: str) -> str:
    return "".join(ch for ch in str(code or "").upper() if ch.isalnum())


def hash_recovery_code(code: str) -> str:
    # Keyed with SECRET_KEY so recovery-code hashes in a leaked DB cannot be
    # brute-forced offline without the server secret.
    return hmac.new(
        config.SECRET_KEY.encode("utf-8"),
        normalize_recovery_code(code).encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
