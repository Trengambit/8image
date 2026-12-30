"""Public watermark-font catalog, metadata and cached font-file endpoints.

Anyone can browse the Fontsource catalog and load preview/export fonts (the
public showcase marketing-copy editor needs them without signing in). The
admin blueprint also exposes ``GET /api/admin/watermark/fonts`` for the admin
panel; both use the same catalog cache and server-side Pillow bake files.
"""

from __future__ import annotations

import logging
import os

from flask import Blueprint, jsonify, request, send_file

import abuse
import rate_limit
import watermark_fonts

logger = logging.getLogger(__name__)

font_api_bp = Blueprint("watermark_fonts_api", __name__, url_prefix="/api/watermark/fonts")


def _font_error_response(exc: watermark_fonts.FontError):
    status = int(getattr(exc, "status", 502) or 502)
    if status not in (400, 404, 429, 502):
        status = 502
    code = (
        "invalid_font"
        if status == 400
        else "font_not_found"
        if status == 404
        else "rate_limited"
        if status == 429
        else "font_unavailable"
    )
    headers = {}
    if status == 429:
        headers = rate_limit.retry_after_headers(
            getattr(exc, "retry_after", None) or 1
        )
    return jsonify({"error": str(exc), "code": code}), status, headers


@font_api_bp.get("")
@font_api_bp.get("/")
def watermark_font_catalog():
    query = request.args.get("q", "")
    category = request.args.get("category", "")
    try:
        limit = int(request.args.get("limit", 60))
    except (TypeError, ValueError):
        limit = 60
    try:
        offset = int(request.args.get("offset", 0))
    except (TypeError, ValueError):
        offset = 0
    try:
        result = watermark_fonts.search_fonts(
            query=query, category=category, limit=limit, offset=offset
        )
    except Exception:
        logger.exception("Public watermark font catalog search failed")
        return jsonify({"items": [], "total": 0, "categories": []}), 503
    response = jsonify(result)
    response.headers["Cache-Control"] = "public, max-age=300"
    return response


@font_api_bp.get("/<font_id>")
def watermark_font_meta(font_id: str):
    try:
        payload = watermark_fonts.font_public_payload(font_id)
    except watermark_fonts.FontError as exc:
        return _font_error_response(exc)
    response = jsonify(payload)
    response.headers["Cache-Control"] = "public, max-age=3600"
    return response


@font_api_bp.get("/<font_id>/<int:weight>.ttf")
def watermark_font_file(font_id: str, weight: int):
    # Generous per-IP request window (all font files, cached or not) so the
    # 24-item catalog preview page and normal paging keep working while a
    # scripted download flood is bounded.
    ip = abuse.client_ip(request) or "unknown"
    rate_key = f"ip:{ip}"
    allowed, retry_after = rate_limit.font_file_rate_limiter.allow(rate_key)
    if not allowed:
        return (
            jsonify(
                {
                    "error": "Too many font downloads from this connection. Please try again shortly.",
                    "code": "rate_limited",
                }
            ),
            429,
            rate_limit.retry_after_headers(retry_after),
        )

    def _on_cache_miss(_effective_weight: int) -> None:
        # Only upstream cache misses consume this tighter budget; cached file
        # hits never call this, so repeated preview loads are not penalised.
        ok, wait = rate_limit.font_download_rate_limiter.allow(rate_key)
        if not ok:
            raise watermark_fonts.FontError(
                "Too many new font downloads from this connection. Please try again shortly.",
                status=429,
                retry_after=wait,
            )

    try:
        path, effective_weight = watermark_fonts.font_file_path(
            font_id, weight, on_cache_miss=_on_cache_miss
        )
    except watermark_fonts.FontError as exc:
        if int(getattr(exc, "status", 0) or 0) == 429:
            logger.info("Watermark font download throttled (%s @ %s): %s", font_id, weight, exc)
        else:
            logger.warning("Watermark font file unavailable (%s @ %s): %s", font_id, weight, exc)
        return _font_error_response(exc)
    if not path or not os.path.isfile(path):
        return jsonify({"error": "Font file not found.", "code": "font_not_found"}), 404
    mimetype = "font/ttf"
    try:
        with open(path, "rb") as font_file:
            magic = font_file.read(4)
        if magic == b"wOF2":
            mimetype = "font/woff2"
        elif magic == b"wOFF":
            mimetype = "font/woff"
    except OSError:
        pass
    response = send_file(
        path,
        mimetype=mimetype,
        as_attachment=False,
        conditional=True,
        etag=True,
        max_age=7 * 86400,
    )
    response.headers["Cache-Control"] = "public, max-age=604800, immutable"
    response.headers["X-Watermark-Font-Weight"] = str(effective_weight)
    return response
