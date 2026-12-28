"""Public showcase: temporary full-res storage, submissions, downloads, watermarking.

Storage layout (under config.MEDIA_DIR, default <DATA_DIR>/media):
  temp/<generation_id>/original.<ext>   EXIF/GPS-stripped full-res original
  temp/<generation_id>/result.png       raw 8K PNG returned by Kie (paid/admin)
  showcase/<entry_id>/before.<ext>      permanent copy of the original
  showcase/<entry_id>/after-master.png  clean 8K master (admin re-editing)
  showcase/<entry_id>/after.png         watermarked copy (admin promo watermark only)
  showcase/<entry_id>/*-display.webp    ~2560px public display image
  showcase/<entry_id>/*-thumb.webp      ~800px grid thumbnail

Temporary generation files are deleted after 14 days (or immediately on
failure). Showcase files are copied at submission time, survive account
deletion once approved, and are only removed when an admin rejects/deletes or
support removes them.
"""

from __future__ import annotations

import io
import json
import logging
import mimetypes
import os
import shutil
import struct
import time
import uuid
from datetime import datetime, timezone

from flask import Blueprint, Response, jsonify, request, send_file
from PIL import Image, ImageDraw, ImageFont, ImageOps

import auth
import config
import db

logger = logging.getLogger(__name__)

showcase_bp = Blueprint("showcase", __name__, url_prefix="/api/showcase")

PUBLIC_LABEL = "Customer result"
WATERMARK_BASE_TEXT = "powered by image.8thfloorhq.com"
WATERMARK_FONT_PATH = os.path.join(
    config.ASSETS_DIR, "fonts", "SpaceGrotesk-Variable.ttf"
)
WATERMARK_COLORS = {
    "black": (0, 0, 0),
    "orange": (249, 115, 22),
}
WATERMARK_CASES = ("lower", "upper", "uppercase")
WATERMARK_BACKGROUNDS = ("none", "black", "orange")


class ShowcaseError(Exception):
    def __init__(self, message: str, code: str = "showcase_error", status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


# ── Paths / atomic file helpers ───────────────────────────────────────
def media_root() -> str:
    root = os.path.abspath(config.MEDIA_DIR)
    os.makedirs(root, exist_ok=True)
    return root


def safe_media_path(rel_path: str | None) -> str | None:
    """Resolve a stored relative media path, refusing anything outside MEDIA_DIR."""
    if not rel_path:
        return None
    root = media_root()
    candidate = os.path.realpath(os.path.join(root, str(rel_path).lstrip("/\\")))
    try:
        if os.path.commonpath([candidate, root]) != root:
            return None
    except ValueError:
        return None
    return candidate


def to_rel_path(abs_path: str) -> str:
    rel = os.path.relpath(os.path.abspath(abs_path), media_root())
    return rel.replace(os.sep, "/")


def atomic_write_bytes(path: str, data: bytes) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.{uuid.uuid4().hex}.tmp"
    with open(tmp, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


def _temp_gen_dir(gen_id: str) -> str:
    safe_id = "".join(ch for ch in str(gen_id) if ch.isalnum() or ch in "-_")
    if not safe_id or safe_id != str(gen_id):
        raise ValueError("Invalid generation id.")
    return os.path.join(media_root(), config.TEMP_MEDIA_DIR_NAME, safe_id)


def _showcase_dir(entry_id: str) -> str:
    safe_id = "".join(ch for ch in str(entry_id) if ch.isalnum() or ch in "-_")
    if not safe_id or safe_id != str(entry_id):
        raise ValueError("Invalid showcase id.")
    return os.path.join(media_root(), config.SHOWCASE_DIR_NAME, safe_id)


def delete_generation_temp(gen_id: str) -> None:
    try:
        path = _temp_gen_dir(gen_id)
    except ValueError:
        return
    if os.path.isdir(path):
        # Retry briefly: on Windows a streamed download handle can take a
        # moment to release after the response finishes.
        for _ in range(6):
            shutil.rmtree(path, ignore_errors=True)
            if not os.path.exists(path):
                break
            time.sleep(0.05)


def delete_entry_files(entry_id: str) -> None:
    try:
        path = _showcase_dir(entry_id)
    except ValueError:
        return
    if os.path.isdir(path):
        shutil.rmtree(path, ignore_errors=True)


def delete_showcase_entry_paths(entry) -> None:
    """Remove every file referenced by an entry (plus its directory)."""
    if entry is None:
        return
    keys = entry.keys() if hasattr(entry, "keys") else ()
    for col in (
        "before_full_path",
        "after_full_path",
        "after_master_path",
        "before_display_path",
        "after_display_path",
        "before_thumb_path",
        "after_thumb_path",
    ):
        if col in keys and entry[col]:
            abs_path = safe_media_path(entry[col])
            if abs_path and os.path.isfile(abs_path):
                try:
                    os.remove(abs_path)
                except OSError:
                    logger.warning("Could not remove showcase file %s", abs_path)
    delete_entry_files(entry["id"] if "id" in keys else "")


# ── Lossless EXIF/GPS metadata stripping ──────────────────────────────
def _strip_jpeg(raw: bytes) -> bytes:
    if not raw.startswith(b"\xff\xd8"):
        return raw
    out = bytearray(b"\xff\xd8")
    pos = 2
    n = len(raw)
    drop_markers = {0xE1, 0xED, 0xFE, 0xEC, 0xEF}  # APP1/XMP, APP13/IPTC, COM, APP12, APP15
    while pos < n:
        if raw[pos] != 0xFF:
            # Malformed marker stream: keep remaining bytes untouched.
            out.extend(raw[pos:])
            break
        # Skip fill bytes.
        marker_pos = pos
        while marker_pos < n and raw[marker_pos] == 0xFF:
            marker_pos += 1
        if marker_pos >= n:
            out.extend(raw[pos:])
            break
        marker = raw[marker_pos]
        if marker == 0xDA:  # Start of Scan → copy entropy data untouched.
            out.extend(raw[marker_pos - 1 :])
            break
        if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
            out.extend(raw[marker_pos - 1 : marker_pos + 1])
            pos = marker_pos + 1
            continue
        if marker_pos + 2 >= n:
            out.extend(raw[pos:])
            break
        seg_len = int.from_bytes(raw[marker_pos + 1 : marker_pos + 3], "big")
        seg_end = marker_pos + 1 + seg_len
        if seg_len < 2 or seg_end > n:
            out.extend(raw[pos:])
            break
        if marker not in drop_markers:
            out.extend(raw[marker_pos - 1 : seg_end])
        pos = seg_end
    return bytes(out)


def _strip_png(raw: bytes) -> bytes:
    sig = b"\x89PNG\r\n\x1a\n"
    if not raw.startswith(sig):
        return raw
    out = bytearray(sig)
    pos = 8
    n = len(raw)
    drop = {b"eXIf", b"tEXt", b"zTXt", b"iTXt", b"tIME"}
    while pos + 12 <= n:
        length = int.from_bytes(raw[pos : pos + 4], "big")
        ctype = raw[pos + 4 : pos + 8]
        end = pos + 12 + length
        if end > n:
            out.extend(raw[pos:])
            break
        if ctype not in drop:
            out.extend(raw[pos:end])
        pos = end
        if ctype == b"IEND":
            break
    if pos < n and raw[pos - 4 : pos] != b"IEND"[:0]:
        # Preserve trailing bytes only if IEND wasn't reached.
        pass
    return bytes(out)


def _strip_webp(raw: bytes) -> bytes:
    if len(raw) < 12 or raw[:4] != b"RIFF" or raw[8:12] != b"WEBP":
        return raw
    out = bytearray(b"WEBP")
    pos = 12
    n = len(raw)
    while pos + 8 <= n:
        fourcc = raw[pos : pos + 4]
        size = int.from_bytes(raw[pos + 4 : pos + 8], "little")
        end = pos + 8 + size + (size & 1)
        if end > n:
            break
        data = bytearray(raw[pos + 8 : pos + 8 + size])
        if fourcc == b"VP8X" and data:
            data[0] &= ~0x0C  # clear EXIF (0x08) and XMP (0x04) flags
            out.extend(b"VP8X")
            out.extend(struct.pack("<I", len(data)))
            out.extend(data)
            if size & 1:
                out.append(0)
        elif fourcc not in (b"EXIF", b"XMP "):
            out.extend(raw[pos:end])
        pos = end
    return b"RIFF" + struct.pack("<I", len(out)) + bytes(out)


def strip_image_metadata(raw: bytes, mime: str, ext: str) -> bytes:
    """Remove EXIF/GPS/XMP/IPTC/comments without re-encoding pixels."""
    try:
        mime = (mime or "").lower()
        ext = (ext or "").lower()
        if mime == "image/jpeg" or ext in ("jpg", "jpeg"):
            stripped = _strip_jpeg(raw)
        elif mime == "image/png" or ext == "png":
            stripped = _strip_png(raw)
        elif mime == "image/webp" or ext == "webp":
            stripped = _strip_webp(raw)
        else:
            stripped = raw
    except Exception:
        logger.exception("Lossless metadata stripping failed; storing original unchanged")
        return raw
    return stripped or raw


def _jpeg_orientation(raw: bytes) -> int:
    try:
        with Image.open(io.BytesIO(raw)) as im:
            exif = im.getexif()
            value = exif.get(274, 1) if exif else 1
            return int(value or 1)
    except Exception:
        return 1


def store_original(gen_id: str, raw: bytes, mime: str, ext: str) -> tuple[str, str, str]:
    """Store the full-res upload with EXIF/GPS stripped and orientation baked in.

    Returns (relative_path, stored_mime, stored_ext).
    """
    orientation = 1
    if (mime or "").lower() == "image/jpeg" or (ext or "").lower() in ("jpg", "jpeg"):
        orientation = _jpeg_orientation(raw)
    stored = None
    stored_mime, stored_ext = mime, ext
    if orientation != 1:
        try:
            with Image.open(io.BytesIO(raw)) as im:
                im.load()
                fixed = ImageOps.exif_transpose(im)
                if fixed.mode in ("RGBA", "LA") or (
                    fixed.mode == "P" and "transparency" in fixed.info
                ):
                    fixed = fixed.convert("RGBA")
                else:
                    fixed = fixed.convert("RGB")
                buf = io.BytesIO()
                fixed.save(buf, format="PNG")
                stored = buf.getvalue()
                stored_mime, stored_ext = "image/png", "png"
        except Exception:
            logger.exception("Could not bake EXIF orientation for generation %s", gen_id)
            stored = None
    if stored is None:
        stored = strip_image_metadata(raw, mime, ext)
        stored_mime = mime
        stored_ext = ext
    path = os.path.join(_temp_gen_dir(gen_id), f"original.{stored_ext}")
    atomic_write_bytes(path, stored)
    return to_rel_path(path), stored_mime, stored_ext


def read_generation_original(row) -> tuple[bytes, str, str] | None:
    """Return (bytes, mime, ext) for the stored original, or None."""
    keys = row.keys()
    rel = row["original_media_path"] if "original_media_path" in keys else None
    abs_path = safe_media_path(rel)
    if not abs_path or not os.path.isfile(abs_path):
        return None
    ext = os.path.splitext(abs_path)[1].lstrip(".").lower() or "bin"
    mime = {
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "png": "image/png",
        "webp": "image/webp",
    }.get(ext, "application/octet-stream")
    with open(abs_path, "rb") as fh:
        return fh.read(), mime, ext


def save_result_stream(gen_id: str, stream) -> tuple[str, int]:
    """Stream a Kie result to temp/<gen>/result.png at full quality."""
    dir_path = _temp_gen_dir(gen_id)
    os.makedirs(dir_path, exist_ok=True)
    dest = os.path.join(dir_path, "result.png")
    tmp = f"{dest}.{uuid.uuid4().hex}.tmp"
    total = 0
    try:
        with open(tmp, "wb") as fh:
            for chunk in stream.iter_content(chunk_size=256 * 1024):
                if chunk:
                    fh.write(chunk)
                    total += len(chunk)
            fh.flush()
            os.fsync(fh.fileno())
        if total <= 0:
            raise IOError("Empty result stream.")
        os.replace(tmp, dest)
    except Exception:
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except OSError:
            pass
        raise
    finally:
        try:
            stream.close()
        except Exception:
            pass
    return to_rel_path(dest), total


def save_result_bytes(gen_id: str, raw: bytes) -> tuple[str, int]:
    """Store raw result bytes (used by tests/fallback)."""
    path = os.path.join(_temp_gen_dir(gen_id), "result.png")
    atomic_write_bytes(path, raw)
    return to_rel_path(path), len(raw)


# ── Image derivatives ─────────────────────────────────────────────────
def _flatten_rgb(img: Image.Image) -> Image.Image:
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        background = Image.new("RGB", rgba.size, (18, 18, 20))
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    if img.mode != "RGB":
        return img.convert("RGB")
    return img


def make_webp(src_path: str, dest_path: str, max_dim: int, quality: int = 82) -> None:
    """Write a resized WebP atomically (never modifies the full-res master)."""
    with Image.open(src_path) as src:
        src.load()
        img = ImageOps.exif_transpose(src)
        img = _flatten_rgb(img)
        img.thumbnail((int(max_dim), int(max_dim)), Image.Resampling.LANCZOS)
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)
        tmp = f"{dest_path}.{uuid.uuid4().hex}.tmp"
        try:
            img.save(tmp, format="WEBP", quality=quality, method=4)
            os.replace(tmp, dest_path)
        except Exception:
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except OSError:
                pass
            raise


def image_dimensions(path: str) -> tuple[int, int]:
    try:
        with Image.open(path) as im:
            return int(im.width), int(im.height)
    except Exception:
        return 0, 0


def _webp_rel_path(entry_id: str, side: str, kind: str) -> str:
    return f"{config.SHOWCASE_DIR_NAME}/{entry_id}/{side}-{kind}.webp"


def regenerate_derivatives(entry_id: str, before_abs: str, after_abs: str) -> dict:
    display_dim = max(256, int(config.SHOWCASE_DISPLAY_MAX_DIM))
    thumb_dim = max(128, int(config.SHOWCASE_THUMB_MAX_DIM))
    before_display = os.path.join(_showcase_dir(entry_id), f"before-display.webp")
    before_thumb = os.path.join(_showcase_dir(entry_id), f"before-thumb.webp")
    after_display = os.path.join(_showcase_dir(entry_id), f"after-display.webp")
    after_thumb = os.path.join(_showcase_dir(entry_id), f"after-thumb.webp")
    make_webp(before_abs, before_display, display_dim)
    make_webp(before_abs, before_thumb, thumb_dim)
    make_webp(after_abs, after_display, display_dim)
    make_webp(after_abs, after_thumb, thumb_dim)
    return {
        "before_display_path": to_rel_path(before_display),
        "after_display_path": to_rel_path(after_display),
        "before_thumb_path": to_rel_path(before_thumb),
        "after_thumb_path": to_rel_path(after_thumb),
    }


# ── Promo watermark (admin-generated images only) ─────────────────────
def _load_font(size: int):
    font = ImageFont.truetype(WATERMARK_FONT_PATH, size)
    try:
        font.set_variation_by_axes([700])
    except Exception:
        pass
    return font


def watermark_text_for(case: str, mark: bool) -> str:
    base = WATERMARK_BASE_TEXT
    case = (case or "lower").lower()
    if case == "uppercase":
        text = base.upper()
    elif case == "upper":
        text = base[0].upper() + base[1:]
    else:
        text = base
    if mark:
        text = f"∞  {text}"
    return text


def normalize_watermark_config(raw: dict | None) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    case = str(raw.get("case", "lower")).lower()
    if case not in WATERMARK_CASES:
        case = "lower"
    color = str(raw.get("color", "orange")).lower()
    if color not in WATERMARK_COLORS:
        color = "orange"
    background = str(raw.get("background", "none")).lower()
    if background not in WATERMARK_BACKGROUNDS:
        background = "none"

    def clamp_float(value, default, lo, hi):
        try:
            f = float(value)
        except (TypeError, ValueError):
            f = default
        if not (f == f):  # NaN
            f = default
        return max(lo, min(hi, f))

    return {
        "enabled": bool(raw.get("enabled", True)),
        "case": case,
        "mark": bool(raw.get("mark", True)),
        "color": color,
        "background": background,
        "x": round(clamp_float(raw.get("x"), 0.5, 0.0, 1.0), 4),
        "y": round(clamp_float(raw.get("y"), 0.5, 0.0, 1.0), 4),
        "scale": round(clamp_float(raw.get("scale"), 0.45, 0.05, 0.95), 4),
    }


def bake_watermark_file(master_abs: str, out_abs: str, raw_config: dict | None) -> dict:
    """Bake the promo watermark onto a copy of the clean master.

    Returns the normalized config plus (width, height, bytes) of the output.
    """
    cfg = normalize_watermark_config(raw_config)
    with Image.open(master_abs) as src:
        src.load()
        base = ImageOps.exif_transpose(src)
        has_alpha = base.mode in ("RGBA", "LA") or (
            base.mode == "P" and "transparency" in base.info
        )
        if has_alpha:
            base = base.convert("RGBA")
            target = Image.new("RGBA", base.size, (0, 0, 0, 0))
            draw = ImageDraw.Draw(target)
        else:
            base = base.convert("RGB")
            target = base
            draw = ImageDraw.Draw(base, "RGBA")
        width, height = base.size
        text = watermark_text_for(cfg["case"], cfg["mark"])
        target_width = max(32.0, width * float(cfg["scale"]))
        base_size = max(12, int(width * 0.18))
        font = _load_font(base_size)
        bbox = draw.textbbox((0, 0), text, font=font)
        measured = max(1, bbox[2] - bbox[0])
        font_size = max(12, int(base_size * target_width / measured))
        font = _load_font(font_size)
        bbox = draw.textbbox((0, 0), text, font=font)
        text_w = bbox[2] - bbox[0]
        text_h = bbox[3] - bbox[1]
        center_x = float(cfg["x"]) * width
        center_y = float(cfg["y"]) * height
        glyph_left = center_x - text_w / 2
        glyph_top = center_y - text_h / 2
        x = glyph_left - bbox[0]
        y = glyph_top - bbox[1]
        if cfg["background"] != "none":
            pad_x = max(2, int(round(font_size * 0.28)))
            pad_y = max(2, int(round(font_size * 0.16)))
            radius = max(4, int(round(font_size * 0.20)))
            br, bg, bb = WATERMARK_COLORS[cfg["background"]]
            draw.rounded_rectangle(
                (
                    glyph_left - pad_x,
                    glyph_top - pad_y,
                    glyph_left + text_w + pad_x,
                    glyph_top + text_h + pad_y,
                ),
                radius=radius,
                fill=(br, bg, bb, 235),
            )
        r, g, b = WATERMARK_COLORS[cfg["color"]]
        draw.text((x, y), text, font=font, fill=(r, g, b, 235))
        result = Image.alpha_composite(base, target) if has_alpha else base
        os.makedirs(os.path.dirname(out_abs), exist_ok=True)
        tmp = f"{out_abs}.{uuid.uuid4().hex}.tmp"
        try:
            result.save(tmp, format="PNG")
            os.replace(tmp, out_abs)
        except Exception:
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except OSError:
                pass
            raise
    w, h = image_dimensions(out_abs)
    return {**cfg, "width": w, "height": h, "bytes": os.path.getsize(out_abs)}


# ── Eligibility ───────────────────────────────────────────────────────
def user_has_active_purchase(conn, user) -> bool:
    if user is None:
        return False
    if user["is_admin"]:
        return True
    row = conn.execute(
        """
        SELECT 1 FROM purchases
        WHERE user_id = ? AND paid_ts IS NOT NULL
          AND COALESCE(refunded_cents, 0) < (amount_cents + COALESCE(tax_cents, 0))
        LIMIT 1
        """,
        (user["id"],),
    ).fetchone()
    return row is not None


def temp_files_available(row) -> bool:
    keys = row.keys() if hasattr(row, "keys") else []
    if "original_media_path" not in keys or "result_media_path" not in keys:
        return False
    if row["status"] != "success" or row["mode"] not in ("paid", "admin"):
        return False
    if row["media_deleted"] if "media_deleted" in keys else False:
        return False
    expires = row["media_expires_ts"] if "media_expires_ts" in keys else None
    if expires is None or float(expires) <= time.time():
        return False
    before = safe_media_path(row["original_media_path"])
    after = safe_media_path(row["result_media_path"])
    return bool(before and after and os.path.isfile(before) and os.path.isfile(after))


def showcase_info_for_generation(conn, user, row) -> dict:
    """Eligibility/status info embedded in generation API payloads."""
    info = {
        "eligible": False,
        "status": None,
        "entry_id": None,
        "reason": None,
        "expires_at": None,
    }
    if row is None:
        return info
    keys = row.keys()
    if "media_expires_ts" in keys and row["media_expires_ts"]:
        info["expires_at"] = db.now_iso(float(row["media_expires_ts"]))
    if conn is not None and "id" in keys:
        entry = conn.execute(
            "SELECT id, status FROM showcase_entries WHERE generation_id = ?",
            (row["id"],),
        ).fetchone()
        if entry is not None:
            info["status"] = entry["status"]
            info["entry_id"] = entry["id"]
            info["reason"] = "already_submitted"
    if user is None or "user_id" not in keys or row["user_id"] != user["id"]:
        info["reason"] = info["reason"] or "not_owner"
        return info
    if info["status"] is not None:
        return info
    if row["status"] != "success":
        info["reason"] = "not_success"
        return info
    if row["mode"] not in ("paid", "admin"):
        info["reason"] = "free_trial"
        return info
    if conn is None:
        info["reason"] = "unavailable"
        return info
    if not user_has_active_purchase(conn, user):
        info["reason"] = "purchase_required"
        return info
    if not temp_files_available(row):
        info["reason"] = "temp_expired"
        return info
    info["eligible"] = True
    info["reason"] = None
    return info


# ── Create/showcase entry ─────────────────────────────────────────────
def _clean_text(value, limit: int) -> str | None:
    text = " ".join(str(value or "").split())[:limit]
    return text or None


def submit_entry(
    conn,
    user,
    generation_id: str,
    *,
    display_name: str | None = None,
    caption: str | None = None,
    consent: bool = False,
):
    if consent is not True:
        raise ShowcaseError(
            "Please tick the showcase consent checkbox to submit.",
            "consent_required",
            400,
        )
    gen_id = str(generation_id or "").strip()[:64]
    if not gen_id:
        raise ShowcaseError("Choose a generation to submit.", "missing_generation", 400)
    row = conn.execute(
        "SELECT * FROM generations WHERE id = ? AND user_id = ?",
        (gen_id, user["id"]),
    ).fetchone()
    if row is None:
        raise ShowcaseError("Generation not found.", "not_found", 404)
    if row["status"] != "success":
        raise ShowcaseError(
            "Only successful generations can be submitted.", "not_success", 409
        )
    if row["mode"] not in ("paid", "admin"):
        raise ShowcaseError(
            "Free trial generations can't be submitted to the showcase.",
            "free_trial",
            403,
        )
    if not user_has_active_purchase(conn, user):
        raise ShowcaseError(
            "A paid, non-refunded purchase is required to submit to the showcase.",
            "purchase_required",
            403,
        )
    existing = conn.execute(
        "SELECT id, status FROM showcase_entries WHERE generation_id = ?", (gen_id,)
    ).fetchone()
    if existing is not None:
        raise ShowcaseError(
            "This generation has already been submitted to the showcase.",
            "already_submitted",
            409,
        )
    if not temp_files_available(row):
        raise ShowcaseError(
            "The full-resolution files for this result have expired (they are kept for 14 days).",
            "temp_expired",
            410,
        )

    before_abs = safe_media_path(row["original_media_path"])
    after_master_abs = safe_media_path(row["result_media_path"])
    if not before_abs or not after_master_abs:
        raise ShowcaseError(
            "The full-resolution files for this result are no longer available.",
            "temp_expired",
            410,
        )

    entry_id = uuid.uuid4().hex
    dir_path = _showcase_dir(entry_id)
    os.makedirs(dir_path, exist_ok=True)
    before_ext = os.path.splitext(before_abs)[1].lstrip(".").lower() or "jpg"
    before_dest = os.path.join(dir_path, f"before.{before_ext}")
    master_dest = os.path.join(dir_path, "after-master.png")
    try:
        shutil.copy2(before_abs, before_dest)
        shutil.copy2(after_master_abs, master_dest)
        # No promo watermark initially, so the public full image is the master.
        after_full_dest = master_dest
        deriv = regenerate_derivatives(entry_id, before_dest, after_full_dest)
        before_w, before_h = image_dimensions(before_dest)
        after_w, after_h = image_dimensions(after_full_dest)
        before_bytes = os.path.getsize(before_dest)
        after_bytes = os.path.getsize(after_full_dest)
    except Exception:
        delete_entry_files(entry_id)
        raise

    ts = time.time()
    is_admin = bool(user["is_admin"])
    status = "published" if is_admin else "pending"
    max_order = conn.execute(
        "SELECT COALESCE(MAX(sort_order), -1) AS m FROM showcase_entries"
    ).fetchone()["m"]
    sort_order = int(max_order or 0) + 1
    display_name_clean = _clean_text(display_name, 60)
    caption_clean = _clean_text(caption, 240)
    with db.transaction(conn):
        conn.execute(
            """
            INSERT INTO showcase_entries
                (id, user_id, generation_id, status, display_name, caption,
                 featured, sort_order, is_admin,
                 before_full_path, after_full_path, after_master_path,
                 before_display_path, after_display_path,
                 before_thumb_path, after_thumb_path,
                 before_width, before_height, after_width, after_height,
                 before_bytes, after_bytes, watermark_config, credit_awarded,
                 created_at, created_ts, published_at, published_ts, updated_at, updated_ts)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0,
                    ?, ?, ?, ?, ?, ?)
            """,
            (
                entry_id,
                user["id"],
                gen_id,
                status,
                display_name_clean,
                caption_clean,
                sort_order,
                1 if is_admin else 0,
                to_rel_path(before_dest),
                to_rel_path(after_full_dest),
                to_rel_path(master_dest),
                deriv["before_display_path"],
                deriv["after_display_path"],
                deriv["before_thumb_path"],
                deriv["after_thumb_path"],
                before_w,
                before_h,
                after_w,
                after_h,
                before_bytes,
                after_bytes,
                db.now_iso(ts),
                ts,
                db.now_iso(ts) if status == "published" else None,
                ts if status == "published" else None,
                db.now_iso(ts),
                ts,
            ),
        )
        if status == "published":
            conn.execute(
                "UPDATE showcase_entries SET approved_by_user_id = ? WHERE id = ?",
                (user["id"], entry_id),
            )
    logger.info(
        "Showcase submitted: entry=%s generation=%s user=%s status=%s",
        entry_id,
        gen_id,
        user["id"],
        status,
    )
    return conn.execute("SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)).fetchone()


# ── Serialization ─────────────────────────────────────────────────────
def serialize_public_entry(row) -> dict:
    entry_id = row["id"]
    return {
        "id": entry_id,
        "label": PUBLIC_LABEL,
        "display_name": row["display_name"] or None,
        "caption": row["caption"] or None,
        "featured": bool(row["featured"]),
        "sort_order": int(row["sort_order"] or 0),
        "published_at": row["published_at"],
        "before": {
            "display_url": f"/api/showcase/{entry_id}/media/before/display",
            "thumb_url": f"/api/showcase/{entry_id}/media/before/thumb",
            "download_url": f"/api/showcase/{entry_id}/download/before",
            "width": int(row["before_width"] or 0),
            "height": int(row["before_height"] or 0),
            "bytes": int(row["before_bytes"] or 0),
        },
        "after": {
            "display_url": f"/api/showcase/{entry_id}/media/after/display",
            "thumb_url": f"/api/showcase/{entry_id}/media/after/thumb",
            "download_url": f"/api/showcase/{entry_id}/download/after",
            "width": int(row["after_width"] or 0),
            "height": int(row["after_height"] or 0),
            "bytes": int(row["after_bytes"] or 0),
        },
    }


def serialize_admin_entry(row) -> dict:
    keys = row.keys()
    payload = serialize_public_entry(row)
    payload.update(
        {
            "status": row["status"],
            "generation_id": row["generation_id"],
            "user_id": row["user_id"],
            "owner_email": row["owner_email"] if "owner_email" in keys else None,
            "owner_name": row["owner_name"] if "owner_name" in keys else None,
            "is_admin": bool(row["is_admin"]),
            "credit_awarded": bool(row["credit_awarded"]),
            "approved_by_user_id": row["approved_by_user_id"],
            "created_at": row["created_at"],
            "reviewed_at": row["reviewed_at"],
            "published_at": row["published_at"],
            "updated_at": row["updated_at"],
            "submitted_name": row["display_name"] or "",
            "submitted_caption": row["caption"] or "",
            "watermark_config": json.loads(row["watermark_config"])
            if row["watermark_config"]
            else None,
            "generation_mode": row["generation_mode"] if "generation_mode" in keys else None,
            "is_admin_generated": bool(
                row["is_admin"]
                and (
                    ("generation_mode" in keys and row["generation_mode"] == "admin")
                    or ("generation_mode" not in keys)
                )
            ),
        }
    )
    return payload


# ── Serving helpers ───────────────────────────────────────────────────
def _get_entry(conn, entry_id: str):
    return conn.execute(
        "SELECT * FROM showcase_entries WHERE id = ?", (str(entry_id),)
    ).fetchone()


def _is_admin_request() -> bool:
    try:
        user = auth.get_current_user()
        return bool(user and user["is_admin"])
    except Exception:
        return False


def _serve_file(abs_path: str, *, download_name: str | None, public: bool, cache_seconds: int = 86400):
    if not abs_path or not os.path.isfile(abs_path):
        return jsonify({"error": "File not found.", "code": "not_found"}), 404
    mimetype = mimetypes.guess_type(abs_path)[0] or "application/octet-stream"
    response = send_file(
        abs_path,
        mimetype=mimetype,
        as_attachment=bool(download_name),
        download_name=download_name or os.path.basename(abs_path),
        conditional=True,
        etag=True,
        max_age=cache_seconds if public else 0,
    )
    if public:
        response.headers["Cache-Control"] = (
            f"public, max-age={cache_seconds}, stale-while-revalidate=604800"
        )
    else:
        response.headers["Cache-Control"] = "private, no-store"
    return response


def _entry_media_response(entry, side: str, size: str):
    if size == "fill":
        return None
    col = {
        ("before", "display"): "before_display_path",
        ("after", "display"): "after_display_path",
        ("before", "thumb"): "before_thumb_path",
        ("after", "thumb"): "after_thumb_path",
    }.get((side, size))
    if col is None:
        return None
    rel = entry[col] if col in entry.keys() else None
    if not rel:
        rel = entry["before_full_path"] if side == "before" else entry["after_full_path"]
    return safe_media_path(rel)


def _entry_full_response(entry, side: str):
    col = "before_full_path" if side == "before" else "after_full_path"
    return safe_media_path(entry[col])


def _entry_download_name(entry, side: str, abs_path: str) -> str:
    ext = os.path.splitext(abs_path)[1].lstrip(".").lower()
    short = entry["id"][:8]
    if side == "before":
        return f"8image-showcase-{short}-original.{ext or 'jpg'}"
    return f"8image-showcase-{short}-8k.{ext or 'png'}"


# ── Public routes ─────────────────────────────────────────────────────
@showcase_bp.get("")
@showcase_bp.get("/")
def public_showcase():
    conn = db.get_db()
    featured_only = str(request.args.get("featured", "")).lower() in ("1", "true", "yes")
    try:
        limit = int(request.args.get("limit", 100))
    except (TypeError, ValueError):
        limit = 100
    limit = max(1, min(limit, 200))
    where = "WHERE status = 'published'"
    params: list = []
    if featured_only:
        where += " AND featured = 1"
    rows = conn.execute(
        f"""
        SELECT * FROM showcase_entries
        {where}
        ORDER BY featured DESC, sort_order ASC, published_ts DESC, created_ts DESC
        LIMIT ?
        """,
        (*params, limit),
    ).fetchall()
    total = conn.execute(
        f"SELECT COUNT(*) AS c FROM showcase_entries {where}", params
    ).fetchone()["c"]
    response = jsonify(
        {
            "items": [serialize_public_entry(row) for row in rows],
            "total": int(total),
            "published_count": int(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM showcase_entries WHERE status = 'published'"
                ).fetchone()["c"]
            ),
        }
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@showcase_bp.get("/<entry_id>/media/<side>/<size>")
def showcase_media(entry_id: str, side: str, size: str):
    if side not in ("before", "after") or size not in ("display", "thumb"):
        return jsonify({"error": "Not found."}), 404
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None:
        return jsonify({"error": "Not found."}), 404
    is_admin_view = _is_admin_request()
    if entry["status"] != "published" and not is_admin_view:
        return jsonify({"error": "Not found."}), 404
    abs_path = _entry_media_response(entry, side, size)
    if not abs_path:
        # Fallback to the full-resolution file if a derivative is missing.
        abs_path = _entry_full_response(entry, side)
    return _serve_file(abs_path, download_name=None, public=entry["status"] == "published")


@showcase_bp.get("/<entry_id>/download/<side>")
def showcase_download(entry_id: str, side: str):
    if side not in ("before", "after"):
        return jsonify({"error": "Not found."}), 404
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None:
        return jsonify({"error": "Not found."}), 404
    is_admin_view = _is_admin_request()
    if entry["status"] != "published" and not is_admin_view:
        return jsonify({"error": "Not found."}), 404
    abs_path = _entry_full_response(entry, side)
    if not abs_path:
        return jsonify({"error": "File not found.", "code": "not_found"}), 404
    return _serve_file(
        abs_path,
        download_name=_entry_download_name(entry, side, abs_path),
        public=entry["status"] == "published",
    )


@showcase_bp.post("/submissions")
def create_submission():
    user = auth.get_current_user()
    if user is None:
        return jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401
    data = request.get_json(silent=True) or {}
    conn = db.get_db()
    try:
        entry = submit_entry(
            conn,
            user,
            str(data.get("generation_id", "")),
            display_name=data.get("display_name"),
            caption=data.get("caption"),
            consent=data.get("consent") is True,
        )
    except ShowcaseError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    except Exception:
        logger.exception("Showcase submission failed for user %s", user["id"])
        return jsonify({"error": "Could not submit this image to the showcase."}), 500
    refreshed = db.get_user_by_id(conn, user["id"])
    return (
        jsonify(
            {
                "entry": serialize_admin_entry(entry),
                "user": db.public_user(refreshed, conn),
                "message": (
                    "Published to the showcase."
                    if entry["status"] == "published"
                    else "Submitted for review. We'll publish it once it's approved."
                ),
            }
        ),
        201,
    )


# ── Admin helpers (called from admin blueprint routes) ────────────────
def _award_showcase_credit(conn, admin_user, entry) -> dict:
    """Award a quarter credit on first approval (non-admin entries only)."""
    result = {"quarter_awarded": False, "token_awarded": False, "quarters": None}
    if entry["credit_awarded"] or entry["is_admin"] or not entry["user_id"]:
        return result
    target = db.get_user_by_id(conn, entry["user_id"])
    if target is None:
        return result
    quarters = int(target["showcase_quarters"] or 0) + 1
    token_awarded = False
    ts = time.time()
    if quarters >= 4:
        conn.execute(
            """
            UPDATE users SET showcase_quarters = 0,
                showcase_approved_total = showcase_approved_total + 1,
                token_balance = token_balance + 1
            WHERE id = ?
            """,
            (target["id"],),
        )
        refreshed = db.get_user_by_id(conn, target["id"])
        db.record_token_tx(
            conn,
            target["id"],
            1,
            "showcase_reward",
            reason="4 approved showcase results — 1 token added",
            balance_after=int(refreshed["token_balance"]) if refreshed else None,
            actor_user_id=admin_user["id"],
        )
        result["quarters"] = 0
        result["token_awarded"] = True
        token_awarded = True
    else:
        conn.execute(
            """
            UPDATE users SET showcase_quarters = ?,
                showcase_approved_total = showcase_approved_total + 1
            WHERE id = ?
            """,
            (quarters, target["id"]),
        )
        result["quarters"] = quarters
    conn.execute(
        "UPDATE showcase_entries SET credit_awarded = 1 WHERE id = ?", (entry["id"],)
    )
    result["quarter_awarded"] = True
    # Keep ts usage local for readability / audit logging.
    _ = ts
    _ = token_awarded
    return result


def _publish_entry(conn, admin_user, entry, *, award: bool) -> dict:
    """Mark an entry published inside the caller's transaction."""
    ts = time.time()
    conn.execute(
        """
        UPDATE showcase_entries SET
            status = 'published',
            published_at = COALESCE(published_at, ?),
            published_ts = COALESCE(published_ts, ?),
            reviewed_at = ?, reviewed_ts = ?,
            approved_by_user_id = COALESCE(approved_by_user_id, ?),
            updated_at = ?, updated_ts = ?
        WHERE id = ?
        """,
        (
            db.now_iso(ts),
            ts,
            db.now_iso(ts),
            ts,
            admin_user["id"],
            db.now_iso(ts),
            ts,
            entry["id"],
        ),
    )
    award_info = {"quarter_awarded": False, "token_awarded": False, "quarters": None}
    if award:
        fresh = conn.execute(
            "SELECT * FROM showcase_entries WHERE id = ?", (entry["id"],)
        ).fetchone()
        award_info = _award_showcase_credit(conn, admin_user, fresh)
    return award_info


def admin_list(conn, status_filter: str | None = None) -> dict:
    where = ""
    params: list = []
    if status_filter in ("pending", "published", "unpublished"):
        where = "WHERE e.status = ?"
        params.append(status_filter)
    rows = conn.execute(
        f"""
        SELECT e.*, u.email AS owner_email, u.name AS owner_name,
               g.mode AS generation_mode
        FROM showcase_entries e
        LEFT JOIN users u ON u.id = e.user_id
        LEFT JOIN generations g ON g.id = e.generation_id
        {where}
        ORDER BY CASE e.status WHEN 'pending' THEN 0 ELSE 1 END,
                 e.sort_order ASC, e.created_ts DESC
        """,
        params,
    ).fetchall()
    counts = {
        row["status"]: int(row["c"])
        for row in conn.execute(
            "SELECT status, COUNT(*) AS c FROM showcase_entries GROUP BY status"
        ).fetchall()
    }
    return {
        "entries": [serialize_admin_entry(row) for row in rows],
        "counts": {
            "pending": counts.get("pending", 0),
            "published": counts.get("published", 0),
            "unpublished": counts.get("unpublished", 0),
            "total": sum(counts.values()),
        },
    }


def admin_get(conn, entry_id: str):
    return conn.execute(
        """
        SELECT e.*, u.email AS owner_email, u.name AS owner_name,
               g.mode AS generation_mode
        FROM showcase_entries e
        LEFT JOIN users u ON u.id = e.user_id
        LEFT JOIN generations g ON g.id = e.generation_id
        WHERE e.id = ?
        """,
        (entry_id,),
    ).fetchone()


def admin_approve(entry_id: str, admin_user) -> tuple[dict, dict]:
    conn = db.get_db()
    with db.transaction(conn):
        entry = conn.execute(
            "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise ShowcaseError("Showcase entry not found.", "not_found", 404)
        if entry["status"] == "published":
            raise ShowcaseError("This entry is already published.", "already_published", 409)
        if entry["status"] != "pending":
            raise ShowcaseError(
                "Only pending entries can be approved. Use publish to re-list an unpublished entry.",
                "invalid_state",
                409,
            )
        award_info = _publish_entry(conn, admin_user, entry, award=True)
    row = admin_get(conn, entry_id)
    logger.info(
        "Showcase approved: entry=%s actor=%s award=%s",
        entry_id,
        admin_user["id"],
        award_info,
    )
    return serialize_admin_entry(row), award_info


def admin_reject(entry_id: str) -> None:
    conn = db.get_db()
    entry = conn.execute(
        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
    ).fetchone()
    if entry is None:
        raise ShowcaseError("Showcase entry not found.", "not_found", 404)
    if entry["status"] == "published":
        raise ShowcaseError(
            "Published entries can't be rejected; unpublish or delete them instead.",
            "invalid_state",
            409,
        )
    with db.transaction(conn):
        conn.execute("DELETE FROM showcase_entries WHERE id = ?", (entry_id,))
    delete_showcase_entry_paths(entry)
    try:
        import landing_demo

        landing_demo.remove_for_showcase_entry(entry_id)
    except Exception:
        logger.exception("Could not clean landing demo link for rejected entry %s", entry_id)
    logger.info("Showcase rejected and files deleted: entry=%s", entry_id)


def admin_set_published(entry_id: str, admin_user, published: bool) -> tuple[dict, dict]:
    conn = db.get_db()
    award_info = {"quarter_awarded": False, "token_awarded": False, "quarters": None}
    with db.transaction(conn):
        entry = conn.execute(
            "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise ShowcaseError("Showcase entry not found.", "not_found", 404)
        if published:
            if entry["status"] == "published":
                return serialize_admin_entry(admin_get(conn, entry_id)), award_info
            award = entry["status"] == "pending" and not entry["credit_awarded"]
            award_info = _publish_entry(conn, admin_user, entry, award=award)
        else:
            if entry["status"] == "pending":
                raise ShowcaseError(
                    "Pending entries can't be unpublished; approve or reject them instead.",
                    "invalid_state",
                    409,
                )
            ts = time.time()
            conn.execute(
                """
                UPDATE showcase_entries SET status = 'unpublished',
                    updated_at = ?, updated_ts = ?
                WHERE id = ?
                """,
                (db.now_iso(ts), ts, entry_id),
            )
    row = admin_get(conn, entry_id)
    return serialize_admin_entry(row), award_info


def admin_set_featured(entry_id: str, featured: bool) -> dict:
    conn = db.get_db()
    with db.transaction(conn):
        entry = conn.execute(
            "SELECT id FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise ShowcaseError("Showcase entry not found.", "not_found", 404)
        if featured:
            # Featured entries should be published; publish pending entries here too.
            pass
        ts = time.time()
        conn.execute(
            """
            UPDATE showcase_entries SET featured = ?, updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (1 if featured else 0, db.now_iso(ts), ts, entry_id),
        )
    return serialize_admin_entry(admin_get(conn, entry_id))


def admin_reorder(ids: list[str]) -> None:
    if not isinstance(ids, list):
        raise ShowcaseError("Provide an ordered list of entry ids.", "invalid_order", 400)
    conn = db.get_db()
    ts = time.time()
    with db.transaction(conn):
        for index, entry_id in enumerate(ids[:1000]):
            conn.execute(
                """
                UPDATE showcase_entries SET sort_order = ?, updated_at = ?, updated_ts = ?
                WHERE id = ?
                """,
                (index, db.now_iso(ts), ts, str(entry_id)),
            )


def admin_delete(entry_id: str, admin_user) -> None:
    conn = db.get_db()
    entry = conn.execute(
        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
    ).fetchone()
    if entry is None:
        raise ShowcaseError("Showcase entry not found.", "not_found", 404)
    with db.transaction(conn):
        conn.execute("DELETE FROM showcase_entries WHERE id = ?", (entry_id,))
    delete_showcase_entry_paths(entry)
    try:
        import landing_demo

        landing_demo.remove_for_showcase_entry(entry_id)
    except Exception:
        logger.exception("Could not clean landing demo link for deleted entry %s", entry_id)
    logger.info(
        "Showcase deleted by admin: entry=%s actor=%s status=%s",
        entry_id,
        admin_user["id"],
        entry["status"],
    )


def admin_update_watermark(entry_id: str, raw_config: dict | None) -> dict:
    conn = db.get_db()
    entry = admin_get(conn, entry_id)
    if entry is None:
        raise ShowcaseError("Showcase entry not found.", "not_found", 404)
    gen_mode = entry["generation_mode"]
    # Admin promo watermark is only for images generated by an admin on-site.
    if gen_mode != "admin":
        raise ShowcaseError(
            "The promo watermark can only be used on admin-generated images.",
            "admin_generated_only",
            403,
        )
    master_abs = safe_media_path(entry["after_master_path"])
    if not master_abs or not os.path.isfile(master_abs):
        raise ShowcaseError("The clean master file is missing.", "master_missing", 410)
    cfg = normalize_watermark_config(raw_config)
    dir_path = _showcase_dir(entry_id)
    after_abs = os.path.join(dir_path, "after.png")
    try:
        if cfg["enabled"]:
            baked = bake_watermark_file(master_abs, after_abs, cfg)
            after_full_abs = after_abs
            after_full_rel = to_rel_path(after_abs)
            cfg["width"] = baked["width"]
        else:
            after_full_abs = master_abs
            after_full_rel = entry["after_master_path"]
            cfg["width"], cfg["height"] = image_dimensions(master_abs)
            cfg["bytes"] = os.path.getsize(master_abs)
            # Remove a stale baked copy when the watermark is disabled.
            if os.path.isfile(after_abs) and os.path.abspath(after_abs) != os.path.abspath(master_abs):
                try:
                    os.remove(after_abs)
                except OSError:
                    pass
        after_display = os.path.join(dir_path, "after-display.webp")
        after_thumb = os.path.join(dir_path, "after-thumb.webp")
        make_webp(after_full_abs, after_display, max(256, int(config.SHOWCASE_DISPLAY_MAX_DIM)))
        make_webp(after_full_abs, after_thumb, max(128, int(config.SHOWCASE_THUMB_MAX_DIM)))
        width, height = image_dimensions(after_full_abs)
        size_bytes = os.path.getsize(after_full_abs)
    except Exception:
        logger.exception("Could not bake showcase watermark for %s", entry_id)
        raise ShowcaseError("Could not apply the watermark.", "watermark_failed", 500)
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE showcase_entries SET
                after_full_path = ?, after_display_path = ?, after_thumb_path = ?,
                after_width = ?, after_height = ?, after_bytes = ?,
                watermark_config = ?, updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (
                after_full_rel,
                to_rel_path(after_display),
                to_rel_path(after_thumb),
                width,
                height,
                size_bytes,
                json.dumps(cfg, separators=(",", ":")),
                db.now_iso(ts),
                ts,
                entry_id,
            ),
        )
    logger.info(
        "Showcase watermark updated: entry=%s enabled=%s case=%s mark=%s color=%s background=%s pos=(%s,%s) scale=%s",
        entry_id,
        cfg["enabled"],
        cfg["case"],
        cfg["mark"],
        cfg["color"],
        cfg["background"],
        cfg["x"],
        cfg["y"],
        cfg["scale"],
    )
    return serialize_admin_entry(admin_get(conn, entry_id))


# ── Temporary generation cleanup ──────────────────────────────────────
def cleanup_generation_temp_files(conn, now: float | None = None) -> int:
    """Delete temporary full-res generation files older than the retention window.

    Called by the background worker; also removes files belonging to failed
    generations. Approved/pending showcase files live in a separate directory
    and are never touched here.
    """
    now = now if now is not None else time.time()
    days = max(1, int(config.MEDIA_RETENTION_DAYS))
    cutoff = now - days * 86400
    rows = conn.execute(
        """
        SELECT id, status, finished_ts, created_ts, media_expires_ts,
               original_media_path, result_media_path, media_deleted
        FROM generations
        WHERE original_media_path IS NOT NULL OR result_media_path IS NOT NULL
        """
    ).fetchall()
    removed = 0
    for row in rows:
        gen_id = row["id"]
        expired = False
        if row["status"] == "failed":
            expired = True
        elif row["status"] == "success":
            expires = row["media_expires_ts"]
            if expires is None:
                finished = float(row["finished_ts"] or row["created_ts"] or 0)
                expires = finished + days * 86400
            expired = float(expires) <= now or (
                row["finished_ts"] is not None and float(row["finished_ts"]) < cutoff
            )
        elif row["status"] == "processing":
            # Only clean stale processing rows left without files; live rows are
            # handled by the worker submission/poll flow.
            created = float(row["created_ts"] or now)
            if now - created > max(600, int(config.GENERATION_TIMEOUT_SECONDS) + 120):
                expired = True
        if not expired:
            continue
        delete_generation_temp(gen_id)
        with db.transaction(conn):
            conn.execute(
                """
                UPDATE generations SET original_media_path = NULL,
                    result_media_path = NULL, media_expires_ts = NULL,
                    media_deleted = 1
                WHERE id = ?
                """,
                (gen_id,),
            )
        removed += 1
    return removed


def cleanup_expired_showcase_entries(conn, now: float | None = None) -> int:
    """Remove showcase entries whose underlying files have gone missing."""
    removed = 0
    rows = conn.execute(
        "SELECT * FROM showcase_entries"
    ).fetchall()
    for row in rows:
        before = safe_media_path(row["before_full_path"])
        after = safe_media_path(row["after_full_path"])
        master = safe_media_path(row["after_master_path"])
        if not before or not after or not master or not (
            os.path.isfile(before) and os.path.isfile(after) and os.path.isfile(master)
        ):
            logger.warning("Removing showcase entry %s with missing files", row["id"])
            with db.transaction(conn):
                conn.execute("DELETE FROM showcase_entries WHERE id = ?", (row["id"],))
            delete_showcase_entry_paths(row)
            removed += 1
    return removed
