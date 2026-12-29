"""Admin-customizable images for the landing page "How it works" pipeline.

The public landing page shows an original → enhanced visual pair in its
three-step pipeline. Admins can pick any published public gallery entry as the source
pair (its original and enhanced display images are referenced directly) or
upload their own photo pair; uploads are stored under
``MEDIA_DIR/landing/how-it-works`` as optimized WebP display images and the
metadata lives in ``app_meta``. Without a custom selection the built-in demo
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


def _showcase_version(row) -> str:
    """Cache-busting version matching showcase.entry_media_version."""
    for col in ("updated_ts", "published_ts", "created_ts"):
        try:
            value = row[col]
        except (IndexError, KeyError):
            value = None
        if value is not None:
            try:
                return str(int(round(float(value) * 1000)))
            except (TypeError, ValueError):
                return str(value)
    return ""


def _showcase_side_payload(conn, side: str, entry_id: str) -> dict | None:
    row = conn.execute(
        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
    ).fetchone()
    if row is None or row["status"] != "published":
        return None
    version = _showcase_version(row)
    src = f"/api/showcase/{entry_id}/media/{side}/display"
    if version:
        src = f"{src}?v={version}"
    return {
        "src": src,
        "width": int(row[f"{side}_width"] or 0),
        "height": int(row[f"{side}_height"] or 0),
        "custom": True,
        "source": "showcase",
        "showcase_entry_id": entry_id,
            "label": row["display_name"] or "Public gallery result",
    }


def _side_payload(side: str, meta: dict, conn) -> dict:
    entry_id = str(meta.get(f"{side}_showcase_id") or "").strip()
    if entry_id:
        resolved = _showcase_side_payload(conn, side, entry_id)
        if resolved is not None:
            return resolved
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
            "source": "upload",
        }
    if entry_id:
        # The chosen public gallery entry was unpublished or deleted; keep the
        # public page working with the default sample until the admin picks
        # another source.
        return {
            **DEFAULTS[side],
            "custom": False,
            "source": "default",
            "showcase_entry_id": entry_id,
            "showcase_unavailable": True,
        }
    default = DEFAULTS[side]
    return {**default, "custom": False, "source": "default"}


def public_payload(conn=None) -> dict:
    if conn is None:
        conn = db.get_db()
    meta = _load_meta(conn)
    before = _side_payload("before", meta, conn)
    after = _side_payload("after", meta, conn)
    return {
        "before": before,
        "after": after,
        "custom": bool(before["custom"] or after["custom"]),
    }


def admin_payload(conn=None) -> dict:
    if conn is None:
        conn = db.get_db()
    payload = public_payload(conn)
    if payload["before"].get("showcase_unavailable") or payload["after"].get(
        "showcase_unavailable"
    ):
        # Keep the admin reset action available even when a chosen showcase
        # entry is no longer published and the public page fell back to default.
        payload["custom"] = True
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
        meta.pop(f"{side}_showcase_id", None)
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


def update_from_showcase(data) -> dict:
    """Use a published public gallery entry's before/after pair for the pipeline.

    Accepts ``showcase_entry_id`` (applies to both sides) and/or the per-side
    keys ``before_showcase_entry_id`` / ``after_showcase_entry_id``.
    """
    if not isinstance(data, dict):
        raise LandingPipelineError("Choose a public gallery entry.", "invalid_body", 400)
    pair_id = str(data.get("showcase_entry_id") or "").strip()
    before_id = str(data.get("before_showcase_entry_id") or pair_id or "").strip()
    after_id = str(data.get("after_showcase_entry_id") or pair_id or "").strip()
    if not before_id and not after_id:
        raise LandingPipelineError(
            "Choose a published public gallery entry to use for the pipeline.",
            "missing_showcase",
            400,
        )
    conn = db.get_db()
    selected = {}
    for side, entry_id in (("before", before_id), ("after", after_id)):
        if not entry_id:
            continue
        entry = conn.execute(
            "SELECT id, status FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise LandingPipelineError("Public gallery entry not found.", "not_found", 404)
        if entry["status"] != "published":
            raise LandingPipelineError(
                "Only published public gallery entries can be used for How it works images.",
                "not_published",
                409,
            )
        selected[side] = entry_id

    meta = _load_meta(conn)
    for side, entry_id in selected.items():
        meta[f"{side}_showcase_id"] = entry_id
        # Showcase sources replace any uploaded file for that side.
        meta.pop(f"{side}_ts", None)
        meta.pop(side, None)
        path = _file_path(side)
        if os.path.isfile(path):
            try:
                os.remove(path)
            except OSError:
                logger.warning("Could not remove pipeline image %s", path, exc_info=True)
    with db.transaction(conn):
        _save_meta(conn, meta)
    logger.info(
        "Landing pipeline images selected from the public gallery: before=%s after=%s",
        before_id or "-",
        after_id or "-",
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
