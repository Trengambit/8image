"""Asynchronous generation pipeline, token charging, free trial rules, and history.

Flow:
1. POST /api/enhance validates the image, checks capacity and atomically
   reserves one unit of quota (paid token, free trial credit, or admin bypass).
2. The source image is uploaded to Kie.ai and a Nano Banana 3 task is created
   using a paced submission limiter (Kie limit: 20 new tasks / 10s).
3. A background poller watches every processing task and marks the row success
   or refunds quota on failure. For paid/admin generations, the poller also
   streams the full-resolution result to `MEDIA_DIR/temp` for the 14-day
   History window; free-trial results stay at Kie only.
4. 8image stores the Kie task ID, metadata, preview thumbnail and (for
   paid/admin rows) temporary local media paths. On view/download it serves
   the local master when present, otherwise resolves the task through Kie's
   recordInfo and streams it; free-trial watermarks are applied on the fly.
   Kie keeps task media for 14 days, so history access ends after 14 days.
"""

import base64
import io
import hashlib
import json
import logging
import math
import os
import random
import sqlite3
import threading
import time
import uuid
import warnings
import weakref
from collections import deque
from concurrent.futures import ThreadPoolExecutor

from flask import Blueprint, Response, jsonify, request, send_file, stream_with_context
from PIL import Image, ImageDraw, ImageFont, ImageOps
from werkzeug.utils import secure_filename

import auth
import abuse
import analytics
import captcha
import config
import db
import email_service
import kie_service
import moderation
import rate_limit
import showcase

logger = logging.getLogger(__name__)

generation_bp = Blueprint("generation", __name__, url_prefix="/api")

# ── Watermark configuration ───────────────────────────────────────────
WATERMARK_TEXT = "image.8thfloorhq.com"
WATERMARK_FONT_PATH = os.path.join(
    config.ASSETS_DIR, "fonts", "SpaceGrotesk-Variable.ttf"
)
WATERMARK_COLOR = (249, 115, 22)   # #f97316 (brand orange)
WATERMARK_OPACITY = 0.75
WATERMARK_WIDTH_RATIO = 0.30       # each repeated mark spans ~30% of image width
WATERMARK_GRID_COLS = 3
WATERMARK_MIN_ROWS = 4
WATERMARK_MAX_ROWS = 8

# Upload sanity limits checked from image headers before any full decode.
MAX_UPLOAD_PIXELS = 80_000_000
MAX_UPLOAD_DIMENSION = 20_000
IMAGE_TOO_LARGE_MESSAGE = (
    f"Image dimensions are too large. Maximum {MAX_UPLOAD_DIMENSION:,} px per side "
    f"and {MAX_UPLOAD_PIXELS // 1_000_000} megapixels."
)

IMAGE_SIGNATURES = (
    (b"\xff\xd8\xff", "image/jpeg", "jpg"),
    (b"\x89PNG\r\n\x1a\n", "image/png", "png"),
    (b"RIFF", "image/webp", "webp"),
)

HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heif", b"mif1", b"msf1"}
try:  # optional dependency; enables HEIC/HEIF uploads from iPhone photos
    from pillow_heif import register_heif_opener

    register_heif_opener()
    HEIF_SUPPORTED = True
except Exception:  # pragma: no cover - exercised only when dependency missing
    HEIF_SUPPORTED = False


# Captured at import time so lifecycle email dispatch can distinguish real SMTP
# configuration from tests that toggle EMAIL_ENABLED while mocking a sender.
_ORIG_SEND_EMAIL = email_service.send_email
_ORIG_SEND_ASYNC = email_service.send_async
_ORIG_READY_EMAIL = email_service.send_generation_ready_email
_ORIG_EXPIRY_EMAIL = email_service.send_expiry_reminder_email


def _email_dispatch_enabled() -> bool:
    """True when lifecycle emails may be sent (or are mocked in tests).

    Production requires EMAIL_ENABLED plus SMTP host/from (EMAIL_ENABLED is
    derived from those in config.py). Tests often set EMAIL_ENABLED=True and
    monkeypatch a sender without configuring SMTP; allow dispatch only when a
    mail helper has actually been replaced so no real SMTP connection is made.
    """
    if not config.EMAIL_ENABLED:
        return False
    if getattr(config, "SMTP_HOST", "") and getattr(config, "SMTP_FROM", ""):
        return True
    return (
        email_service.send_email is not _ORIG_SEND_EMAIL
        or email_service.send_async is not _ORIG_SEND_ASYNC
        or email_service.send_generation_ready_email is not _ORIG_READY_EMAIL
        or email_service.send_expiry_reminder_email is not _ORIG_EXPIRY_EMAIL
    )


# ── Helpers ───────────────────────────────────────────────────────────
def detect_image_type(raw: bytes):
    """Detect JPEG/PNG/WebP/HEIC and return (mime, ext)."""
    for signature, mime, ext in IMAGE_SIGNATURES:
        if raw.startswith(signature):
            if ext == "webp" and raw[8:12] != b"WEBP":
                continue
            return mime, ext
    if len(raw) >= 12 and raw[4:8] == b"ftyp" and raw[8:12] in HEIF_BRANDS:
        return "image/heic", "heic"
    return None, None


def prepare_upload_image(raw: bytes):
    """Validate an upload and convert HEIC/HEIF to PNG for Kie.

    Returns (raw_bytes, mime, ext, original_ext) or raises ValueError with a
    user-safe message. Only HEIC/HEIF is re-encoded; other formats are sent
    byte-for-byte.
    """
    mime, ext = detect_image_type(raw)
    if not mime:
        raise ValueError(
            "Unsupported image format. Please upload a JPEG, PNG, WebP, or HEIC image."
        )
    if ext != "heic":
        validate_image_dimensions(raw, mime)
        return raw, mime, ext, ext
    if not HEIF_SUPPORTED:
        raise ValueError(
            "HEIC/HEIF images aren't supported on this server yet. Please convert the photo to JPEG first."
        )
    validate_image_dimensions(raw, mime)
    try:
        with Image.open(io.BytesIO(raw)) as src:
            src.load()
            normalized = ImageOps.exif_transpose(src)
            if normalized.mode in ("RGBA", "LA", "P"):
                normalized = normalized.convert("RGBA")
            else:
                normalized = normalized.convert("RGB")
            buf = io.BytesIO()
            normalized.save(buf, format="PNG")
            converted = buf.getvalue()
    except Exception as exc:
        raise ValueError("That HEIC image could not be read. Please try another photo.") from exc
    return converted, "image/png", "png", "heic"


def validate_image_dimensions(raw: bytes, mime: str | None = None) -> tuple[int, int]:
    """Reject absurd dimensions / compressed bombs before full decompression.

    Uses Pillow's lazy header parsing only (no pixel decode), applies to JPEG,
    PNG, WebP and HEIC/HEIF. Returns (width, height) or raises ValueError with
    a user-safe message.
    """
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as probe:
                width, height = probe.size
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise ValueError(IMAGE_TOO_LARGE_MESSAGE) from exc
    except Exception as exc:
        raise ValueError(
            "That image could not be read. Please try another JPEG, PNG, WebP, or HEIC photo."
        ) from exc
    if width <= 0 or height <= 0:
        raise ValueError("That image has invalid dimensions.")
    if (
        width > MAX_UPLOAD_DIMENSION
        or height > MAX_UPLOAD_DIMENSION
        or width * height > MAX_UPLOAD_PIXELS
    ):
        raise ValueError(
            f"Image dimensions are too large ({width}×{height} px). "
            + IMAGE_TOO_LARGE_MESSAGE
        )
    return int(width), int(height)


def _load_watermark_font(size: int):
    font = ImageFont.truetype(WATERMARK_FONT_PATH, size)
    try:
        font.set_variation_by_axes([700])
    except Exception:
        pass
    return font


def _watermarked(base):
    """Return a copy of a PIL image with a tiled image.8thfloorhq.com watermark.

    Free-trial results are cropped and rotated client-side, so a single centred
    mark could be cropped away. The watermark is repeated in a staggered grid
    across the whole image instead. The mark is still drawn as alpha-blended
    text directly on RGB images (no extra full-size RGBA buffer) to keep 8K
    memory use and latency reasonable.
    """
    has_alpha = base.mode in ("RGBA", "LA", "PA") or (
        base.mode == "P" and "transparency" in base.info
    )
    if has_alpha:
        base = base.convert("RGBA")
        overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
    else:
        base = base.convert("RGB")
        overlay = None
        draw = ImageDraw.Draw(base, "RGBA")
    width, height = base.size
    target_width = width * WATERMARK_WIDTH_RATIO
    base_size = max(12, int(width * 0.25))
    font = _load_watermark_font(base_size)
    bbox = draw.textbbox((0, 0), WATERMARK_TEXT, font=font)
    measured_width = max(1, bbox[2] - bbox[0])
    font_size = max(10, int(base_size * target_width / measured_width))
    font = _load_watermark_font(font_size)

    bbox = draw.textbbox((0, 0), WATERMARK_TEXT, font=font)
    text_width = bbox[2] - bbox[0]
    text_height = bbox[3] - bbox[1]
    r, g, b = WATERMARK_COLOR
    alpha = int(255 * WATERMARK_OPACITY)

    def draw_mark(center_x: float, center_y: float) -> None:
        x = center_x - text_width / 2 - bbox[0]
        y = center_y - text_height / 2 - bbox[1]
        draw.text((x, y), WATERMARK_TEXT, font=font, fill=(r, g, b, alpha))

    cols = WATERMARK_GRID_COLS
    aspect = height / max(1, width)
    rows = max(
        WATERMARK_MIN_ROWS,
        min(WATERMARK_MAX_ROWS, int(round(WATERMARK_MIN_ROWS * max(1.0, aspect)))),
    )
    for row in range(rows):
        center_y = (row + 0.5) * height / rows
        if row % 2 == 0:
            # Even rows: 3 columns.
            for col in range(cols):
                draw_mark((col + 0.5) * width / cols, center_y)
        else:
            # Odd rows: staggered 2 marks, centred between the even-row marks.
            draw_mark(0.25 * width, center_y)
            draw_mark(0.75 * width, center_y)

    return Image.alpha_composite(base, overlay) if has_alpha else base


def apply_watermark(image_bytes: bytes) -> bytes:
    """Return a PNG with a large, centered, orange image.8thfloorhq.com watermark.

    Drawn on demand in memory (never saved). RGB images are watermarked
    directly with an alpha-blended text layer to avoid allocating two extra
    full-size RGBA buffers for 8K (65 MP) results.
    """
    with Image.open(io.BytesIO(image_bytes)) as src:
        src.load()
        result = _watermarked(src)
        buf = io.BytesIO()
        result.save(buf, format="PNG")
        return buf.getvalue()


def purge_legacy_local_images() -> int:
    """Remove flat result files left by the old ``DATA_DIR/generations`` layout.

    Current paid/admin masters live under ``MEDIA_DIR/temp`` and permanent
    public-gallery copies under ``MEDIA_DIR/showcase``. Successful legacy rows
    that have a Kie task ID keep working (from local media or Kie on demand);
    rows without a task ID can no longer be served and are marked expired.
    """
    removed = 0
    legacy_dir = config.LEGACY_GENERATIONS_DIR
    if os.path.isdir(legacy_dir):
        for name in os.listdir(legacy_dir):
            path = os.path.join(legacy_dir, name)
            if not os.path.isfile(path):
                continue
            if not name.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".tmp")):
                continue
            try:
                os.remove(path)
                removed += 1
            except OSError:
                logger.warning("Could not remove legacy local image %s", path)
        try:
            os.rmdir(legacy_dir)
        except OSError:
            pass
    try:
        with db.db_connection() as conn:
            with db.transaction(conn):
                cur = conn.execute(
                    """
                    UPDATE generations SET file_name = NULL, file_size = NULL, output_url = NULL
                    WHERE file_name IS NOT NULL OR file_size IS NOT NULL OR output_url IS NOT NULL
                    """
                )
                conn.execute(
                    """
                    UPDATE generations SET file_expired = 1
                    WHERE status = 'success' AND task_id IS NULL AND file_expired = 0
                    """
                )
    except Exception:
        logger.exception("Could not clean up legacy image references in the database")
        return removed
    if removed or cur.rowcount:
        logger.info(
            "Purged legacy local image storage (%d file(s) removed, %d row(s) cleared). "
            "Current media lives under MEDIA_DIR.",
            removed,
            cur.rowcount if cur else 0,
        )
    return removed


# ── Errors ────────────────────────────────────────────────────────────
class QuotaError(Exception):
    def __init__(self, message: str, code: str = "insufficient_tokens", status: int = 402):
        super().__init__(message)
        self.code = code
        self.status = status


class CapacityError(Exception):
    def __init__(self, message: str, code: str = "capacity_reached", status: int = 429):
        super().__init__(message)
        self.code = code
        self.status = status


class SubmissionError(Exception):
    pass


class BusyError(Exception):
    pass


# ── Kie submission pacing ─────────────────────────────────────────────
class SlidingWindowLimiter:
    """At most `limit` submissions per `window` seconds across all threads."""

    def __init__(self, limit: int, window: float):
        self.limit = max(1, int(limit))
        self.window = float(window)
        self._times: deque[float] = deque()
        self._lock = threading.Lock()

    def acquire(self, timeout: float = 25.0) -> None:
        deadline = time.monotonic() + timeout
        while True:
            now = time.monotonic()
            with self._lock:
                while self._times and now - self._times[0] >= self.window:
                    self._times.popleft()
                if len(self._times) < self.limit:
                    self._times.append(now)
                    return
                wait_for = self._times[0] + self.window - now
            if time.monotonic() + wait_for > deadline:
                raise BusyError("Server is at capacity right now. Please try again in a moment.")
            time.sleep(max(0.05, min(wait_for, 0.25)))

    def snapshot(self) -> dict:
        now = time.monotonic()
        with self._lock:
            while self._times and now - self._times[0] >= self.window:
                self._times.popleft()
            return {
                "window": self.window,
                "limit": self.limit,
                "used": len(self._times),
                "remaining": self.limit - len(self._times),
            }


_submit_limiter = SlidingWindowLimiter(
    config.KIE_SUBMIT_LIMIT, config.KIE_SUBMIT_WINDOW_SECONDS
)
_capacity_lock = threading.Lock()


def _friendly_kie_error(exc: kie_service.KieError) -> str:
    code = exc.code
    msg = str(exc)
    if code == 401:
        return "Kie.ai authentication failed — the server API key is invalid."
    if code == 402:
        return "The 8image Kie.ai account is out of credits. Please contact support."
    if code == 429:
        return "Kie.ai rate limit reached. Please try again shortly."
    if code == 433:
        return "The 8image Kie.ai API key spend cap was reached. Please contact support."
    if code == 455:
        return "Kie.ai is temporarily unavailable for maintenance. Please try again shortly."
    return msg


def _submit_with_retries(image_url: str) -> str:
    """Create a Kie task with official 429/500/455 backoff behaviour."""
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            _submit_limiter.acquire()
        except BusyError as exc:
            raise SubmissionError(str(exc)) from exc
        try:
            return kie_service.create_task(image_url)
        except kie_service.KieError as exc:
            last_error = exc
            if exc.code in (429, 500, 455) and attempt < 3:
                base = 2.5 if exc.code == 429 else 1.0
                delay = base * (2 ** attempt) * random.uniform(0.7, 1.3)
                logger.warning(
                    "Kie.ai createTask code=%s — retrying in %.1fs (attempt %d/4)",
                    exc.code,
                    delay,
                    attempt + 1,
                )
                time.sleep(delay)
                continue
            raise SubmissionError(_friendly_kie_error(exc)) from exc
    raise SubmissionError(_friendly_kie_error(last_error) if isinstance(last_error, kie_service.KieError) else "Kie.ai task could not be created.")


# ── Quota / generation persistence ────────────────────────────────────
def reserve_generation(
    conn: sqlite3.Connection,
    user_id: int,
    watermark_requested: bool,
    original_filename: str,
    client_ip: str | None = None,
    device_hash: str | None = None,
    idempotency_key: str | None = None,
) -> sqlite3.Row:
    """Atomically spend quota and insert a processing generation row.

    Priority: admin (unlimited) → paid token → free trial credit. Free trial
    generations always have the watermark forced on. Paid/admin generations
    default to watermark off and honour the requested toggle.
    """
    gen_id = uuid.uuid4().hex
    ts = time.time()
    ip_info = abuse.normalize_ip(client_ip)
    with db.transaction(conn):
        user = db.get_user_by_id(conn, user_id)
        if user is None or not user["is_active"]:
            raise QuotaError("Your account is not active.", "auth_required", 401)

        # Email verification gate for free trial credits. It applies only when
        # SMTP is configured so local/self-hosted instances without email keep
        # working; paid tokens and admin accounts are never gated.
        if (
            not user["is_admin"]
            and int(user["token_balance"]) <= 0
            and int(user["free_generations_remaining"]) > 0
            and config.EMAIL_ENABLED
            and config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL
            and not user["email_verified"]
        ):
            raise QuotaError(
                "Verify your email address to unlock your free trial enhancements. "
                "Check your inbox or resend the verification link from the banner above.",
                "email_verification_required",
                403,
            )

        # Persistent free-trial gates: device match, per-IP lifetime cap,
        # per-device lifetime cap and per-subnet rolling 24h velocity. Paid
        # tokens and admin accounts never hit any of these.
        trial_pending = (
            not user["is_admin"]
            and int(user["token_balance"]) <= 0
            and int(user["free_generations_remaining"]) > 0
        )
        if trial_pending:
            block_reason = abuse.free_trial_block_reason(
                conn, user, ip_info, device_hash, ts=ts
            )
            if block_reason:
                logger.warning(
                    "Free trial blocked: reason=%s user=%s ip=%s device=%s",
                    block_reason,
                    user_id,
                    client_ip,
                    bool(device_hash),
                )
                raise QuotaError(
                    abuse.FREE_TRIAL_UNAVAILABLE_MESSAGE,
                    "free_trial_unavailable",
                    403,
                )
            if device_hash and not user["signup_device"]:
                abuse.bind_legacy_device(conn, user, ip_info, device_hash, ts=ts)

        if user["is_admin"]:
            mode = "admin"
            charged = 0
            watermark = 0
        elif user["token_balance"] > 0:
            cur = conn.execute(
                "UPDATE users SET token_balance = token_balance - 1 "
                "WHERE id = ? AND token_balance > 0",
                (user_id,),
            )
            if cur.rowcount != 1:
                raise QuotaError("You are out of tokens. Top up to keep enhancing.", "insufficient_tokens", 402)
            mode = "paid"
            charged = 1
            watermark = 0
            new_balance = int(user["token_balance"]) - 1
            db.record_token_tx(
                conn,
                user_id,
                -1,
                "generation",
                reason="8K enhancement",
                generation_id=gen_id,
                balance_after=new_balance,
            )
        elif user["free_generations_remaining"] > 0:
            cur = conn.execute(
                "UPDATE users SET free_generations_remaining = free_generations_remaining - 1 "
                "WHERE id = ? AND free_generations_remaining > 0",
                (user_id,),
            )
            if cur.rowcount != 1:
                raise QuotaError("You are out of credits. Top up to keep enhancing.", "insufficient_tokens", 402)
            mode = "free"
            charged = 0
            watermark = 1  # Free trial images cannot remove the watermark.
            abuse.record_free_trial_use(
                conn,
                ip_info,
                device_hash,
                ts=ts,
                user_id=user_id,
                generation_id=gen_id,
            )
            db.record_token_tx(
                conn,
                user_id,
                0,
                "free_generation",
                reason="Free trial enhancement (watermark required)",
                generation_id=gen_id,
                balance_after=int(user["token_balance"]),
            )
        else:
            entry = config.entry_pack()
            entry_text = f"from ${entry['amount_usd']}" if entry else ""
            raise QuotaError(
                f"You are out of credits. Top up {entry_text} to keep enhancing.",
                "insufficient_tokens",
                402,
            )

        conn.execute(
            """
            INSERT INTO generations
                (id, user_id, status, mode, tokens_charged, watermark,
                 original_filename, ip, device_hash, idempotency_key,
                 created_at, created_ts)
            VALUES (?, ?, 'processing', ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                gen_id,
                user_id,
                mode,
                charged,
                watermark,
                original_filename[:200],
                client_ip,
                device_hash,
                idempotency_key,
                db.now_iso(ts),
                ts,
            ),
        )
        analytics.record_event(
            conn,
            "generation_started",
            user_id=user_id,
            meta={"mode": mode, "watermark": bool(watermark)},
        )
        return conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()


def mark_failed_and_refund(
    gen_id: str,
    error: str,
    *,
    moderation_status: str | None = None,
    moderation_reason: str | None = None,
) -> bool:
    """Mark a processing generation failed and restore its quota exactly once."""
    ts = time.time()
    try:
        with db.db_connection() as conn:
            with db.transaction(conn):
                gen = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
                if gen is None or gen["status"] != "processing":
                    return False
                # Admin generations keep `refunded` false for reporting clarity,
                # but the row still moves to failed.
                conn.execute(
                    """
                    UPDATE generations SET
                        status = 'failed', error = ?, finished_at = ?, finished_ts = ?,
                        duration_seconds = ?,
                        moderation_status = COALESCE(?, moderation_status),
                        moderation_reason = COALESCE(?, moderation_reason),
                        original_media_path = NULL, result_media_path = NULL,
                        media_expires_ts = NULL, media_deleted = 1
                    WHERE id = ? AND status = 'processing'
                    """,
                    (
                        (error or "Generation failed.")[:1000],
                        db.now_iso(ts),
                        ts,
                        max(0.0, ts - float(gen["created_ts"])),
                        moderation_status,
                        (moderation_reason or "")[:300] or None,
                        gen_id,
                    ),
                )
                analytics.record_event(
                    conn,
                    "generation_failed",
                    user_id=gen["user_id"],
                    meta={
                        "mode": gen["mode"],
                        "moderation_status": moderation_status or gen["moderation_status"] or "clear",
                    },
                )
                if gen["refunded"]:
                    return True
                if gen["mode"] == "paid" and int(gen["tokens_charged"]) > 0:
                    conn.execute(
                        "UPDATE users SET token_balance = token_balance + 1 WHERE id = ?",
                        (gen["user_id"],),
                    )
                    user = db.get_user_by_id(conn, gen["user_id"])
                    db.record_token_tx(
                        conn,
                        gen["user_id"],
                        1,
                        "refund",
                        reason="Generation failed — token refunded",
                        generation_id=gen_id,
                        balance_after=int(user["token_balance"]) if user else None,
                    )
                    conn.execute("UPDATE generations SET refunded = 1 WHERE id = ?", (gen_id,))
                elif gen["mode"] == "free":
                    conn.execute(
                        "UPDATE users SET free_generations_remaining = free_generations_remaining + 1 WHERE id = ?",
                        (gen["user_id"],),
                    )
                    # Release the per-IP/device/subnet trial counters recorded at
                    # reservation so the restored free credit can be retried.
                    abuse.release_free_trial_use(conn, gen_id)
                    user = db.get_user_by_id(conn, gen["user_id"])
                    db.record_token_tx(
                        conn,
                        gen["user_id"],
                        0,
                        "free_refund",
                        reason="Free trial generation failed — free credit restored",
                        generation_id=gen_id,
                        balance_after=int(user["token_balance"]) if user else None,
                    )
                    conn.execute("UPDATE generations SET refunded = 1 WHERE id = ?", (gen_id,))
                return True
    finally:
        # Failed generations never keep full-res temp files.
        try:
            with db.db_connection() as check_conn:
                failed = check_conn.execute(
                    "SELECT status FROM generations WHERE id = ?", (gen_id,)
                ).fetchone()
            if failed is not None and failed["status"] == "failed":
                showcase.delete_generation_temp(gen_id)
        except Exception:
            logger.debug("Could not clean temp files for failed generation %s", gen_id)


def mark_success(gen_id: str, credits_consumed, *, result_media_path: str | None = None) -> bool:
    """Mark the generation successful.

    Paid/admin results are saved to temporary media storage by the worker and
    passed as ``result_media_path``; free-trial results remain on Kie only.
    """
    ts = time.time()
    credits = float(credits_consumed) if credits_consumed else float(config.KIE_CREDITS_PER_IMAGE)
    cost_usd = round(credits * config.KIE_CREDIT_USD_VALUE, 6)
    media_expires_ts = (
        ts + max(1, int(config.HISTORY_RETENTION_DAYS)) * 86400
        if result_media_path
        else None
    )
    notify_email = None
    notify_name = ""
    notify_mode = ""
    notify_watermarked = False
    with db.db_connection() as conn:
        with db.transaction(conn):
            gen = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
            if gen is None or gen["status"] != "processing":
                return False
            conn.execute(
                """
                UPDATE generations SET
                    status = 'success', output_url = NULL, file_name = NULL, file_size = NULL,
                    error = NULL, finished_at = ?, finished_ts = ?, duration_seconds = ?,
                    credits_consumed = ?, cost_usd = ?,
                    result_media_path = COALESCE(?, result_media_path),
                    media_expires_ts = COALESCE(?, media_expires_ts),
                    media_deleted = 0, file_expired = 0
                WHERE id = ? AND status = 'processing'
                """,
                (
                    db.now_iso(ts),
                    ts,
                    max(0.0, ts - float(gen["created_ts"])),
                    credits,
                    cost_usd,
                    result_media_path,
                    media_expires_ts,
                    gen_id,
                ),
            )
            analytics.record_event(
                conn,
                "generation_succeeded",
                user_id=gen["user_id"],
                meta={"mode": gen["mode"]},
            )
            user = db.get_user_by_id(conn, gen["user_id"])
            if user is not None and _email_dispatch_enabled():
                user_email = str(user["email"] or "")
                if user_email and not user_email.endswith("@oauth.local"):
                    notify_email = user_email
                    notify_name = user["name"] or ""
                    notify_mode = gen["mode"]
                    notify_watermarked = bool(gen["watermark"])
    if notify_email:
        try:
            email_service.send_async(
                email_service.send_generation_ready_email,
                notify_email,
                name=notify_name,
                generation_id=gen_id,
                mode=notify_mode,
                watermarked=notify_watermarked,
                retention_days=config.HISTORY_RETENTION_DAYS,
            )
        except Exception:
            logger.exception("Could not queue ready email for generation %s", gen_id)
    return True


def serialize_generation(row, *, include_admin: bool = False, user=None, conn=None) -> dict:
    now = time.time()
    retention_seconds = config.HISTORY_RETENTION_DAYS * 86400
    finished_ts = float(row["finished_ts"]) if row["finished_ts"] else None
    expired = bool(row["file_expired"])
    if row["status"] == "success":
        if not row["task_id"]:
            expired = True
        elif finished_ts is not None and now - finished_ts > retention_seconds:
            expired = True
    expires_at = None
    if row["status"] == "success" and row["task_id"] and finished_ts is not None:
        expires_at = db.now_iso(finished_ts + retention_seconds)
    file_available = bool(row["status"] == "success" and row["task_id"] and not expired)
    keys = row.keys()
    original_path = row["original_media_path"] if "original_media_path" in keys else None
    original_abs = showcase.safe_media_path(original_path)
    original_available = bool(original_abs and os.path.isfile(original_abs))
    result_path = row["result_media_path"] if "result_media_path" in keys else None
    result_abs = showcase.safe_media_path(result_path)
    result_width, result_height = (
        showcase.image_dimensions(result_abs) if result_abs and os.path.isfile(result_abs) else (0, 0)
    )
    showcase_info = {
        "eligible": False,
        "status": None,
        "entry_id": None,
        "reason": None,
        "expires_at": db.now_iso(float(row["media_expires_ts"]))
        if "media_expires_ts" in row.keys() and row["media_expires_ts"]
        else None,
    }
    if conn is not None and user is not None:
        showcase_info = showcase.showcase_info_for_generation(conn, user, row)
    elif conn is not None and "id" in row.keys():
        entry = conn.execute(
            "SELECT id, status FROM showcase_entries WHERE generation_id = ?",
            (row["id"],),
        ).fetchone()
        if entry is not None:
            showcase_info["status"] = entry["status"]
            showcase_info["entry_id"] = entry["id"]
            showcase_info["reason"] = "already_submitted"
    payload = {
        "id": row["id"],
        "status": row["status"],
        "mode": row["mode"],
        "watermark": bool(row["watermark"]),
        "tokens_charged": int(row["tokens_charged"]),
        "refunded": bool(row["refunded"]),
        "original_filename": row["original_filename"],
        "created_at": row["created_at"],
        "finished_at": row["finished_at"],
        "duration_seconds": row["duration_seconds"],
        "error": row["error"],
        "file_available": file_available,
        "file_expired": expired,
        "file_size": None,
        "expires_at": expires_at,
        "file_url": f"/api/generations/{row['id']}/file" if file_available else None,
        "download_url": f"/api/generations/{row['id']}/file?download=1" if file_available else None,
        "thumb_url": f"/api/generations/{row['id']}/thumb" if file_available else None,
        "direct_available": bool(file_available and not row["watermark"]),
        "original_available": original_available,
        "original_url": f"/api/generations/{row['id']}/original" if original_available else None,
        "original_download_url": (
            f"/api/generations/{row['id']}/original?download=1"
            if original_available
            else None
        ),
        "compare_available": bool(file_available and original_available),
        "result_width": result_width or None,
        "result_height": result_height or None,
        "moderation_status": row["moderation_status"] or "clear",
        "showcase": showcase_info,
    }
    if include_admin:
        payload.update(
            {
                "user_id": row["user_id"],
                "user_email": row["user_email"] if "user_email" in keys else None,
                "task_id": row["task_id"],
                "credits_consumed": row["credits_consumed"],
                "cost_usd": row["cost_usd"],
                "moderation_reason": row["moderation_reason"],
            }
        )
    return payload


def serialize_edit(row, *, master=None) -> dict:
    watermark_cfg = None
    keys = row.keys()
    if "watermark_config" in keys and row["watermark_config"]:
        try:
            watermark_cfg = showcase.normalize_watermark_config(
                json.loads(row["watermark_config"])
            )
        except Exception:
            watermark_cfg = None
    finalized_at = (
        row["finalized_at"] if "finalized_at" in keys and row["finalized_at"] else None
    )
    crop = {
        "x": float(row["crop_x"]),
        "y": float(row["crop_y"]),
        "w": float(row["crop_w"]),
        "h": float(row["crop_h"]),
    }
    out_w, out_h = int(row["out_w"]), int(row["out_h"])
    # Old rows can still store social-media target sizes. Use the actual
    # master metadata already read for this photo without touching the row.
    if master and master["result_width"] and master["result_height"]:
        out_w, out_h = showcase.native_crop_dimensions(
            master["result_width"], master["result_height"], crop, validate=False
        )
    return {
        "id": row["id"],
        "generation_id": row["generation_id"],
        "revision": showcase.edit_revision(row),
        "label": row["label"],
        "preset_id": row["preset_id"],
        "rotation": float(row["rotation"]),
        "crop": crop,
        "out_w": out_w,
        "out_h": out_h,
        "pan_x": float(row["pan_x"] or 0) if "pan_x" in keys else 0.0,
        "pan_y": float(row["pan_y"] or 0) if "pan_y" in keys else 0.0,
        "zoom": float(row["zoom"]) if "zoom" in keys and row["zoom"] is not None else 1.0,
        "tilt": float(row["tilt"]) if "tilt" in keys and row["tilt"] is not None else 0.0,
        "tilt_side": (
            float(row["tilt_side"])
            if "tilt_side" in keys and row["tilt_side"] is not None
            else 0.0
        ),
        "export_mode": "max",
        "watermark_config": watermark_cfg,
        "finalized": bool(finalized_at),
        "finalized_at": finalized_at,
        "created_at": row["created_at"],
    }


def _saved_edit_bake_payload(edit_row) -> dict:
    """Build the bake payload for a saved ``generation_edits`` row.

    The creator's final download renders the finalized saved recipe (geometry
    plus the row's own watermark/branding), never a request body. Unbranded,
    the same geometry is what the public gallery's ``edited`` version shows.
    """
    keys = edit_row.keys()
    wm_cfg = None
    if "watermark_config" in keys and edit_row["watermark_config"]:
        try:
            wm_cfg = showcase.normalize_watermark_config(
                json.loads(edit_row["watermark_config"])
            )
        except Exception:
            wm_cfg = None
    return {
        "crop": {
            "x": float(edit_row["crop_x"]),
            "y": float(edit_row["crop_y"]),
            "w": float(edit_row["crop_w"]),
            "h": float(edit_row["crop_h"]),
        },
        "rotation": float(edit_row["rotation"]),
        "pan_x": float(edit_row["pan_x"] or 0) if "pan_x" in keys else 0.0,
        "pan_y": float(edit_row["pan_y"] or 0) if "pan_y" in keys else 0.0,
        "zoom": (
            float(edit_row["zoom"])
            if "zoom" in keys and edit_row["zoom"] is not None
            else 1.0
        ),
        "tilt": (
            float(edit_row["tilt"])
            if "tilt" in keys and edit_row["tilt"] is not None
            else 0.0
        ),
        "tilt_side": (
            float(edit_row["tilt_side"])
            if "tilt_side" in keys and edit_row["tilt_side"] is not None
            else 0.0
        ),
        "out_w": int(edit_row["out_w"]),
        "out_h": int(edit_row["out_h"]),
        "preset_id": edit_row["preset_id"] or "original",
        "export_mode": "max",
        "label": edit_row["label"] or "",
        "watermark": wm_cfg if wm_cfg and wm_cfg.get("enabled") else None,
    }


def _edits_map(conn: sqlite3.Connection, items: list[dict]) -> dict[str, list[dict]]:
    masters = {item["id"]: item for item in items}
    generation_ids = list(masters)
    if not generation_ids:
        return {}
    placeholders = ",".join("?" for _ in generation_ids)
    rows = conn.execute(
        f"""
        SELECT e.* FROM generation_edits e
        JOIN generations g ON g.id = e.generation_id
        WHERE e.generation_id IN ({placeholders}) AND g.mode != 'free'
        ORDER BY e.created_ts ASC, e.id ASC
        """,
        generation_ids,
    ).fetchall()
    result: dict[str, list[dict]] = {}
    for row in rows:
        gen_id = row["generation_id"]
        result.setdefault(gen_id, []).append(serialize_edit(row, master=masters[gen_id]))
    return result


# ── Kie result lookup and local full-resolution masters ───────────────
class ResultUnavailableError(Exception):
    def __init__(self, message: str, *, expired: bool = False, status: int = 502):
        super().__init__(message)
        self.expired = expired
        self.status = status


_RESULT_URL_TTL_SECONDS = 240
_RESULT_URL_CACHE_MAX = 256
_result_url_cache: dict[str, tuple[float, str]] = {}
_result_url_lock = threading.Lock()


def _remember_result_url(task_id: str, url: str) -> None:
    now = time.time()
    with _result_url_lock:
        _result_url_cache[task_id] = (now, url)
        if len(_result_url_cache) > _RESULT_URL_CACHE_MAX:
            for key, (saved_at, _url) in list(_result_url_cache.items()):
                if now - saved_at > _RESULT_URL_TTL_SECONDS:
                    _result_url_cache.pop(key, None)
            while len(_result_url_cache) > _RESULT_URL_CACHE_MAX:
                oldest = min(_result_url_cache, key=lambda key: _result_url_cache[key][0])
                _result_url_cache.pop(oldest, None)


def _forget_result_url(task_id: str) -> None:
    with _result_url_lock:
        _result_url_cache.pop(task_id, None)


def _resolve_result_url(task_id: str, *, force: bool = False) -> str:
    """Return a fresh-enough Kie result URL for a task ID, using recordInfo.

    The resolved URL is kept in a small in-memory cache for a few minutes to
    avoid hammering recordInfo; it is never written to the database or disk.
    Paid/admin full-resolution files are stored separately under MEDIA_DIR.
    """
    now = time.time()
    if not force:
        with _result_url_lock:
            cached = _result_url_cache.get(task_id)
        if cached and now - cached[0] < _RESULT_URL_TTL_SECONDS:
            return cached[1]
    try:
        task = kie_service.get_task(task_id)
    except kie_service.KieError as exc:
        if exc.code in (404, 422):
            raise ResultUnavailableError(
                "This image is no longer available at Kie.ai. Images are kept for 14 days.",
                expired=True,
                status=410,
            ) from exc
        if exc.code == 429:
            raise ResultUnavailableError(
                "Kie.ai is rate limiting image lookups right now. Please try again in a moment.",
                status=503,
            ) from exc
        logger.warning("Kie recordInfo failed for task %s: %s", task_id, exc)
        raise ResultUnavailableError(
            "Could not reach Kie.ai to retrieve this image. Please try again shortly."
        ) from exc

    state = str(task.get("state") or "").lower()
    if state == "fail":
        raise ResultUnavailableError(
            "Kie.ai reports this generation failed.", expired=True, status=410
        )
    if state != "success":
        raise ResultUnavailableError(
            "This generation is still processing. Please try again in a moment.", status=409
        )
    url = kie_service.extract_result_url(task)
    if not url:
        raise ResultUnavailableError(
            "Kie.ai did not return an image for this task. It may have expired."
        )
    _remember_result_url(task_id, url)
    return url


def _mark_file_expired(gen_id: str) -> None:
    with db.db_connection() as conn:
        with db.transaction(conn):
            conn.execute(
                """
                UPDATE generations SET file_expired = 1,
                    original_media_path = NULL, result_media_path = NULL,
                    media_expires_ts = NULL, media_deleted = 1
                WHERE id = ?
                """,
                (gen_id,),
            )
            conn.execute(
                "DELETE FROM generation_thumbnails WHERE generation_id = ?", (gen_id,)
            )
    showcase.delete_generation_temp(gen_id)


def purge_free_trial_edits(conn: sqlite3.Connection) -> int:
    """Delete saved edit recipes belonging to watermarked free-trial rows."""
    with db.transaction(conn):
        cur = conn.execute(
            """
            DELETE FROM generation_edits
            WHERE generation_id IN (
                SELECT id FROM generations WHERE mode = 'free'
            )
            """
        )
    return max(0, int(cur.rowcount or 0))


def sweep_orphan_temp_dirs(
    now: float | None = None, safe_age_seconds: float = 3600.0
) -> int:
    """Remove old temporary generation directories not owned by a live row.

    A directory is protected while its generation is still processing and
    recent, or while it is a successful paid/admin row whose temporary media
    has not expired. Everything else is an orphan caused by crashes, timeout
    races or legacy cleanup gaps and is removed once it is older than the safe
    age (default 1 hour). Active directories are never touched.
    """
    now = now if now is not None else time.time()
    safe_age = max(0.0, float(safe_age_seconds))
    # Do not call showcase.media_root() here: it creates MEDIA_DIR, while this
    # sweep must be a read-only no-op when the media volume is absent/unmounted.
    temp_root = os.path.join(
        os.path.abspath(config.MEDIA_DIR), config.TEMP_MEDIA_DIR_NAME
    )
    if not os.path.isdir(temp_root):
        return 0
    try:
        with os.scandir(temp_root) as children:
            entries = list(children)
    except OSError:
        logger.exception("Could not scan temporary media directory")
        return 0
    if not entries:
        return 0
    try:
        with db.db_connection() as conn:
            rows = conn.execute(
                """
                SELECT id, status, created_ts, finished_ts, file_expired,
                       media_deleted, media_expires_ts,
                       original_media_path, result_media_path
                FROM generations
                """
            ).fetchall()
    except Exception:
        logger.exception("Could not load generations for orphan temp sweep")
        return 0
    if not rows:
        # Temporary directories exist but the database has no generation rows
        # at all: likely a wrong/empty DB or an unmounted media volume. Skipping
        # avoids deleting another dataset's files; rows are never purged, so a
        # healthy database always has at least one row once it has media.
        logger.warning(
            "Skipping orphan temporary media sweep: %d item%s exist in the "
            "temporary media directory but the database has no generation rows "
            "to validate ownership",
            len(entries),
            "" if len(entries) == 1 else "s",
        )
        return 0

    retention_seconds = max(1, int(config.HISTORY_RETENTION_DAYS)) * 86400
    timeout_grace = max(3600.0, float(config.GENERATION_TIMEOUT_SECONDS) + 300.0)
    protected: set[str] = set()
    for row in rows:
        status = str(row["status"] or "")
        if status == "processing":
            created = float(row["created_ts"] or 0)
            if now - created <= max(safe_age, timeout_grace):
                protected.add(row["id"])
        elif status == "success":
            if row["file_expired"] or row["media_deleted"]:
                continue
            if not (row["original_media_path"] or row["result_media_path"]):
                continue
            expires = row["media_expires_ts"]
            if expires is not None:
                if float(expires) > now:
                    protected.add(row["id"])
            else:
                finished = row["finished_ts"]
                ref_ts = float(finished or row["created_ts"] or 0)
                if now - ref_ts <= retention_seconds:
                    protected.add(row["id"])

    removed = 0
    for entry in entries:
        try:
            if not entry.is_dir(follow_symlinks=False):
                continue
        except OSError:
            continue
        gen_id = entry.name
        if gen_id in protected:
            continue
        safe_id = "".join(ch for ch in gen_id if ch.isalnum() or ch in "-_")
        if not safe_id or safe_id != gen_id:
            continue
        latest = 0.0
        try:
            latest = entry.stat(follow_symlinks=False).st_mtime
        except OSError:
            continue
        try:
            with os.scandir(entry.path) as children:
                for child in children:
                    try:
                        latest = max(latest, child.stat(follow_symlinks=False).st_mtime)
                    except OSError:
                        pass
        except OSError:
            pass
        if now - latest < safe_age:
            continue
        showcase.delete_generation_temp(gen_id)
        removed += 1
    if removed:
        logger.info(
            "Swept %d orphan temporary generation director%s.",
            removed,
            "y" if removed == 1 else "ies",
        )
    return removed


def send_expiry_reminders(
    conn: sqlite3.Connection,
    *,
    now: float | None = None,
    window_seconds: float = 48 * 3600,
) -> int:
    """Email one reminder for successful paid/admin rows expiring soon.

    Sets ``expiry_reminder_sent = 1`` only when the sender returns True, so a
    transient SMTP failure is retried on the next worker pass. The column is
    added by db._migrate; if an older database is opened before migration this
    exits gracefully instead of raising.
    """
    if not _email_dispatch_enabled():
        return 0
    now = now if now is not None else time.time()
    window = max(0.0, float(window_seconds))
    try:
        columns = {
            row["name"] for row in conn.execute("PRAGMA table_info(generations)").fetchall()
        }
    except Exception:
        logger.exception("Could not inspect generations columns for expiry reminders")
        return 0
    if "expiry_reminder_sent" not in columns:
        logger.debug("Expiry reminders skipped: expiry_reminder_sent column not migrated yet")
        return 0
    try:
        rows = conn.execute(
            """
            SELECT g.id, g.media_expires_ts,
                   u.email AS user_email, u.name AS user_name
            FROM generations g
            JOIN users u ON u.id = g.user_id
            WHERE g.status = 'success'
              AND g.mode IN ('paid', 'admin')
              AND g.expiry_reminder_sent = 0
              AND g.file_expired = 0
              AND g.media_deleted = 0
              AND g.media_expires_ts IS NOT NULL
              AND g.media_expires_ts > ?
              AND g.media_expires_ts <= ?
              AND u.email IS NOT NULL
              AND u.email <> ''
              AND u.email NOT LIKE '%@oauth.local'
            ORDER BY g.media_expires_ts ASC
            LIMIT 100
            """,
            (now, now + window),
        ).fetchall()
    except sqlite3.OperationalError:
        logger.info("Expiry reminders skipped: schema is not ready")
        return 0
    sent = 0
    for row in rows:
        email_addr = str(row["user_email"] or "").strip()
        if not email_addr or email_addr.endswith("@oauth.local"):
            continue
        expires_ts = float(row["media_expires_ts"])
        hours_left = max(1, int(math.ceil((expires_ts - now) / 3600.0)))
        try:
            delivered = email_service.send_expiry_reminder_email(
                email_addr,
                name=row["user_name"] or "",
                generation_id=row["id"],
                hours_left=hours_left,
                retention_days=config.HISTORY_RETENTION_DAYS,
            )
        except Exception:
            logger.exception("Could not send expiry reminder for generation %s", row["id"])
            continue
        if not delivered:
            logger.warning(
                "Expiry reminder not delivered for generation %s; will retry", row["id"]
            )
            continue
        try:
            with db.transaction(conn):
                conn.execute(
                    "UPDATE generations SET expiry_reminder_sent = 1 WHERE id = ?",
                    (row["id"],),
                )
        except Exception:
            logger.exception(
                "Expiry reminder sent but flag update failed for generation %s", row["id"]
            )
            continue
        sent += 1
    if sent:
        logger.info("Sent %d expiry reminder email(s).", sent)
    return sent


# ── Background polling worker ─────────────────────────────────────────
class GenerationWorker:
    def __init__(self):
        self._lock = threading.Lock()
        self._started = False
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._pool: ThreadPoolExecutor | None = None
        self._inflight: set[str] = set()
        self._submitting: set[str] = set()
        self._inflight_lock = threading.Lock()
        self._last_cleanup = 0.0
        self._last_orphan_sweep = 0.0
        self._last_expiry_reminders = 0.0

    def start(self) -> None:
        with self._lock:
            if self._started:
                return
            self._started = True
            self._stop.clear()
            self._pool = ThreadPoolExecutor(
                max_workers=max(1, config.POLL_WORKERS),
                thread_name_prefix="8image-poll",
            )
            self._thread = threading.Thread(
                target=self._loop, name="8image-worker", daemon=True
            )
            self._thread.start()
            logger.info(
                "Generation worker started (poll every %.1fs, %s poll workers, timeout %ss).",
                config.POLL_INTERVAL_SECONDS,
                config.POLL_WORKERS,
                config.GENERATION_TIMEOUT_SECONDS,
            )

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)
        if self._pool:
            self._pool.shutdown(wait=False, cancel_futures=True)
        self._started = False

    def _loop(self) -> None:
        try:
            self.recover_orphans()
            self._cleanup_expired(force=True)
        except Exception:
            logger.exception("Worker startup recovery failed")
        try:
            self._sweep_orphans(force=True)
        except Exception:
            logger.exception("Worker startup orphan temp sweep failed")
        try:
            self._send_expiry_reminders(force=True)
        except Exception:
            logger.exception("Worker startup expiry reminder sweep failed")
        while not self._stop.is_set():
            try:
                self._tick()
            except Exception:
                logger.exception("Generation worker tick failed")
            self._stop.wait(max(0.1, config.POLL_INTERVAL_SECONDS))

    def recover_orphans(self) -> None:
        """Fail rows that lost their stored upload; keep ones ready to submit.

        Enhance now returns before the Kie upload/createTask step. Rows with a
        stored original file are picked up by the normal tick loop, so a restart
        during upload does not lose (or double-charge) the user's image.
        """
        with db.db_connection() as conn:
            rows = conn.execute(
                """
                SELECT id, original_media_path, created_ts FROM generations
                WHERE status = 'processing' AND task_id IS NULL
                """
            ).fetchall()
        now = time.time()
        for row in rows:
            abs_orig = showcase.safe_media_path(row["original_media_path"])
            if not abs_orig or not os.path.isfile(abs_orig):
                # A request may still be writing the upload right now; only
                # fail rows that have been stuck without a file for a while.
                if now - float(row["created_ts"] or 0) < 30:
                    continue
                logger.warning(
                    "Recovering orphaned generation %s (upload lost before Kie submit)",
                    row["id"],
                )
                mark_failed_and_refund(
                    row["id"],
                    "Generation was interrupted before it started. Your credit was restored.",
                )

    def _cleanup_expired(self, force: bool = False) -> None:
        days = config.HISTORY_RETENTION_DAYS
        if days <= 0:
            return
        now = time.time()
        if not force and now - self._last_cleanup < 6 * 3600:
            return
        self._last_cleanup = now
        cutoff = now - days * 86400
        expired = 0
        with db.db_connection() as conn:
            try:
                purged_edits = purge_free_trial_edits(conn)
                if purged_edits:
                    logger.info(
                        "Retention: removed %d saved edit(s) belonging to free-trial images.",
                        purged_edits,
                    )
            except Exception:
                logger.exception("Could not purge saved edits for free-trial generations")
            try:
                temp_healthy, temp_reason = showcase.temp_media_storage_health(conn)
            except Exception:
                temp_healthy = False
                temp_reason = "could not verify temporary media storage health"
                logger.exception("Could not verify temporary media storage health")
            if not temp_healthy:
                # Keep DB media pointers and expiry metadata untouched while
                # MEDIA_DIR/temp looks missing, empty or unmounted: the files
                # may simply be unavailable, not gone. Age-based History
                # expiry still hides these rows dynamically.
                logger.warning(
                    "Retention: skipping temporary media cleanup because %s",
                    temp_reason,
                )
                return
            try:
                temp_removed = showcase.cleanup_generation_temp_files(conn, now=now)
                if temp_removed:
                    logger.info(
                        "Retention: removed temporary full-res media for %d generation(s).",
                        temp_removed,
                    )
            except Exception:
                logger.exception("Could not clean temporary generation media")
            rows = conn.execute(
                """
                SELECT id FROM generations
                WHERE status = 'success' AND file_expired = 0
                  AND (task_id IS NULL OR finished_ts IS NULL OR finished_ts < ?)
                """,
                (cutoff,),
            ).fetchall()
            for row in rows:
                with db.transaction(conn):
                    conn.execute(
                        """
                        UPDATE generations SET file_expired = 1,
                            original_media_path = NULL, result_media_path = NULL,
                            media_expires_ts = NULL, media_deleted = 1
                        WHERE id = ?
                        """,
                        (row["id"],),
                    )
                    conn.execute(
                        "DELETE FROM generation_thumbnails WHERE generation_id = ?",
                        (row["id"],),
                    )
                showcase.delete_generation_temp(row["id"])
                expired += 1
        if expired:
            logger.info(
                "Retention: marked %d generation(s) older than %d days as expired "
                "(metadata kept for accounting; temporary media deleted).",
                expired,
                days,
            )

    def _sweep_orphans(self, force: bool = False) -> None:
        now = time.time()
        if not force and now - self._last_orphan_sweep < 600:
            return
        self._last_orphan_sweep = now
        sweep_orphan_temp_dirs(now=now)

    def _send_expiry_reminders(self, force: bool = False) -> None:
        now = time.time()
        if not force and now - self._last_expiry_reminders < 1800:
            return
        self._last_expiry_reminders = now
        with db.db_connection() as conn:
            send_expiry_reminders(conn, now=now)

    def _tick(self) -> None:
        now = time.time()
        timeout = max(5, config.GENERATION_TIMEOUT_SECONDS)
        with db.db_connection() as conn:
            rows = conn.execute(
                """
                SELECT id, task_id, created_ts, original_media_path
                FROM generations WHERE status = 'processing'
                """
            ).fetchall()

        for row in rows:
            if now - float(row["created_ts"]) > timeout:
                logger.warning("Generation %s timed out after %ss", row["id"], timeout)
                mark_failed_and_refund(
                    row["id"],
                    "Generation timed out. Your credit was restored automatically.",
                )
                continue
            task_id = row["task_id"]
            if not task_id:
                abs_orig = showcase.safe_media_path(row["original_media_path"])
                if not abs_orig or not os.path.isfile(abs_orig):
                    # The enhance request may still be storing the original;
                    # give it a short grace period before declaring it lost.
                    if now - float(row["created_ts"] or 0) > 30:
                        mark_failed_and_refund(
                            row["id"],
                            "Your photo could not be queued. Your credit was restored.",
                        )
                    continue
                with self._inflight_lock:
                    if row["id"] in self._submitting:
                        continue
                    self._submitting.add(row["id"])
                assert self._pool is not None
                self._pool.submit(self._submit_one, row["id"])
                continue
            with self._inflight_lock:
                if task_id in self._inflight:
                    continue
                self._inflight.add(task_id)
            assert self._pool is not None
            self._pool.submit(self._poll_one, row["id"], task_id)

        self._cleanup_expired()
        try:
            self._sweep_orphans()
        except Exception:
            logger.exception("Orphan temp sweep failed")
        try:
            self._send_expiry_reminders()
        except Exception:
            logger.exception("Expiry reminder sweep failed")

    def _submit_one(self, gen_id: str) -> None:
        """Upload the stored original to Kie and create the task in the background."""
        try:
            with db.db_connection() as conn:
                row = conn.execute(
                    "SELECT * FROM generations WHERE id = ?", (gen_id,)
                ).fetchone()
            if row is None or row["status"] != "processing" or row["task_id"]:
                return
            original = showcase.read_generation_original(row)
            if original is None:
                mark_failed_and_refund(
                    gen_id,
                    "Your photo could not be queued. Your credit was restored.",
                )
                return
            upload_raw, mime, ext = original
            try:
                image_url = kie_service.upload_image(upload_raw, mime, ext)
                task_id = _submit_with_retries(image_url)
            except Exception as exc:
                message = (
                    str(exc)
                    if isinstance(exc, SubmissionError)
                    else "Could not start the generation."
                )
                if not isinstance(exc, (SubmissionError, kie_service.KieError)):
                    logger.exception("Unexpected error submitting generation %s", gen_id)
                else:
                    logger.error("Generation %s could not be submitted: %s", gen_id, exc)
                mark_failed_and_refund(
                    gen_id, f"{message} Your credit was restored automatically."
                )
                return

            with db.db_connection() as conn:
                with db.transaction(conn):
                    cur = conn.execute(
                        """
                        UPDATE generations SET task_id = ?, input_url = NULL
                        WHERE id = ? AND status = 'processing' AND task_id IS NULL
                        """,
                        (task_id, gen_id),
                    )
                row = conn.execute(
                    "SELECT * FROM generations WHERE id = ?", (gen_id,)
                ).fetchone()
            if cur.rowcount != 1 or row is None:
                logger.warning(
                    "Generation %s changed state before task id could be saved", gen_id
                )
                return
            if row["mode"] == "free":
                # Free-trial uploads are never retained at full resolution.
                showcase.delete_generation_temp(gen_id)
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            """
                            UPDATE generations SET original_media_path = NULL,
                                result_media_path = NULL
                            WHERE id = ? AND mode = 'free'
                            """,
                            (gen_id,),
                        )
            logger.info(
                "Generation submitted: id=%s user=%s mode=%s task=%s",
                gen_id,
                row["user_id"],
                row["mode"],
                task_id,
            )
        except Exception:
            logger.exception("Unexpected submission worker error for generation %s", gen_id)
            mark_failed_and_refund(
                gen_id,
                "Could not start the generation. Your credit was restored automatically.",
            )
        finally:
            with self._inflight_lock:
                self._submitting.discard(gen_id)

    def _poll_one(self, gen_id: str, task_id: str) -> None:
        try:
            task = kie_service.get_task(task_id)
            state = str(task.get("state") or "").lower()
            if state == "success":
                result_url = kie_service.extract_result_url(task)
                if not result_url:
                    logger.error("Generation %s succeeded without an output URL", gen_id)
                    mark_failed_and_refund(
                        gen_id,
                        "Kie.ai completed the task without returning an image. Your credit was restored.",
                    )
                    return

                credits = task.get("creditsConsumed") or task.get("credits_consumed")
                # Remember the URL briefly so the browser's immediately
                # following image request does not need another recordInfo
                # call. This is in-memory only; the DB stores task_id plus
                # local media paths/metadata.
                _remember_result_url(task_id, result_url)
                with db.db_connection() as conn:
                    gen = conn.execute(
                        "SELECT mode, status FROM generations WHERE id = ?", (gen_id,)
                    ).fetchone()
                if gen is None:
                    return
                result_media_path = None
                if gen["mode"] in ("paid", "admin") and gen["status"] == "processing":
                    try:
                        upstream = kie_service.stream_result(result_url)
                        result_media_path, _size = showcase.save_result_stream(
                            gen_id, upstream
                        )
                    except Exception as exc:
                        logger.warning(
                            "Could not save full-res result for %s yet: %s", gen_id, exc
                        )
                        return
                if mark_success(gen_id, credits, result_media_path=result_media_path):
                    logger.info(
                        "Generation %s succeeded (task=%s, mode=%s, local_master=%s).",
                        gen_id,
                        task_id,
                        gen["mode"],
                        bool(result_media_path),
                    )
                else:
                    # The row may have timed out/failed while we were saving
                    # the result; clean up the directory we may have recreated.
                    try:
                        with db.db_connection() as check_conn:
                            current = check_conn.execute(
                                "SELECT status FROM generations WHERE id = ?", (gen_id,)
                            ).fetchone()
                        if current is None or current["status"] != "success":
                            showcase.delete_generation_temp(gen_id)
                    except Exception:
                        logger.debug("Could not clean race-time temp files for %s", gen_id)
                return

            if state == "fail":
                fail_msg = task.get("failMsg") or task.get("failCode") or "Generation failed."
                logger.warning("Generation %s failed: %s", gen_id, fail_msg)
                policy_message = moderation.classify_failure(str(fail_msg))
                if policy_message:
                    mark_failed_and_refund(
                        gen_id,
                        policy_message,
                        moderation_status="rejected",
                        moderation_reason=str(fail_msg)[:300],
                    )
                else:
                    mark_failed_and_refund(
                        gen_id,
                        f"Kie.ai task failed: {fail_msg}. Your credit was restored.",
                    )
                return

            # Still generating / queued — the next tick will poll again.
        except kie_service.KieError as exc:
            if exc.code == 429:
                logger.info("Kie.ai polling rate limit for task %s", task_id)
            else:
                logger.warning("Polling task %s failed: %s", task_id, exc)
        except Exception:
            logger.exception("Unexpected poll error for generation %s", gen_id)
        finally:
            with self._inflight_lock:
                self._inflight.discard(task_id)

    def stats(self) -> dict:
        with self._inflight_lock:
            inflight = len(self._inflight)
            submitting = len(self._submitting)
        return {"inflight_polls": inflight, "inflight_submits": submitting}


worker = GenerationWorker()


# ── Routes ────────────────────────────────────────────────────────────
def _require_user():
    user = auth.get_current_user()
    if user is None:
        return None, (jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401)
    return user, None


@generation_bp.post("/convert-heic")
def convert_heic():
    """Convert an uploaded HEIC/HEIF photo to a JPEG preview/upload file.

    Conversion runs on the server with pillow-heif, so it works identically in
    every browser (including Firefox) without shipping a large WASM decoder.
    """
    _user, error = _require_user()
    if error:
        return error
    # Throttle before reading/decoding the upload (up to 80 MP per request).
    rate_key = f"user:{_user['id']}"
    allowed, retry_after = rate_limit.heic_rate_limiter.allow(rate_key)
    if not allowed:
        return (
            jsonify({
                "error": "Too many HEIC conversions. Please wait a moment and try again.",
                "code": "rate_limited",
            }),
            429,
            rate_limit.retry_after_headers(retry_after),
        )
    lease = rate_limit.heic_concurrency.try_acquire(rate_key)
    if lease is None:
        return (
            jsonify({
                "error": (
                    "Another HEIC photo is already converting. "
                    "Please wait for it to finish and try again."
                ),
                "code": "rate_limited",
            }),
            429,
            rate_limit.retry_after_headers(5),
        )
    # Hold the slot while reading the body too: concurrent uploads up to
    # MAX_UPLOAD_MB must not pile up in memory before reaching the decoder.
    try:
        if request.mimetype == "multipart/form-data":
            file = request.files.get("image")
            if file is None:
                return jsonify({"error": "No image file provided.", "code": "missing_file"}), 400
            raw = file.read()
            filename = file.filename or "photo.heic"
        else:
            raw = request.get_data(cache=False)
            filename = request.args.get("filename") or "photo.heic"
        if not raw:
            return jsonify({"error": "The uploaded file is empty.", "code": "empty_file"}), 400
        if len(raw) > config.MAX_UPLOAD_MB * 1024 * 1024:
            return jsonify({
                "error": f"Image is too large. Maximum size is {config.MAX_UPLOAD_MB} MB.",
                "code": "too_large",
            }), 413
        _mime, ext = detect_image_type(raw)
        if ext != "heic":
            return jsonify({
                "error": "That file is not a HEIC/HEIF photo.",
                "code": "not_heic",
            }), 400
        if not HEIF_SUPPORTED:
            return jsonify({
                "error": "HEIC/HEIF photos aren't supported on this server yet.",
                "code": "heic_unsupported",
            }), 501
        try:
            validate_image_dimensions(raw, "image/heic")
            with Image.open(io.BytesIO(raw)) as src:
                src.load()
                img = ImageOps.exif_transpose(src)
                if img.mode in ("RGBA", "LA") or (
                    img.mode == "P" and "transparency" in img.info
                ):
                    rgba = img.convert("RGBA")
                    background = Image.new("RGB", rgba.size, (255, 255, 255))
                    background.paste(rgba, mask=rgba.split()[-1])
                    img = background
                else:
                    img = img.convert("RGB")
                max_edge = 4096
                if max(img.size) > max_edge:
                    img.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=92, optimize=True)
                data = buf.getvalue()
                width, height = img.size
        except ValueError as exc:
            return jsonify({"error": str(exc), "code": "invalid_image"}), 400
        except Exception:
            logger.exception("HEIC conversion failed for %s", filename)
            return jsonify({
                "error": "That HEIC photo could not be read. Please try another photo.",
                "code": "heic_failed",
            }), 400
        response = Response(data, mimetype="image/jpeg")
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Image-Width"] = str(width)
        response.headers["X-Image-Height"] = str(height)
        return response
    finally:
        lease.release()


def _enhance_payload():
    """Read an enhance upload from multipart, raw-body or JSON transport.

    Some mobile browsers/extensions block multipart FormData uploads before
    they leave the device. The frontend tries a raw binary body first and
    falls back to JSON base64, while multipart stays supported for API clients
    and existing tests. All transports return the same (raw, filename, field) shape.
    """
    if request.mimetype == "multipart/form-data":
        file = request.files.get("image")
        if file is None:
            return None, (jsonify({"error": "No image file provided."}), 400)
        if not file.filename:
            return None, (jsonify({"error": "Empty filename."}), 400)
        raw = file.read()
        filename = file.filename

        def field(name, default=""):
            return request.form.get(name, default)

        return (raw, filename, field), None

    if request.is_json:
        data = request.get_json(silent=True) or {}
        encoded = data.get("image_base64")
        if not isinstance(encoded, str) or not encoded:
            return None, (jsonify({"error": "No image file provided."}), 400)
        try:
            raw = base64.b64decode(encoded, validate=True)
        except Exception:
            return None, (jsonify({"error": "The uploaded image data was invalid."}), 400)
        filename = str(data.get("filename") or "photo.jpg").strip()[:200] or "photo.jpg"

        def field(name, default=""):
            value = data.get(name)
            return default if value is None else str(value)

        return (raw, filename, field), None

    # Raw binary body (`Content-Type: image/jpeg` etc.) with metadata headers.
    raw = request.get_data(cache=False)
    filename = str(request.args.get("filename") or "photo.jpg").strip()[:200] or "photo.jpg"
    header_names = {
        "watermark": "X-Watermark",
        "idempotency_key": "X-Idempotency-Key",
        "device_token": "X-Device-Token",
        "captcha_token": "X-Captcha-Token",
    }

    def field(name, default=""):
        header = header_names.get(name)
        value = request.headers.get(header) if header else None
        if value is None:
            value = request.args.get(name)
        return default if value is None else str(value)

    return (raw, filename, field), None


@generation_bp.post("/enhance")
def enhance():
    started = time.time()
    user, error = _require_user()
    logger.info(
        "Enhance request received: user=%s ip=%s content_length=%s ua=%s",
        user["id"] if user else None,
        abuse.client_ip(request),
        request.content_length,
        (request.headers.get("User-Agent") or "")[:180],
    )
    if error:
        return error
    if not config.KIE_API_KEY:
        return jsonify({"error": "KIE_API_KEY is not configured in .env. Add your key and restart."}), 500
    upload, upload_error = _enhance_payload()
    if upload_error:
        return upload_error
    raw, filename, field = upload
    if not raw:
        return jsonify({"error": "The uploaded file is empty."}), 400
    if len(raw) > config.MAX_UPLOAD_MB * 1024 * 1024:
        return jsonify({"error": f"Image is too large. Maximum size is {config.MAX_UPLOAD_MB} MB."}), 413

    try:
        upload_raw, mime, ext, original_ext = prepare_upload_image(raw)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    if len(upload_raw) > config.MAX_UPLOAD_MB * 1024 * 1024:
        return jsonify({
            "error": (
                f"Image is too large after conversion. Maximum size is {config.MAX_UPLOAD_MB} MB."
            )
        }), 413

    idem_raw = str(
        field("idempotency_key")
        or request.headers.get("X-Idempotency-Key")
        or ""
    ).strip()
    idempotency_key = idem_raw[:128] if idem_raw and all(
        ch.isalnum() or ch in "._:-" for ch in idem_raw[:128]
    ) else None
    conn = db.get_db()
    if idempotency_key:
        existing = conn.execute(
            "SELECT * FROM generations WHERE user_id = ? AND idempotency_key = ?",
            (user["id"], idempotency_key),
        ).fetchone()
        if existing is not None:
            refreshed = db.get_user_by_id(conn, user["id"])
            logger.info(
                "Enhance replay for idempotency key: user=%s generation=%s status=%s",
                user["id"],
                existing["id"],
                existing["status"],
            )
            return jsonify({
                "generation": serialize_generation(
                    existing, user=refreshed, conn=conn
                ),
                "user": db.public_user(refreshed, conn),
                "idempotent_replay": True,
            }), 202

    moderation_decision = moderation.moderate_image(upload_raw, mime)
    if not moderation_decision.get("allowed"):
        logger.warning(
            "Upload rejected by moderation for user=%s categories=%s",
            user["id"],
            ",".join(moderation_decision.get("categories") or []),
        )
        return jsonify({
            "error": moderation_decision.get("reason") or moderation.PRE_UPLOAD_REJECTION_MESSAGE,
            "code": "content_rejected",
        }), 400

    client_ip = abuse.client_ip(request)
    device_hash = abuse.hash_device_token(field("device_token"))
    using_free_trial = (
        not user["is_admin"]
        and int(user["token_balance"]) <= 0
        and int(user["free_generations_remaining"]) > 0
    )
    if (
        using_free_trial
        and config.EMAIL_ENABLED
        and config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL
        and not user["email_verified"]
    ):
        return jsonify({
            "error": (
                "Verify your email address to unlock your free trial enhancements. "
                "Check your inbox or resend the verification link from the banner above."
            ),
            "code": "email_verification_required",
            "user": db.public_user(user, db.get_db()),
        }), 403
    if using_free_trial and captcha.enabled():
        if not captcha.verify_token(str(field("captcha_token", "")), client_ip):
            return jsonify({
                "error": "Please complete the human verification and try again.",
                "code": "captcha_failed",
            }), 400

    # Watermark policy is fixed by account mode: free-trial results are always
    # watermarked; paid and admin results are always clean. Client flags are
    # ignored so the generation page has no watermark switch.
    watermark_requested = False
    original_filename = secure_filename(filename) or f"photo.{original_ext}"

    try:
        with _capacity_lock:
            active_total = conn.execute(
                "SELECT COUNT(*) AS c FROM generations WHERE status = 'processing'"
            ).fetchone()["c"]
            if active_total >= config.MAX_ACTIVE_GENERATIONS:
                raise CapacityError(
                    "All generation slots are busy right now. Please try again in a few moments."
                )
            if not user["is_admin"]:
                active_user = conn.execute(
                    "SELECT COUNT(*) AS c FROM generations WHERE user_id = ? AND status = 'processing'",
                    (user["id"],),
                ).fetchone()["c"]
                if active_user >= config.MAX_ACTIVE_PER_USER:
                    raise CapacityError(
                        f"You can have up to {config.MAX_ACTIVE_PER_USER} images generating at once. "
                        "Wait for one to finish and try again.",
                        code="user_concurrency_limit",
                    )
            gen_row = reserve_generation(
                conn,
                user["id"],
                watermark_requested,
                original_filename,
                client_ip=client_ip,
                device_hash=device_hash,
                idempotency_key=idempotency_key,
            )
    except QuotaError as exc:
        refreshed = db.get_user_by_id(conn, user["id"])
        return jsonify({
            "error": str(exc),
            "code": exc.code,
            "user": db.public_user(refreshed, conn),
        }), exc.status
    except CapacityError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    except sqlite3.IntegrityError:
        if idempotency_key:
            existing = conn.execute(
                "SELECT * FROM generations WHERE user_id = ? AND idempotency_key = ?",
                (user["id"], idempotency_key),
            ).fetchone()
            if existing is not None:
                refreshed = db.get_user_by_id(conn, user["id"])
                return jsonify({
                    "generation": serialize_generation(
                        existing, user=refreshed, conn=conn
                    ),
                    "user": db.public_user(refreshed, conn),
                    "idempotent_replay": True,
                }), 202
        logger.exception("Could not create generation row")
        return jsonify({"error": "Could not queue the generation. Please try again."}), 500

    gen_id = gen_row["id"]
    try:
        original_rel, stored_mime, stored_ext = showcase.store_original(
            gen_id, upload_raw, mime, ext
        )
        with db.transaction(conn):
            conn.execute(
                "UPDATE generations SET original_media_path = ? WHERE id = ?",
                (original_rel, gen_id),
            )
    except Exception as exc:
        logger.exception("Could not store upload for generation %s", gen_id)
        mark_failed_and_refund(
            gen_id,
            "Could not store your photo. Your credit was restored automatically.",
        )
        refreshed = db.get_user_by_id(conn, user["id"])
        return jsonify({
            "error": "Could not store your photo. Your credit was restored automatically.",
            "code": "generation_store_failed",
            "user": db.public_user(refreshed, conn),
        }), 500

    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    refreshed = db.get_user_by_id(conn, user["id"])
    logger.info(
        "Generation accepted for background submission: id=%s user=%s mode=%s "
        "watermark=%s original_mime=%s original_ext=%s bytes=%s elapsed=%.3fs",
        gen_id,
        user["id"],
        gen_row["mode"],
        bool(gen_row["watermark"]),
        stored_mime,
        stored_ext,
        len(raw),
        time.time() - started,
    )
    return jsonify({
        "generation": serialize_generation(row, user=refreshed, conn=conn),
        "user": db.public_user(refreshed, conn),
    }), 202


@generation_bp.get("/generations/<gen_id>")
def get_generation(gen_id: str):
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and not user["is_admin"]):
        return jsonify({"error": "Generation not found."}), 404
    payload = serialize_generation(row, user=user, conn=conn)
    payload["edits"] = _edits_map(conn, [payload]).get(gen_id, [])
    return jsonify({"generation": payload})


# ── Media helpers: availability, thumbnails, direct CDN URLs, edits ───
def _generation_available_error(conn, row, gen_id: str):
    """Return an error response if the result cannot be served, else None."""
    if row["status"] != "success":
        code = "generation_failed" if row["status"] == "failed" else "not_ready"
        return jsonify({"error": "This image is not available.", "code": code}), 409
    retention_seconds = config.HISTORY_RETENTION_DAYS * 86400
    finished_ts = float(row["finished_ts"]) if row["finished_ts"] else None
    expired = (
        bool(row["file_expired"])
        or not row["task_id"]
        or finished_ts is None
        or time.time() - finished_ts > retention_seconds
    )
    if expired:
        if not row["file_expired"]:
            _mark_file_expired(gen_id)
        return jsonify({
            "error": (
                "This image has expired. Images are available for "
                f"{config.HISTORY_RETENTION_DAYS} days after generation."
            ),
            "code": "image_expired",
        }), 410
    return None


# A page of uncached photos can otherwise trigger many simultaneous 8K decodes.
# Limit only the image work, never the network or database operations.
_thumb_decoders = threading.BoundedSemaphore(2)


def _make_thumbnail_jpeg(raw: bytes | str, *, watermark: bool = False) -> bytes:
    """Decode an image and return a small JPEG preview (no EXIF).

    Watermarked generations get the watermark baked into the preview so the
    thumbnail endpoint can never leak a clean copy of a free-trial result.
    """
    source = raw if isinstance(raw, str) else io.BytesIO(raw)
    with _thumb_decoders, Image.open(source) as src:
        # Resize before copying or rotating pixels. Pillow can also ask JPEG
        # decoders for a smaller image when thumbnail runs before load().
        limit = max(64, int(config.THUMBNAIL_MAX_DIM))
        src.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        img = ImageOps.exif_transpose(src)
        if img.mode in ("RGBA", "LA") or (
            img.mode == "P" and "transparency" in img.info
        ):
            rgba = img.convert("RGBA")
            background = Image.new("RGB", rgba.size, (18, 18, 20))
            background.paste(rgba, mask=rgba.split()[-1])
            img = background
        elif img.mode != "RGB":
            img = img.convert("RGB")
        if watermark:
            img = _watermarked(img)
            if img.mode != "RGB":
                rgba = img.convert("RGBA")
                background = Image.new("RGB", rgba.size, (18, 18, 20))
                background.paste(rgba, mask=rgba.split()[-1])
                img = background
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=82, optimize=True)
        return buf.getvalue()


def _store_thumbnail(conn: sqlite3.Connection, gen_id: str, data: bytes) -> None:
    ts = time.time()
    conn.execute(
        """
        INSERT INTO generation_thumbnails
            (generation_id, mime, data, created_at, created_ts)
        VALUES (?, 'image/jpeg', ?, ?, ?)
        ON CONFLICT(generation_id) DO UPDATE SET
            mime = 'image/jpeg', data = excluded.data,
            created_at = excluded.created_at, created_ts = excluded.created_ts
        """,
        (gen_id, sqlite3.Binary(data), db.now_iso(ts), ts),
    )


_thumb_locks_guard = threading.Lock()
# Retain a lock only while one or more requests are using that photo.
_thumb_locks = weakref.WeakValueDictionary()


def _thumbnail_lock(gen_id: str) -> threading.Lock:
    with _thumb_locks_guard:
        lock = _thumb_locks.get(gen_id)
        if lock is None:
            lock = threading.Lock()
            _thumb_locks[gen_id] = lock
        return lock


def _generate_thumbnail_from_kie(task_id: str, *, watermark: bool = False) -> bytes:
    """Slow fallback: fetch the full result once and reduce it to a preview."""
    last_error: kie_service.KieError | None = None
    upstream = None
    for force in (False, True):
        try:
            url = _resolve_result_url(task_id, force=force)
            upstream = kie_service.stream_result(url)
            break
        except ResultUnavailableError:
            raise
        except kie_service.KieError as exc:
            last_error = exc
            _forget_result_url(task_id)
            if force:
                raise
    if upstream is None:
        raise last_error or kie_service.KieError("Could not fetch source image.", code=502)
    try:
        raw = upstream.content
    finally:
        upstream.close()
    return _make_thumbnail_jpeg(raw, watermark=watermark)


def _generation_thumbnail(row) -> bytes:
    """Prefer the retained master. Trials and legacy results still use Kie."""
    watermark = bool(row["watermark"])
    expires = row["media_expires_ts"]
    if (
        row["mode"] in ("paid", "admin")
        and not row["media_deleted"]
        and (expires is None or expires > time.time())
    ):
        master = showcase.safe_media_path(row["result_media_path"])
        if master and os.path.isfile(master):
            try:
                return _make_thumbnail_jpeg(master, watermark=watermark)
            except FileNotFoundError:
                # Retention cleanup may have removed it after the lookup.
                pass
    return _generate_thumbnail_from_kie(row["task_id"], watermark=watermark)


@generation_bp.get("/generations/<gen_id>/thumb")
def generation_thumb(gen_id: str):
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and not user["is_admin"]):
        return jsonify({"error": "Generation not found."}), 404
    unavailable = _generation_available_error(conn, row, gen_id)
    if unavailable:
        return unavailable
    thumb = conn.execute(
        "SELECT mime, data FROM generation_thumbnails WHERE generation_id = ?", (gen_id,)
    ).fetchone()
    if thumb is None:
        wants_generate = str(request.args.get("generate", "")).lower() in ("1", "true", "yes")
        if not wants_generate:
            return jsonify({
                "error": "Preview not ready yet.",
                "code": "thumb_missing",
            }), 404
        with _thumbnail_lock(gen_id):
            conn = db.get_db()
            thumb = conn.execute(
                "SELECT mime, data FROM generation_thumbnails WHERE generation_id = ?",
                (gen_id,),
            ).fetchone()
            if thumb is None:
                try:
                    jpeg = _generation_thumbnail(row)
                except ResultUnavailableError as exc:
                    if exc.expired:
                        _forget_result_url(row["task_id"])
                        _mark_file_expired(gen_id)
                        return jsonify({
                            "error": "This image is no longer available at Kie.ai.",
                            "code": "image_expired",
                        }), 410
                    return jsonify({"error": str(exc), "code": "kie_unavailable"}), exc.status
                except kie_service.KieError as exc:
                    logger.warning("Thumbnail fallback failed for %s: %s", gen_id, exc)
                    return jsonify({
                        "error": "Could not prepare a preview right now. Please try again.",
                        "code": "kie_unavailable",
                    }), 502
                except Exception:
                    logger.exception("Could not build thumbnail for %s", gen_id)
                    return jsonify({"error": "Could not prepare a preview right now."}), 500
                with db.transaction(conn):
                    _store_thumbnail(conn, gen_id, jpeg)
                thumb = conn.execute(
                    "SELECT mime, data FROM generation_thumbnails WHERE generation_id = ?",
                    (gen_id,),
                ).fetchone()
    if thumb is None:
        return jsonify({"error": "Preview not available.", "code": "thumb_missing"}), 404
    data = bytes(thumb["data"])
    etag = hashlib.sha256(data).hexdigest()[:32]
    if request.headers.get("If-None-Match") in (f'"{etag}"', etag):
        response = Response(status=304)
        response.set_etag(etag)
        response.headers["Cache-Control"] = "private, max-age=86400"
        return response
    response = Response(data, mimetype=thumb["mime"] or "image/jpeg")
    response.set_etag(etag)
    response.headers["Cache-Control"] = "private, max-age=86400"
    return response


@generation_bp.post("/generations/<gen_id>/thumb")
def upload_generation_thumb(gen_id: str):
    """Store a small browser-generated preview (fast path; no extra Kie fetch)."""
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and not user["is_admin"]):
        return jsonify({"error": "Generation not found."}), 404
    unavailable = _generation_available_error(conn, row, gen_id)
    if unavailable:
        return unavailable
    if row["watermark"]:
        # Watermarked results must have server-generated previews so a clean
        # copy of the result can never be uploaded or served as a thumbnail.
        return jsonify({
            "error": "This result is watermarked; 8image prepares its preview.",
            "code": "server_thumb_required",
        }), 409
    # Read at most one byte over the limit so oversized uploads are rejected
    # without buffering the whole (up to 52 MB) request body.
    raw = request.stream.read(config.THUMBNAIL_UPLOAD_MAX_BYTES + 1)
    if not raw:
        return jsonify({"error": "No preview image provided."}), 400
    if len(raw) > config.THUMBNAIL_UPLOAD_MAX_BYTES:
        return jsonify({"error": "Preview image is too large."}), 413
    try:
        thumb = _make_thumbnail_jpeg(raw)
    except Exception:
        return jsonify({"error": "Could not read that preview image."}), 400
    with db.transaction(conn):
        _store_thumbnail(conn, gen_id, thumb)
    return jsonify({"ok": True, "thumb_url": f"/api/generations/{gen_id}/thumb"})


@generation_bp.get("/generations/<gen_id>/source")
def generation_source_url(gen_id: str):
    """Return Kie's CDN URL for clean results so downloads bypass our server.

    Watermarked results must always go through /file so the watermark is
    applied on the fly. The URL is only returned to the owner (or an admin).
    """
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and not user["is_admin"]):
        return jsonify({"error": "Generation not found."}), 404
    unavailable = _generation_available_error(conn, row, gen_id)
    if unavailable:
        return unavailable
    if row["watermark"]:
        return jsonify({
            "error": "This result is watermarked and must be downloaded through 8image.",
            "code": "watermark_required",
        }), 409
    try:
        url = _resolve_result_url(row["task_id"])
    except ResultUnavailableError as exc:
        if exc.expired:
            _forget_result_url(row["task_id"])
            _mark_file_expired(gen_id)
            return jsonify({
                "error": "This image is no longer available at Kie.ai.",
                "code": "image_expired",
            }), 410
        return jsonify({"error": str(exc), "code": "kie_unavailable"}), exc.status
    return jsonify({"url": url})


MAX_EDITS_PER_GENERATION = 20


def _parse_edit_payload(data: dict, *, allow_watermark: bool = False) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Invalid edit payload.")
    crop = data.get("crop")
    if not isinstance(crop, dict):
        raise ValueError("Missing crop.")
    try:
        x = float(crop.get("x", 0))
        y = float(crop.get("y", 0))
        w = float(crop.get("w", 1))
        h = float(crop.get("h", 1))
        rotation = float(data.get("rotation", 0))
        zoom = float(data.get("zoom", 1))
        pan_x = float(data.get("pan_x", 0))
        pan_y = float(data.get("pan_y", 0))
        tilt = float(data.get("tilt", 0))
        tilt_side = float(data.get("tilt_side", 0))
    except (TypeError, ValueError):
        raise ValueError("Edit values must be numbers.")
    if not all(
        math.isfinite(v) for v in (x, y, w, h, rotation, zoom, pan_x, pan_y, tilt, tilt_side)
    ):
        raise ValueError("Edit values must be finite.")
    if not (-180 <= rotation <= 180):
        raise ValueError("Rotation must be between -180 and 180 degrees.")
    if not (1 <= zoom <= 4):
        raise ValueError("Zoom must be between 1x and 4x.")
    if not (-1 <= pan_x <= 1 and -1 <= pan_y <= 1):
        raise ValueError("Photo position must be between -1 and 1.")
    if not (-45 <= tilt <= 45):
        raise ValueError("Perspective tilt must be between -45 and 45 degrees.")
    if not (-45 <= tilt_side <= 45):
        raise ValueError("Side tilt must be between -45 and 45 degrees.")
    if not (0 <= x <= 1 and 0 <= y <= 1 and 0.001 <= w <= 1 and 0.001 <= h <= 1):
        raise ValueError("Crop values are out of range.")
    if x + w > 1.001 or y + h > 1.001:
        raise ValueError("Crop extends outside the image.")
    x = max(0.0, min(x, 1.0 - w))
    y = max(0.0, min(y, 1.0 - h))
    out_w, out_h = showcase.edit_dimension_hint(data)
    label = " ".join(str(data.get("label", "")).split())[:80] or "Edited"
    preset_id = str(data.get("preset_id", "saved-crop")).strip()[:40] or "saved-crop"
    watermark_json = None
    if allow_watermark and isinstance(data.get("watermark"), dict):
        cfg = showcase.normalize_watermark_config(data.get("watermark"))
        if cfg.get("enabled"):
            watermark_json = json.dumps(cfg, separators=(",", ":"))
    return {
        "label": label,
        "preset_id": preset_id,
        "rotation": rotation,
        "zoom": zoom,
        "pan_x": pan_x if zoom > 1 else 0.0,
        "pan_y": pan_y if zoom > 1 else 0.0,
        "tilt": tilt,
        "tilt_side": tilt_side,
        "export_mode": "max",
        "crop_x": x,
        "crop_y": y,
        "crop_w": w,
        "crop_h": h,
        "out_w": out_w,
        "out_h": out_h,
        "watermark_config": watermark_json,
    }


def _edit_changed(data, current) -> bool:
    return (
        "expected_edit_revision" in data
        and data["expected_edit_revision"] != showcase.edit_revision(current)
    )


def _save_generation_edit(gen_id: str, *, finalize: bool):
    """Upsert the current edit recipe (draft or finalized).

    The editor keeps one non-destructive, always-re-editable recipe per
    image: saving again updates that current recipe in place. Saving a draft
    clears any previous finalization; ``POST .../finalize`` sets it again.
    """
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or row["user_id"] != user["id"]:
        return jsonify({"error": "Generation not found."}), 404
    unavailable = _generation_available_error(conn, row, gen_id)
    if unavailable:
        return unavailable
    if row["mode"] == "free":
        return jsonify({
            "error": (
                "Free-trial images are watermarked and can't be cropped or edited. "
                "Top up tokens to download and edit clean 8K images."
            ),
            "code": "free_trial_no_edit",
        }), 403
    data = request.get_json(silent=True) or {}
    try:
        if not isinstance(data, dict) or not isinstance(data.get("save_current", False), bool):
            raise ValueError("Invalid edit payload.")
        save_current = data.get("save_current", False)
        if save_current:
            if not finalize or "expected_edit_revision" not in data:
                raise ValueError("Open My photos and confirm the current version.")
        else:
            parsed = _parse_edit_payload(data, allow_watermark=True)
    except ValueError as exc:
        return jsonify({"error": str(exc), "code": "invalid_edit"}), 400

    # Read only the header, never decode an 8K photo while saving.
    master_path = showcase.safe_media_path(row["result_media_path"])
    width, height = showcase.image_dimensions(master_path) if master_path else (0, 0)
    with db.transaction(conn):
        # A draft autosave from another tab must not slip between the version
        # check and the save. Read the resulting row under the same lock.
        current = showcase.current_edit(conn, gen_id)
        if _edit_changed(data, current):
            return jsonify({"error": showcase.EDIT_CHANGED_MESSAGE, "code": "edit_changed"}), 409
        if save_current:
            if current is not None and current["finalized_at"] is not None:
                # An already saved recipe needs no new revision.
                master = {"result_width": width, "result_height": height}
                return jsonify({"edit": serialize_edit(current, master=master), "finalized": True})
            # The shortcut confirms the exact stored draft (including its
            # branding), or the untouched master when there was no draft.
            parsed = dict(current) if current is not None else _parse_edit_payload(
                {"crop": {}, "label": "Original", "preset_id": "original"}
            )
        try:
            if width and height:
                parsed["out_w"], parsed["out_h"] = showcase.native_crop_dimensions(
                    width, height, {"w": parsed["crop_w"], "h": parsed["crop_h"]}
                )
            elif not (parsed["out_w"] and parsed["out_h"]):
                raise ValueError("The photo dimensions are missing. Reopen the photo and try again.")
            else:
                # Legacy provider-only rows use provisional dimensions. The
                # renderer always derives final dimensions from the source.
                rate_limit.validate_edit_output_dimensions(parsed["out_w"], parsed["out_h"])
        except ValueError as exc:
            return jsonify({"error": str(exc), "code": "invalid_edit"}), 400

        ts = time.time()
        if current is not None and ts <= current["created_ts"]:
            ts = math.nextafter(current["created_ts"], math.inf)
        finalized_at = db.now_iso(ts) if finalize else None
        finalized_ts = ts if finalize else None
        if current is not None:
            edit_id = current["id"]
            conn.execute(
                """
                UPDATE generation_edits SET
                    label = ?, preset_id = ?, rotation = ?, crop_x = ?, crop_y = ?,
                    crop_w = ?, crop_h = ?, out_w = ?, out_h = ?,
                    zoom = ?, pan_x = ?, pan_y = ?, tilt = ?, tilt_side = ?, export_mode = ?,
                    watermark_config = ?, finalized_at = ?, finalized_ts = ?,
                    created_at = ?, created_ts = ?
                WHERE id = ?
                """,
                (
                    parsed["label"],
                    parsed["preset_id"],
                    parsed["rotation"],
                    parsed["crop_x"],
                    parsed["crop_y"],
                    parsed["crop_w"],
                    parsed["crop_h"],
                    parsed["out_w"],
                    parsed["out_h"],
                    parsed["zoom"],
                    parsed["pan_x"],
                    parsed["pan_y"],
                    parsed["tilt"],
                    parsed["tilt_side"],
                    parsed["export_mode"],
                    parsed["watermark_config"],
                    finalized_at,
                    finalized_ts,
                    db.now_iso(ts),
                    ts,
                    edit_id,
                ),
            )
            conn.execute(
                "DELETE FROM generation_edits WHERE generation_id = ? AND id != ?",
                (gen_id, edit_id),
            )
        else:
            edit_id = uuid.uuid4().hex
            conn.execute(
                """
                INSERT INTO generation_edits
                    (id, generation_id, user_id, label, preset_id, rotation,
                     crop_x, crop_y, crop_w, crop_h, out_w, out_h,
                     zoom, pan_x, pan_y, tilt, tilt_side, export_mode, watermark_config,
                     finalized_at, finalized_ts, created_at, created_ts)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    edit_id,
                    gen_id,
                    user["id"],
                    parsed["label"],
                    parsed["preset_id"],
                    parsed["rotation"],
                    parsed["crop_x"],
                    parsed["crop_y"],
                    parsed["crop_w"],
                    parsed["crop_h"],
                    parsed["out_w"],
                    parsed["out_h"],
                    parsed["zoom"],
                    parsed["pan_x"],
                    parsed["pan_y"],
                    parsed["tilt"],
                    parsed["tilt_side"],
                    parsed["export_mode"],
                    parsed["watermark_config"],
                    finalized_at,
                    finalized_ts,
                    db.now_iso(ts),
                    ts,
                ),
            )
        edit = conn.execute("SELECT * FROM generation_edits WHERE id = ?", (edit_id,)).fetchone()
    logger.info(
        "%s edit: id=%s generation=%s user=%s",
        "Finalized" if finalize else "Saved",
        edit_id,
        gen_id,
        user["id"],
    )
    payload = {"edit": serialize_edit(edit)}
    if finalize:
        payload["finalized"] = True
        return jsonify(payload), 200
    return jsonify(payload), 201


@generation_bp.post("/generations/<gen_id>/edits")
def save_generation_edit(gen_id: str):
    """Save an edited version as a reusable draft recipe (no extra image bytes)."""
    return _save_generation_edit(gen_id, finalize=False)


@generation_bp.post("/generations/<gen_id>/finalize")
def finalize_generation_edit(gen_id: str):
    """Confirm the current recipe; final downloads/gallery use require this."""
    return _save_generation_edit(gen_id, finalize=True)


@generation_bp.delete("/generations/<gen_id>/edits/<edit_id>")
def delete_generation_edit(gen_id: str, edit_id: str):
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT id, user_id FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or row["user_id"] != user["id"]:
        return jsonify({"error": "Generation not found."}), 404
    with db.transaction(conn):
        deleted = conn.execute(
            "DELETE FROM generation_edits WHERE id = ? AND generation_id = ? AND user_id = ?",
            (edit_id, gen_id, user["id"]),
        )
    if deleted.rowcount == 0:
        return jsonify({"error": "Saved edit not found."}), 404
    logger.info("Deleted edit: id=%s generation=%s user=%s", edit_id, gen_id, user["id"])
    return jsonify({"ok": True})


@generation_bp.post("/generations/<gen_id>/render")
def render_generation_edit(gen_id: str):
    """Render the finalized saved edit recipe from the clean master.

    Read only ``format`` and the optional edit revision. Private downloads and
    Community submissions crop the master at its native resolution, using the
    finalized geometry. Only private downloads include personal branding.
    """
    user, error = _require_user()
    if error:
        return error
    # Per-user request window + concurrency gate protect the heavy 8K transform.
    rate_key = f"user:{user['id']}"
    allowed, retry_after = rate_limit.render_rate_limiter.allow(rate_key)
    if not allowed:
        return (
            jsonify({
                "error": "Too many edit renders. Please wait a moment and try again.",
                "code": "rate_limited",
            }),
            429,
            rate_limit.retry_after_headers(retry_after),
        )
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or row["user_id"] != user["id"]:
        return jsonify({"error": "Generation not found."}), 404
    if row["mode"] == "free":
        return jsonify({
            "error": "Free-trial images are watermarked and can't be edited.",
            "code": "free_trial_no_edit",
        }), 403
    unavailable = _generation_available_error(conn, row, gen_id)
    if unavailable:
        return unavailable
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        data = {}
    # The creator's own final download is only unlocked by Finalize. Draft
    # auto-saves clear the flag again, so editing after Finalize requires a
    # fresh confirmation. Rate-limit/auth/ownership checks already ran above.
    latest_edit = showcase.current_edit(conn, gen_id)
    if _edit_changed(data, latest_edit):
        return jsonify({"error": showcase.EDIT_CHANGED_MESSAGE, "code": "edit_changed"}), 409
    if latest_edit is None or latest_edit["finalized_at"] is None:
        return jsonify({
            "error": (
                "Choose Save photo in Finish before downloading your edits."
            ),
            "code": "edit_not_finalized",
        }), 409
    # Ignore any client-supplied geometry. Use the same snapshot we checked.
    edit_obj = _saved_edit_bake_payload(latest_edit)
    wm_cfg = edit_obj.get("watermark")
    fmt = str(data.get("format") or "png").lower()
    if fmt not in ("png", "jpg", "webp"):
        fmt = "png"
    logo_png_bytes = None
    if wm_cfg and wm_cfg.get("enabled") and wm_cfg.get("logo"):
        keys = user.keys()
        if "branding_logo_png" in keys:
            logo_png_bytes = user["branding_logo_png"]

    lease = rate_limit.render_concurrency.try_acquire(rate_key)
    if lease is None:
        return (
            jsonify({
                "error": (
                    "Another edit is already rendering. "
                    "Please wait for it to finish and try again."
                ),
                "code": "rate_limited",
            }),
            429,
            rate_limit.retry_after_headers(5),
        )
    temp_files = []
    try:
        master_abs = showcase.safe_media_path(
            row["result_media_path"] if "result_media_path" in row.keys() else None
        )
        if not master_abs or not os.path.isfile(master_abs):
            # Fallback for older rows without local temp media.
            try:
                url = _resolve_result_url(row["task_id"])
                raw_result = kie_service.download_result(url)
            except Exception as exc:
                logger.warning("Edited render source unavailable for %s: %s", gen_id, exc)
                return jsonify({
                    "error": "The full-resolution image is no longer available for editing.",
                    "code": "image_expired",
                }), 410
            temp_dir = os.path.join(showcase.media_root(), "temp")
            os.makedirs(temp_dir, exist_ok=True)
            master_abs = os.path.join(temp_dir, f"render-src-{uuid.uuid4().hex}.png")
            with open(master_abs, "wb") as fh:
                fh.write(raw_result)
            temp_files.append(master_abs)
        out_abs = os.path.join(
            showcase.media_root(), "temp", f"render-out-{uuid.uuid4().hex}.{fmt}"
        )
        temp_files.append(out_abs)
        meta = showcase.bake_edit_file(
            master_abs,
            out_abs,
            edit_obj,
            logo_png_bytes=logo_png_bytes,
            fmt=fmt,
        )
        with open(out_abs, "rb") as fh:
            rendered = fh.read()
    except showcase.ShowcaseError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    except Exception:
        logger.exception("Could not render edited image for generation %s", gen_id)
        return jsonify({
            "error": "Could not prepare the edited image. Please try again.",
            "code": "render_failed",
        }), 500
    finally:
        for path in temp_files:
            try:
                if path and os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass
        lease.release()

    base = secure_filename(
        os.path.splitext(row["original_filename"] or "image")[0]
    ) or "image"
    ext = fmt
    filename = f"{base}-8image-edited-{meta['width']}x{meta['height']}.{ext}"
    mimetype = "image/jpeg" if fmt == "jpg" else f"image/{fmt}"
    response = send_file(
        io.BytesIO(rendered),
        mimetype=mimetype,
        as_attachment=True,
        download_name=filename,
        max_age=0,
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@generation_bp.get("/generations/<gen_id>/original")
def generation_original(gen_id: str):
    """Serve the stored source photo for history before/after comparison."""
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and not user["is_admin"]):
        return jsonify({"error": "Generation not found."}), 404
    original = showcase.read_generation_original(row)
    if original is None:
        return jsonify({
            "error": (
                "The original photo is only stored for paid and admin results. "
                "Free-trial uploads are removed after enhancement."
            ),
            "code": "original_unavailable",
        }), 404
    raw, mime, ext = original
    download = str(request.args.get("download", "")).lower() in ("1", "true", "yes")
    if download:
        base = os.path.splitext(row["original_filename"] or "original")[0]
        safe = secure_filename(base) or "original"
        filename = f"8image-{row['id'][:8]}-original.{ext}"
        response = Response(raw, mimetype=mime)
        response.headers["Content-Disposition"] = (
            f'attachment; filename="{filename}"; filename*=UTF-8\'\'{safe}.{ext}'
        )
    else:
        response = Response(raw, mimetype=mime)
    response.headers["Cache-Control"] = "private, max-age=600"
    return response


@generation_bp.get("/generations/<gen_id>/file")
def generation_file(gen_id: str):
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and not user["is_admin"]):
        return jsonify({"error": "Generation not found."}), 404
    if row["status"] != "success":
        code = "generation_failed" if row["status"] == "failed" else "not_ready"
        return jsonify({"error": "This image is not available.", "code": code}), 409

    retention_seconds = config.HISTORY_RETENTION_DAYS * 86400
    finished_ts = float(row["finished_ts"]) if row["finished_ts"] else None
    expired = (
        bool(row["file_expired"])
        or not row["task_id"]
        or finished_ts is None
        or time.time() - finished_ts > retention_seconds
    )
    if expired:
        if not row["file_expired"]:
            _mark_file_expired(gen_id)
        return jsonify({
            "error": (
                "This image has expired. Images are available for "
                f"{config.HISTORY_RETENTION_DAYS} days after generation."
            ),
            "code": "image_expired",
        }), 410

    download = str(request.args.get("download", "")).lower() in ("1", "true", "yes")
    filename = f"8image-{row['id'][:8]}.png"

    # Paid/admin results are stored locally at full quality for 14 days, so
    # downloads stay instant and work even if Kie's CDN is slow.
    local_abs = showcase.safe_media_path(
        row["result_media_path"] if "result_media_path" in row.keys() else None
    )
    if local_abs and os.path.isfile(local_abs):
        if row["watermark"]:
            try:
                with open(local_abs, "rb") as fh:
                    raw_local = fh.read()
                final_bytes = apply_watermark(raw_local)
            except Exception:
                logger.exception("Could not watermark local image for generation %s", gen_id)
                return jsonify({
                    "error": "Could not prepare the watermarked image. Please try again.",
                }), 500
            response = Response(final_bytes, mimetype="image/png")
            response.headers["Cache-Control"] = "private, max-age=600"
            if download:
                response.headers["Content-Disposition"] = f'attachment; filename="{filename}"'
            return response
        response = send_file(
            local_abs,
            mimetype="image/png",
            as_attachment=download,
            download_name=filename,
            conditional=True,
            etag=True,
            max_age=600,
        )
        response.headers["Cache-Control"] = "private, max-age=600"
        return response

    task_id = row["task_id"]

    def open_upstream(force: bool = False):
        url = _resolve_result_url(task_id, force=force)
        return kie_service.stream_result(url)

    def expired_response():
        _forget_result_url(task_id)
        _mark_file_expired(gen_id)
        return jsonify({
            "error": (
                "This image is no longer available at Kie.ai. Generated images are kept "
                f"for {config.HISTORY_RETENTION_DAYS} days."
            ),
            "code": "image_expired",
        }), 410

    upstream = None
    try:
        upstream = open_upstream(False)
    except ResultUnavailableError as exc:
        if exc.expired:
            return expired_response()
        return jsonify({"error": str(exc), "code": "kie_unavailable"}), exc.status
    except kie_service.KieError as exc:
        # The cached URL may have expired; try one fresh recordInfo lookup.
        _forget_result_url(task_id)
        try:
            upstream = open_upstream(True)
        except ResultUnavailableError as retry_exc:
            if retry_exc.expired:
                return expired_response()
            return jsonify({"error": str(retry_exc), "code": "kie_unavailable"}), retry_exc.status
        except kie_service.KieError as retry_exc:
            # A CDN error is usually transient (the image is still fresh and
            # recordInfo says the task succeeded). Do not permanently expire a
            # paid result because of a temporary download failure.
            logger.warning("Kie result download failed for %s: %s", gen_id, retry_exc)
            return jsonify({
                "error": "Could not download this image from Kie.ai right now. Please try again.",
                "code": "kie_unavailable",
            }), 502
    except Exception:
        logger.exception("Unexpected error resolving result for %s", gen_id)
        return jsonify({
            "error": "Could not retrieve this image right now. Please try again.",
            "code": "kie_unavailable",
        }), 502

    def common_headers(response):
        response.headers["Cache-Control"] = "private, max-age=600"
        if download:
            response.headers["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response

    if row["watermark"]:
        # Watermarking needs the whole image in memory. Nothing is written to disk.
        try:
            raw = upstream.content
        except Exception:
            logger.exception("Could not read Kie result bytes for %s", gen_id)
            upstream.close()
            return jsonify({
                "error": "Could not download this image from Kie.ai right now. Please try again.",
                "code": "kie_unavailable",
            }), 502
        finally:
            upstream.close()
        try:
            final_bytes = apply_watermark(raw)
        except Exception:
            logger.exception("Could not watermark image for generation %s", gen_id)
            return jsonify({
                "error": "Could not prepare the watermarked image. Please try again.",
            }), 500
        return common_headers(Response(final_bytes, mimetype="image/png"))

    def generate():
        try:
            for chunk in upstream.iter_content(chunk_size=256 * 1024):
                if chunk:
                    yield chunk
        finally:
            upstream.close()

    response = Response(stream_with_context(generate()), mimetype="image/png")
    upstream_length = upstream.headers.get("Content-Length")
    if upstream_length and not upstream.headers.get("Content-Encoding"):
        response.headers["Content-Length"] = upstream_length
    return common_headers(response)


@generation_bp.get("/history")
def history():
    user, error = _require_user()
    if error:
        return error
    try:
        limit = int(request.args.get("limit", 24))
        offset = int(request.args.get("offset", 0))
    except ValueError:
        return jsonify({"error": "Invalid pagination values."}), 400
    limit = max(1, min(limit, 100))
    offset = max(0, offset)
    conn = db.get_db()
    cutoff = time.time() - config.HISTORY_RETENTION_DAYS * 86400
    where = (
        "user_id = ? AND created_ts >= ? "
        "AND NOT (status = 'success' AND (file_expired = 1 OR task_id IS NULL "
        "OR finished_ts IS NULL OR finished_ts < ?))"
    )
    params = (user["id"], cutoff, cutoff)
    total = conn.execute(
        f"SELECT COUNT(*) AS c FROM generations WHERE {where}", params
    ).fetchone()["c"]
    rows = conn.execute(
        f"SELECT * FROM generations WHERE {where} ORDER BY created_ts DESC LIMIT ? OFFSET ?",
        (*params, limit, offset),
    ).fetchall()
    items = [serialize_generation(row, user=user, conn=conn) for row in rows]
    edits = _edits_map(conn, items)
    for payload in items:
        payload["edits"] = edits.get(payload["id"], [])
    return jsonify({
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "has_more": offset + len(rows) < total,
        "retention_days": config.HISTORY_RETENTION_DAYS,
    })
