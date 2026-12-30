"""Curated landing-page detail spotlights.

Each spotlight pairs the original and enhanced version of a built-in sample or
a published public gallery entry and shows a zoomed-in crop of the same normalized
region side by side. Admins choose the source and crop rectangle in the admin
panel; the public landing page reads them through ``GET /api/landing/details``.
"""

from __future__ import annotations

import logging
import math
import os
import time
import uuid

from flask import Blueprint, jsonify
from PIL import Image

import config
import db
import landing_demo

logger = logging.getLogger(__name__)

landing_details_bp = Blueprint("landing_details", __name__, url_prefix="/api/landing")

MIN_CROP = 0.04
MAX_TITLE = 80
MAX_DESCRIPTION = 300
CROP_MODES = ("tracking", "free")

_builtin_media_cache: dict[str, dict] = {}

# Curated starting examples so the public detail section is visible immediately
# after rollout. Admins can edit, reorder, or replace them with real showcase
# results in Admin -> Detail spotlights.
DEFAULT_DETAILS = [
    {
        "id": "detail-street-marquee",
        "kind": "builtin",
        "sample_id": "street",
        "title": "Marquee lettering, sharpened",
        "description": (
            "In the original the RADIO CITY sign is soft and hard to read. After "
            "enhancement every letter and the surrounding steelwork is crisp."
        ),
        "crop_x": 0.36,
        "crop_y": 0.40,
        "crop_w": 0.16,
        "crop_h": 0.24,
    },
    {
        "id": "detail-portrait-eyes",
        "kind": "builtin",
        "sample_id": "portrait",
        "title": "Eyes and skin, without smoothing",
        "description": (
            "A close-up on the eyes: natural pores and iris detail stay intact "
            "while light, color and clarity are rebuilt."
        ),
        "crop_x": 0.32,
        "crop_y": 0.17,
        "crop_w": 0.36,
        "crop_h": 0.24,
    },
]


class LandingDetailError(Exception):
    def __init__(self, message: str, code: str = "landing_detail_error", status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


# ── Built-in sample helpers ───────────────────────────────────────────
def _builtin_display_paths(sample_id: str) -> tuple[str, str, str, str]:
    """Return (before_url, after_url, before_abs, after_abs) for a built-in sample."""
    public_root = os.path.join(config.BASE_DIR, "frontend", "public", "samples")
    display_before = os.path.join(public_root, "display", f"{sample_id}-before.webp")
    display_after = os.path.join(public_root, "display", f"{sample_id}-after.webp")
    if os.path.isfile(display_before) and os.path.isfile(display_after):
        return (
            f"/samples/display/{sample_id}-before.webp",
            f"/samples/display/{sample_id}-after.webp",
            display_before,
            display_after,
        )
    return (
        f"/samples/{sample_id}-before.webp",
        f"/samples/{sample_id}-after.webp",
        os.path.join(public_root, f"{sample_id}-before.webp"),
        os.path.join(public_root, f"{sample_id}-after.webp"),
    )


def _builtin_info(sample_id: str) -> dict | None:
    sample = landing_demo.BUILTIN_BY_ID.get(str(sample_id or ""))
    if sample is None:
        return None
    key = sample["sample_id"]
    cached = _builtin_media_cache.get(key)
    if cached is None:
        before_url, after_url, before_abs, after_abs = _builtin_display_paths(
            key
        )
        before_w, before_h, after_w, after_h = 1280, 853, 1280, 853
        try:
            with Image.open(before_abs) as im:
                before_w, before_h = int(im.width), int(im.height)
            with Image.open(after_abs) as im:
                after_w, after_h = int(im.width), int(im.height)
        except Exception:
            logger.debug("Could not read built-in sample dimensions for %s", sample_id)
        cached = {
            "before": before_url,
            "after": after_url,
            "before_width": before_w,
            "before_height": before_h,
            "after_width": after_w,
            "after_height": after_h,
        }
        _builtin_media_cache[key] = cached
    return {
        "sample_id": key,
        "label": sample["label"],
        "note": sample["note"],
        "before": cached["before"],
        "after": cached["after"],
        "before_width": int(cached["before_width"]),
        "before_height": int(cached["before_height"]),
        "after_width": int(cached["after_width"]),
        "after_height": int(cached["after_height"]),
        "available": True,
        "unavailable_reason": None,
    }


# ── Joined row helpers ────────────────────────────────────────────────
def _joined_rows(conn):
    return conn.execute(
        """
        SELECT d.*,
               e.status AS showcase_status,
               e.display_name AS showcase_display_name,
               e.caption AS showcase_caption,
               e.before_width AS showcase_before_width,
               e.before_height AS showcase_before_height,
               e.after_width AS showcase_after_width,
               e.after_height AS showcase_after_height,
               e.edited_width AS showcase_edited_width,
               e.edited_height AS showcase_edited_height,
               e.updated_ts AS showcase_updated_ts,
               e.published_ts AS showcase_published_ts,
               e.created_ts AS showcase_created_ts
        FROM landing_detail_items d
        LEFT JOIN showcase_entries e ON e.id = d.showcase_entry_id
        ORDER BY d.sort_order ASC, d.created_ts ASC, d.rowid ASC
        """
    ).fetchall()


def _showcase_media_info(row) -> dict:
    entry_id = row["showcase_entry_id"]
    if not entry_id:
        return {
            "before": "",
            "after": "",
            "before_width": 0,
            "before_height": 0,
            "after_width": 0,
            "after_height": 0,
        }
    version = landing_demo._showcase_version(row)
    keys = row.keys() if hasattr(row, "keys") else ()
    edited_w = row["showcase_edited_width"] if "showcase_edited_width" in keys else None
    edited_h = row["showcase_edited_height"] if "showcase_edited_height" in keys else None
    return {
        "before": landing_demo._versioned_media(entry_id, "before/display", version),
        # Detail "after" shows the final edit; legacy rows fall back server-side.
        "after": landing_demo._versioned_media(entry_id, "edited/display", version),
        "before_width": int(row["showcase_before_width"] or 0),
        "before_height": int(row["showcase_before_height"] or 0),
        "after_width": int(
            edited_w if edited_w is not None else (row["showcase_after_width"] or 0)
        ),
        "after_height": int(
            edited_h if edited_h is not None else (row["showcase_after_height"] or 0)
        ),
    }


def _crop_dict(row) -> dict:
    return {
        "x": round(float(row["crop_x"] or 0.0), 4),
        "y": round(float(row["crop_y"] or 0.0), 4),
        "w": round(float(row["crop_w"] or 0.35), 4),
        "h": round(float(row["crop_h"] or 0.35), 4),
    }


def _after_crop_dict(row) -> dict:
    keys = row.keys() if hasattr(row, "keys") else ()
    if (
        "after_crop_x" in keys
        and row["after_crop_x"] is not None
        and row["after_crop_y"] is not None
        and row["after_crop_w"] is not None
        and row["after_crop_h"] is not None
    ):
        return {
            "x": round(float(row["after_crop_x"] or 0.0), 4),
            "y": round(float(row["after_crop_y"] or 0.0), 4),
            "w": round(float(row["after_crop_w"] or 0.35), 4),
            "h": round(float(row["after_crop_h"] or 0.35), 4),
        }
    return _crop_dict(row)


def _row_crop_mode(row) -> str:
    keys = row.keys() if hasattr(row, "keys") else ()
    mode = str(row["crop_mode"] or "tracking").lower() if "crop_mode" in keys else "tracking"
    return mode if mode in CROP_MODES else "tracking"


def _source_for_row(row) -> tuple[dict | None, bool, str | None]:
    """Return (media/source payload, available, unavailable_reason)."""
    if row["kind"] == "builtin":
        info = _builtin_info(row["sample_id"])
        if info is None:
            return None, False, "The built-in sample no longer exists — remove this spotlight."
        label = row["title"] or info["label"]
        return (
            {
                "before": info["before"],
                "after": info["after"],
                "before_width": info["before_width"],
                "before_height": info["before_height"],
                "after_width": info["after_width"],
                "after_height": info["after_height"],
                "source_label": info["label"],
            },
            True,
            None,
        )
    media = _showcase_media_info(row)
    status = row["showcase_status"]
    available = status == "published" and bool(row["showcase_entry_id"])
    reason = None
    if status is None:
        reason = "The public gallery entry was deleted — remove this spotlight."
    elif status != "published":
        reason = "Hidden until the public gallery entry is published again."
    source_label = (row["showcase_display_name"] or "").strip() or "Customer result"
    return (
        {
            **media,
            "source_label": source_label,
        },
        available,
        reason,
    )


# ── Serialization ─────────────────────────────────────────────────────
def public_items(conn) -> list[dict]:
    items: list[dict] = []
    for row in _joined_rows(conn):
        source, available, _reason = _source_for_row(row)
        if not source or not available:
            continue
        title = (row["title"] or "").strip()
        # Blank-title spotlights are drafts waiting for copy; keep them admin-only
        # until a title is added so the public landing page never shows a
        # nameless card.
        if not title:
            continue
        before_crop = _crop_dict(row)
        after_crop = _after_crop_dict(row)
        items.append(
            {
                "id": row["id"],
                "kind": row["kind"],
                "title": title,
                "description": row["description"] or "",
                "crop_mode": _row_crop_mode(row),
                "crop": before_crop,
                "before_crop": before_crop,
                "after_crop": after_crop,
                "before": {
                    "src": source["before"],
                    "width": source["before_width"],
                    "height": source["before_height"],
                },
                "after": {
                    "src": source["after"],
                    "width": source["after_width"],
                    "height": source["after_height"],
                },
                "source_label": source["source_label"],
            }
        )
    return items


def admin_sources(conn) -> list[dict]:
    sources: list[dict] = []
    for sample in landing_demo.BUILTIN_SAMPLES:
        info = _builtin_info(sample["sample_id"])
        if info is None:
            continue
        sources.append(
            {
                "key": f"builtin:{sample['sample_id']}",
                "kind": "builtin",
                "sample_id": sample["sample_id"],
                "label": sample["label"],
                "note": sample["note"],
                "before": info["before"],
                "after": info["after"],
                "before_width": info["before_width"],
                "before_height": info["before_height"],
                "after_width": info["after_width"],
                "after_height": info["after_height"],
            }
        )
    rows = conn.execute(
        """
        SELECT e.*
        FROM showcase_entries e
        WHERE e.status = 'published'
        ORDER BY e.featured DESC, e.sort_order ASC, e.published_ts DESC, e.created_ts DESC
        """
    ).fetchall()
    for row in rows:
        version = landing_demo._showcase_version(row)
        entry_id = row["id"]
        edited_w = row["edited_width"] if "edited_width" in row.keys() else None
        edited_h = row["edited_height"] if "edited_height" in row.keys() else None
        sources.append(
            {
                "key": f"showcase:{entry_id}",
                "kind": "showcase",
                "showcase_entry_id": entry_id,
                "label": row["display_name"] or "Customer result",
                "note": row["caption"] or "",
                "before": landing_demo._versioned_media(entry_id, "before/display", version),
                "after": landing_demo._versioned_media(entry_id, "edited/display", version),
                "before_width": int(row["before_width"] or 0),
                "before_height": int(row["before_height"] or 0),
                "after_width": int(
                    edited_w if edited_w is not None else (row["after_width"] or 0)
                ),
                "after_height": int(
                    edited_h if edited_h is not None else (row["after_height"] or 0)
                ),
            }
        )
    return sources


def admin_payload(conn) -> dict:
    items = []
    for row in _joined_rows(conn):
        source, available, reason = _source_for_row(row)
        crop = _crop_dict(row)
        after_crop = _after_crop_dict(row)
        title = row["title"] or ""
        description = row["description"] or ""
        payload = {
            "id": row["id"],
            "kind": row["kind"],
            "sample_id": row["sample_id"],
            "showcase_entry_id": row["showcase_entry_id"],
            "title": title,
            "description": description,
            "crop_mode": _row_crop_mode(row),
            "crop_x": crop["x"],
            "crop_y": crop["y"],
            "crop_w": crop["w"],
            "crop_h": crop["h"],
            "crop": crop,
            "before_crop": crop,
            "after_crop": after_crop,
            "needs_copy": not title.strip() or not description.strip(),
            "sort_order": int(row["sort_order"] or 0),
            "position": len(items) + 1,
            "available": available,
            "unavailable_reason": reason,
            "before": source["before"] if source else "",
            "after": source["after"] if source else "",
            "before_width": source["before_width"] if source else 0,
            "before_height": source["before_height"] if source else 0,
            "after_width": source["after_width"] if source else 0,
            "after_height": source["after_height"] if source else 0,
            "source_label": source["source_label"] if source else "Unknown source",
        }
        items.append(payload)
    sources = admin_sources(conn)
    return {
        "items": items,
        "sources": sources,
        "counts": {
            "total": len(items),
            "builtin": sum(1 for item in items if item["kind"] == "builtin"),
            "showcase": sum(1 for item in items if item["kind"] == "showcase"),
        },
    }


# ── Validation / mutations ────────────────────────────────────────────
def _clean_text(value, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _clamp_float(value, default: float, lo: float, hi: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = default
    if not math.isfinite(number):
        number = default
    return max(lo, min(hi, number))


def _normalize_crop(raw, *, existing: dict | None = None) -> dict:
    base = existing or {"x": 0.325, "y": 0.325, "w": 0.35, "h": 0.35}
    if not isinstance(raw, dict):
        if raw is None and existing is None:
            return base
        if existing is not None:
            return existing
        raise LandingDetailError("Provide a crop rectangle.", "invalid_crop", 400)
    x = _clamp_float(raw.get("x", base["x"]), base["x"], 0.0, 1.0)
    y = _clamp_float(raw.get("y", base["y"]), base["y"], 0.0, 1.0)
    w = _clamp_float(raw.get("w", base["w"]), base["w"], MIN_CROP, 1.0)
    h = _clamp_float(raw.get("h", base["h"]), base["h"], MIN_CROP, 1.0)
    w = round(w, 4)
    h = round(h, 4)
    x = round(min(max(x, 0.0), max(0.0, 1.0 - w)), 4)
    y = round(min(max(y, 0.0), max(0.0, 1.0 - h)), 4)
    return {"x": x, "y": y, "w": w, "h": h}


def _normalize_mode(value, default: str = "tracking") -> str:
    mode = str(value or default).strip().lower()
    if mode not in CROP_MODES:
        raise LandingDetailError(
            "Choose a valid crop mode (tracking or free).", "invalid_crop_mode", 400
        )
    return mode


def _raw_after_crop(data: dict):
    if "after_crop" in data:
        return data.get("after_crop")
    if any(
        key in data
        for key in ("after_crop_x", "after_crop_y", "after_crop_w", "after_crop_h")
    ):
        return {
            "x": data.get("after_crop_x"),
            "y": data.get("after_crop_y"),
            "w": data.get("after_crop_w"),
            "h": data.get("after_crop_h"),
        }
    return None


def _resolve_source(data: dict, conn, existing_row=None) -> tuple[str, str | None, str | None]:
    kind = str(data.get("kind") or "").strip().lower()
    if not kind and existing_row is not None:
        kind = existing_row["kind"]
        data = {
            **data,
            "sample_id": existing_row["sample_id"],
            "showcase_entry_id": existing_row["showcase_entry_id"],
        }
    if kind == "builtin":
        sample_id = str(data.get("sample_id") or "").strip()
        if sample_id not in landing_demo.BUILTIN_BY_ID:
            raise LandingDetailError("Choose a built-in sample.", "unknown_sample", 404)
        return "builtin", sample_id, None
    if kind == "showcase":
        entry_id = str(data.get("showcase_entry_id") or "").strip()
        if not entry_id:
            raise LandingDetailError("Choose a public gallery entry.", "missing_entry", 400)
        entry = conn.execute(
            "SELECT id, status FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise LandingDetailError("Public gallery entry not found.", "not_found", 404)
        unchanged = (
            existing_row is not None
            and existing_row["kind"] == "showcase"
            and existing_row["showcase_entry_id"] == entry_id
        )
        if entry["status"] != "published" and not unchanged:
            raise LandingDetailError(
                "Only published public gallery entries can be used in detail spotlights.",
                "not_published",
                409,
            )
        return "showcase", None, entry_id
    raise LandingDetailError("Choose a source image.", "missing_source", 400)


def _next_sort_order(conn) -> int:
    row = conn.execute(
        "SELECT COALESCE(MAX(sort_order), -1) AS m FROM landing_detail_items"
    ).fetchone()
    return int(row["m"] or 0) + 1


def _normalize_order(conn) -> None:
    rows = conn.execute(
        "SELECT id FROM landing_detail_items "
        "ORDER BY sort_order ASC, created_ts ASC, rowid ASC"
    ).fetchall()
    ts = time.time()
    for index, row in enumerate(rows):
        conn.execute(
            "UPDATE landing_detail_items SET sort_order = ?, updated_at = ?, updated_ts = ? "
            "WHERE id = ?",
            (index, db.now_iso(ts), ts, row["id"]),
        )


def create_item(data: dict) -> dict:
    if not isinstance(data, dict):
        raise LandingDetailError("Invalid request body.", "invalid_body", 400)
    conn = db.get_db()
    title = _clean_text(data.get("title"), MAX_TITLE)
    description = _clean_text(data.get("description"), MAX_DESCRIPTION)
    mode = _normalize_mode(data.get("crop_mode"))
    before_raw = data.get("before_crop") if "before_crop" in data else data.get("crop")
    crop = _normalize_crop(before_raw)
    if mode == "tracking":
        after_crop = dict(crop)
    else:
        raw_after = _raw_after_crop(data)
        after_crop = _normalize_crop(raw_after) if raw_after is not None else dict(crop)
    with db.transaction(conn):
        kind, sample_id, showcase_entry_id = _resolve_source(data, conn)
        ts = time.time()
        item_id = uuid.uuid4().hex
        conn.execute(
            """
            INSERT INTO landing_detail_items
                (id, kind, sample_id, showcase_entry_id, title, description, crop_mode,
                 crop_x, crop_y, crop_w, crop_h,
                 after_crop_x, after_crop_y, after_crop_w, after_crop_h, sort_order,
                 created_at, created_ts, updated_at, updated_ts)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item_id,
                kind,
                sample_id,
                showcase_entry_id,
                title,
                description,
                mode,
                crop["x"],
                crop["y"],
                crop["w"],
                crop["h"],
                after_crop["x"],
                after_crop["y"],
                after_crop["w"],
                after_crop["h"],
                _next_sort_order(conn),
                db.now_iso(ts),
                ts,
                db.now_iso(ts),
                ts,
            ),
        )
    logger.info("Landing detail spotlight created: item=%s kind=%s", item_id, kind)
    return admin_payload(conn)


def update_item(item_id: str, data: dict) -> dict:
    item_id = str(item_id or "").strip()
    if not isinstance(data, dict):
        raise LandingDetailError("Invalid request body.", "invalid_body", 400)
    conn = db.get_db()
    existing = conn.execute(
        "SELECT * FROM landing_detail_items WHERE id = ?", (item_id,)
    ).fetchone()
    if existing is None:
        raise LandingDetailError("Detail spotlight not found.", "not_found", 404)
    title = _clean_text(data.get("title", existing["title"]), MAX_TITLE)
    description = _clean_text(
        data.get("description", existing["description"]), MAX_DESCRIPTION
    )
    existing_mode = _row_crop_mode(existing)
    mode = (
        _normalize_mode(data.get("crop_mode"), existing_mode)
        if "crop_mode" in data
        else existing_mode
    )
    crop_raw = data.get("before_crop") if "before_crop" in data else data.get("crop")
    if crop_raw is None and any(key in data for key in ("crop_x", "crop_y", "crop_w", "crop_h")):
        crop_raw = {
            "x": data.get("crop_x", existing["crop_x"]),
            "y": data.get("crop_y", existing["crop_y"]),
            "w": data.get("crop_w", existing["crop_w"]),
            "h": data.get("crop_h", existing["crop_h"]),
        }
    existing_crop = {
        "x": float(existing["crop_x"] or 0),
        "y": float(existing["crop_y"] or 0),
        "w": float(existing["crop_w"] or 0.35),
        "h": float(existing["crop_h"] or 0.35),
    }
    crop = _normalize_crop(crop_raw, existing=existing_crop) if crop_raw is not None else existing_crop
    existing_after = _after_crop_dict(existing)
    if mode == "tracking":
        after_crop = dict(crop)
    else:
        raw_after = _raw_after_crop(data)
        after_crop = (
            _normalize_crop(raw_after, existing=existing_after)
            if raw_after is not None
            else existing_after
        )
    with db.transaction(conn):
        kind, sample_id, showcase_entry_id = _resolve_source(data, conn, existing)
        ts = time.time()
        conn.execute(
            """
            UPDATE landing_detail_items SET
                kind = ?, sample_id = ?, showcase_entry_id = ?,
                title = ?, description = ?, crop_mode = ?,
                crop_x = ?, crop_y = ?, crop_w = ?, crop_h = ?,
                after_crop_x = ?, after_crop_y = ?, after_crop_w = ?, after_crop_h = ?,
                updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (
                kind,
                sample_id,
                showcase_entry_id,
                title,
                description,
                mode,
                crop["x"],
                crop["y"],
                crop["w"],
                crop["h"],
                after_crop["x"],
                after_crop["y"],
                after_crop["w"],
                after_crop["h"],
                db.now_iso(ts),
                ts,
                item_id,
            ),
        )
    return admin_payload(conn)


def remove_item(item_id: str) -> dict:
    item_id = str(item_id or "").strip()
    conn = db.get_db()
    with db.transaction(conn):
        row = conn.execute(
            "SELECT id FROM landing_detail_items WHERE id = ?", (item_id,)
        ).fetchone()
        if row is None:
            raise LandingDetailError("Detail spotlight not found.", "not_found", 404)
        conn.execute("DELETE FROM landing_detail_items WHERE id = ?", (item_id,))
        _normalize_order(conn)
    logger.info("Landing detail spotlight removed: item=%s", item_id)
    return admin_payload(conn)


def reorder_items(ids) -> dict:
    if not isinstance(ids, list) or not all(isinstance(value, str) for value in ids):
        raise LandingDetailError("Provide an ordered list of spotlight ids.", "invalid_order", 400)
    conn = db.get_db()
    with db.transaction(conn):
        rows = conn.execute(
            "SELECT id FROM landing_detail_items "
            "ORDER BY sort_order ASC, created_ts ASC, rowid ASC"
        ).fetchall()
        existing_ids = [row["id"] for row in rows]
        seen: set[str] = set()
        ordered: list[str] = []
        for item_id in ids:
            if item_id in existing_ids and item_id not in seen:
                ordered.append(item_id)
                seen.add(item_id)
        ordered.extend(item_id for item_id in existing_ids if item_id not in seen)
        ts = time.time()
        for index, item_id in enumerate(ordered):
            conn.execute(
                "UPDATE landing_detail_items SET sort_order = ?, updated_at = ?, updated_ts = ? "
                "WHERE id = ?",
                (index, db.now_iso(ts), ts, item_id),
            )
    return admin_payload(conn)


def remove_for_showcase_entry(entry_id: str) -> None:
    """Remove detail spotlights when a public gallery entry is permanently deleted."""
    try:
        conn = db.get_db()
        with db.transaction(conn):
            deleted = conn.execute(
                "DELETE FROM landing_detail_items WHERE showcase_entry_id = ?",
                (str(entry_id),),
            )
            if deleted.rowcount:
                _normalize_order(conn)
    except Exception:
        logger.exception("Could not clean landing detail spotlight for public gallery entry %s", entry_id)


def seed_defaults(conn) -> None:
    ts = time.time()
    for index, item in enumerate(DEFAULT_DETAILS):
        conn.execute(
            """
            INSERT OR IGNORE INTO landing_detail_items
                (id, kind, sample_id, showcase_entry_id, title, description,
                 crop_x, crop_y, crop_w, crop_h, sort_order,
                 created_at, created_ts, updated_at, updated_ts)
            VALUES (?, 'builtin', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item["id"],
                item["sample_id"],
                item["title"],
                item["description"],
                item["crop_x"],
                item["crop_y"],
                item["crop_w"],
                item["crop_h"],
                index,
                db.now_iso(ts),
                ts,
                db.now_iso(ts),
                ts,
            ),
        )


# ── Public route ──────────────────────────────────────────────────────
@landing_details_bp.get("/details")
def public_landing_details():
    conn = db.get_db()
    items = public_items(conn)
    response = jsonify({"items": items, "total": len(items)})
    response.headers["Cache-Control"] = "no-store"
    return response
