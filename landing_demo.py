"""Landing-page demo before/after gallery.

The landing-page hero demo is a curated, ordered list stored in SQLite. It
starts with the nine built-in sample pairs (seeded once, preserving the
original landing page) and admins can remove, reorder, add built-in samples
back, or add any published public gallery entry.

Public read route:  GET /api/landing/demo
Admin routes live in admin.py under /api/admin/landing-demo.
"""

from __future__ import annotations

import logging
import time
import uuid

from flask import Blueprint, jsonify

import db
import landing_pipeline

logger = logging.getLogger(__name__)

landing_demo_bp = Blueprint("landing_demo", __name__, url_prefix="/api/landing")

DEFAULT_NOTE = "Enhanced with 8image."

# Keep this order identical to the original frontend SAMPLES list so a fresh
# seed leaves the landing page unchanged.
BUILTIN_SAMPLES = [
    {
        "sample_id": "street",
        "label": "City street",
        "note": "Recovered contrast, cleaner color and sharper detail in the shadows.",
    },
    {
        "sample_id": "mountain",
        "label": "Alpine lake",
        "note": "Richer tonal separation between the peaks, water and warm detail.",
    },
    {
        "sample_id": "coffee",
        "label": "Coffee with friends",
        "note": "More natural warmth and texture while every hand stays exactly in place.",
    },
    {
        "sample_id": "buddha",
        "label": "Golden Buddha",
        "note": "A hazy phone snap turned into a crisp, richly detailed travel photo.",
    },
    {
        "sample_id": "valley",
        "label": "Misty valley",
        "note": "Flat grey haze replaced by natural depth, color and clean foliage texture.",
    },
    {
        "sample_id": "garden",
        "label": "Garden overlook",
        "note": "Harsh midday light balanced while every leaf, pot and mountain stays put.",
    },
    {
        "sample_id": "architecture",
        "label": "Museum facade",
        "note": "Crisp geometry and cleaner light while every tile, window and cloud stays in place.",
    },
    {
        "sample_id": "portrait",
        "label": "Portrait",
        "note": "Natural skin texture and lighting without changing identity or smoothing faces.",
    },
    {
        "sample_id": "car",
        "label": "Sport sedan",
        "note": "Richer paint, clean reflections and sharper detail with the car exactly as shot.",
    },
]

BUILTIN_BY_ID = {item["sample_id"]: item for item in BUILTIN_SAMPLES}


class LandingDemoError(Exception):
    def __init__(self, message: str, code: str = "landing_demo_error", status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


# ── Seeding ───────────────────────────────────────────────────────────
def seed_defaults(conn) -> None:
    """Insert the built-in samples once, when the table has never been seeded."""
    ts = time.time()
    for index, item in enumerate(BUILTIN_SAMPLES):
        conn.execute(
            """
            INSERT OR IGNORE INTO landing_demo_items
                (id, kind, sample_id, showcase_entry_id, label, note,
                 sort_order, created_at, created_ts, updated_at, updated_ts)
            VALUES (?, 'builtin', ?, NULL, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item["sample_id"],
                item["sample_id"],
                item["label"],
                item["note"],
                index,
                db.now_iso(ts),
                ts,
                db.now_iso(ts),
                ts,
            ),
        )


# ── Serialization ─────────────────────────────────────────────────────
def _builtin_public_payload(row) -> dict | None:
    sample = BUILTIN_BY_ID.get(str(row["sample_id"] or ""))
    if sample is None:
        return None
    return {
        "id": row["id"],
        "kind": "builtin",
        "sample_id": sample["sample_id"],
        "label": row["label"] or sample["label"],
        "note": row["note"] or "",
        "before": f"/samples/{sample['sample_id']}-before.webp",
        "after": f"/samples/{sample['sample_id']}-after.webp",
        # Lightweight derivatives for the landing page. The original files stay
        # available as the full-size display fallback for existing clients.
        "before_thumb": f"/samples/thumbs/{sample['sample_id']}-before.webp",
        "after_thumb": f"/samples/thumbs/{sample['sample_id']}-after.webp",
        "before_display": f"/samples/display/{sample['sample_id']}-before.webp",
        "after_display": f"/samples/display/{sample['sample_id']}-after.webp",
    }


def _showcase_public_payload(row) -> dict | None:
    entry_id = row["showcase_entry_id"]
    if not entry_id or row["showcase_status"] != "published":
        return None
    version = _showcase_version(row)
    return {
        "id": row["id"],
        "kind": "showcase",
        "showcase_entry_id": entry_id,
        "label": row["label"] or "Customer result",
        "note": row["note"] or "",
        "before": _versioned_media(entry_id, "before/display", version),
        # Public "after" surfaces show the creator's final edit (the route
        # falls back to the raw after media for legacy rows).
        "after": _versioned_media(entry_id, "edited/display", version),
        "before_thumb": _versioned_media(entry_id, "before/thumb", version),
        "after_thumb": _versioned_media(entry_id, "edited/thumb", version),
    }


def _showcase_version(row) -> str:
    """Cache-busting version matching showcase.entry_media_version."""
    keys = row.keys() if hasattr(row, "keys") else ()
    for col in (
        "showcase_updated_ts",
        "showcase_published_ts",
        "updated_ts",
        "published_ts",
        "created_ts",
    ):
        if col in keys and row[col] is not None:
            try:
                return str(int(round(float(row[col]) * 1000)))
            except (TypeError, ValueError):
                return str(row[col])
    return ""


def _versioned_media(entry_id: str, suffix: str, version: str) -> str:
    url = f"/api/showcase/{entry_id}/media/{suffix}"
    return f"{url}?v={version}" if version else url


def _joined_rows(conn):
    return conn.execute(
        """
        SELECT d.*,
               e.status AS showcase_status,
               e.display_name AS showcase_display_name,
               e.caption AS showcase_caption,
               e.featured AS showcase_featured,
               e.updated_ts AS showcase_updated_ts,
               e.published_ts AS showcase_published_ts,
               e.created_ts AS showcase_created_ts
        FROM landing_demo_items d
        LEFT JOIN showcase_entries e ON e.id = d.showcase_entry_id
        ORDER BY d.sort_order ASC, d.created_ts ASC, d.rowid ASC
        """
    ).fetchall()


def public_items(conn) -> list[dict]:
    items: list[dict] = []
    for row in _joined_rows(conn):
        if row["kind"] == "builtin":
            payload = _builtin_public_payload(row)
        elif row["kind"] == "showcase":
            payload = _showcase_public_payload(row)
        else:
            payload = None
        if payload:
            items.append(payload)
    return items


def _showcase_entry_payload(entry) -> dict:
    entry_id = entry["id"]
    status = entry["status"]
    in_demo = bool(entry["in_demo"])
    version = _showcase_version(entry)
    return {
        "id": entry_id,
        "display_name": entry["display_name"] or "",
        "caption": entry["caption"] or "",
        "label": entry["display_name"] or "Customer result",
        "note": entry["caption"] or DEFAULT_NOTE,
        "status": status,
        "in_demo": in_demo,
        "before": {
            "display_url": _versioned_media(entry_id, "before/display", version),
            "thumb_url": _versioned_media(entry_id, "before/thumb", version),
        },
        "after": {
            "display_url": _versioned_media(entry_id, "edited/display", version),
            "thumb_url": _versioned_media(entry_id, "edited/thumb", version),
        },
    }


def admin_payload(conn) -> dict:
    rows = _joined_rows(conn)
    demo_showcase_ids = {
        row["showcase_entry_id"]
        for row in rows
        if row["kind"] == "showcase" and row["showcase_entry_id"]
    }
    items = []
    for row in rows:
        kind = row["kind"]
        if kind == "builtin":
            payload = _builtin_public_payload(row)
            if payload is None:
                continue
            payload.update(
                {
                    "sort_order": int(row["sort_order"] or 0),
                    "source": "Built-in sample",
                    "available": True,
                    "unavailable_reason": None,
                }
            )
        elif kind == "showcase":
            entry_id = row["showcase_entry_id"]
            status = row["showcase_status"]
            available = status == "published" and bool(entry_id)
            if entry_id:
                version = _showcase_version(row)
                before_url = _versioned_media(entry_id, "before/display", version)
                after_url = _versioned_media(entry_id, "edited/display", version)
                before_thumb = _versioned_media(entry_id, "before/thumb", version)
                after_thumb = _versioned_media(entry_id, "edited/thumb", version)
            else:
                before_url = after_url = before_thumb = after_thumb = ""
            reason = None
            if status is None:
                reason = "The public gallery entry was deleted — remove this demo item."
            elif status != "published":
                reason = "Hidden until the public gallery entry is published again."
            payload = {
                "id": row["id"],
                "kind": "showcase",
                "showcase_entry_id": entry_id,
                "label": row["label"] or "Customer result",
                "note": row["note"] or "",
                "source": "Public gallery",
                "showcase_status": status,
                "showcase_display_name": row["showcase_display_name"] or "",
                "showcase_caption": row["showcase_caption"] or "",
                "before": before_url,
                "after": after_url,
                "before_thumb": before_thumb,
                "after_thumb": after_thumb,
                "sort_order": int(row["sort_order"] or 0),
                "available": available,
                "unavailable_reason": reason,
            }
        else:
            continue
        payload["position"] = len(items) + 1
        items.append(payload)

    builtin_catalog = [
        {
            "sample_id": sample["sample_id"],
            "label": sample["label"],
            "note": sample["note"],
            "before": f"/samples/{sample['sample_id']}-before.webp",
            "after": f"/samples/{sample['sample_id']}-after.webp",
            "in_demo": any(
                item["kind"] == "builtin" and item.get("sample_id") == sample["sample_id"]
                for item in items
            ),
        }
        for sample in BUILTIN_SAMPLES
    ]

    showcase_rows = conn.execute(
        """
        SELECT e.*,
               EXISTS(
                   SELECT 1 FROM landing_demo_items d
                   WHERE d.kind = 'showcase' AND d.showcase_entry_id = e.id
               ) AS in_demo
        FROM showcase_entries e
        WHERE e.status = 'published'
        ORDER BY e.featured DESC, e.sort_order ASC, e.published_ts DESC, e.created_ts DESC
        """
    ).fetchall()
    showcase_catalog = [_showcase_entry_payload(row) for row in showcase_rows]

    return {
        "items": items,
        "builtin_catalog": builtin_catalog,
        "showcase_catalog": showcase_catalog,
        "how_it_works": landing_pipeline.admin_payload(conn),
        "counts": {
            "demo": len(items),
            "showcase_in_demo": sum(1 for item in items if item["kind"] == "showcase"),
            "builtin_in_demo": sum(1 for item in items if item["kind"] == "builtin"),
            "showcase_published": len(showcase_catalog),
        },
    }


# ── Admin mutations ───────────────────────────────────────────────────
def _next_sort_order(conn) -> int:
    row = conn.execute(
        "SELECT COALESCE(MAX(sort_order), -1) AS m FROM landing_demo_items"
    ).fetchone()
    return int(row["m"] or 0) + 1


def _clean_text(value, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _normalize_order(conn) -> None:
    rows = conn.execute(
        "SELECT id FROM landing_demo_items ORDER BY sort_order ASC, created_ts ASC, rowid ASC"
    ).fetchall()
    ts = time.time()
    for index, row in enumerate(rows):
        conn.execute(
            """
            UPDATE landing_demo_items
            SET sort_order = ?, updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (index, db.now_iso(ts), ts, row["id"]),
        )


def add_builtin(sample_id: str) -> dict:
    sample_id = str(sample_id or "").strip()
    sample = BUILTIN_BY_ID.get(sample_id)
    if sample is None:
        raise LandingDemoError("Unknown built-in sample.", "unknown_sample", 404)
    conn = db.get_db()
    with db.transaction(conn):
        existing = conn.execute(
            "SELECT id FROM landing_demo_items WHERE sample_id = ?", (sample_id,)
        ).fetchone()
        if existing is not None:
            raise LandingDemoError("That built-in sample is already in the demo.", "already_in_demo", 409)
        ts = time.time()
        item_id = sample_id
        while conn.execute(
            "SELECT 1 FROM landing_demo_items WHERE id = ?", (item_id,)
        ).fetchone():
            item_id = f"{sample_id}-{uuid.uuid4().hex[:6]}"
        conn.execute(
            """
            INSERT INTO landing_demo_items
                (id, kind, sample_id, showcase_entry_id, label, note,
                 sort_order, created_at, created_ts, updated_at, updated_ts)
            VALUES (?, 'builtin', ?, NULL, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item_id,
                sample_id,
                sample["label"],
                sample["note"],
                _next_sort_order(conn),
                db.now_iso(ts),
                ts,
                db.now_iso(ts),
                ts,
            ),
        )
    logger.info("Landing demo: added built-in sample %s", sample_id)
    return admin_payload(conn)


def add_from_showcase(entry_id: str) -> dict:
    entry_id = str(entry_id or "").strip()
    if not entry_id:
        raise LandingDemoError("Choose a public gallery entry to add.", "missing_entry", 400)
    conn = db.get_db()
    with db.transaction(conn):
        entry = conn.execute(
            "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
        ).fetchone()
        if entry is None:
            raise LandingDemoError("Public gallery entry not found.", "not_found", 404)
        if entry["status"] != "published":
            raise LandingDemoError(
                "Only published public gallery entries can be added to the landing demo.",
                "not_published",
                409,
            )
        existing = conn.execute(
            """
            SELECT id FROM landing_demo_items
            WHERE kind = 'showcase' AND showcase_entry_id = ?
            """,
            (entry_id,),
        ).fetchone()
        if existing is not None:
            raise LandingDemoError(
                "That public gallery entry is already in the landing demo.",
                "already_in_demo",
                409,
            )
        ts = time.time()
        item_id = uuid.uuid4().hex
        label = _clean_text(entry["display_name"], 80) or "Customer result"
        note = _clean_text(entry["caption"], 300) or DEFAULT_NOTE
        conn.execute(
            """
            INSERT INTO landing_demo_items
                (id, kind, sample_id, showcase_entry_id, label, note,
                 sort_order, created_at, created_ts, updated_at, updated_ts)
            VALUES (?, 'showcase', NULL, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item_id,
                entry_id,
                label,
                note,
                _next_sort_order(conn),
                db.now_iso(ts),
                ts,
                db.now_iso(ts),
                ts,
            ),
        )
    logger.info("Landing demo: added public gallery entry %s", entry_id)
    return admin_payload(conn)


def remove_item(item_id: str) -> dict:
    item_id = str(item_id or "").strip()
    conn = db.get_db()
    with db.transaction(conn):
        row = conn.execute(
            "SELECT id FROM landing_demo_items WHERE id = ?", (item_id,)
        ).fetchone()
        if row is None:
            raise LandingDemoError("Demo item not found.", "not_found", 404)
        conn.execute("DELETE FROM landing_demo_items WHERE id = ?", (item_id,))
        _normalize_order(conn)
    logger.info("Landing demo: removed item %s", item_id)
    return admin_payload(conn)


def update_item(item_id: str, label, note) -> dict:
    item_id = str(item_id or "").strip()
    conn = db.get_db()
    with db.transaction(conn):
        row = conn.execute(
            "SELECT id FROM landing_demo_items WHERE id = ?", (item_id,)
        ).fetchone()
        if row is None:
            raise LandingDemoError("Demo item not found.", "not_found", 404)
        clean_label = _clean_text(label, 80)
        if not clean_label:
            raise LandingDemoError("Enter a label for this demo image.", "invalid_label", 400)
        clean_note = _clean_text(note, 300)
        ts = time.time()
        conn.execute(
            """
            UPDATE landing_demo_items
            SET label = ?, note = ?, updated_at = ?, updated_ts = ?
            WHERE id = ?
            """,
            (clean_label, clean_note, db.now_iso(ts), ts, item_id),
        )
    return admin_payload(conn)


def reorder_items(ids) -> dict:
    if not isinstance(ids, list) or not all(isinstance(value, str) for value in ids):
        raise LandingDemoError("Provide an ordered list of demo item ids.", "invalid_order", 400)
    conn = db.get_db()
    with db.transaction(conn):
        rows = conn.execute(
            "SELECT id FROM landing_demo_items ORDER BY sort_order ASC, created_ts ASC, rowid ASC"
        ).fetchall()
        existing_ids = [row["id"] for row in rows]
        seen = set()
        ordered = []
        for item_id in ids:
            if item_id in existing_ids and item_id not in seen:
                ordered.append(item_id)
                seen.add(item_id)
        ordered.extend(item_id for item_id in existing_ids if item_id not in seen)
        ts = time.time()
        for index, item_id in enumerate(ordered):
            conn.execute(
                """
                UPDATE landing_demo_items
                SET sort_order = ?, updated_at = ?, updated_ts = ?
                WHERE id = ?
                """,
                (index, db.now_iso(ts), ts, item_id),
            )
    logger.info("Landing demo: reordered %s items", len(ordered))
    return admin_payload(conn)


def remove_for_showcase_entry(entry_id: str) -> None:
    """Remove demo links when a public gallery entry is permanently deleted/rejected."""
    try:
        conn = db.get_db()
        with db.transaction(conn):
            deleted = conn.execute(
                """
                DELETE FROM landing_demo_items
                WHERE kind = 'showcase' AND showcase_entry_id = ?
                """,
                (str(entry_id),),
            )
            if deleted.rowcount:
                _normalize_order(conn)
    except Exception:
        logger.exception("Could not clean landing demo link for public gallery entry %s", entry_id)


# ── Public route ──────────────────────────────────────────────────────
@landing_demo_bp.get("/demo")
def public_landing_demo():
    conn = db.get_db()
    items = public_items(conn)
    response = jsonify(
        {
            "items": items,
            "total": len(items),
            "how_it_works": landing_pipeline.public_payload(conn),
        }
    )
    response.headers["Cache-Control"] = "no-store"
    return response
