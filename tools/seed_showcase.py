"""Seed public showcase entries from demo assets generated with the real pipeline.

Run on the server as the 8image user (or any user that can write DATA_DIR):

    /srv/8image/venv/bin/python /srv/8image/app/tools/seed_showcase.py /tmp/8image-seed

Staging dir contains manifest.json:
    {"entries": [
        {"slug": "buddha", "before": "before/buddha.jpg",
         "after": "after/buddha.png", "display_name": "Golden Buddha",
         "caption": "...", "featured": true}, ...
    ]}

Entries are admin-generated, published immediately (admin's own submissions can
go live immediately), marked featured as configured and idempotent by slug.
Before images are stored EXIF/GPS-stripped with orientation baked in; after
images are the raw 8K PNG masters. Display/thumbnail WebPs are generated with
the normal showcase pipeline.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import time
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import config  # noqa: E402
import db  # noqa: E402
import showcase  # noqa: E402


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: seed_showcase.py <staging_dir>")
    staging = os.path.abspath(sys.argv[1])
    manifest_path = os.path.join(staging, "manifest.json")
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    entries = manifest.get("entries") or []
    if not entries:
        raise SystemExit("No entries in manifest.")

    db.init_db()
    with db.db_connection() as conn:
        admin = conn.execute(
            "SELECT * FROM users WHERE is_admin = 1 ORDER BY id LIMIT 1"
        ).fetchone()
        if admin is None:
            raise SystemExit("No admin user exists yet; start the app once first.")
        admin_id = int(admin["id"])

        for index, item in enumerate(entries):
            slug = str(item["slug"])
            entry_id = uuid.uuid5(
                uuid.NAMESPACE_URL, f"8image-demo-showcase-{slug}"
            ).hex
            gen_id = uuid.uuid5(
                uuid.NAMESPACE_URL, f"8image-demo-generation-{slug}"
            ).hex
            existing = conn.execute(
                "SELECT id FROM showcase_entries WHERE id = ?", (entry_id,)
            ).fetchone()
            if existing is not None:
                print(f"skip {slug}: already seeded ({entry_id})", flush=True)
                continue
            before_src = os.path.join(staging, item["before"])
            after_src = os.path.join(staging, item["after"])
            if not os.path.isfile(before_src) or not os.path.isfile(after_src):
                raise SystemExit(f"Missing seed files for {slug}")

            before_ext = os.path.splitext(before_src)[1].lstrip(".").lower() or "jpg"
            before_mime = {
                "jpg": "image/jpeg",
                "jpeg": "image/jpeg",
                "png": "image/png",
                "webp": "image/webp",
            }.get(before_ext, "application/octet-stream")
            raw_before = open(before_src, "rb").read()
            stripped_rel, _mime, stored_ext = showcase.store_original(
                gen_id, raw_before, before_mime, before_ext
            )
            stripped_abs = showcase.safe_media_path(stripped_rel)
            if not stripped_abs or not os.path.isfile(stripped_abs):
                raise SystemExit(f"Could not strip metadata for {slug}")

            dir_path = os.path.join(showcase.media_root(), config.SHOWCASE_DIR_NAME, entry_id)
            os.makedirs(dir_path, exist_ok=True)
            before_dest = os.path.join(dir_path, f"before.{stored_ext}")
            master_dest = os.path.join(dir_path, "after-master.png")
            try:
                shutil.copy2(stripped_abs, before_dest)
                shutil.copy2(after_src, master_dest)
                deriv = showcase.regenerate_derivatives(
                    entry_id, before_dest, master_dest
                )
                before_w, before_h = showcase.image_dimensions(before_dest)
                after_w, after_h = showcase.image_dimensions(master_dest)
                before_bytes = os.path.getsize(before_dest)
                after_bytes = os.path.getsize(master_dest)
            finally:
                showcase.delete_generation_temp(gen_id)

            ts = time.time()
            display_name = " ".join(str(item.get("display_name") or "").split())[:60] or None
            caption = " ".join(str(item.get("caption") or "").split())[:240] or None
            featured = 1 if item.get("featured") else 0
            before_rel = showcase.to_rel_path(before_dest)
            master_rel = showcase.to_rel_path(master_dest)
            with db.transaction(conn):
                gen_exists = conn.execute(
                    "SELECT id FROM generations WHERE id = ?", (gen_id,)
                ).fetchone()
                if gen_exists is None:
                    conn.execute(
                        """
                        INSERT INTO generations
                            (id, user_id, status, mode, tokens_charged, refunded,
                             watermark, original_filename, file_expired, moderation_status,
                             created_at, created_ts, finished_at, finished_ts,
                             duration_seconds, credits_consumed, cost_usd)
                        VALUES (?, ?, 'success', 'admin', 0, 0, 0, ?, 0, 'clear',
                                ?, ?, ?, ?, 0, ?, ?)
                        """,
                        (
                            gen_id,
                            admin_id,
                            f"{slug}-before.{stored_ext}",
                            db.now_iso(ts),
                            ts,
                            db.now_iso(ts),
                            ts,
                            float(config.KIE_CREDITS_PER_IMAGE),
                            round(
                                float(config.KIE_CREDITS_PER_IMAGE)
                                * float(config.KIE_CREDIT_USD_VALUE),
                                6,
                            ),
                        ),
                    )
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
                         approved_by_user_id,
                         created_at, created_ts, reviewed_at, reviewed_ts,
                         published_at, published_ts, updated_at, updated_ts)
                    VALUES (?, ?, ?, 'published', ?, ?, ?, ?, 1,
                            ?, ?, ?, ?, ?, ?, ?,
                            ?, ?, ?, ?, ?, ?, NULL, 0, ?,
                            ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        entry_id,
                        admin_id,
                        gen_id,
                        display_name,
                        caption,
                        featured,
                        index,
                        before_rel,
                        master_rel,
                        master_rel,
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
                        admin_id,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                    ),
                )
            print(
                f"seeded {slug}: entry={entry_id} featured={featured} "
                f"before={before_w}x{before_h} after={after_w}x{after_h}",
                flush=True,
            )
    print("SHOWCASE SEED DONE", flush=True)


if __name__ == "__main__":
    main()
