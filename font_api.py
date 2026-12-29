"""Public watermark-font metadata and cached TTF file endpoints.

The admin font catalog search lives on the admin blueprint
(``GET /api/admin/watermark/fonts``). These public routes let the browser load
preview/export fonts (including saved admin edits) from the same cached files
used for server-side Pillow baking.
"""

from __future__ import annotations

import logging
import os

from flask import Blueprint, jsonify, send_file

import auth
import watermark_fonts

logger = logging.getLogger(__name__)

font_api_bp = Blueprint("watermark_fonts_api", __name__, url_prefix="/api/watermark/fonts")


def _require_admin_api():
    user = auth.get_current_user()
    if user is None:
        return None, (jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401)
    if not user["is_admin"]:
        return None, (jsonify({"error": "Admin access required.", "code": "forbidden"}), 403)
    return user, None


def _font_error_response(exc: watermark_fonts.FontError):
    status = int(getattr(exc, "status", 502) or 502)
    if status not in (400, 404, 502):
        status = 502
    code = "invalid_font" if status == 400 else "font_not_found" if status == 404 else "font_unavailable"
    return jsonify({"error": str(exc), "code": code}), status


@font_api_bp.get("/<font_id>")
def watermark_font_meta(font_id: str):
    _admin, error = _require_admin_api()
    if error:
        return error
    try:
        payload = watermark_fonts.font_public_payload(font_id)
    except watermark_fonts.FontError as exc:
        return _font_error_response(exc)
    response = jsonify(payload)
    response.headers["Cache-Control"] = "public, max-age=3600"
    return response


@font_api_bp.get("/<font_id>/<int:weight>.ttf")
def watermark_font_file(font_id: str, weight: int):
    _admin, error = _require_admin_api()
    if error:
        return error
    try:
        path, effective_weight = watermark_fonts.font_file_path(font_id, weight)
    except watermark_fonts.FontError as exc:
        logger.warning("Watermark font file unavailable (%s @ %s): %s", font_id, weight, exc)
        return _font_error_response(exc)
    if not path or not os.path.isfile(path):
        return jsonify({"error": "Font file not found.", "code": "font_not_found"}), 404
    response = send_file(
        path,
        mimetype="font/ttf",
        as_attachment=False,
        conditional=True,
        etag=True,
        max_age=7 * 86400,
    )
    response.headers["Cache-Control"] = "public, max-age=604800, immutable"
    response.headers["X-Watermark-Font-Weight"] = str(effective_weight)
    return response
