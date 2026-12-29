"""Admin-customizable images for the landing page "How it works" pipeline.

The public landing page shows an original → enhanced visual pair in its
three-step pipeline. Admins can upload their own photo pair; files are stored
under ``MEDIA_DIR/landing/how-it-works`` as optimized WebP display images and
the metadata lives in ``app_meta``. Without a custom upload the built-in demo
pair is returned.
"""

from __future__ import annotations

import io
import json
import logging
import os
import time
import uuid

from flask import Blueprint, jsonify, send_file
from PIL import Image, ImageOps

import config
import db
import generation

logger = logging.getLogger(__name__)

landing_pipeline_bp = Blueprint("landing_pipeline", __name__, url_prefix="/api/landing")

META_KEY = "landing_how_it_works_v1"
MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_DIM = 1600
WEBP_QUALITY = 88
SIDES = ("before", "after")

DEFAULTS = {
    "before": {
        "src": "/samples/display/street-before.webp",
        "width": 1280,
        "height": 854,
    },
    "after": {
        "src": "/samples/display/street-after.webp",
        "width": 1280,
        "height": 853,
    },
}


class LandingPipelineError(Exception):
    def __init__(self, message: str, code: str = "landing_pipeline_error", status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


def _dir_path() -> str:
    return os.path.join(config.MEDIA_DIR, "landing", "how-it-works")


def _file_path(side: str) -> str:
    return os.path.join(_dir_path(), f"{side}.webp")


def _atomic_write(path: str, data: bytes) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.{uuid.uuid4().hex}.tmp"
    with open(tmp, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


def _load_meta(conn) -> dict:
    raw = db.get_meta(conn, META_KEY)
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _save_meta(conn, meta: dict) -> None:
    db.set_meta(conn, META_KEY, json.dumps(meta, separators=(",", ":")))


def _side_payload(side: str, meta: dict) -> dict:
    ts = meta.get(f"{side}_ts")
    path = _file_path(side)
    if ts and os.path.isfile(path):
        dims = meta.get(side) if isinstance(meta.get(side), dict) else {}
        width = int(dims.get("width") or 0)
        height = int(dims.get("height") or 0)
        if width <= 0 or height <= 0:
            try:
                with Image.open(path) as img:
                    width, height = int(img.width), int(img.height)
            except Exception:
                width, height = 0, 0
        version = int(round(float(ts) * 1000))
        return {
            "src": f"/api/landing/how-it-works/media/{side}?v={version}",
            "width": width,
            "height": height,
            "custom": True,
        }
    default = DEFAULTS[side]
    return {**default, "custom": False}


def public_payload(conn=None) -> dict:
    if conn is None:
        conn = db.get_db()
    meta = _load_meta(conn)
    before = _side_payload("before", meta)
    after = _side_payload("after", meta)
    return {
        "before": before,
        "after": after,
        "custom": bool(before["custom"] or after["custom"]),
    }


def admin_payload(conn=None) -> dict:
    payload = public_payload(conn)
    payload["defaults"] = DEFAULTS
    return payload


def _process_upload(upload) -> tuple[bytes, int, int]:
    raw = upload.read(MAX_FILE_BYTES + 1)
    if not raw:
        raise LandingPipelineError("The uploaded file is empty.", "invalid_image", 400)
    if len(raw) > MAX_FILE_BYTES:
        raise LandingPipelineError(
            "Each image must be 25 MB or smaller.", "image_too_large", 413
        )
    try:
        prepared, _mime, _ext, _orig_ext = generation.prepare_upload_image(raw)
    except ValueError as exc:
        raise LandingPipelineError(str(exc), "invalid_image", 400) from exc
    try:
        with Image.open(io.BytesIO(prepared)) as src:
            src.load()
            img = ImageOps.exif_transpose(src)
            if img.mode in ("RGBA", "LA", "P"):
                rgba = img.convert("RGBA")
                bg = Image.new("RGB", rgba.size, (5, 5, 5))
                bg.paste(rgba, mask=rgba.split()[-1])
                img = bg
            else:
                img = img.convert("RGB")
            width, height = img.size
            if max(width, height) > MAX_DIM:
                scale = MAX_DIM / float(max(width, height))
                img = img.resize(
                    (max(1, int(round(width * scale))), max(1, int(round(height * scale)))),
                    Image.LANCZOS,
                )
                width, height = img.size
            buf = io.BytesIO()
            img.save(buf, format="WEBP", quality=WEBP_QUALITY, method=6)
            return buf.getvalue(), int(width), int(height)
    except LandingPipelineError:
        raise
    except Exception as exc:
        raise LandingPipelineError(
            "That image could not be read. Please upload a JPEG, PNG, WebP, or HEIC photo.",
            "invalid_image",
            400,
        ) from exc


def update_images(before_file=None, after_file=None) -> dict:
    has_before = bool(before_file and getattr(before_file, "filename", ""))
    has_after = bool(after_file and getattr(after_file, "filename", ""))
    if not has_before and not has_after:
        raise LandingPipelineError(
            "Choose an original image, an enhanced image, or both.", "missing_image", 400
        )
    processed: dict[str, tuple[bytes, int, int]] = {}
    if has_before:
        processed["before"] = _process_upload(before_file)
    if has_after:
        processed["after"] = _process_upload(after_file)

    ts = time.time()
    for side, (data, width, height) in processed.items():
        _atomic_write(_file_path(side), data)
    conn = db.get_db()
    meta = _load_meta(conn)
    for side, (_data, width, height) in processed.items():
        meta[f"{side}_ts"] = ts
        meta[side] = {"width": width, "height": height}
    with db.transaction(conn):
        _save_meta(conn, meta)
    logger.info(
        "Landing pipeline images updated: before=%s after=%s",
        has_before,
        has_after,
    )
    return admin_payload(conn)


def reset_images() -> dict:
    conn = db.get_db()
    for side in SIDES:
        path = _file_path(side)
        if os.path.isfile(path):
            try:
                os.remove(path)
            except OSError:
                logger.warning("Could not remove pipeline image %s", path, exc_info=True)
    with db.transaction(conn):
        conn.execute("DELETE FROM app_meta WHERE key = ?", (META_KEY,))
    logger.info("Landing pipeline images reset to defaults")
    return admin_payload(conn)


@landing_pipeline_bp.get("/how-it-works")
def public_landing_pipeline():
    response = jsonify(public_payload())
    response.headers["Cache-Control"] = "no-store"
    return response


@landing_pipeline_bp.get("/how-it-works/media/<side>")
def landing_pipeline_media(side: str):
    if side not in SIDES:
        return jsonify({"error": "Not found."}), 404
    path = _file_path(side)
    if not os.path.isfile(path):
        return jsonify({"error": "Not found."}), 404
    response = send_file(
        path,
        mimetype="image/webp",
        conditional=True,
        etag=True,
        max_age=30 * 86400,
    )
    response.headers["Cache-Control"] = (
        "public, max-age=2592000, stale-while-revalidate=604800"
    )
    return response
