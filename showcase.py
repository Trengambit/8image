"""Public gallery: temporary full-res storage, submissions, downloads, watermarking.

Storage layout (under config.MEDIA_DIR, default <DATA_DIR>/media):
  temp/<generation_id>/original.<ext>   EXIF/GPS-stripped full-res original
  temp/<generation_id>/result.png       raw 8K PNG returned by Kie (paid/admin)
  showcase/<entry_id>/before.<ext>      permanent copy of the original
  showcase/<entry_id>/after-master.png  clean 8K master (admin re-editing)
  showcase/<entry_id>/marketing.png     optional admin-saved cropped/watermarked marketing copy
  showcase/<entry_id>/*-display.webp    ~2560px public display image
  showcase/<entry_id>/*-thumb.webp      ~800px grid thumbnail

Temporary generation files are deleted after 14 days (or immediately on
failure). Showcase files are copied at submission time, survive account
deletion once approved, and are only removed when an admin rejects/deletes or
support removes them.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import math
import mimetypes
import os
import re
import shutil
import sqlite3
import struct
import threading
import time
import uuid
from collections import deque
from contextlib import nullcontext
from datetime import datetime, timezone

from flask import Blueprint, Response, jsonify, request, send_file
from PIL import Image, ImageDraw, ImageFont, ImageOps

import abuse
import auth
import config
import db
import rate_limit
import watermark_fonts

logger = logging.getLogger(__name__)

showcase_bp = Blueprint("showcase", __name__, url_prefix="/api/showcase")

PUBLIC_LABEL = "Community photo"
WATERMARK_BASE_TEXT = "image.8thfloorhq.com"
# Keep font keys/weights in sync with frontend/src/lib/watermark.js and the
# @font-face declarations in frontend/src/index.css. Dynamic Fontsource fonts
# are resolved through watermark_fonts.py.
WATERMARK_FONTS = watermark_fonts.BUILTIN_FONTS
WATERMARK_DEFAULT_FONT = "space-grotesk"
WATERMARK_FONT_PATH = os.path.join(
    config.ASSETS_DIR, "fonts", WATERMARK_FONTS[WATERMARK_DEFAULT_FONT]["file"]
)
WATERMARK_LEGACY_COLORS = {
    "black": "#000000",
    "orange": "#f97316",
    "white": "#ffffff",
}
WATERMARK_DEFAULTS = {
    "enabled": True,
    "text": WATERMARK_BASE_TEXT,
    "case": "original",
    "mark": False,
    "logo": False,
    "font": WATERMARK_DEFAULT_FONT,
    "weight": 700,
    "color": "#f97316",
    "background": "none",
    "background_opacity": 1.0,
    "outline": False,
    "outline_color": "#000000",
    "outline_width": 0.06,
    "opacity": 0.92,
    "x": 0.5,
    "y": 0.86,
    "scale": 0.42,
    "logo_side": "left",
    "letter_spacing": 0.0,
    "line_height": 1.15,
    "padding_x": 0.28,
    "padding_y": 0.16,
    "radius": 0.2,
    "align": "center",
    "rotation": 0,
}
WATERMARK_CASES = ("original", "lower", "upper", "uppercase")
WATERMARK_ALIGNS = ("left", "center", "right")
# Keep in sync with frontend/src/lib/watermark.js. The infinity mark is the
# built-in default logo placeholder (and legacy `mark` option).
MARK_WIDTH_EM = 1.35
MARK_HEIGHT_EM = 0.58
MARK_GAP_EM = 0.34
MARK_STROKE_EM = 0.13
LOGO_HEIGHT_EM = 0.88
LOGO_MAX_WIDTH_EM = 2.4
LOGO_SIDES = ("left", "right")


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


def marketing_path(entry_id: str) -> str:
    return os.path.join(_showcase_dir(entry_id), "marketing.png")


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
        "edited_full_path",
        "edited_display_path",
        "edited_thumb_path",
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


def _oriented_dimensions(im: Image.Image) -> tuple[int, int]:
    """Read the dimensions that the browser and exif_transpose will see."""
    # Do not call getexif on PNGs without EXIF. Pillow may decode pixels
    # looking for metadata after the image data, even on a history request.
    if ("exif" in im.info or im.format == "TIFF") and im.getexif().get(274) in (5, 6, 7, 8):
        return im.height, im.width
    return im.size


def image_dimensions(path: str) -> tuple[int, int]:
    try:
        with Image.open(path) as im:
            return _oriented_dimensions(im)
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
def _load_font(size: int, font_key: str = WATERMARK_DEFAULT_FONT, weight: int = 700):
    path, effective_weight = watermark_fonts.font_file_path(font_key, weight)
    font = ImageFont.truetype(path, max(1, int(round(size))))
    try:
        axes = font.get_variation_axes()
        values = []
        for axis in axes:
            name = axis.get("name", "")
            if isinstance(name, bytes):
                name = name.decode("utf-8", "ignore")
            lname = str(name).lower()
            if "weight" in lname or lname == "wght":
                lo = axis.get("minimum", 100)
                hi = axis.get("maximum", 900)
                values.append(max(lo, min(hi, int(effective_weight))))
            else:
                values.append(axis.get("default", axis.get("minimum", 400)))
        if values:
            font.set_variation_by_axes(values)
    except Exception:
        # Static fonts (or older Pillow) simply ignore the weight axis.
        pass
    return font


def watermark_text_for(
    case: str, mark: bool, text: str | None = None, *, allow_empty: bool = False
) -> str:
    base = text if isinstance(text, str) and text.strip() else ""
    if not base and not allow_empty:
        base = WATERMARK_BASE_TEXT
    base = base.replace("\r\n", "\n").replace("\r", "\n").strip()[:200]
    if not base and not allow_empty:
        base = WATERMARK_BASE_TEXT
    case = (case or "lower").lower()
    if case == "uppercase":
        base = base.upper()
    elif case == "upper":
        base = base[0].upper() + base[1:]
    elif case == "lower":
        base = base.lower()
    if mark:
        base = f"∞  {base}"
    return base


def _normalize_hex_color(value, default: str) -> str:
    raw = str(value if value is not None else "").strip().lower()
    if raw in WATERMARK_LEGACY_COLORS:
        return WATERMARK_LEGACY_COLORS[raw]
    if re.fullmatch(r"#[0-9a-f]{6}", raw):
        return raw
    if re.fullmatch(r"#[0-9a-f]{3}", raw):
        return f"#{raw[1] * 2}{raw[2] * 2}{raw[3] * 2}"
    return default


def _hex_to_rgb(value: str) -> tuple[int, int, int]:
    raw = value.lstrip("#")
    return tuple(int(raw[i : i + 2], 16) for i in (0, 2, 4))


def normalize_watermark_config(raw: dict | None) -> dict:
    raw = raw if isinstance(raw, dict) else {}

    def as_bool(value, default):
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            return value.strip().lower() in ("1", "true", "yes", "on")
        if value is None:
            return default
        return bool(value)

    def clamp_float(value, default, lo, hi):
        try:
            f = float(value)
        except (TypeError, ValueError):
            f = default
        if not (f == f):  # NaN
            f = default
        return max(lo, min(hi, f))

    default = WATERMARK_DEFAULTS
    case = str(raw.get("case", default["case"])).strip().lower()
    if case not in WATERMARK_CASES:
        case = default["case"]
    raw_font = str(raw.get("font", default["font"])).strip().lower()
    font = watermark_fonts.normalize_font_id(raw_font) or default["font"]
    if font in WATERMARK_FONTS:
        font_cfg = WATERMARK_FONTS[font]
        weight = int(
            round(
                clamp_float(
                    raw.get("weight"),
                    default["weight"],
                    font_cfg["min_weight"],
                    font_cfg["max_weight"],
                )
            )
        )
    else:
        # Dynamic Fontsource fonts are snapped to an available weight when baked.
        weight = int(round(clamp_float(raw.get("weight"), default["weight"], 100, 900)))
    align = str(raw.get("align", default["align"])).strip().lower()
    if align not in WATERMARK_ALIGNS:
        align = default["align"]
    logo_side = str(raw.get("logo_side", default.get("logo_side", "left"))).strip().lower()
    if logo_side not in LOGO_SIDES:
        logo_side = default.get("logo_side", "left")
    mark = as_bool(raw.get("mark"), default["mark"])
    logo = as_bool(raw.get("logo"), default.get("logo", False))
    text_raw = raw.get("text", default["text"])
    if not isinstance(text_raw, str):
        text_raw = default["text"]
    text = text_raw.replace("\r\n", "\n").replace("\r", "\n").strip()[:200]
    # Empty text is a valid logo-only watermark when the built-in mark or the
    # uploaded logo is shown. Without text and without a logo/mark, keep the
    # seeded default domain so "Add branding" always has visible content.
    if not text and not (mark or logo):
        text = default["text"]
    text = "\n".join(text.split("\n")[:6])
    background_raw = str(raw.get("background", default["background"])).strip().lower()
    background = (
        "none"
        if background_raw in ("none", "transparent", "")
        else _normalize_hex_color(background_raw, "none")
    )
    crop = None
    raw_crop = raw.get("crop")
    if isinstance(raw_crop, dict):
        try:
            crop_x = float(raw_crop.get("x", 0))
            crop_y = float(raw_crop.get("y", 0))
            crop_w = float(raw_crop.get("w", 1))
            crop_h = float(raw_crop.get("h", 1))
        except (TypeError, ValueError):
            crop_x = crop_y = crop_w = crop_h = float("nan")
        if all(math.isfinite(v) for v in (crop_x, crop_y, crop_w, crop_h)):
            crop_w = max(0.01, min(1.0, crop_w))
            crop_h = max(0.01, min(1.0, crop_h))
            crop_x = max(0.0, min(crop_x, 1.0 - crop_w))
            crop_y = max(0.0, min(crop_y, 1.0 - crop_h))
            # Keep full precision until the crop is converted to actual pixels.
            if crop_w != 1 or crop_h != 1:
                crop = {"x": crop_x, "y": crop_y, "w": crop_w, "h": crop_h}

    return {
        "enabled": as_bool(raw.get("enabled"), default["enabled"]),
        "text": text,
        "case": case,
        "mark": mark,
        "logo": logo,
        "font": font,
        "weight": weight,
        "color": _normalize_hex_color(raw.get("color"), default["color"]),
        "background": background,
        "background_opacity": round(
            clamp_float(
                raw.get("background_opacity"),
                default["background_opacity"],
                0.0,
                1.0,
            ),
            4,
        ),
        "outline": as_bool(raw.get("outline"), default["outline"]),
        "outline_color": _normalize_hex_color(
            raw.get("outline_color"), default["outline_color"]
        ),
        "outline_width": round(
            clamp_float(
                raw.get("outline_width"),
                default["outline_width"],
                0.0,
                0.35,
            ),
            4,
        ),
        "opacity": round(
            clamp_float(raw.get("opacity"), default["opacity"], 0.05, 1.0), 4
        ),
        "x": round(clamp_float(raw.get("x"), default["x"], 0.0, 1.0), 4),
        "y": round(clamp_float(raw.get("y"), default["y"], 0.0, 1.0), 4),
        "scale": round(clamp_float(raw.get("scale"), default["scale"], 0.05, 0.95), 4),
        "logo_side": logo_side,
        "letter_spacing": round(
            clamp_float(
                raw.get("letter_spacing"),
                default["letter_spacing"],
                -0.08,
                0.5,
            ),
            4,
        ),
        "line_height": round(
            clamp_float(raw.get("line_height"), default["line_height"], 0.8, 2.0), 4
        ),
        "padding_x": round(
            clamp_float(raw.get("padding_x"), default["padding_x"], 0.0, 1.5), 4
        ),
        "padding_y": round(
            clamp_float(raw.get("padding_y"), default["padding_y"], 0.0, 1.5), 4
        ),
        "radius": round(clamp_float(raw.get("radius"), default["radius"], 0.0, 1.5), 4),
        "align": align,
        # One decimal supports the editor's 0.1-degree branding rotation step;
        # whole-degree inputs still serialize as the same value (e.g. 12.0).
        "rotation": round(
            clamp_float(raw.get("rotation"), default["rotation"], -180, 180), 1
        ),
        "crop": crop,
    }


def _measure_advances(font, line: str) -> tuple[list[str], list[float]]:
    chars = list(line)
    advances = []
    for ch in chars:
        try:
            w = float(font.getlength(ch))
        except Exception:
            w = 0.0
        advances.append(w)
    return chars, advances


def _infinity_points(cx: float, cy: float, width: float, height: float):
    steps = 72
    half_w = width / 2.0
    # max |sin*cos / (1 + sin^2)| == sqrt(2)/4, so this makes the drawn
    # height match `height` exactly (matching the frontend canvas renderer).
    y_scale = height * math.sqrt(2.0)
    points = []
    for i in range(steps + 1):
        t = (i / steps) * math.pi * 2.0
        sin_t = math.sin(t)
        cos_t = math.cos(t)
        denom = 1.0 + sin_t * sin_t
        x = cx + (half_w * cos_t) / denom
        y = cy + (y_scale * sin_t * cos_t) / denom
        points.append((x, y))
    return points


def _load_logo_image(logo_png_bytes: bytes | None):
    if not logo_png_bytes:
        return None
    try:
        with Image.open(io.BytesIO(logo_png_bytes)) as im:
            im.load()
            return im.convert("RGBA")
    except Exception:
        return None


def bake_watermark_file(
    master_abs: str | Image.Image,
    out_abs: str,
    raw_config: dict | None,
    logo_png_bytes: bytes | None = None,
) -> dict:
    """Bake the promo watermark onto a copy of the clean master.

    Layout mirrors frontend/src/lib/watermark.js so the main canvas export and
    the public gallery bake look the same (fonts, weight, letter spacing, outline,
    background box padding/opacity, alignment, opacity and rotation).
    Returns the normalized config plus (width, height, bytes) of the output.
    """
    cfg = normalize_watermark_config(raw_config)
    logo_img = _load_logo_image(logo_png_bytes)
    # Edited downloads already own a full-size pixel buffer. Reuse it as
    # input without an intermediate PNG encode, disk write and decode.
    source = nullcontext(master_abs) if isinstance(master_abs, Image.Image) else Image.open(master_abs)
    with source as src:
        src.load()
        base = ImageOps.exif_transpose(src)
        has_alpha = base.mode in ("RGBA", "LA") or (
            base.mode == "P" and "transparency" in base.info
        )
        mode = "RGBA" if has_alpha else "RGB"
        if base.mode != mode:
            base = base.convert(mode)
        width, height = base.size
        crop = cfg.get("crop")
        if crop:
            try:
                crop_w, crop_h = native_crop_dimensions(width, height, crop)
            except ValueError as exc:
                raise ShowcaseError(str(exc), "invalid_edit", 400) from exc
            base = base.crop(_native_crop_box(width, height, crop, crop_w, crop_h))
            width, height = base.size

        if not cfg["enabled"]:
            # Crop-only save: keep the image clean (no watermark layer).
            os.makedirs(os.path.dirname(out_abs), exist_ok=True)
            tmp = f"{out_abs}.{uuid.uuid4().hex}.tmp"
            try:
                base.save(tmp, format="PNG")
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

        # Snap dynamic fonts to an actual available weight (and clamp built-ins)
        # before rendering so the stored config matches the baked pixels.
        cfg["weight"] = watermark_fonts.resolve_weight(cfg["font"], cfg["weight"])

        # The infinity mark is rendered as the same vector lemniscate as the
        # frontend canvas; an uploaded SVG/PNG logo replaces it when enabled,
        # and "Show logo" without an upload uses the built-in infinity mark.
        use_legacy_mark = bool(cfg["mark"])
        use_custom_logo = (
            bool(cfg.get("logo")) and logo_img is not None and not use_legacy_mark
        )
        use_builtin_mark = use_legacy_mark or (
            bool(cfg.get("logo")) and logo_img is None and not use_legacy_mark
        )
        has_icon = use_builtin_mark or use_custom_logo
        logo_side = "right" if cfg.get("logo_side") == "right" else "left"
        # A logo/mark with empty text is logo-only branding: draw no text at
        # all (no fallback to the default domain).
        body_text = watermark_text_for(
            cfg["case"], False, cfg["text"], allow_empty=has_icon
        )
        if not has_icon and not body_text.strip():
            body_text = WATERMARK_BASE_TEXT
        raw_lines = body_text.split("\n")[:6]
        # Logo-only: centre it on its own and let the logo use the full overlay
        # width (there is no gap for missing text).
        has_text = any(line.strip() for line in raw_lines)
        target_width = max(4.0, width * float(cfg["scale"]))

        def _logo_size(font_size: float, img: Image.Image) -> tuple[float, float]:
            img_w = max(1.0, float(img.width))
            img_h = max(1.0, float(img.height))
            scale = min(
                (font_size * LOGO_HEIGHT_EM) / img_h,
                (font_size * LOGO_MAX_WIDTH_EM) / img_w,
            )
            return img_w * scale, img_h * scale

        base_font = _load_font(100, cfg["font"], cfg["weight"])
        base_glyph_widths = []
        for line in raw_lines:
            _, advances = _measure_advances(base_font, line)
            base_glyph_widths.append(sum(advances))
        if use_builtin_mark:
            icon_base_width = MARK_WIDTH_EM * 100.0 + (
                0.0 if has_text else MARK_STROKE_EM * 100.0
            )
        elif use_custom_logo:
            icon_base_width, _ = _logo_size(100.0, logo_img)
        else:
            icon_base_width = 0.0
        mark_base_extra = (
            icon_base_width + (MARK_GAP_EM * 100.0 if has_text else 0.0)
        ) if has_icon else 0.0
        base_line_widths = [
            glyph_width + (mark_base_extra if index == 0 else 0.0)
            for index, glyph_width in enumerate(base_glyph_widths)
        ]
        max_base_glyph = max(1.0, max(base_line_widths))
        font_size = max(1, int(round((target_width / max_base_glyph) * 100)))
        font = _load_font(font_size, cfg["font"], cfg["weight"])
        letter_spacing_px = font_size * float(cfg["letter_spacing"])
        if use_builtin_mark:
            mark_width = font_size * MARK_WIDTH_EM
            mark_height = font_size * MARK_HEIGHT_EM
        elif use_custom_logo:
            mark_width, mark_height = _logo_size(float(font_size), logo_img)
        else:
            mark_width = mark_height = 0.0
        mark_gap = font_size * MARK_GAP_EM if (has_icon and has_text) else 0.0
        mark_stroke = (
            max(1, int(round(font_size * MARK_STROKE_EM)))
            if use_builtin_mark
            else 0
        )

        # Text measurements relative to each line's baseline ("ls" anchor).
        measure_draw = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
        line_data = []
        max_line_width = 0.0
        max_ascent = 0.0
        max_descent = 0.0
        for index, line in enumerate(raw_lines):
            chars, advances = _measure_advances(font, line)
            glyph_width = sum(advances)
            mark_extra = mark_width + mark_gap if index == 0 and has_icon else 0.0
            line_width = max(
                0.0,
                glyph_width
                + letter_spacing_px * max(0, len(chars) - 1)
                + mark_extra,
            )
            if line.strip():
                try:
                    bbox = measure_draw.textbbox((0, 0), line, font=font, anchor="ls")
                    ascent = max(0.0, float(-bbox[1]))
                    descent = max(0.0, float(bbox[3]))
                except Exception:
                    ascent = font_size * 0.74
                    descent = font_size * 0.22
            else:
                ascent = font_size * 0.74
                descent = font_size * 0.22
            max_ascent = max(max_ascent, ascent)
            max_descent = max(max_descent, descent)
            max_line_width = max(max_line_width, line_width)
            line_data.append((chars, advances, line_width, ascent, descent))

        pad_x = max(0.0, font_size * float(cfg["padding_x"]))
        pad_y = max(0.0, font_size * float(cfg["padding_y"]))
        radius = max(0.0, font_size * float(cfg["radius"]))
        line_step = font_size * float(cfg["line_height"])
        block_height = max_ascent + max_descent + max(0, len(line_data) - 1) * line_step
        box_w = max(1.0, max_line_width + pad_x * 2)
        box_h = max(1.0, block_height + pad_y * 2)
        outline_width_px = (
            max(0.0, font_size * float(cfg["outline_width"]))
            if cfg["outline"]
            else 0.0
        )

        # Work on a compact RGBA layer around the watermark, then composite it
        # onto the image (handles alpha, opacity and rotation cleanly).
        margin = int(math.ceil(max(outline_width_px, font_size * 0.2) + 4))
        layer_w = max(1, int(math.ceil(box_w)) + margin * 2)
        layer_h = max(1, int(math.ceil(box_h)) + margin * 2)
        cx0 = layer_w / 2.0
        cy0 = layer_h / 2.0
        # Match the canvas renderer's rounded-rectangle radius clamping.
        radius = min(radius, box_w / 2.0, box_h / 2.0)
        opacity = float(cfg["opacity"])

        tr, tg, tb = _hex_to_rgb(cfg["color"])
        or_, og, ob = _hex_to_rgb(cfg["outline_color"])
        stroke_width = max(1, int(round(outline_width_px))) if outline_width_px > 0 else 0

        # The public frame draws the background, outline and fill as separate
        # source-over operations, each with its own globalAlpha. Build matching
        # RGBA layers and composite them in the same order instead of drawing
        # opaque glyphs over an opaque background and scaling the whole layer.
        background_layer = None
        if cfg["background"] != "none" and cfg["background_opacity"] > 0:
            br, bg, bb = _hex_to_rgb(cfg["background"])
            bg_alpha = int(round(255 * opacity * float(cfg["background_opacity"])))
            if bg_alpha > 0:
                background_layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
                bg_draw = ImageDraw.Draw(background_layer, "RGBA")
                bg_draw.rounded_rectangle(
                    (
                        cx0 - box_w / 2.0,
                        cy0 - box_h / 2.0,
                        cx0 + box_w / 2.0,
                        cy0 + box_h / 2.0,
                    ),
                    radius=radius,
                    fill=(br, bg, bb, bg_alpha),
                )

        outline_layer = None
        if stroke_width:
            outline_layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
        fill_layer = Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
        logo_layer = (
            Image.new("RGBA", (layer_w, layer_h), (0, 0, 0, 0))
            if use_custom_logo
            else None
        )
        outline_draw = (
            ImageDraw.Draw(outline_layer, "RGBA") if outline_layer is not None else None
        )
        fill_draw = ImageDraw.Draw(fill_layer, "RGBA")

        inner_left = cx0 - box_w / 2.0 + pad_x
        inner_right = cx0 + box_w / 2.0 - pad_x
        for index, (chars, advances, line_width, ascent, descent) in enumerate(
            line_data
        ):
            if cfg["align"] == "left":
                start_x = inner_left
            elif cfg["align"] == "right":
                start_x = inner_right - line_width
            else:
                start_x = cx0 - line_width / 2.0
            baseline_y = cy0 - block_height / 2.0 + max_ascent + index * line_step
            show_mark = index == 0 and has_icon
            text_width = glyph_width + letter_spacing_px * max(0, len(chars) - 1)
            if show_mark and logo_side == "right":
                mark_cx = start_x + text_width + mark_gap + mark_width / 2.0
                text_start_x = start_x
            elif show_mark:
                mark_cx = start_x + mark_width / 2.0
                text_start_x = start_x + mark_width + mark_gap
            else:
                mark_cx = 0.0
                text_start_x = start_x
            mark_cy = baseline_y + (descent - ascent) / 2.0 if show_mark else 0.0
            mark_points = (
                _infinity_points(mark_cx, mark_cy, mark_width, mark_height)
                if show_mark and use_builtin_mark
                else None
            )

            # Pass 1: outline/silhouette for the mark and glyphs (matching the
            # canvas renderer, which strokes all glyphs before filling them).
            if outline_draw is not None:
                if show_mark and use_builtin_mark:
                    outline_draw.line(
                        mark_points,
                        fill=(or_, og, ob, 255),
                        width=max(1, mark_stroke + 2 * stroke_width),
                        joint="curve",
                    )
                x = text_start_x
                for ch, advance in zip(chars, advances):
                    if ch.strip():
                        outline_draw.text(
                            (x, baseline_y),
                            ch,
                            font=font,
                            anchor="ls",
                            # Stroke only: the glyph interior is filled by the
                            # separate fill layer, matching canvas strokeText.
                            fill=(or_, og, ob, 0),
                            stroke_width=stroke_width,
                            stroke_fill=(or_, og, ob, 255),
                        )
                    x += advance + letter_spacing_px

            # Pass 2: fill the mark and glyphs in the text color.
            if show_mark and use_builtin_mark:
                fill_draw.line(
                    mark_points,
                    fill=(tr, tg, tb, 255),
                    width=max(1, mark_stroke),
                    joint="curve",
                )
            x = text_start_x
            for ch, advance in zip(chars, advances):
                if ch.strip():
                    fill_draw.text(
                        (x, baseline_y),
                        ch,
                        font=font,
                        anchor="ls",
                        fill=(tr, tg, tb, 255),
                    )
                x += advance + letter_spacing_px
            if show_mark and use_custom_logo and logo_layer is not None:
                lw = max(1, int(round(mark_width)))
                lh = max(1, int(round(mark_height)))
                resized_logo = logo_img.resize((lw, lh), Image.Resampling.LANCZOS)
                lx = int(round(mark_cx - mark_width / 2.0))
                ly = int(round(mark_cy - mark_height / 2.0))
                sx0 = max(0, -lx)
                sy0 = max(0, -ly)
                dx0 = max(0, lx)
                dy0 = max(0, ly)
                cw = min(resized_logo.width - sx0, layer_w - dx0)
                ch = min(resized_logo.height - sy0, layer_h - dy0)
                if cw > 0 and ch > 0:
                    logo_layer.alpha_composite(
                        resized_logo.crop((sx0, sy0, sx0 + cw, sy0 + ch)),
                        (dx0, dy0),
                    )

        def _apply_opacity(img):
            if opacity < 0.999:
                alpha = img.getchannel("A")
                img.putalpha(alpha.point(lambda a: int(round(a * opacity))))
            return img

        if outline_layer is not None:
            _apply_opacity(outline_layer)
        _apply_opacity(fill_layer)
        if logo_layer is not None:
            _apply_opacity(logo_layer)
        layer = background_layer
        if outline_layer is not None:
            layer = (
                outline_layer
                if layer is None
                else Image.alpha_composite(layer, outline_layer)
            )
        layer = fill_layer if layer is None else Image.alpha_composite(layer, fill_layer)
        if logo_layer is not None:
            layer = logo_layer if layer is None else Image.alpha_composite(layer, logo_layer)

        rotation = float(cfg["rotation"])
        if abs(rotation) > 1e-9:
            layer = layer.rotate(
                -rotation,
                resample=Image.Resampling.BICUBIC,
                expand=True,
            )

        center_x = float(cfg["x"]) * width
        center_y = float(cfg["y"]) * height
        dest_x = int(round(center_x - layer.width / 2.0))
        dest_y = int(round(center_y - layer.height / 2.0))
        # Clamp the *visible* pixels (alpha bbox) inside the image. Invisible
        # parts of the working layer (padding/margin) must not stop the
        # branding from reaching the image edge, while a visible background
        # box, outline, logo or glyphs may never be clipped outside it. This
        # mirrors the editor's visible-ink placement clamp.
        try:
            visible_bbox = layer.getbbox(alpha_only=True)
        except TypeError:  # very old Pillow without alpha_only
            visible_bbox = layer.getbbox()
        if visible_bbox is None:
            visible_bbox = (0, 0, layer.width, layer.height)
        vis_left, vis_top, vis_right, vis_bottom = visible_bbox
        min_dest_x = -int(vis_left)
        max_dest_x = width - int(vis_right)
        min_dest_y = -int(vis_top)
        max_dest_y = height - int(vis_bottom)
        if max_dest_x < min_dest_x:
            dest_x = int(round((width - (vis_right - vis_left)) / 2.0 - vis_left))
        else:
            dest_x = max(min_dest_x, min(max_dest_x, dest_x))
        if max_dest_y < min_dest_y:
            dest_y = int(round((height - (vis_bottom - vis_top)) / 2.0 - vis_top))
        else:
            dest_y = max(min_dest_y, min(max_dest_y, dest_y))
        if has_alpha:
            x0 = max(0, dest_x)
            y0 = max(0, dest_y)
            x1 = min(width, dest_x + layer.width)
            y1 = min(height, dest_y + layer.height)
            if x1 > x0 and y1 > y0:
                src_crop = layer.crop(
                    (x0 - dest_x, y0 - dest_y, x1 - dest_x, y1 - dest_y)
                )
                region = base.crop((x0, y0, x1, y1))
                base.paste(Image.alpha_composite(region, src_crop), (x0, y0))
        else:
            base.paste(layer, (dest_x, dest_y), layer)

        os.makedirs(os.path.dirname(out_abs), exist_ok=True)
        tmp = f"{out_abs}.{uuid.uuid4().hex}.tmp"
        try:
            base.save(tmp, format="PNG")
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


# ── Full edit recipes (crop / rotate / zoom / perspective / branding) ──
def native_crop_dimensions(
    width: int, height: int, crop: dict, *, validate: bool = True
) -> tuple[int, int]:
    """Keep the original pixel density, using the editor's positive Math.round rule."""
    out_w = max(1, math.floor(width * crop["w"] + 0.5))
    out_h = max(1, math.floor(height * crop["h"] + 0.5))
    # History may include valid past images above a new server budget.
    if validate:
        rate_limit.validate_edit_output_dimensions(out_w, out_h)
    return out_w, out_h


def _native_crop_box(width, height, crop, out_w, out_h):
    """Round the position once and keep the whole crop inside the image."""
    left = min(width - out_w, math.floor(crop["x"] * width + 0.5))
    top = min(height - out_h, math.floor(crop["y"] * height + 0.5))
    return left, top, left + out_w, top + out_h


def edit_dimension_hint(data: dict) -> tuple[int, int]:
    """Validate optional dimensions from older clients. They never resize a render."""
    if "out_w" not in data and "out_h" not in data:
        return 0, 0
    try:
        w, h = data.get("out_w"), data.get("out_h")
        if isinstance(w, bool) or isinstance(h, bool):
            raise ValueError
        out_w, out_h = int(w), int(h)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError("Output dimensions are invalid.") from exc
    rate_limit.validate_edit_output_dimensions(out_w, out_h)
    return out_w, out_h


def normalize_edit_recipe(raw: dict | None) -> dict:
    """Clamp edit geometry and validate legacy hints before opening a master."""
    src = raw if isinstance(raw, dict) else {}

    def clamp_float(value, default, lo, hi):
        try:
            n = float(value)
        except (TypeError, ValueError):
            n = default
        if not math.isfinite(n):
            n = default
        return max(lo, min(hi, n))

    raw_crop = src.get("crop") if isinstance(src.get("crop"), dict) else {}
    x = clamp_float(raw_crop.get("x"), 0.0, 0.0, 1.0)
    y = clamp_float(raw_crop.get("y"), 0.0, 0.0, 1.0)
    # Keep narrow and legacy crops consistent with the save API.
    w = clamp_float(raw_crop.get("w"), 1.0, 0.001, 1.0)
    h = clamp_float(raw_crop.get("h"), 1.0, 0.001, 1.0)
    x = min(x, max(0.0, 1.0 - w))
    y = min(y, max(0.0, 1.0 - h))
    out_w, out_h = edit_dimension_hint(src)
    return {
        "crop": {"x": x, "y": y, "w": w, "h": h},
        "rotation": clamp_float(src.get("rotation"), 0.0, -180.0, 180.0),
        "zoom": clamp_float(src.get("zoom"), 1.0, 1.0, 4.0),
        "pan_x": clamp_float(src.get("pan_x"), 0.0, -1.0, 1.0),
        "pan_y": clamp_float(src.get("pan_y"), 0.0, -1.0, 1.0),
        "tilt": clamp_float(src.get("tilt"), 0.0, -45.0, 45.0),
        "tilt_side": clamp_float(src.get("tilt_side"), 0.0, -45.0, 45.0),
        **({"out_w": out_w, "out_h": out_h} if out_w and out_h else {}),
        "preset_id": str(src.get("preset_id") or "original")[:40],
        "export_mode": "max",
        "label": " ".join(str(src.get("label") or "").split())[:80],
        "watermark": src.get("watermark") if isinstance(src.get("watermark"), dict) else None,
    }


def _mat_mul(a, b):
    return [
        [
            sum(a[i][k] * b[k][j] for k in range(3))
            for j in range(3)
        ]
        for i in range(3)
    ]


def _cover_scale(deg: float, width: int, height: int) -> float:
    rad = math.radians(deg)
    c = abs(math.cos(rad))
    s = abs(math.sin(rad))
    return max((width * c + height * s) / width, (width * s + height * c) / height)


def _edit_homography(width: int, height: int, edit: dict, out_w: int, out_h: int):
    """Return output-pixel -> source-pixel perspective coefficients."""
    crop = edit["crop"]
    rotation = float(edit.get("rotation") or 0.0)
    zoom = float(edit.get("zoom") or 1.0)
    tilt = float(edit.get("tilt") or 0.0)
    tilt_side = float(edit.get("tilt_side") or 0.0)
    rad = math.radians(rotation)
    cos_r = math.cos(rad)
    sin_r = math.sin(rad)
    cover = _cover_scale(rotation, width, height)
    k = 1.0 / max(0.0001, cover * zoom)

    # Output pixels -> full stage pixels (crop rectangle).
    h_crop = [
        [width * crop["w"] / out_w, 0.0, width * crop["x"]],
        [0.0, height * crop["h"] / out_h, height * crop["y"]],
        [0.0, 0.0, 1.0],
    ]
    # Stage pixels -> normalized [-1, 1] stage coordinates.
    norm = [
        [2.0 / width, 0.0, -1.0],
        [0.0, 2.0 / height, -1.0],
        [0.0, 0.0, 1.0],
    ]
    # Perspective tilts around the stage center, in normalized [-1, 1] space.
    # ``tilt`` leans forward/back (rotation about X, denominator uses y) and
    # ``tilt_side`` leans side-to-side (rotation about Y, denominator uses x).
    # The same depth ``d`` and auto-cover ``z`` are used per axis; each matrix
    # maps [-1, 1]^2 into itself, so their composition still covers the whole
    # stage without revealing black/transparent corners. Mirrored in
    # frontend/src/lib/editor.js (``editHomography``/``perspectiveMatrix``).
    depth = 3.0

    def _axis_tilt(angle: float, side: bool):
        theta = math.radians(angle)
        c = math.cos(theta)
        s = math.sin(theta)
        z = (1.0 + abs(s) / depth) / max(0.0001, c)
        if side:
            return [
                [1.0, 0.0, 0.0],
                [0.0, c, 0.0],
                [-s / depth, 0.0, z * c],
            ]
        return [
            [c, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.0, -s / depth, z * c],
        ]

    identity = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]
    tilt_m = _axis_tilt(tilt, False) if abs(tilt) > 1e-6 else identity
    side_m = _axis_tilt(tilt_side, True) if abs(tilt_side) > 1e-6 else identity
    # Forward/back is applied after side-to-side: tilt_m @ side_m.
    tilt_m = _mat_mul(tilt_m, side_m)
    unnorm = [
        [width / 2.0, 0.0, width / 2.0],
        [0.0, height / 2.0, height / 2.0],
        [0.0, 0.0, 1.0],
    ]
    # Position is the fraction of the extra margin made available by zoom.
    # A centered legacy edit has zero offsets. At 1x the margin vanishes.
    cx = width * (1.0 + (zoom - 1.0) * float(edit.get("pan_x") or 0.0)) / 2.0
    cy = height * (1.0 + (zoom - 1.0) * float(edit.get("pan_y") or 0.0)) / 2.0
    inv_rot = [
        [k * cos_r, k * sin_r, width / 2.0 - k * cos_r * cx - k * sin_r * cy],
        [-k * sin_r, k * cos_r, height / 2.0 + k * sin_r * cx - k * cos_r * cy],
        [0.0, 0.0, 1.0],
    ]
    total = _mat_mul(
        inv_rot,
        _mat_mul(
            unnorm,
            _mat_mul(tilt_m, _mat_mul(norm, h_crop)),
        ),
    )
    denom = total[2][2]
    if abs(denom) < 1e-12:
        denom = 1.0
    total = [[value / denom for value in row] for row in total]
    return (
        total[0][0],
        total[0][1],
        total[0][2],
        total[1][0],
        total[1][1],
        total[1][2],
        total[2][0],
        total[2][1],
    )


def _flatten_for_format(img: Image.Image, fmt: str) -> Image.Image:
    fmt = (fmt or "png").lower()
    if fmt in ("jpg", "jpeg"):
        if img.mode in ("RGBA", "LA") or (
            img.mode == "P" and "transparency" in img.info
        ):
            rgba = img.convert("RGBA")
            background = Image.new("RGB", rgba.size, (18, 18, 20))
            background.paste(rgba, mask=rgba.split()[-1])
            return background
        return img.convert("RGB") if img.mode != "RGB" else img
    if img.mode not in ("RGB", "RGBA"):
        return img.convert("RGBA" if "A" in img.getbands() or img.mode == "P" else "RGB")
    return img


def bake_edit_file(
    master_abs: str,
    out_abs: str,
    raw_edit: dict | None,
    *,
    logo_png_bytes: bytes | None = None,
    fmt: str = "png",
) -> dict:
    """Render a clean master through an edit recipe and optional branding.

    The output dimensions are validated against the shared edit caps before
    the full master is decoded or transformed. Oversized recipes fail with
    ``ShowcaseError(code="invalid_edit", status=400)``.
    """
    try:
        edit = normalize_edit_recipe(raw_edit)
    except ValueError as exc:
        raise ShowcaseError(str(exc), "invalid_edit", 400) from exc
    fmt = (fmt or "png").lower()
    if fmt == "jpeg":
        fmt = "jpg"
    if fmt not in ("png", "jpg", "webp"):
        fmt = "png"
    with Image.open(master_abs) as src:
        # Before decoding the master, check the actual crop against both
        # resource limits. A low-resolution legacy hint cannot lower this cost.
        crop = edit["crop"]
        try:
            master_size = _oriented_dimensions(src)
            out_w, out_h = native_crop_dimensions(*master_size, crop)
        except ValueError as exc:
            raise ShowcaseError(str(exc), "invalid_edit", 400) from exc
        src.load()
        base = ImageOps.exif_transpose(src)
        if base.mode not in ("RGB", "RGBA"):
            base = base.convert("RGBA" if "A" in base.getbands() else "RGB")
        width, height = base.size
        if base.size != master_size:
            try:
                out_w, out_h = native_crop_dimensions(width, height, crop)
            except ValueError as exc:
                raise ShowcaseError(str(exc), "invalid_edit", 400) from exc
        rotation = float(edit["rotation"])
        zoom = float(edit["zoom"])
        tilt = float(edit["tilt"])
        tilt_side = float(edit["tilt_side"])
        if not (rotation or tilt or tilt_side) and zoom == 1:
            # Even fractional drag coordinates must leave an unadjusted crop
            # pixel-for-pixel identical to the enhanced photo. No resampling.
            rendered = base.crop(_native_crop_box(width, height, crop, out_w, out_h))
        else:
            coeffs = _edit_homography(width, height, edit, out_w, out_h)
            rendered = base.transform(
                (out_w, out_h),
                Image.Transform.PERSPECTIVE,
                coeffs,
                resample=Image.Resampling.BICUBIC,
            )

    # Release the decoded master and oriented copy before compositing.
    del base, src
    wm_raw = edit.get("watermark")
    wm_cfg = normalize_watermark_config(wm_raw) if wm_raw else None
    os.makedirs(os.path.dirname(out_abs), exist_ok=True)
    if wm_cfg and wm_cfg.get("enabled"):
        result = bake_watermark_file(
            rendered, out_abs, {**wm_cfg, "crop": None}, logo_png_bytes=logo_png_bytes
        )
        rendered.close()
        if fmt != "png":
            tmp_abs = f"{out_abs}.{uuid.uuid4().hex}.tmp"
            try:
                with Image.open(out_abs) as baked:
                    baked.load()
                    final = _flatten_for_format(baked, fmt)
                    if fmt == "jpg":
                        final.save(tmp_abs, format="JPEG", quality=92, optimize=True)
                    else:
                        final.save(tmp_abs, format="WEBP", quality=92, method=4)
                os.replace(tmp_abs, out_abs)
            except Exception:
                try:
                    if os.path.exists(tmp_abs):
                        os.remove(tmp_abs)
                except OSError:
                    pass
                raise
        final_w, final_h = result["width"], result["height"]
    else:
        final = _flatten_for_format(rendered, fmt)
        if fmt == "jpg":
            final.save(out_abs, format="JPEG", quality=95, optimize=True)
        elif fmt == "webp":
            final.save(out_abs, format="WEBP", quality=95, method=4)
        else:
            final.save(out_abs, format="PNG")
        final_w, final_h = out_w, out_h
    return {
        "width": final_w,
        "height": final_h,
        "bytes": os.path.getsize(out_abs),
        "format": fmt,
    }


# ── Eligibility ───────────────────────────────────────────────────────
def user_has_active_purchase(conn, user) -> bool:
    """Legacy helper retained for callers/tests; eligibility no longer requires it.

    Admin-granted tokens create a paid-mode generation without a Stripe
    purchase row, so showcase eligibility is based on the server-recorded
    generation mode (paid/admin) and available temporary full-resolution files.
    """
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


# Only successful elapsed times, in seconds. No account or image identifiers.
_submission_durations = {action: deque(maxlen=15) for action in ("create", "update")}
_submission_timing_lock = threading.Lock()


def _submission_estimates_seconds() -> dict[str, int]:
    """Aim to allow enough time for nine out of ten recent successful posts."""
    estimates = {}
    with _submission_timing_lock:
        for action, samples in _submission_durations.items():
            seconds = 30
            if samples:
                # Ease away from the default as the process warms up. The
                # nearest-rank 90th percentile excludes a lone outlier at 10+.
                p90 = sorted(samples)[math.ceil(0.9 * len(samples)) - 1]
                seconds += (p90 - seconds) * min(len(samples) / 3, 1)
            estimates[action] = max(5, min(180, math.ceil(seconds)))
    return estimates


def showcase_info_for_generation(conn, user, row) -> dict:
    """Eligibility/status info embedded in generation API payloads."""
    info = {
        "eligible": False,
        "status": None,
        "entry_id": None,
        "reason": None,
        "expires_at": None,
        "can_update": False,
        "display_name": None,
        "caption": None,
    }
    if row is None:
        return info
    keys = row.keys()
    if "media_expires_ts" in keys and row["media_expires_ts"]:
        info["expires_at"] = db.now_iso(float(row["media_expires_ts"]))
    if conn is not None and "id" in keys:
        entry = conn.execute(
            "SELECT id, status, display_name, caption "
            "FROM showcase_entries WHERE generation_id = ?",
            (row["id"],),
        ).fetchone()
        if entry is not None:
            info["status"] = entry["status"]
            info["entry_id"] = entry["id"]
            info["reason"] = "already_submitted"
            is_owner = (
                user is not None
                and "user_id" in keys
                and row["user_id"] == user["id"]
            )
            if is_owner:
                # Current stored submission metadata, so the Finalize update
                # modal can prefill the owner's existing display name/caption.
                info["display_name"] = entry["display_name"] or ""
                info["caption"] = entry["caption"] or ""
            # Owners can replace an existing gallery entry from Finalize while
            # its temporary full-resolution files are still available. This
            # never flips ``eligible`` for an already-submitted generation.
            if (
                is_owner
                and row["status"] == "success"
                and row["mode"] in ("paid", "admin")
                and temp_files_available(row)
            ):
                info["can_update"] = True
                info["submission_estimate_seconds"] = _submission_estimates_seconds()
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
    if not temp_files_available(row):
        info["reason"] = "temp_expired"
        return info
    info["eligible"] = True
    info["reason"] = None
    info["submission_estimate_seconds"] = _submission_estimates_seconds()
    return info


# ── Create/public gallery entry ─────────────────────────────────────────────
def _clean_text(value, limit: int) -> str | None:
    text = " ".join(str(value or "").split())[:limit]
    return text or None


def _edit_recipe_from_row(edit_row) -> dict:
    """Return a geometry-only recipe for a saved generation edit.

    Branding/watermark settings are deliberately excluded: public "final edit"
    files must never contain the creator's watermark, even when the edit's own
    download has one enabled.
    """
    keys = edit_row.keys()
    recipe = {
        "crop": {
            "x": float(edit_row["crop_x"]),
            "y": float(edit_row["crop_y"]),
            "w": float(edit_row["crop_w"]),
            "h": float(edit_row["crop_h"]),
        },
        "rotation": float(edit_row["rotation"]) if edit_row["rotation"] is not None else 0.0,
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
        "out_w": int(edit_row["out_w"] or 0),
        "out_h": int(edit_row["out_h"] or 0),
        "preset_id": edit_row["preset_id"] or "original",
        "export_mode": "max",
        "label": edit_row["label"] or "",
    }
    recipe = normalize_edit_recipe(recipe)
    recipe.pop("watermark", None)
    return recipe


_UNCHECKED_REVISION = object()
EDIT_CHANGED_MESSAGE = "This photo changed. Reopen it in My photos and check the latest edit."


def edit_revision(row) -> str | None:
    """The edit ID is reused on every save. Its full-precision timestamp changes."""
    return f"{row['id']}:{row['created_ts']}" if row is not None else None


def current_edit(conn, generation_id: str):
    """Fetch one snapshot for the version check and the operation that uses it."""
    return conn.execute(
        """
        SELECT * FROM generation_edits
        WHERE generation_id = ?
        ORDER BY created_ts DESC, id DESC LIMIT 1
        """,
        (str(generation_id),),
    ).fetchone()


def _finalized_edit_for_generation(
    conn, generation_id: str, expected_edit_revision=_UNCHECKED_REVISION
) -> dict:
    """Return the normalized recipe of the generation's finalized current edit."""
    edit_row = current_edit(conn, generation_id)
    if (
        expected_edit_revision is not _UNCHECKED_REVISION
        and expected_edit_revision != edit_revision(edit_row)
    ):
        raise ShowcaseError(EDIT_CHANGED_MESSAGE, "edit_changed", 409)
    if edit_row is None or edit_row["finalized_at"] is None:
        raise ShowcaseError(
            "Choose Save photo in Finish before sharing with the Community.",
            "edit_not_finalized",
            409,
        )
    try:
        return _edit_recipe_from_row(edit_row)
    except ValueError as exc:
        raise ShowcaseError(str(exc), "invalid_edit", 400) from exc


def _render_edited_assets(dir_path: str, master_abs: str, recipe: dict) -> dict:
    """Render the unbranded final edit + display/thumb WebPs into ``dir_path``.

    Unique ``edited-<token>`` filenames let an update render new files beside
    the currently published ones; callers delete the old files only after the
    DB update succeeds. Any failure removes the files created here.
    """
    token = uuid.uuid4().hex[:12]
    full_abs = os.path.join(dir_path, f"edited-{token}.png")
    display_abs = os.path.join(dir_path, f"edited-{token}-display.webp")
    thumb_abs = os.path.join(dir_path, f"edited-{token}-thumb.webp")
    created = (full_abs, display_abs, thumb_abs)
    try:
        # Bake from the clean raw 8K master with NO watermark/branding config.
        meta = bake_edit_file(master_abs, full_abs, recipe, fmt="png")
        width, height = int(meta["width"]), int(meta["height"])
        recipe = {**recipe, "out_w": width, "out_h": height, "export_mode": "max"}
        make_webp(full_abs, display_abs, max(256, int(config.SHOWCASE_DISPLAY_MAX_DIM)))
        make_webp(full_abs, thumb_abs, max(128, int(config.SHOWCASE_THUMB_MAX_DIM)))
        size_bytes = os.path.getsize(full_abs)
    except Exception:
        for path in created:
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass
        raise
    return {
        "edited_full_path": to_rel_path(full_abs),
        "edited_display_path": to_rel_path(display_abs),
        "edited_thumb_path": to_rel_path(thumb_abs),
        "edited_width": width,
        "edited_height": height,
        "edited_bytes": size_bytes,
        "edit_recipe": json.dumps(recipe, separators=(",", ":"), sort_keys=True),
    }


def _delete_rel_files(*rel_paths) -> None:
    for rel in rel_paths:
        if not rel:
            continue
        abs_path = safe_media_path(rel)
        if abs_path and os.path.isfile(abs_path):
            try:
                os.remove(abs_path)
            except OSError:
                logger.warning("Could not remove showcase file %s", abs_path)


def submit_entry(
    conn,
    user,
    generation_id: str,
    *,
    display_name: str | None = None,
    caption: str | None = None,
    consent: bool = False,
    expected_edit_revision=_UNCHECKED_REVISION,
):
    if consent is not True:
        raise ShowcaseError(
            "Please tick the Community consent checkbox to submit.",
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
            "Free trial generations can't be submitted to the Community.",
            "free_trial",
            403,
        )
    existing = conn.execute(
        "SELECT id, status FROM showcase_entries WHERE generation_id = ?", (gen_id,)
    ).fetchone()
    if existing is not None:
        raise ShowcaseError(
            "This generation has already been submitted to the Community.",
            "already_submitted",
            409,
        )
    if not temp_files_available(row):
        raise ShowcaseError(
            "The full-resolution files for this result have expired (they are kept for 14 days).",
            "temp_expired",
            410,
        )
    # A finalized edit is required for new public-gallery entries. Its
    # geometry-only recipe is rendered unbranded from the clean 8K master.
    edit_recipe = _finalized_edit_for_generation(conn, gen_id, expected_edit_revision)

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
        edited_meta = _render_edited_assets(dir_path, master_dest, edit_recipe)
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
    try:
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
                     before_bytes, after_bytes, watermark_config,
                     edited_full_path, edited_display_path, edited_thumb_path,
                     edited_width, edited_height, edited_bytes, edit_recipe,
                     credit_awarded,
                     created_at, created_ts, published_at, published_ts, updated_at, updated_ts)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL,
                        ?, ?, ?, ?, ?, ?, ?, 0,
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
                    edited_meta["edited_full_path"],
                    edited_meta["edited_display_path"],
                    edited_meta["edited_thumb_path"],
                    edited_meta["edited_width"],
                    edited_meta["edited_height"],
                    edited_meta["edited_bytes"],
                    edited_meta["edit_recipe"],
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
    except Exception:
        # Do not leave copied permanent public gallery files behind when the row
        # insert fails (e.g. a concurrent duplicate submission).
        delete_entry_files(entry_id)
        raise
    logger.info(
        "Showcase submitted: entry=%s generation=%s user=%s status=%s",
        entry_id,
        gen_id,
        user["id"],
        status,
    )
    return conn.execute("SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)).fetchone()


def update_entry(
    conn,
    user,
    generation_id: str,
    entry_id: str,
    *,
    display_name: str | None = None,
    caption: str | None = None,
    consent: bool = False,
    expected_edit_revision=_UNCHECKED_REVISION,
):
    """Replace an existing gallery entry's final edit and metadata (owner only).

    Customer updates go back to ``pending`` review and are hidden publicly
    until re-approved. An admin updating their own entry publishes immediately.
    Raw ``after`` files/master and the before image are preserved; the old
    edited files are deleted only after the DB update succeeds. Credit is never
    awarded again here.
    """
    if consent is not True:
        raise ShowcaseError(
            "Please tick the Community consent checkbox to submit.",
            "consent_required",
            400,
        )
    gen_id = str(generation_id or "").strip()[:64]
    if not gen_id:
        raise ShowcaseError("Choose a generation to update.", "missing_generation", 400)
    row = conn.execute(
        "SELECT * FROM generations WHERE id = ? AND user_id = ?",
        (gen_id, user["id"]),
    ).fetchone()
    if row is None:
        raise ShowcaseError("Generation not found.", "not_found", 404)
    entry = conn.execute(
        "SELECT * FROM showcase_entries WHERE id = ?", (str(entry_id or ""),)
    ).fetchone()
    if entry is None or entry["user_id"] != user["id"]:
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    if entry["generation_id"] != gen_id:
        raise ShowcaseError(
            "That Community photo belongs to a different result.",
            "entry_mismatch",
            409,
        )
    if row["status"] != "success":
        raise ShowcaseError(
            "Only successful generations can be submitted.", "not_success", 409
        )
    if row["mode"] not in ("paid", "admin"):
        raise ShowcaseError(
            "Free trial generations can't be submitted to the Community.",
            "free_trial",
            403,
        )
    if not temp_files_available(row):
        raise ShowcaseError(
            "The full-resolution files for this result have expired (they are kept for 14 days).",
            "temp_expired",
            410,
        )
    # Same finalized-edit requirement as a new submission: the updated public
    # image is the unbranded render of the generation's current saved recipe.
    edit_recipe = _finalized_edit_for_generation(conn, gen_id, expected_edit_revision)
    master_abs = safe_media_path(row["result_media_path"])
    if not master_abs or not os.path.isfile(master_abs):
        raise ShowcaseError(
            "The full-resolution files for this result are no longer available.",
            "temp_expired",
            410,
        )

    entry_id_clean = entry["id"]
    dir_path = _showcase_dir(entry_id_clean)
    os.makedirs(dir_path, exist_ok=True)
    try:
        edited_meta = _render_edited_assets(dir_path, master_abs, edit_recipe)
    except Exception as exc:
        # If an admin deleted the entry while the slow final-edit render ran,
        # report 404 (not a render error) and leave no partial files behind.
        still_there = conn.execute(
            "SELECT 1 FROM showcase_entries WHERE id = ?", (entry_id_clean,)
        ).fetchone()
        if still_there is None:
            try:
                os.rmdir(dir_path)
            except OSError:
                pass
            raise ShowcaseError(
                "Community photo not found.", "not_found", 404
            ) from exc
        if isinstance(exc, ShowcaseError):
            raise
        logger.exception("Could not render updated final edit for entry %s", entry_id_clean)
        raise ShowcaseError(
            "Could not prepare the updated final image. Please try again.",
            "render_failed",
            500,
        ) from exc

    ts = time.time()
    is_admin = bool(user["is_admin"])
    # ``None``/omitted metadata keeps the stored value; an explicit string
    # (including an empty one to clear it) replaces it.
    display_name_clean = (
        entry["display_name"] if display_name is None else _clean_text(display_name, 60)
    )
    caption_clean = (
        entry["caption"] if caption is None else _clean_text(caption, 240)
    )
    try:
        with db.transaction(conn):
            if is_admin:
                cur = conn.execute(
                    """
                    UPDATE showcase_entries SET
                        display_name = ?, caption = ?,
                        edited_full_path = ?, edited_display_path = ?,
                        edited_thumb_path = ?, edited_width = ?,
                        edited_height = ?, edited_bytes = ?, edit_recipe = ?,
                        status = 'published',
                        published_at = ?, published_ts = ?,
                        reviewed_at = ?, reviewed_ts = ?,
                        approved_by_user_id = COALESCE(approved_by_user_id, ?),
                        updated_at = ?, updated_ts = ?
                    WHERE id = ?
                    """,
                    (
                        display_name_clean,
                        caption_clean,
                        edited_meta["edited_full_path"],
                        edited_meta["edited_display_path"],
                        edited_meta["edited_thumb_path"],
                        edited_meta["edited_width"],
                        edited_meta["edited_height"],
                        edited_meta["edited_bytes"],
                        edited_meta["edit_recipe"],
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                        user["id"],
                        db.now_iso(ts),
                        ts,
                        entry_id_clean,
                    ),
                )
            else:
                cur = conn.execute(
                    """
                    UPDATE showcase_entries SET
                        display_name = ?, caption = ?,
                        edited_full_path = ?, edited_display_path = ?,
                        edited_thumb_path = ?, edited_width = ?,
                        edited_height = ?, edited_bytes = ?, edit_recipe = ?,
                        status = 'pending',
                        featured = 0,
                        published_at = NULL, published_ts = NULL,
                        reviewed_at = NULL, reviewed_ts = NULL,
                        approved_by_user_id = NULL,
                        updated_at = ?, updated_ts = ?
                    WHERE id = ?
                    """,
                    (
                        display_name_clean,
                        caption_clean,
                        edited_meta["edited_full_path"],
                        edited_meta["edited_display_path"],
                        edited_meta["edited_thumb_path"],
                        edited_meta["edited_width"],
                        edited_meta["edited_height"],
                        edited_meta["edited_bytes"],
                        edited_meta["edit_recipe"],
                        db.now_iso(ts),
                        ts,
                        entry_id_clean,
                    ),
                )
            if not cur.rowcount:
                # The entry was deleted between our initial read and this
                # UPDATE (e.g. an admin delete raced the slow final-edit
                # render). Report 404; the except block removes the newly
                # rendered files and the previous state is left untouched.
                raise ShowcaseError(
                    "Community photo not found.", "not_found", 404
                )
    except Exception:
        # DB update failed: remove only the newly rendered files; the existing
        # entry row and all of its previous media stay untouched.
        _delete_rel_files(
            edited_meta["edited_full_path"],
            edited_meta["edited_display_path"],
            edited_meta["edited_thumb_path"],
        )
        try:
            # Only removes the directory if the render recreated it empty.
            os.rmdir(dir_path)
        except OSError:
            pass
        raise

    # DB success: drop the superseded edited files. Raw before/after files and
    # the clean master always stay.
    entry_keys = entry.keys()
    _delete_rel_files(
        entry["edited_full_path"] if "edited_full_path" in entry_keys else None,
        entry["edited_display_path"] if "edited_display_path" in entry_keys else None,
        entry["edited_thumb_path"] if "edited_thumb_path" in entry_keys else None,
    )
    fresh = conn.execute(
        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id_clean,)
    ).fetchone()
    if fresh is None:
        # Deleted between our UPDATE and re-read: never fail in serialization
        # or leave orphaned edited files behind; report 404.
        _delete_rel_files(
            edited_meta["edited_full_path"],
            edited_meta["edited_display_path"],
            edited_meta["edited_thumb_path"],
        )
        try:
            os.rmdir(dir_path)
        except OSError:
            pass
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    logger.info(
        "Showcase updated: entry=%s generation=%s user=%s status=%s",
        entry_id_clean,
        gen_id,
        user["id"],
        "published" if is_admin else "pending",
    )
    return fresh


# ── Serialization ─────────────────────────────────────────────────────
def entry_media_version(row) -> str:
    """Return a cache-busting version for an entry's media URLs.

    ``updated_ts`` changes whenever watermark, metadata, publication or order
    changes, so appending it to public media/download URLs immediately
    invalidates browser and edge caches.
    """
    keys = row.keys() if hasattr(row, "keys") else ()
    for col in ("updated_ts", "published_ts", "created_ts"):
        if col in keys and row[col] is not None:
            try:
                return str(int(round(float(row[col]) * 1000)))
            except (TypeError, ValueError):
                return str(row[col])
    return "0"


def with_media_version(url: str, version: str) -> str:
    if not url:
        return url
    if not version:
        return url
    return f"{url}{'&' if '?' in url else '?'}v={version}"


def serialize_public_entry(row) -> dict:
    entry_id = row["id"]
    version = entry_media_version(row)
    media_base = f"/api/showcase/{entry_id}"
    keys = row.keys()
    download_count = row["download_count"] if "download_count" in keys else 0
    edited_full = row["edited_full_path"] if "edited_full_path" in keys else None
    edited_width = row["edited_width"] if "edited_width" in keys else None
    edited_height = row["edited_height"] if "edited_height" in keys else None
    edited_bytes = row["edited_bytes"] if "edited_bytes" in keys else None
    return {
        "id": entry_id,
        "label": PUBLIC_LABEL,
        "display_name": row["display_name"] or None,
        "caption": row["caption"] or None,
        "featured": bool(row["featured"]),
        "sort_order": int(row["sort_order"] or 0),
        "download_count": int(download_count or 0),
        "published_at": row["published_at"],
        "before": {
            "display_url": with_media_version(
                f"{media_base}/media/before/display", version
            ),
            "thumb_url": with_media_version(
                f"{media_base}/media/before/thumb", version
            ),
            "download_url": with_media_version(
                f"{media_base}/download/before", version
            ),
            "width": int(row["before_width"] or 0),
            "height": int(row["before_height"] or 0),
            "bytes": int(row["before_bytes"] or 0),
        },
        "after": {
            "display_url": with_media_version(
                f"{media_base}/media/after/display", version
            ),
            "thumb_url": with_media_version(
                f"{media_base}/media/after/thumb", version
            ),
            "download_url": with_media_version(
                f"{media_base}/download/after", version
            ),
            "width": int(row["after_width"] or 0),
            "height": int(row["after_height"] or 0),
            "bytes": int(row["after_bytes"] or 0),
        },
        # Final edited version: the unbranded render of the creator's saved
        # recipe. Legacy rows (no edited files) fall back to the raw ``after``
        # media server-side and report the after dimensions/bytes here.
        "edited": {
            "display_url": with_media_version(
                f"{media_base}/media/edited/display", version
            ),
            "thumb_url": with_media_version(
                f"{media_base}/media/edited/thumb", version
            ),
            "download_url": with_media_version(
                f"{media_base}/download/edited", version
            ),
            "width": int(edited_width)
            if edited_width is not None
            else int(row["after_width"] or 0),
            "height": int(edited_height)
            if edited_height is not None
            else int(row["after_height"] or 0),
            "bytes": int(edited_bytes)
            if edited_bytes is not None
            else int(row["after_bytes"] or 0),
            "has_edit": bool(edited_full),
        },
    }


def _entry_report_summary(entry_id: str, conn=None) -> dict:
    """Summarize public gallery reports for the admin serializer.

    The reports table is created by the db migration; tolerate a missing table
    so older databases/rollouts continue to work until migrations run.
    """
    empty = {"report_count": 0, "unresolved_report_count": 0, "reports": []}
    try:
        conn = conn or db.get_db()
        total = int(
            conn.execute(
                "SELECT COUNT(*) AS c FROM showcase_reports WHERE entry_id = ?",
                (str(entry_id),),
            ).fetchone()["c"]
            or 0
        )
        unresolved = int(
            conn.execute(
                "SELECT COUNT(*) AS c FROM showcase_reports "
                "WHERE entry_id = ? AND resolved = 0",
                (str(entry_id),),
            ).fetchone()["c"]
            or 0
        )
        rows = conn.execute(
            """
            SELECT id, reason, details, ip, created_at, created_ts, resolved
            FROM showcase_reports
            WHERE entry_id = ?
            ORDER BY resolved ASC, created_ts DESC, id DESC
            LIMIT 10
            """,
            (str(entry_id),),
        ).fetchall()
    except sqlite3.OperationalError as exc:
        if "showcase_reports" in str(exc).lower():
            return empty
        raise
    reports = [
        {
            "id": int(row["id"]),
            "reason": row["reason"] or "",
            "details": row["details"] or "",
            "ip": row["ip"] or "",
            "created_at": row["created_at"],
            "created_ts": float(row["created_ts"] or 0),
            "resolved": bool(row["resolved"]),
        }
        for row in rows
    ]
    return {
        "report_count": total,
        "unresolved_report_count": unresolved,
        "reports": reports,
    }


def serialize_admin_entry(row, conn=None) -> dict:
    keys = row.keys()
    payload = serialize_public_entry(row)
    entry_id = row["id"]
    version = entry_media_version(row)
    watermark_config = (
        json.loads(row["watermark_config"]) if row["watermark_config"] else None
    )
    after_master_path = row["after_master_path"] if "after_master_path" in keys else None
    after_is_modified = bool(
        after_master_path
        and row["after_full_path"]
        and row["after_full_path"] != after_master_path
    )
    marketing_available = os.path.isfile(marketing_path(entry_id))
    # The clean master is admin-only (preview before baking the watermark).
    payload["after"] = {
        **payload["after"],
        "clean_url": with_media_version(
            f"/api/admin/showcase/{entry_id}/media/clean", version
        ),
        "is_modified": after_is_modified,
    }
    payload["marketing"] = {
        "available": marketing_available,
        "url": with_media_version(
            f"/api/admin/showcase/{entry_id}/marketing", version
        ),
        "download_url": with_media_version(
            f"/api/admin/showcase/{entry_id}/marketing?download=1", version
        ),
        "width": int(watermark_config.get("width") or 0)
        if isinstance(watermark_config, dict)
        else 0,
        "height": int(watermark_config.get("height") or 0)
        if isinstance(watermark_config, dict)
        else 0,
    }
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
            "watermark_config": watermark_config,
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
    payload.update(_entry_report_summary(entry_id, conn=conn))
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


def _require_admin_api():
    user = auth.get_current_user()
    if user is None:
        return None, (
            jsonify({"error": "Please sign in to continue.", "code": "auth_required"}),
            401,
        )
    if not user["is_admin"]:
        return None, (
            jsonify({"error": "Admin access required.", "code": "forbidden"}),
            403,
        )
    return user, None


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
    keys = entry.keys()
    if side == "edited":
        # Public final edit: the stored edited derivative. Never return a
        # dangling path: a missing edited file (legacy rows or deleted/partial
        # media) falls back to the raw ``after`` derivative, then the full
        # ``after`` file via the route.
        col = "edited_display_path" if size == "display" else "edited_thumb_path"
        rel = entry[col] if col in keys else None
        if rel:
            abs_path = safe_media_path(rel)
            if abs_path and os.path.isfile(abs_path):
                return abs_path
        after_col = "after_display_path" if size == "display" else "after_thumb_path"
        after_rel = entry[after_col] if after_col in keys else None
        if after_rel:
            after_abs = safe_media_path(after_rel)
            if after_abs and os.path.isfile(after_abs):
                return after_abs
        return None
    col = {
        ("before", "display"): "before_display_path",
        ("after", "display"): "after_display_path",
        ("before", "thumb"): "before_thumb_path",
        ("after", "thumb"): "after_thumb_path",
    }.get((side, size))
    if col is None:
        return None
    rel = entry[col] if col in keys else None
    if not rel:
        rel = entry["before_full_path"] if side == "before" else entry["after_full_path"]
    return safe_media_path(rel)


def _entry_full_response(entry, side: str):
    if side == "edited":
        keys = entry.keys()
        rel = entry["edited_full_path"] if "edited_full_path" in keys else None
        if rel:
            abs_path = safe_media_path(rel)
            if abs_path and os.path.isfile(abs_path):
                return abs_path
        # Missing/dangling edited full file: fall back to the raw after master.
        return safe_media_path(entry["after_full_path"])
    col = "before_full_path" if side == "before" else "after_full_path"
    return safe_media_path(entry[col])


def _entry_download_name(entry, side: str, abs_path: str) -> str:
    ext = os.path.splitext(abs_path)[1].lstrip(".").lower()
    short = entry["id"][:8]
    if side == "before":
        return f"8image-public-gallery-{short}-original.{ext or 'jpg'}"
    if side == "edited":
        return f"8image-public-gallery-{short}-final-edit.{ext or 'png'}"
    return f"8image-public-gallery-{short}-8k.{ext or 'png'}"


def _public_cache_seconds() -> int:
    """Versioned public media URLs can be cached longer than unversioned ones."""
    return 30 * 86400 if request.args.get("v") else 3600


_REPORT_RATE_LIMIT = 8
_REPORT_RATE_WINDOW_SECONDS = 3600
_SHOWCASE_REPORT_REASONS = ("copyright", "privacy", "other")
_report_attempts: dict[str, deque] = {}
_report_attempts_lock = threading.Lock()

# Community "what are you using this for?" notes: a generous per-IP limit so
# one visitor can leave notes for several photos in a row. This is a separate
# bucket from abuse reports and is never persisted (no IP is stored with the
# note itself).
_USE_RATE_LIMIT = 30
_USE_RATE_WINDOW_SECONDS = 3600
_USE_REPORT_TYPES = (
    "personal",
    "social",
    "blog",
    "education",
    "commercial",
    "other",
)
_use_attempts: dict[str, deque] = {}
_use_attempts_lock = threading.Lock()


def _window_rate_allowed(
    attempts: dict[str, deque],
    lock: threading.Lock,
    ip_key: str,
    limit: int,
    window_seconds: float,
) -> bool:
    now = time.time()
    cutoff = now - window_seconds
    key = str(ip_key or "unknown")[:128]
    with lock:
        bucket = attempts.get(key)
        if bucket is None:
            bucket = deque()
            attempts[key] = bucket
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            return False
        bucket.append(now)
        if len(attempts) > 5000:
            stale = [
                old_key
                for old_key, values in attempts.items()
                if not values or values[-1] <= cutoff
            ]
            for old_key in stale:
                attempts.pop(old_key, None)
        return True


def _report_rate_allowed(ip_key: str) -> bool:
    return _window_rate_allowed(
        _report_attempts,
        _report_attempts_lock,
        ip_key,
        _REPORT_RATE_LIMIT,
        _REPORT_RATE_WINDOW_SECONDS,
    )


def _use_rate_allowed(ip_key: str) -> bool:
    return _window_rate_allowed(
        _use_attempts,
        _use_attempts_lock,
        ip_key,
        _USE_RATE_LIMIT,
        _USE_RATE_WINDOW_SECONDS,
    )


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
    try:
        offset = int(request.args.get("offset", 0))
    except (TypeError, ValueError):
        offset = 0
    offset = max(0, min(offset, 1_000_000))
    where = "WHERE status = 'published'"
    params: list = []
    if featured_only:
        where += " AND featured = 1"
    rows = conn.execute(
        f"""
        SELECT * FROM showcase_entries
        {where}
        ORDER BY published_ts DESC, created_ts DESC, id DESC
        LIMIT ? OFFSET ?
        """,
        (*params, limit, offset),
    ).fetchall()
    total = conn.execute(
        f"SELECT COUNT(*) AS c FROM showcase_entries {where}", params
    ).fetchone()["c"]
    response = jsonify(
        {
            "items": [serialize_public_entry(row) for row in rows],
            "total": int(total),
            "offset": int(offset),
            "limit": int(limit),
            "has_more": bool(offset + len(rows) < int(total)),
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
    if side not in ("before", "after", "edited") or size not in ("display", "thumb"):
        return jsonify({"error": "Not found."}), 404
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None:
        return jsonify({"error": "Not found."}), 404
    is_public = entry["status"] == "published"
    # Avoid touching the session for published media so Flask does not emit
    # Vary: Cookie and shared caches/CDNs can cache public images.
    if not is_public and not _is_admin_request():
        return jsonify({"error": "Not found."}), 404
    abs_path = _entry_media_response(entry, side, size)
    if not abs_path:
        # Fallback to the full-resolution file if a derivative is missing.
        abs_path = _entry_full_response(entry, side)
    return _serve_file(
        abs_path,
        download_name=None,
        public=is_public,
        cache_seconds=_public_cache_seconds() if is_public else 0,
    )


def _increment_entry_download_count(entry_id: str) -> None:
    """Best-effort public download counter; never breaks serving the file."""
    try:
        conn = db.get_db()
        with db.transaction(conn):
            conn.execute(
                "UPDATE showcase_entries SET download_count = download_count + 1 "
                "WHERE id = ? AND status = 'published'",
                (str(entry_id),),
            )
    except sqlite3.OperationalError:
        logger.exception(
            "Could not increment download count for showcase entry %s", entry_id
        )


@showcase_bp.get("/<entry_id>/download/<side>")
def showcase_download(entry_id: str, side: str):
    if side not in ("before", "after", "edited"):
        return jsonify({"error": "Not found."}), 404
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None:
        return jsonify({"error": "Not found."}), 404
    is_public = entry["status"] == "published"
    if not is_public and not _is_admin_request():
        return jsonify({"error": "Not found."}), 404
    abs_path = _entry_full_response(entry, side)
    if not abs_path:
        return jsonify({"error": "File not found.", "code": "not_found"}), 404
    response = _serve_file(
        abs_path,
        download_name=_entry_download_name(entry, side, abs_path),
        public=is_public,
        cache_seconds=_public_cache_seconds() if is_public else 0,
    )
    # Count only public downloads of a published entry whose full-size file
    # was actually served: never 404s, conditional/HEAD responses, or the
    # admin-only preview path for pending/unpublished entries.
    if is_public and request.method == "GET":
        if getattr(response, "status_code", None) in (200, 206):
            _increment_entry_download_count(entry_id)
    return response


@showcase_bp.post("/<entry_id>/report")
def report_showcase_entry(entry_id: str):
    """Accept a public report for a published public gallery entry."""
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None or entry["status"] != "published":
        return jsonify({"error": "Community photo not found.", "code": "not_found"}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid report.", "code": "invalid_body"}), 400
    reason = str(data.get("reason", "")).strip().lower()
    if reason not in _SHOWCASE_REPORT_REASONS:
        return jsonify({"error": "Choose a report reason.", "code": "invalid_reason"}), 400
    details = _clean_text(data.get("details"), 500) or ""
    ip = abuse.client_ip(request) or "unknown"
    if not _report_rate_allowed(ip):
        return (
            jsonify(
                {
                    "error": "Too many reports from this connection. Please try again later.",
                    "code": "rate_limited",
                }
            ),
            429,
        )
    ts = time.time()
    try:
        with db.transaction(conn):
            conn.execute(
                """
                INSERT INTO showcase_reports
                    (entry_id, reason, details, ip, created_at, created_ts, resolved)
                VALUES (?, ?, ?, ?, ?, ?, 0)
                """,
                (entry_id, reason, details, ip, db.now_iso(ts), ts),
            )
    except sqlite3.OperationalError:
        logger.exception("Could not store showcase report for entry %s", entry_id)
        return jsonify({"error": "Could not submit the report. Please try again."}), 500
    logger.info("Showcase report received: entry=%s reason=%s", entry_id, reason)
    return jsonify(
        {
            "ok": True,
            "message": "Thanks — our team will review this report.",
        }
    )


@showcase_bp.post("/<entry_id>/use-report")
def report_showcase_use(entry_id: str):
    """Record an optional visitor note about how a Community photo is used.

    Notes are shown only to the photographer in their Community posts panel.
    No account, email or IP data is stored with the note; rate limiting is
    in-memory (and uses its own bucket, separate from abuse reports).
    """
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None or entry["status"] != "published":
        return jsonify({"error": "Community photo not found.", "code": "not_found"}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid use report.", "code": "invalid_body"}), 400
    use_type = str(data.get("use_type", "")).strip().lower()
    if use_type not in _USE_REPORT_TYPES:
        return (
            jsonify(
                {
                    "error": "Choose what you're using this photo for.",
                    "code": "invalid_use_type",
                }
            ),
            400,
        )
    note = _clean_text(data.get("note"), 240)
    ip = abuse.client_ip(request) or "unknown"
    if not _use_rate_allowed(ip):
        return (
            jsonify(
                {
                    "error": "Too many notes from this connection. Please try again later.",
                    "code": "rate_limited",
                }
            ),
            429,
        )
    ts = time.time()
    try:
        with db.transaction(conn):
            conn.execute(
                """
                INSERT INTO showcase_use_reports
                    (entry_id, use_type, note, created_at, created_ts)
                VALUES (?, ?, ?, ?, ?)
                """,
                (entry_id, use_type, note, db.now_iso(ts), ts),
            )
    except sqlite3.OperationalError:
        logger.exception("Could not store showcase use report for entry %s", entry_id)
        return (
            jsonify(
                {
                    "error": "Could not send your note. Please try again.",
                    "code": "server_error",
                }
            ),
            500,
        )
    logger.info("Showcase use report received: entry=%s use_type=%s", entry_id, use_type)
    return jsonify(
        {
            "ok": True,
            "message": "Thanks — the photographer will see how you're using it.",
        }
    )


def _entry_use_reports(conn, entry_ids: list[str]):
    """Return ({entry_id: note count}, {entry_id: newest 100 notes}).

    Tolerates a missing ``showcase_use_reports`` table on an un-migrated
    database so older rollouts keep serving the owner endpoint.
    """
    counts: dict[str, int] = {}
    reports: dict[str, list[dict]] = {}
    if not entry_ids:
        return counts, reports
    try:
        placeholders = ",".join("?" for _ in entry_ids)
        for row in conn.execute(
            f"SELECT entry_id, COUNT(*) AS c FROM showcase_use_reports "
            f"WHERE entry_id IN ({placeholders}) GROUP BY entry_id",
            tuple(entry_ids),
        ).fetchall():
            counts[str(row["entry_id"])] = int(row["c"] or 0)
        for entry_id in entry_ids:
            if not counts.get(entry_id):
                continue
            rows = conn.execute(
                """
                SELECT use_type, note, created_at
                FROM showcase_use_reports
                WHERE entry_id = ?
                ORDER BY created_ts DESC, id DESC
                LIMIT 100
                """,
                (str(entry_id),),
            ).fetchall()
            reports[entry_id] = [
                {
                    "use_type": row["use_type"] or "",
                    "note": row["note"] or "",
                    "created_at": row["created_at"],
                }
                for row in rows
            ]
    except sqlite3.OperationalError as exc:
        if "showcase_use_reports" not in str(exc).lower():
            raise
        return {}, {}
    return counts, reports


@showcase_bp.get("/mine")
def my_showcase_posts():
    """Owner view of published Community posts with counts and visitor notes."""
    user = auth.get_current_user()
    if user is None:
        return (
            jsonify({"error": "Please sign in to continue.", "code": "auth_required"}),
            401,
        )
    conn = db.get_db()
    rows = conn.execute(
        """
        SELECT * FROM showcase_entries
        WHERE user_id = ? AND status = 'published'
        ORDER BY published_ts DESC, created_ts DESC, id DESC
        """,
        (user["id"],),
    ).fetchall()
    counts, reports = _entry_use_reports(conn, [row["id"] for row in rows])
    items = []
    for row in rows:
        entry_id = row["id"]
        item = serialize_public_entry(row)
        item["status"] = "published"
        item["use_report_count"] = int(counts.get(entry_id, 0))
        item["use_reports"] = reports.get(entry_id, [])
        items.append(item)
    response = jsonify({"items": items, "total": len(items)})
    response.headers["Cache-Control"] = "no-store"
    return response


def _decode_logo_png_base64(raw) -> bytes | None:
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise ShowcaseError("Invalid logo image.", "invalid_logo", 400)
    text = raw.strip()
    if text.startswith("data:"):
        if "," not in text:
            raise ShowcaseError("Invalid logo image.", "invalid_logo", 400)
        text = text.split(",", 1)[1]
    if not text or len(text) > 12 * 1024 * 1024:
        raise ShowcaseError("Logo image is too large.", "invalid_logo", 400)
    try:
        decoded = base64.b64decode(text, validate=True)
        with Image.open(io.BytesIO(decoded)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(decoded)) as probe:
            if probe.width > 4096 or probe.height > 4096:
                raise ValueError("Logo too large")
    except Exception as exc:
        raise ShowcaseError("Invalid logo image.", "invalid_logo", 400) from exc
    return decoded


def bake_public_marketing_copy(
    entry_id: str,
    raw_config: dict | None,
    *,
    raw_edit: dict | None = None,
    logo_png_bytes: bytes | None = None,
    fmt: str = "png",
) -> tuple[bytes, str]:
    """Bake an edited copy of any published public-gallery image.

    The bake always starts from the clean generated master, never modifies
    stored files, and returns the rendered bytes plus a download filename.
    """
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None or entry["status"] != "published":
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    master_abs = safe_media_path(entry["after_master_path"])
    if not master_abs or not os.path.isfile(master_abs):
        master_abs = safe_media_path(entry["after_full_path"])
    if not master_abs or not os.path.isfile(master_abs):
        raise ShowcaseError("This Community photo file is unavailable.", "image_missing", 404)
    cfg = normalize_watermark_config(raw_config)
    out_dir = os.path.join(media_root(), "temp")
    os.makedirs(out_dir, exist_ok=True)
    out_abs = os.path.join(out_dir, f"marketing-{uuid.uuid4().hex}.png")
    edited = isinstance(raw_edit, dict)
    try:
        if edited:
            edit = {**raw_edit, "watermark": {**cfg, **(
                raw_edit.get("watermark") if isinstance(raw_edit.get("watermark"), dict) else {}
            )}}
            bake_edit_file(
                master_abs,
                out_abs,
                edit,
                logo_png_bytes=logo_png_bytes,
                fmt=fmt,
            )
        else:
            bake_watermark_file(master_abs, out_abs, cfg, logo_png_bytes=logo_png_bytes)
        with open(out_abs, "rb") as fh:
            data = fh.read()
    except watermark_fonts.FontError as exc:
        logger.warning(
            "Could not load watermark font for public marketing copy %s: %s",
            entry_id,
            exc,
        )
        raise ShowcaseError(
            f"Could not load the selected watermark font: {exc}",
            "font_failed",
            502,
        ) from exc
    except ShowcaseError:
        raise
    except Exception:
        logger.exception("Could not bake public marketing copy for %s", entry_id)
        raise ShowcaseError("Could not create the marketing copy.", "marketing_failed", 500)
    finally:
        try:
            if os.path.isfile(out_abs):
                os.remove(out_abs)
        except OSError:
            pass
    ext = fmt if fmt in ("jpg", "png", "webp") else "png"
    if edited:
        filename = f"8image-edited-{str(entry_id)[:8]}.{ext}"
    else:
        filename = f"8image-marketing-{str(entry_id)[:8]}.png"
    logger.info(
        "Public gallery marketing copy generated: entry=%s enabled=%s crop=%s",
        entry_id,
        cfg["enabled"],
        bool(cfg.get("crop")),
    )
    return data, filename


@showcase_bp.post("/<entry_id>/marketing-copy")
def public_showcase_marketing_copy(entry_id: str):
    """Public download: bake an edited/branded copy of a public-gallery entry."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid request.", "code": "invalid_body"}), 400
    raw_config = data.get("config")
    raw_edit = data.get("edit") if isinstance(data.get("edit"), dict) else None
    if not isinstance(raw_config, dict) and raw_edit is None:
        return (
            jsonify(
                {
                    "error": "Provide an edit or branding configuration.",
                    "code": "invalid_config",
                }
            ),
            400,
        )
    if not isinstance(raw_config, dict):
        raw_config = (
            raw_edit.get("watermark")
            if isinstance(raw_edit.get("watermark"), dict)
            else {}
        )
    fmt = str(data.get("format") or "png").lower()
    if fmt not in ("png", "jpg", "webp"):
        fmt = "png"
    ip = abuse.client_ip(request) or "unknown"
    rate_key = f"ip:{ip}"
    allowed, retry_after = rate_limit.marketing_rate_limiter.allow(rate_key)
    if not allowed:
        return (
            jsonify(
                {
                    "error": "Too many marketing copies from this connection. Please try again later.",
                    "code": "rate_limited",
                }
            ),
            429,
            rate_limit.retry_after_headers(retry_after),
        )
    # Reject impossible edit output sizes before decoding the logo or opening
    # the 8K master. bake_edit_file repeats the check for direct/internal calls.
    if raw_edit is not None:
        try:
            normalize_edit_recipe(raw_edit)
        except ValueError as exc:
            return jsonify({"error": str(exc), "code": "invalid_edit"}), 400
    lease = rate_limit.marketing_concurrency.try_acquire(rate_key)
    if lease is None:
        return (
            jsonify(
                {
                    "error": (
                        "Another Community render is already running. "
                        "Please try again in a moment."
                    ),
                    "code": "rate_limited",
                }
            ),
            429,
            rate_limit.retry_after_headers(5),
        )
    try:
        logo_png_bytes = _decode_logo_png_base64(data.get("logo_png_base64"))
        cfg_preview = normalize_watermark_config(raw_config)
        if logo_png_bytes is None and cfg_preview.get("logo"):
            user = auth.get_current_user()
            if user is not None and "branding_logo_png" in user.keys():
                logo_png_bytes = user["branding_logo_png"]
        image_bytes, filename = bake_public_marketing_copy(
            entry_id,
            raw_config,
            raw_edit=raw_edit,
            logo_png_bytes=logo_png_bytes,
            fmt=fmt,
        )
    except ShowcaseError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    finally:
        lease.release()
    response = send_file(
        io.BytesIO(image_bytes),
        mimetype="image/jpeg" if fmt == "jpg" else f"image/{fmt}",
        as_attachment=True,
        download_name=filename,
        max_age=0,
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@showcase_bp.get("/admin/<entry_id>/media/clean")
def showcase_admin_clean_master(entry_id: str):
    """Serve the clean (unwatermarked) master to admins for watermark preview."""
    _admin, error = _require_admin_api()
    if error:
        return error
    conn = db.get_db()
    entry = admin_get(conn, entry_id)
    if entry is None:
        return jsonify({"error": "Community photo not found.", "code": "not_found"}), 404
    abs_path = safe_media_path(entry["after_master_path"])
    return _serve_file(abs_path, download_name=None, public=False)


@showcase_bp.get("/admin/<entry_id>/marketing")
def showcase_admin_marketing_copy(entry_id: str):
    """Serve the admin-only cropped/watermarked marketing copy, not the public gallery."""
    _admin, error = _require_admin_api()
    if error:
        return error
    conn = db.get_db()
    entry = _get_entry(conn, entry_id)
    if entry is None:
        return jsonify({"error": "Community photo not found.", "code": "not_found"}), 404
    abs_path = marketing_path(entry_id)
    if not os.path.isfile(abs_path):
        return jsonify({"error": "Marketing copy not found.", "code": "not_found"}), 404
    download_name = (
        f"8image-marketing-{str(entry_id)[:8]}.png"
        if request.args.get("download")
        else None
    )
    return _serve_file(abs_path, download_name=download_name, public=False)


@showcase_bp.post("/admin/<entry_id>/meta")
def showcase_admin_update_meta(entry_id: str):
    admin_user, error = _require_admin_api()
    if error:
        return error
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON body."}), 400
    kwargs = {}
    if "display_name" in data:
        kwargs["display_name"] = data.get("display_name")
    if "caption" in data:
        kwargs["caption"] = data.get("caption")
    try:
        entry = admin_update_meta(entry_id, admin_user=admin_user, **kwargs)
    except ShowcaseError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    return jsonify({"ok": True, "entry": entry})


@showcase_bp.post("/admin/reports/<int:report_id>/resolve")
def showcase_admin_resolve_report(report_id: int):
    _admin, error = _require_admin_api()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    resolved = data.get("resolved", True)
    if not isinstance(resolved, bool):
        return jsonify({"error": "Provide resolved as true or false."}), 400
    try:
        result = admin_resolve_report(report_id, resolved=resolved)
    except ShowcaseError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    return jsonify({"ok": True, **result})


def _handle_submission_request(conn, user, data):
    """Create or update a public-gallery entry from a parsed JSON body."""
    expected = data.get("expected_edit_revision", _UNCHECKED_REVISION)
    if data.get("update") is True:
        generation_id = str(data.get("generation_id") or "").strip()
        entry_id = str(data.get("entry_id") or "").strip()
        lookup = None
        if entry_id:
            lookup = conn.execute(
                "SELECT id, generation_id FROM showcase_entries WHERE id = ?",
                (entry_id,),
            ).fetchone()
            if lookup is not None and not generation_id:
                generation_id = lookup["generation_id"]
        elif generation_id:
            lookup = conn.execute(
                "SELECT id, generation_id FROM showcase_entries WHERE generation_id = ?",
                (generation_id,),
            ).fetchone()
        if lookup is None:
            return jsonify({
                "error": "Community photo not found.",
                "code": "not_found",
            }), 404
        try:
            entry = update_entry(
                conn,
                user,
                generation_id,
                lookup["id"],
                display_name=data.get("display_name"),
                caption=data.get("caption"),
                consent=data.get("consent") is True,
                expected_edit_revision=expected,
            )
        except ShowcaseError as exc:
            return jsonify({"error": str(exc), "code": exc.code}), exc.status
        except Exception:
            logger.exception("Showcase update failed for user %s", user["id"])
            return jsonify({
                "error": "Could not update this Community post."
            }), 500
        refreshed = db.get_user_by_id(conn, user["id"])
        return jsonify(
            {
                "entry": serialize_admin_entry(entry),
                "user": db.public_user(refreshed, conn),
                "message": (
                    "Community post updated."
                    if entry["status"] == "published"
                    else (
                        "Update submitted for review. "
                        "It will go live once it's approved."
                    )
                ),
            }
        ), 200
    try:
        entry = submit_entry(
            conn,
            user,
            str(data.get("generation_id", "")),
            display_name=data.get("display_name"),
            caption=data.get("caption"),
            consent=data.get("consent") is True,
            expected_edit_revision=expected,
        )
    except ShowcaseError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    except Exception:
        logger.exception("Showcase submission failed for user %s", user["id"])
        return jsonify({"error": "Could not share this image with the Community."}), 500
    refreshed = db.get_user_by_id(conn, user["id"])
    return (
        jsonify(
            {
                "entry": serialize_admin_entry(entry),
                "user": db.public_user(refreshed, conn),
                "message": (
                    "Shared with the Community."
                    if entry["status"] == "published"
                    else "Submitted for review. We'll publish it once it's approved."
                ),
            }
        ),
        201,
    )


@showcase_bp.post("/submissions")
def create_submission():
    user = auth.get_current_user()
    if user is None:
        return jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401
    # Both create and update render the unbranded final edit from the clean 8K
    # master, so they share the /render heavy-work window and concurrency gate
    # (per user), released in the finally block.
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
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        data = {}
    conn = db.get_db()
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
    try:
        started = time.perf_counter()
        response, status = _handle_submission_request(conn, user, data)
        if status in (200, 201):
            elapsed = time.perf_counter() - started
            action = "update" if data.get("update") is True else "create"
            with _submission_timing_lock:
                _submission_durations[action].append(elapsed)
        return response, status
    finally:
        lease.release()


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
            reason="4 approved Community results — 1 token added",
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
        "entries": [serialize_admin_entry(row, conn=conn) for row in rows],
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


_UNSET = object()


def _delete_entry_reports_in_tx(conn, entry_id: str) -> None:
    """Delete abuse reports and use notes for an entry inside the caller's transaction.

    Either table may be missing on a database that has not been migrated yet;
    tolerate that per table so the other one is still cleaned up.
    """
    for table in ("showcase_reports", "showcase_use_reports"):
        try:
            conn.execute(f"DELETE FROM {table} WHERE entry_id = ?", (str(entry_id),))
        except sqlite3.OperationalError as exc:
            if table not in str(exc).lower():
                raise


def admin_update_meta(
    entry_id: str,
    *,
    display_name=_UNSET,
    caption=_UNSET,
    admin_user=None,
) -> dict:
    """Edit public display name/caption for any public gallery entry."""
    conn = db.get_db()
    entry = admin_get(conn, entry_id)
    if entry is None:
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    name_clean = (
        entry["display_name"]
        if display_name is _UNSET
        else _clean_text(display_name, 60)
    )
    caption_clean = (
        entry["caption"] if caption is _UNSET else _clean_text(caption, 240)
    )
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE showcase_entries
            SET display_name = ?, caption = ?, updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (name_clean, caption_clean, db.now_iso(ts), ts, entry_id),
        )
    logger.info(
        "Showcase metadata updated: entry=%s actor=%s display_name=%r caption=%r",
        entry_id,
        admin_user["id"] if admin_user else None,
        name_clean,
        caption_clean,
    )
    fresh = admin_get(conn, entry_id)
    return serialize_admin_entry(fresh, conn=conn)


def admin_resolve_report(report_id: int, *, resolved: bool = True) -> dict:
    conn = db.get_db()
    row = conn.execute(
        "SELECT id, entry_id, reason, details, ip, created_at, resolved "
        "FROM showcase_reports WHERE id = ?",
        (int(report_id),),
    ).fetchone()
    if row is None:
        raise ShowcaseError("Report not found.", "not_found", 404)
    with db.transaction(conn):
        conn.execute(
            "UPDATE showcase_reports SET resolved = ? WHERE id = ?",
            (1 if resolved else 0, int(report_id)),
        )
    updated = conn.execute(
        "SELECT id, entry_id, reason, details, ip, created_at, created_ts, resolved "
        "FROM showcase_reports WHERE id = ?",
        (int(report_id),),
    ).fetchone()
    entry_row = admin_get(conn, row["entry_id"]) if row["entry_id"] else None
    return {
        "report": {
            "id": int(updated["id"]),
            "entry_id": updated["entry_id"],
            "reason": updated["reason"] or "",
            "details": updated["details"] or "",
            "ip": updated["ip"] or "",
            "created_at": updated["created_at"],
            "created_ts": float(updated["created_ts"] or 0),
            "resolved": bool(updated["resolved"]),
        },
        "entry": serialize_admin_entry(entry_row, conn=conn) if entry_row else None,
    }


def admin_approve(entry_id: str, admin_user) -> tuple[dict, dict]:
    conn = db.get_db()
    with db.transaction(conn):
        entry = conn.execute(
            "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise ShowcaseError("Community photo not found.", "not_found", 404)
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
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    if entry["status"] == "published":
        raise ShowcaseError(
            "Published entries can't be rejected; unpublish or delete them instead.",
            "invalid_state",
            409,
        )
    with db.transaction(conn):
        conn.execute("DELETE FROM showcase_entries WHERE id = ?", (entry_id,))
        _delete_entry_reports_in_tx(conn, entry_id)
    delete_showcase_entry_paths(entry)
    try:
        import landing_demo

        landing_demo.remove_for_showcase_entry(entry_id)
    except Exception:
        logger.exception("Could not clean landing demo link for rejected entry %s", entry_id)
    try:
        import landing_details

        landing_details.remove_for_showcase_entry(entry_id)
    except Exception:
        logger.exception("Could not clean detail spotlight link for rejected entry %s", entry_id)
    logger.info("Showcase rejected and files deleted: entry=%s", entry_id)


def admin_set_published(entry_id: str, admin_user, published: bool) -> tuple[dict, dict]:
    conn = db.get_db()
    award_info = {"quarter_awarded": False, "token_awarded": False, "quarters": None}
    with db.transaction(conn):
        entry = conn.execute(
            "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise ShowcaseError("Community photo not found.", "not_found", 404)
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
                UPDATE showcase_entries SET status = 'unpublished', featured = 0,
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
            "SELECT id, status FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise ShowcaseError("Community photo not found.", "not_found", 404)
        if featured and entry["status"] != "published":
            raise ShowcaseError(
                "Publish this entry before featuring it on the landing page.",
                "not_published",
                409,
            )
        ts = time.time()
        # Multiple entries can be featured; featured entries sort first in the
        # public gallery and the landing-page showcase grid.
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
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    with db.transaction(conn):
        conn.execute("DELETE FROM showcase_entries WHERE id = ?", (entry_id,))
        _delete_entry_reports_in_tx(conn, entry_id)
    delete_showcase_entry_paths(entry)
    try:
        import landing_demo

        landing_demo.remove_for_showcase_entry(entry_id)
    except Exception:
        logger.exception("Could not clean landing demo link for deleted entry %s", entry_id)
    try:
        import landing_details

        landing_details.remove_for_showcase_entry(entry_id)
    except Exception:
        logger.exception("Could not clean detail spotlight link for deleted entry %s", entry_id)
    logger.info(
        "Showcase deleted by admin: entry=%s actor=%s status=%s",
        entry_id,
        admin_user["id"],
        entry["status"],
    )


def admin_update_watermark(entry_id: str, raw_config: dict | None) -> dict:
    """Bake a separate cropped/watermarked marketing copy from the clean master.

    The public gallery always displays the clean original -> generated pair, so
    this never changes ``after_full_path`` or the public derivatives; it only
    updates the admin-only ``marketing.png`` file and its saved config. Any
    public gallery entry (admin- or customer-generated) can have a marketing copy.
    """
    conn = db.get_db()
    entry = admin_get(conn, entry_id)
    if entry is None:
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    master_abs = safe_media_path(entry["after_master_path"])
    if not master_abs or not os.path.isfile(master_abs):
        raise ShowcaseError("The clean master file is missing.", "master_missing", 410)
    cfg = normalize_watermark_config(raw_config)
    has_crop = bool(cfg.get("crop"))
    marketing_abs = marketing_path(entry_id)
    try:
        if cfg["enabled"] or has_crop:
            baked = bake_watermark_file(master_abs, marketing_abs, cfg)
            cfg["weight"] = baked.get("weight", cfg["weight"])
            cfg["width"] = baked["width"]
            cfg["height"] = baked["height"]
            cfg["bytes"] = os.path.getsize(marketing_abs)
        else:
            cfg["width"], cfg["height"] = image_dimensions(master_abs)
            cfg["bytes"] = os.path.getsize(master_abs)
            # Remove a stale marketing file when it is disabled and uncropped.
            if os.path.isfile(marketing_abs):
                try:
                    os.remove(marketing_abs)
                except OSError:
                    pass
    except watermark_fonts.FontError as exc:
        logger.warning("Could not load watermark font for %s: %s", entry_id, exc)
        raise ShowcaseError(
            f"Could not load the selected watermark font: {exc}",
            "font_failed",
            502,
        ) from exc
    except Exception:
        logger.exception("Could not bake showcase watermark for %s", entry_id)
        raise ShowcaseError("Could not apply the watermark.", "watermark_failed", 500)
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE showcase_entries SET
                watermark_config = ?, updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (
                json.dumps(cfg, separators=(",", ":")),
                db.now_iso(ts),
                ts,
                entry_id,
            ),
        )
    logger.info(
        "Showcase marketing copy updated: entry=%s enabled=%s crop=%s case=%s mark=%s color=%s background=%s pos=(%s,%s) scale=%s",
        entry_id,
        cfg["enabled"],
        cfg.get("crop"),
        cfg["case"],
        cfg["mark"],
        cfg["color"],
        cfg["background"],
        cfg["x"],
        cfg["y"],
        cfg["scale"],
    )
    return serialize_admin_entry(admin_get(conn, entry_id))


def admin_restore_clean(entry_id: str, conn=None) -> dict:
    """Restore a legacy modified public gallery entry to the clean generated master.

    If an old baked ``after`` file exists, it is preserved as the admin-only
    ``marketing.png`` copy (so marketing work is not lost), while the public
    showcase derivatives and downloads are rebuilt from ``after_master_path``.
    """
    conn = conn or db.get_db()
    entry = admin_get(conn, entry_id)
    if entry is None:
        raise ShowcaseError("Community photo not found.", "not_found", 404)
    master_abs = safe_media_path(entry["after_master_path"])
    if not master_abs or not os.path.isfile(master_abs):
        raise ShowcaseError("The clean master file is missing.", "master_missing", 410)
    dirty_abs = safe_media_path(entry["after_full_path"])
    if (
        dirty_abs
        and os.path.isfile(dirty_abs)
        and os.path.abspath(dirty_abs) != os.path.abspath(master_abs)
    ):
        marketing_abs = marketing_path(entry_id)
        os.makedirs(os.path.dirname(marketing_abs), exist_ok=True)
        try:
            os.replace(dirty_abs, marketing_abs)
        except OSError:
            shutil.copy2(dirty_abs, marketing_abs)
            try:
                os.remove(dirty_abs)
            except OSError:
                pass
    dir_path = _showcase_dir(entry_id)
    after_display = os.path.join(dir_path, "after-display.webp")
    after_thumb = os.path.join(dir_path, "after-thumb.webp")
    make_webp(master_abs, after_display, max(256, int(config.SHOWCASE_DISPLAY_MAX_DIM)))
    make_webp(master_abs, after_thumb, max(128, int(config.SHOWCASE_THUMB_MAX_DIM)))
    width, height = image_dimensions(master_abs)
    size_bytes = os.path.getsize(master_abs)
    ts = time.time()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE showcase_entries SET
                after_full_path = ?, after_display_path = ?, after_thumb_path = ?,
                after_width = ?, after_height = ?, after_bytes = ?,
                updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (
                entry["after_master_path"],
                to_rel_path(after_display),
                to_rel_path(after_thumb),
                width,
                height,
                size_bytes,
                db.now_iso(ts),
                ts,
                entry_id,
            ),
        )
    logger.info("Showcase restored to clean generated master: entry=%s", entry_id)
    # Startup repair runs outside a request/app context, so pass the open
    # connection through to the report summary lookup instead of db.get_db().
    return serialize_admin_entry(admin_get(conn, entry_id), conn=conn)


def restore_legacy_modified_entries() -> int:
    """One-time startup repair for entries baked before the clean-showcase rule.

    Older admin promo-watermark saves could replace ``after_full_path`` with a
    cropped/watermarked file. This preserves that file as the admin-only
    ``marketing.png`` copy and rebuilds the public gallery media from the clean
    generated master. Guarded by app_meta so it only runs once per database.

    The completion marker is written only when every selected entry was
    repaired successfully. A failed entry leaves the marker unset so the next
    startup retries it; entries already repaired are not selected again, so
    retries are idempotent.
    """
    try:
        with db.db_connection() as conn:
            if db.get_meta(conn, "showcase_clean_invariant_v1") is not None:
                return 0
            rows = conn.execute(
                "SELECT id FROM showcase_entries "
                "WHERE after_full_path IS NOT NULL AND after_master_path IS NOT NULL "
                "AND after_full_path != after_master_path"
            ).fetchall()
            restored = 0
            failed = 0
            for row in rows:
                try:
                    admin_restore_clean(row["id"], conn=conn)
                    restored += 1
                except Exception:
                    failed += 1
                    logger.exception(
                        "Could not restore legacy public gallery entry %s to clean master",
                        row["id"],
                    )
            if failed:
                logger.warning(
                    "Legacy showcase repair left %d of %d entr%s unrepaired; "
                    "retrying on the next startup.",
                    failed,
                    len(rows),
                    "y" if len(rows) == 1 else "ies",
                )
            else:
                with db.transaction(conn):
                    db.set_meta(conn, "showcase_clean_invariant_v1", "1")
            if restored:
                logger.info(
                    "Restored %s legacy showcase entr%s to clean generated masters",
                    restored,
                    "y" if restored == 1 else "ies",
                )
            return restored
    except Exception:
        logger.exception("Could not run legacy showcase clean restoration")
        return 0


# ── Temporary generation cleanup ──────────────────────────────────────
# Published public-gallery entries are never auto-deleted because a media file
# is missing. Only non-published rows are eligible, and only after their media
# has been missing for this grace period (first-seen is tracked in app_meta so
# it survives restarts). 48 hours tolerates transient storage failures without
# leaving broken private rows forever.
SHOWCASE_MISSING_FILE_GRACE_SECONDS = 48 * 3600
_MISSING_FILE_META_PREFIX = "showcase_missing_since_v1:"
_SHOWCASE_REQUIRED_MEDIA_COLUMNS = (
    "before_full_path",
    "after_full_path",
    "after_master_path",
)
# Final-edit files are optional on legacy rows; when an entry has them, all
# three must exist on disk for the edited public routes to stay healthy.
_SHOWCASE_EDITED_MEDIA_COLUMNS = (
    "edited_full_path",
    "edited_display_path",
    "edited_thumb_path",
)


def _missing_file_meta_key(entry_id: str) -> str:
    return f"{_MISSING_FILE_META_PREFIX}{entry_id}"


def _forget_missing_file_marker(conn, entry_id: str) -> None:
    try:
        conn.execute(
            "DELETE FROM app_meta WHERE key = ?", (_missing_file_meta_key(entry_id),)
        )
    except sqlite3.OperationalError:
        # Very old/minimal databases may not have app_meta yet; the marker is
        # only observability/grace state, so cleanup can proceed without it.
        pass


def _missing_file_first_seen(conn, entry_id: str) -> float | None:
    try:
        raw = db.get_meta(conn, _missing_file_meta_key(entry_id))
    except sqlite3.OperationalError:
        return None
    if raw is None:
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def _remember_missing_file(conn, entry_id: str, now: float) -> None:
    try:
        with db.transaction(conn):
            db.set_meta(conn, _missing_file_meta_key(entry_id), f"{now:.6f}")
    except sqlite3.OperationalError:
        # No app_meta table (very old/minimal DB): without a marker the grace
        # period simply starts over each run, which never deletes early.
        pass


def _missing_required_media(row) -> list[str]:
    """Return the required media columns whose files are missing for ``row``."""
    keys = row.keys() if hasattr(row, "keys") else ()
    missing: list[str] = []

    def check(col: str) -> None:
        raw = row[col] if col in keys else None
        abs_path = None
        if raw:
            try:
                abs_path = safe_media_path(raw)
            except OSError:
                abs_path = None
        if not abs_path or not os.path.isfile(abs_path):
            missing.append(str(raw or col))

    for col in _SHOWCASE_REQUIRED_MEDIA_COLUMNS:
        check(col)
    # Legacy rows have no edited files (NULL); rows with a final edit must have
    # all of its files present (the public "edited" routes serve them).
    if "edited_full_path" in keys and row["edited_full_path"]:
        for col in _SHOWCASE_EDITED_MEDIA_COLUMNS:
            check(col)
    return missing


def showcase_media_storage_health(conn) -> tuple[bool, str]:
    """Return ``(healthy, reason)`` for destructive public-gallery cleanup.

    Never creates directories. Cleanup must be skipped when ``MEDIA_DIR`` or
    its ``showcase`` subdirectory is absent, not a directory, unreadable, or
    when entries exist but none of their referenced media files can be found:
    that is the classic symptom of a wrong, empty or unmounted media volume,
    and proceeding would mass-delete gallery rows. A healthy root may still
    contain individually broken entries; those are handled by the grace period
    (and published entries are never auto-deleted).
    """
    root = os.path.abspath(config.MEDIA_DIR)
    showcase_dir = os.path.join(root, config.SHOWCASE_DIR_NAME)
    if not os.path.isdir(root):
        return False, f"MEDIA_DIR is missing or not a directory ({root})"
    if not os.path.isdir(showcase_dir):
        return False, f"showcase media directory is missing or not a directory ({showcase_dir})"
    try:
        rows = conn.execute("SELECT * FROM showcase_entries").fetchall()
    except sqlite3.Error as exc:
        return False, f"could not inspect showcase entries ({exc})"
    if not rows:
        return True, ""
    if not os.access(showcase_dir, os.R_OK | os.W_OK | os.X_OK):
        return False, f"showcase media directory is not readable/writable ({showcase_dir})"
    for row in rows:
        keys = row.keys()
        for col in (
            *_SHOWCASE_REQUIRED_MEDIA_COLUMNS,
            *_SHOWCASE_EDITED_MEDIA_COLUMNS,
        ):
            raw = row[col] if col in keys else None
            if not raw:
                continue
            try:
                abs_path = safe_media_path(raw)
            except OSError:
                abs_path = None
            if abs_path and os.path.isfile(abs_path):
                return True, ""
    return False, (
        f"showcase media looks empty/unmounted: none of the {len(rows)} "
        f"public-gallery entr{'y' if len(rows) == 1 else 'ies'} has its media files on disk"
    )


def temp_media_storage_health(conn) -> tuple[bool, str]:
    """Return ``(healthy, reason)`` for destructive temporary-media cleanup.

    Never creates directories. Skips when ``MEDIA_DIR`` or its ``temp``
    subdirectory is missing/unusable, or when rows still reference temporary
    media but the temporary directory contains nothing at all (wrong/unmounted
    volume). A non-empty temp root with individual missing files is healthy;
    the DB pointers for those rows can still be expired and cleared.
    """
    try:
        referenced = conn.execute(
            "SELECT 1 FROM generations "
            "WHERE original_media_path IS NOT NULL OR result_media_path IS NOT NULL "
            "LIMIT 1"
        ).fetchone()
    except sqlite3.Error as exc:
        return False, f"could not inspect generation media rows ({exc})"
    if referenced is None:
        # No row depends on temporary media: there is nothing to delete, so an
        # as-yet-uncreated MEDIA_DIR/temp on a fresh install is not unhealthy.
        return True, ""
    root = os.path.abspath(config.MEDIA_DIR)
    temp_dir = os.path.join(root, config.TEMP_MEDIA_DIR_NAME)
    if not os.path.isdir(root):
        return False, f"MEDIA_DIR is missing or not a directory ({root})"
    if not os.path.isdir(temp_dir):
        return False, f"temporary media directory is missing or not a directory ({temp_dir})"
    if not os.access(temp_dir, os.R_OK | os.W_OK | os.X_OK):
        return False, f"temporary media directory is not readable/writable ({temp_dir})"
    try:
        with os.scandir(temp_dir) as children:
            has_entries = next(children, None) is not None
    except OSError as exc:
        return False, f"temporary media directory cannot be read ({exc})"
    if not has_entries:
        return False, (
            "temporary media directory is empty while generations still "
            "reference temporary media"
        )
    return True, ""


def cleanup_generation_temp_files(conn, now: float | None = None) -> int:
    """Delete temporary full-res generation files older than the retention window.

    Called by the background worker; also removes files belonging to failed
    generations. Approved/pending public gallery files live in a separate directory
    and are never touched here. Cleanup is skipped when MEDIA_DIR/temp looks
    missing, empty or unmounted so DB pointers are not cleared while the real
    files may simply be unavailable.
    """
    now = now if now is not None else time.time()
    days = max(1, int(config.HISTORY_RETENTION_DAYS))
    cutoff = now - days * 86400
    rows = conn.execute(
        """
        SELECT id, status, finished_ts, created_ts, media_expires_ts,
               original_media_path, result_media_path, media_deleted
        FROM generations
        WHERE original_media_path IS NOT NULL OR result_media_path IS NOT NULL
        """
    ).fetchall()
    if not rows:
        return 0
    healthy, reason = temp_media_storage_health(conn)
    if not healthy:
        logger.warning("Skipping temporary generation media cleanup: %s", reason)
        return 0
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


def cleanup_expired_pending_entries(conn=None, now: float | None = None) -> int:
    """Delete pending submissions older than the review window and their files.

    Published and unpublished entries are kept untouched (support removal is
    explicit via admin delete). Cleanup is skipped when media storage looks
    missing/empty/unmounted so rows are not removed while their files may be
    unavailable. Returns the number of entries removed.
    """
    if conn is None:
        with db.db_connection() as own_conn:
            return cleanup_expired_pending_entries(own_conn, now=now)
    now = now if now is not None else time.time()
    days = max(1, int(config.HISTORY_RETENTION_DAYS))
    cutoff = now - days * 86400
    rows = conn.execute(
        "SELECT * FROM showcase_entries WHERE status = 'pending' AND created_ts < ?",
        (cutoff,),
    ).fetchall()
    if not rows:
        return 0
    healthy, reason = showcase_media_storage_health(conn)
    if not healthy:
        logger.warning("Skipping expired pending public-gallery cleanup: %s", reason)
        return 0
    removed = 0
    for row in rows:
        entry_id = row["id"]
        with db.transaction(conn):
            cur = conn.execute(
                "DELETE FROM showcase_entries WHERE id = ? AND status = 'pending'",
                (entry_id,),
            )
            if cur.rowcount == 0:
                continue
            _delete_entry_reports_in_tx(conn, entry_id)
            _forget_missing_file_marker(conn, entry_id)
        delete_showcase_entry_paths(row)
        try:
            import landing_demo

            landing_demo.remove_for_showcase_entry(entry_id)
        except Exception:
            logger.exception(
                "Could not clean landing demo link for expired pending entry %s", entry_id
            )
        try:
            import landing_details

            landing_details.remove_for_showcase_entry(entry_id)
        except Exception:
            logger.exception(
                "Could not clean detail spotlight link for expired pending entry %s", entry_id
            )
        logger.info(
            "Expired pending public gallery entry removed: entry=%s age_days=%.1f",
            entry_id,
            max(0.0, (now - float(row["created_ts"] or now)) / 86400.0),
        )
        removed += 1
    return removed


def cleanup_expired_showcase_entries(conn, now: float | None = None) -> int:
    """Clean expired pending submissions and entries whose files went missing.

    Safety rules:

    - Skip everything when MEDIA_DIR/showcase looks missing, empty or
      unmounted (see ``showcase_media_storage_health``).
    - Old pending entries keep their normal age-based cleanup.
    - Published public-gallery entries are NEVER auto-deleted because media is
      missing; they are logged and left for support to restore or remove.
    - Other entries whose required files are missing are removed only after the
      files have been missing for ``SHOWCASE_MISSING_FILE_GRACE_SECONDS``.
    """
    now = now if now is not None else time.time()
    rows = conn.execute("SELECT * FROM showcase_entries").fetchall()
    if not rows:
        return 0
    healthy, reason = showcase_media_storage_health(conn)
    if not healthy:
        logger.warning(
            "Skipping public gallery cleanup because media storage is unhealthy: %s",
            reason,
        )
        return 0
    removed = cleanup_expired_pending_entries(conn, now=now)
    rows = conn.execute("SELECT * FROM showcase_entries").fetchall()
    for row in rows:
        entry_id = row["id"]
        status = str(row["status"] or "")
        missing = _missing_required_media(row)
        if not missing:
            if _missing_file_first_seen(conn, entry_id) is not None:
                with db.transaction(conn):
                    _forget_missing_file_marker(conn, entry_id)
            continue
        first_seen = _missing_file_first_seen(conn, entry_id)
        summary = ", ".join(missing)
        if status == "published":
            if first_seen is None:
                _remember_missing_file(conn, entry_id, now)
                logger.error(
                    "Published public gallery entry %s has missing media (%s); "
                    "keeping it. Restore the files or remove the entry explicitly.",
                    entry_id,
                    summary,
                )
            else:
                logger.warning(
                    "Published public gallery entry %s still has missing media (%s); "
                    "keeping it (never auto-deleted).",
                    entry_id,
                    summary,
                )
            continue
        if first_seen is None:
            _remember_missing_file(conn, entry_id, now)
            logger.warning(
                "Public gallery entry %s (%s) has missing media (%s); cleanup will "
                "retry after a %.0fh grace period.",
                entry_id,
                status,
                summary,
                SHOWCASE_MISSING_FILE_GRACE_SECONDS / 3600.0,
            )
            continue
        if now - first_seen < SHOWCASE_MISSING_FILE_GRACE_SECONDS:
            continue
        logger.warning(
            "Removing non-published public gallery entry %s (%s) after its media "
            "was missing for %.1fh",
            entry_id,
            status,
            max(0.0, (now - first_seen) / 3600.0),
        )
        with db.transaction(conn):
            # Re-check the status in the write transaction: an admin may have
            # published the entry between the scan and this delete.
            cur = conn.execute(
                "DELETE FROM showcase_entries WHERE id = ? AND status != 'published'",
                (entry_id,),
            )
            if cur.rowcount:
                _delete_entry_reports_in_tx(conn, entry_id)
                _forget_missing_file_marker(conn, entry_id)
        if not cur.rowcount:
            continue
        delete_showcase_entry_paths(row)
        try:
            import landing_demo

            landing_demo.remove_for_showcase_entry(entry_id)
        except Exception:
            logger.exception(
                "Could not clean landing demo link for missing public gallery entry %s",
                entry_id,
            )
        try:
            import landing_details

            landing_details.remove_for_showcase_entry(entry_id)
        except Exception:
            logger.exception(
                "Could not clean detail spotlight link for missing public gallery entry %s",
                entry_id,
            )
        removed += 1
    return removed


# ── Conventional /api/admin/showcase/* aliases ────────────────────────
# The admin blueprint lives in admin.py; register read/write helpers on the
# Flask app when this blueprint is registered so callers can use the usual
# /api/admin/showcase/... path without changing admin.py. Each view enforces
# its own admin guard, and the global CSRF hook covers POST requests.
def _register_admin_showcase_aliases(state) -> None:
    state.app.add_url_rule(
        "/api/admin/showcase/<entry_id>/media/clean",
        "showcase_alias_clean_master",
        showcase_admin_clean_master,
        methods=["GET"],
    )
    state.app.add_url_rule(
        "/api/admin/showcase/<entry_id>/marketing",
        "showcase_alias_marketing_copy",
        showcase_admin_marketing_copy,
        methods=["GET"],
    )
    state.app.add_url_rule(
        "/api/admin/showcase/<entry_id>/meta",
        "showcase_alias_update_meta",
        showcase_admin_update_meta,
        methods=["POST"],
    )
    state.app.add_url_rule(
        "/api/admin/showcase/reports/<int:report_id>/resolve",
        "showcase_alias_resolve_report",
        showcase_admin_resolve_report,
        methods=["POST"],
    )


showcase_bp.record_once(_register_admin_showcase_aliases)
