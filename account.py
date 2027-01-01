"""Self-service account data export and deletion."""

import json
import logging
import sqlite3
import time
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request, session
from werkzeug.security import check_password_hash

import auth
import config
import db
import generation
import showcase

logger = logging.getLogger(__name__)

account_bp = Blueprint("account", __name__, url_prefix="/api/account")


def _require_user():
    user = auth.get_current_user()
    if user is None:
        return None, (jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401)
    return user, None


def _edits_for(conn, master: dict) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM generation_edits WHERE generation_id = ? ORDER BY created_ts ASC",
        (master["id"],),
    ).fetchall()
    return [generation.serialize_edit(row, master=master) for row in rows]


@account_bp.get("/export")
def export_data():
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    profile = db.public_user(user, conn)
    oauth_rows = conn.execute(
        """
        SELECT provider, provider_user_id, provider_email, provider_username, created_at
        FROM oauth_accounts WHERE user_id = ? ORDER BY provider
        """,
        (user["id"],),
    ).fetchall()
    generation_rows = conn.execute(
        "SELECT * FROM generations WHERE user_id = ? ORDER BY created_ts DESC",
        (user["id"],),
    ).fetchall()
    generations = []
    for row in generation_rows:
        payload = generation.serialize_generation(row, user=user, conn=conn)
        payload["edits"] = _edits_for(conn, payload)
        generations.append(payload)
    showcase_rows = conn.execute(
        "SELECT * FROM showcase_entries WHERE user_id = ? ORDER BY created_ts DESC",
        (user["id"],),
    ).fetchall()
    showcase_entries = [
        {
            "id": row["id"],
            "generation_id": row["generation_id"],
            "status": row["status"],
            "display_name": row["display_name"],
            "caption": row["caption"],
            "featured": bool(row["featured"]),
            "created_at": row["created_at"],
            "published_at": row["published_at"],
        }
        for row in showcase_rows
    ]
    purchase_rows = conn.execute(
        "SELECT * FROM purchases WHERE user_id = ? ORDER BY created_ts DESC",
        (user["id"],),
    ).fetchall()
    purchases = [
        {
            "id": row["id"],
            "pack_id": row["pack_id"],
            "amount_cents": int(row["amount_cents"]),
            "tax_cents": int(row["tax_cents"]),
            "tokens": int(row["tokens"]),
            "currency": row["currency"],
            "status": row["status"],
            "refunded_cents": int(row["refunded_cents"]),
            "refunded_at": row["refunded_at"],
            "refund_reason": row["refund_reason"],
            "created_at": row["created_at"],
            "paid_at": row["paid_at"],
        }
        for row in purchase_rows
    ]
    tx_rows = conn.execute(
        "SELECT * FROM token_transactions WHERE user_id = ? ORDER BY created_ts DESC, id DESC",
        (user["id"],),
    ).fetchall()
    transactions = [
        {
            "id": row["id"],
            "delta": int(row["delta"]),
            "type": row["type"],
            "reason": row["reason"] or "",
            "generation_id": row["generation_id"],
            "purchase_id": row["purchase_id"],
            "balance_after": row["balance_after"],
            "created_at": row["created_at"],
        }
        for row in tx_rows
    ]
    payload = {
        "service": "8image",
        "exported_at": db.now_iso(),
        "retention": {
            "image_retention_days": config.KIE_MEDIA_RETENTION_DAYS,
            "note": (
                "Free trial generations are not stored at full resolution. Paid and "
                "admin generations keep the full-resolution original (EXIF/GPS stripped) "
                "and the generated 8K PNG on 8image for 14 days. Approved Community "
                "posts are kept permanently under the Community terms."
            ),
        },
        "showcase_entries": showcase_entries,
        "user": {
            **profile,
            "email": user["email"],
            "name": user["name"] or "",
            "created_at": user["created_at"],
            "last_login_at": user["last_login_at"],
        },
        "oauth_accounts": [
            {
                "provider": row["provider"],
                "provider_user_id": row["provider_user_id"],
                "provider_email": row["provider_email"],
                "provider_username": row["provider_username"],
                "created_at": row["created_at"],
            }
            for row in oauth_rows
        ],
        "generations": generations,
        "purchases": purchases,
        "token_transactions": transactions,
    }
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    response = jsonify(payload)
    response.headers["Content-Disposition"] = f'attachment; filename="8image-data-export-{stamp}.json"'
    logger.info("Account data exported: user_id=%s", user["id"])
    return response


@account_bp.post("/delete")
def delete_account():
    user, error = _require_user()
    if error:
        return error
    if user["is_admin"]:
        return jsonify({
            "error": "Admin accounts cannot be deleted from the account page.",
            "code": "admin_protected",
        }), 400
    data = request.get_json(silent=True) or {}
    if user["password_hash"]:
        password = str(data.get("password", ""))
        if not password or not check_password_hash(user["password_hash"], password):
            return jsonify({
                "error": "Your password is incorrect. Account was not deleted.",
                "code": "invalid_password",
            }), 403
    elif str(data.get("confirm", "")).strip().upper() != "DELETE":
        return jsonify({
            "error": 'Type DELETE to confirm deleting your account.',
            "code": "confirm_required",
        }), 400

    user_id = user["id"]
    conn = db.get_db()
    pending = conn.execute(
        """
        SELECT id FROM purchases
        WHERE user_id = ? AND status = 'pending' AND created_ts >= ?
        ORDER BY created_ts DESC LIMIT 1
        """,
        (user_id, time.time() - 25 * 3600),
    ).fetchone()
    if pending is not None:
        return jsonify({
            "error": (
                "You have a checkout in progress. Complete it or wait for it to expire "
                "(up to 25 hours) before deleting your account, so a payment cannot land "
                "after deletion."
            ),
            "code": "pending_checkout",
        }), 409
    with db.transaction(conn):
        pending_showcase = conn.execute(
            "SELECT * FROM showcase_entries WHERE user_id = ? AND status = 'pending'",
            (user_id,),
        ).fetchall()
        generation_ids = [
            row["id"]
            for row in conn.execute(
                "SELECT id FROM generations WHERE user_id = ?", (user_id,)
            ).fetchall()
        ]
        # Use notes are messages addressed to the photographer. Remove them for
        # every post owned by the departing account (including published posts
        # that stay public and any formerly-published post currently pending)
        # so the receipt data is not orphaned; run this before the pending rows
        # are deleted so the subquery still sees them. Tolerates older DBs
        # mid-upgrade where the table does not exist yet.
        try:
            conn.execute(
                "DELETE FROM showcase_use_reports WHERE entry_id IN "
                "(SELECT id FROM showcase_entries WHERE user_id = ?)",
                (user_id,),
            )
        except sqlite3.OperationalError as exc:
            if "showcase_use_reports" not in str(exc).lower():
                raise
        conn.execute(
            "DELETE FROM showcase_entries WHERE user_id = ? AND status = 'pending'",
            (user_id,),
        )
        # Financial/audit records are intentionally preserved for accounting
        # and later Stripe refund matching; detach them from the deleted user.
        conn.execute("UPDATE purchases SET user_id = NULL WHERE user_id = ?", (user_id,))
        conn.execute(
            "UPDATE token_transactions SET user_id = NULL WHERE user_id = ?",
            (user_id,),
        )
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    # Approved public gallery entries survive account deletion (user_id set NULL).
    # Pending entries and all temporary generation media are removed now.
    for entry in pending_showcase:
        showcase.delete_showcase_entry_paths(entry)
    for gen_id in generation_ids:
        showcase.delete_generation_temp(gen_id)
    session.clear()
    auth.ensure_csrf_token()
    logger.info("Account self-deleted: user_id=%s", user_id)
    return jsonify({
        "ok": True,
        "message": "Your account and personal data have been deleted.",
        "csrf_token": session["csrf_token"],
    })
