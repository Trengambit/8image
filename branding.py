"""Per-user branding profile: saved branding text/style settings and SVG logo."""

from __future__ import annotations

import base64
import io
import json
import logging
import re
import time

from flask import Blueprint, Response, jsonify, request
from PIL import Image

import auth
import db
import showcase

logger = logging.getLogger(__name__)

branding_bp = Blueprint("branding", __name__, url_prefix="/api/branding")

MAX_SVG_BYTES = 512 * 1024
MAX_LOGO_PNG_BYTES = 6 * 1024 * 1024


class BrandingError(Exception):
    def __init__(self, message: str, code: str = "invalid_branding", status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


def _require_user():
    user = auth.get_current_user()
    if user is None:
        return None, (
            jsonify({"error": "Please sign in to continue.", "code": "auth_required"}),
            401,
        )
    return user, None


def public_branding(user) -> dict:
    if user is None:
        return {"config": None, "has_logo": False, "logo_version": 0}
    keys = user.keys()
    cfg = None
    if "branding_config" in keys and user["branding_config"]:
        try:
            parsed = json.loads(user["branding_config"])
            if isinstance(parsed, dict):
                cfg = parsed
        except (TypeError, ValueError):
            cfg = None
    logo_ts = user["branding_logo_ts"] if "branding_logo_ts" in keys else None
    return {
        "config": cfg,
        "has_logo": bool(user["branding_logo_svg"]) if "branding_logo_svg" in keys else False,
        "logo_version": int(float(logo_ts) * 1000) if logo_ts else 0,
    }


def _sanitize_svg(raw: str) -> str:
    text = str(raw or "").strip()
    if len(text.encode("utf-8", "ignore")) > MAX_SVG_BYTES:
        raise BrandingError("That SVG logo is too large (max 512 KB).", "logo_too_large", 413)
    lower = text.lower()
    if "<svg" not in lower or "</svg>" not in lower:
        raise BrandingError("Upload a valid SVG file for your logo.", "invalid_svg", 400)
    # Strip active content and event handlers before storing/serving the SVG.
    text = re.sub(r"<\s*script\b[^>]*>.*?<\s*/\s*script\s*>", "", text, flags=re.I | re.S)
    text = re.sub(r"<\s*foreignObject\b[^>]*>.*?<\s*/\s*foreignObject\s*>", "", text, flags=re.I | re.S)
    text = re.sub(r"\son[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", text, flags=re.I)
    text = re.sub(
        r"\s(?:xlink:)?href\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)",
        lambda m: "" if not m.group(1).lower().strip("\"'").startswith("#") else m.group(0),
        text,
        flags=re.I,
    )
    text = re.sub(r"javascript\s*:", "", text, flags=re.I)
    return text.strip()


def _decode_png(raw: str) -> bytes:
    if not isinstance(raw, str) or not raw.strip():
        raise BrandingError("Could not rasterize that SVG logo. Upload a simpler SVG.", "invalid_logo", 400)
    text = raw.strip()
    if text.startswith("data:"):
        if "," not in text:
            raise BrandingError("Invalid logo image.", "invalid_logo", 400)
        text = text.split(",", 1)[1]
    try:
        data = base64.b64decode(text, validate=True)
    except Exception as exc:
        raise BrandingError("Invalid logo image.", "invalid_logo", 400) from exc
    if not data or len(data) > MAX_LOGO_PNG_BYTES:
        raise BrandingError("Logo image is too large.", "logo_too_large", 413)
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.verify()
        with Image.open(io.BytesIO(data)) as im:
            if im.width > 4096 or im.height > 4096:
                raise ValueError("Logo dimensions too large")
            if im.width < 1 or im.height < 1:
                raise ValueError("Invalid logo size")
    except Exception as exc:
        raise BrandingError("Invalid logo PNG.", "invalid_logo", 400) from exc
    return data


@branding_bp.get("")
@branding_bp.get("/")
def get_branding():
    user, error = _require_user()
    if error:
        return error
    return jsonify({"branding": public_branding(user)})


@branding_bp.put("")
@branding_bp.post("/config")
def save_branding():
    user, error = _require_user()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    raw = data.get("config") if isinstance(data.get("config"), dict) else data
    if not isinstance(raw, dict):
        return jsonify({"error": "Invalid branding configuration.", "code": "invalid_config"}), 400
    cfg = showcase.normalize_watermark_config(raw)
    # Branding profile keeps the user's preferred settings; activation per image
    # is handled by the editor's Add branding action.
    if "enabled" in raw and isinstance(raw.get("enabled"), bool):
        cfg["enabled"] = raw["enabled"]
    conn = db.get_db()
    with db.transaction(conn):
        conn.execute(
            "UPDATE users SET branding_config = ? WHERE id = ?",
            (json.dumps(cfg, separators=(",", ":")), user["id"]),
        )
    refreshed = db.get_user_by_id(conn, user["id"])
    return jsonify({
        "ok": True,
        "branding": public_branding(refreshed),
        "user": db.public_user(refreshed, conn),
    })


@branding_bp.post("/logo")
def upload_logo():
    user, error = _require_user()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        svg = _sanitize_svg(data.get("svg"))
        png = _decode_png(data.get("png_base64") or data.get("logo_png_base64"))
    except BrandingError as exc:
        return jsonify({"error": str(exc), "code": exc.code}), exc.status
    ts = time.time()
    conn = db.get_db()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE users
            SET branding_logo_svg = ?, branding_logo_png = ?, branding_logo_ts = ?
            WHERE id = ?
            """,
            (svg, sqlite_binary(png), ts, user["id"]),
        )
    refreshed = db.get_user_by_id(conn, user["id"])
    logger.info("Branding logo updated: user=%s bytes=%s", user["id"], len(png))
    return jsonify({
        "ok": True,
        "branding": public_branding(refreshed),
        "user": db.public_user(refreshed, conn),
    })


@branding_bp.delete("/logo")
def delete_logo():
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    with db.transaction(conn):
        conn.execute(
            """
            UPDATE users
            SET branding_logo_svg = NULL, branding_logo_png = NULL, branding_logo_ts = ?
            WHERE id = ?
            """,
            (time.time(), user["id"]),
        )
    refreshed = db.get_user_by_id(conn, user["id"])
    return jsonify({
        "ok": True,
        "branding": public_branding(refreshed),
        "user": db.public_user(refreshed, conn),
    })


@branding_bp.get("/logo")
def serve_logo():
    user, error = _require_user()
    if error:
        return error
    rows = user.keys()
    svg = user["branding_logo_svg"] if "branding_logo_svg" in rows else None
    if not svg:
        return jsonify({"error": "No logo uploaded.", "code": "logo_missing"}), 404
    response = Response(svg, mimetype="image/svg+xml")
    response.headers["Cache-Control"] = "private, max-age=300"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def sqlite_binary(data: bytes):
    import sqlite3

    return sqlite3.Binary(data)
