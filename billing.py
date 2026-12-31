"""Stripe Checkout top-ups and webhook fulfilment.

Top-up packs (fixed dollar → token bundles with volume pricing) are defined
server-side in config.py. The client only sends a pack id; prices and token
amounts are never trusted from the browser or from Stripe metadata. Fulfilment
is idempotent and can be triggered by the Stripe webhook or by the
post-checkout confirmation call (useful for local testing without the Stripe
CLI).
"""

import json
import logging
import threading
import time

import stripe
from flask import Blueprint, jsonify, request

import auth
import config
import db
import analytics
import email_service

logger = logging.getLogger(__name__)

billing_bp = Blueprint("billing", __name__, url_prefix="/api/billing")
stripe_bp = Blueprint("stripe", __name__, url_prefix="/api/stripe")


def _require_user():
    user = auth.get_current_user()
    if user is None:
        return None, (jsonify({"error": "Please sign in to continue.", "code": "auth_required"}), 401)
    return user, None


def _stripe_ready():
    if not config.STRIPE_ENABLED:
        return False
    stripe.api_key = config.STRIPE_SECRET_KEY
    return True


def _purchase_payload(row, include_email: bool = False) -> dict:
    payload = {
        "id": row["id"],
        "pack_id": row["pack_id"],
        "amount_cents": int(row["amount_cents"]),
        "tax_cents": int(row["tax_cents"] or 0),
        "tokens": int(row["tokens"]),
        "currency": row["currency"],
        "status": row["status"],
        "refunded_cents": int(row["refunded_cents"] or 0),
        "refunded_at": row["refunded_at"],
        "refund_reason": row["refund_reason"] or "",
        "created_at": row["created_at"],
        "paid_at": row["paid_at"],
    }
    if include_email:
        keys = row.keys()
        payload["user_id"] = row["user_id"]
        payload["user_email"] = row["user_email"] if "user_email" in keys else None
    return payload


@billing_bp.get("/overview")
def overview():
    user, error = _require_user()
    if error:
        return error
    conn = db.get_db()
    rows = conn.execute(
        # Pending checkouts are internal until Stripe confirms payment, so a
        # cancelled checkout never leaves a scary "pending" row in the user's
        # top-up history. Admins still see every status.
        "SELECT * FROM purchases WHERE user_id = ? AND status != 'pending' "
        "ORDER BY created_ts DESC LIMIT 50",
        (user["id"],),
    ).fetchall()
    refreshed = db.get_user_by_id(conn, user["id"])
    return jsonify(
        {
        "packs": config.topup_packs(),
        "stripe_enabled": config.STRIPE_ENABLED,
        "tax_enabled": config.STRIPE_TAX_ENABLED,
        "portal_available": bool(config.STRIPE_ENABLED),
        "image_retention_days": config.KIE_MEDIA_RETENTION_DAYS,
            "purchases": [_purchase_payload(row) for row in rows],
            "user": db.public_user(refreshed, conn),
        }
    )


@billing_bp.get("/transactions")
def transactions():
    """The signed-in user's token ledger (newest first)."""
    user, error = _require_user()
    if error:
        return error
    try:
        limit = int(request.args.get("limit", 50))
        offset = int(request.args.get("offset", 0))
    except ValueError:
        return jsonify({"error": "Invalid pagination values."}), 400
    limit = max(1, min(limit, 100))
    offset = max(0, offset)
    conn = db.get_db()
    total = conn.execute(
        "SELECT COUNT(*) AS c FROM token_transactions WHERE user_id = ?", (user["id"],)
    ).fetchone()["c"]
    rows = conn.execute(
        """
        SELECT * FROM token_transactions WHERE user_id = ?
        ORDER BY created_ts DESC, id DESC LIMIT ? OFFSET ?
        """,
        (user["id"], limit, offset),
    ).fetchall()
    items = [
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
        for row in rows
    ]
    return jsonify(
        {
            "items": items,
            "total": int(total),
            "limit": limit,
            "offset": offset,
            "has_more": offset + len(rows) < total,
        }
    )


@billing_bp.post("/checkout")
def create_checkout():
    user, error = _require_user()
    if error:
        return error
    if user["is_admin"]:
        return jsonify({
            "error": "Admin accounts have unlimited tokens — no top-up is needed.",
            "code": "admin_unlimited",
        }), 400
    if not _stripe_ready():
        return jsonify({
            "error": "Stripe payments are not configured yet. Add STRIPE_SECRET_KEY to .env to enable top-ups.",
            "code": "stripe_not_configured",
        }), 503

    data = request.get_json(silent=True) or {}
    pack = config.get_pack(str(data.get("pack_id", "")))
    if pack is None:
        return jsonify({"error": "Unknown top-up pack."}), 400

    conn = db.get_db()
    try:
        customer_id = _ensure_customer(conn, user)
    except stripe.StripeError as exc:
        logger.exception("Stripe customer creation failed")
        message = getattr(exc, "user_message", None) or "Stripe could not prepare your checkout. Please try again."
        return jsonify({"error": message, "code": "stripe_error"}), 502

    base = config.public_base_url(request)
    metadata = {
        "user_id": str(user["id"]),
        "pack_id": pack["id"],
        "tokens": str(pack["tokens"]),
        "amount_cents": str(pack["amount_cents"]),
    }
    kwargs = {
        "mode": "payment",
        "line_items": [
            {
                "price_data": {
                    "currency": "usd",
                    "unit_amount": pack["amount_cents"],
                    "product_data": {
                        "name": f"8image — {pack['tokens']} tokens",
                        "description": "1 token = 1 8K photo enhancement. Tokens never expire.",
                    },
                },
                "quantity": 1,
            }
        ],
        "metadata": metadata,
        "payment_intent_data": {"metadata": metadata},
        "client_reference_id": str(user["id"]),
        "customer": customer_id,
        "success_url": f"{base}/?checkout=success&session_id={{CHECKOUT_SESSION_ID}}",
        "cancel_url": f"{base}/?checkout=cancel",
        "allow_promotion_codes": False,
    }
    if config.STRIPE_TAX_ENABLED:
        kwargs["automatic_tax"] = {"enabled": True}
        kwargs["billing_address_collection"] = "auto"
        kwargs["customer_update"] = {"address": "auto", "name": "auto"}

    try:
        session = stripe.checkout.Session.create(**kwargs)
    except stripe.StripeError as exc:
        logger.exception("Stripe Checkout session creation failed")
        message = getattr(exc, "user_message", None) or "Stripe could not start checkout. Please try again."
        return jsonify({"error": message, "code": "stripe_error"}), 502

    session_id = session["id"]
    session_url = session.get("url")
    if not session_id or not session_url:
        logger.error("Stripe Checkout session missing id/url")
        return jsonify({"error": "Stripe returned an incomplete checkout session."}), 502

    ts = time.time()
    with db.transaction(conn):
        cur = conn.execute(
            """
            INSERT INTO purchases
                (user_id, stripe_session_id, pack_id, amount_cents, tokens,
                 currency, status, created_at, created_ts)
            VALUES (?, ?, ?, ?, ?, 'usd', 'pending', ?, ?)
            """,
            (
                user["id"],
                session_id,
                pack["id"],
                pack["amount_cents"],
                pack["tokens"],
                db.now_iso(ts),
                ts,
            ),
        )
        analytics.record_event(
            conn,
            "checkout_started",
            user_id=user["id"],
            meta={
                "pack_id": pack["id"],
                "amount_cents": int(pack["amount_cents"]),
            },
        )
    logger.info(
        "Stripe checkout created: session=%s user=%s pack=%s tokens=%s amount_cents=%s",
        session_id,
        user["id"],
        pack["id"],
        pack["tokens"],
        pack["amount_cents"],
    )
    return jsonify({"url": session_url, "session_id": session_id, "pack": pack})


def _ensure_customer(conn, user) -> str:
    """Return the user's Stripe Customer id, creating one if needed."""
    if user["stripe_customer_id"]:
        return user["stripe_customer_id"]
    kwargs = {
        "metadata": {"user_id": str(user["id"])},
        "name": user["name"] or "",
    }
    if user["email"] and not user["email"].endswith("@oauth.local"):
        kwargs["email"] = user["email"]
    customer = stripe.Customer.create(**kwargs)
    customer_id = _session_value(customer, "id")
    if not customer_id:
        raise stripe.StripeError("Stripe did not return a customer id.")
    with db.transaction(conn):
        conn.execute(
            "UPDATE users SET stripe_customer_id = COALESCE(stripe_customer_id, ?) WHERE id = ?",
            (customer_id, user["id"]),
        )
    refreshed = db.get_user_by_id(conn, user["id"])
    return refreshed["stripe_customer_id"] if refreshed else customer_id


@billing_bp.post("/portal")
def customer_portal():
    """Open Stripe's hosted Customer Portal for invoices and payment methods."""
    user, error = _require_user()
    if error:
        return error
    if user["is_admin"]:
        return jsonify({
            "error": "Admin accounts don't have a billing portal.",
            "code": "admin_unlimited",
        }), 400
    if not _stripe_ready():
        return jsonify({
            "error": "Stripe payments are not configured yet.",
            "code": "stripe_not_configured",
        }), 503
    conn = db.get_db()
    try:
        customer_id = _ensure_customer(conn, user)
    except stripe.StripeError as exc:
        logger.exception("Stripe customer creation failed")
        message = getattr(exc, "user_message", None) or "Could not open the billing portal. Please try again."
        return jsonify({"error": message, "code": "stripe_error"}), 502
    base = config.public_base_url(request)
    kwargs = {"customer": customer_id, "return_url": f"{base}/account?tab=tokens"}
    if config.STRIPE_PORTAL_CONFIGURATION_ID:
        kwargs["configuration"] = config.STRIPE_PORTAL_CONFIGURATION_ID
    try:
        portal = stripe.billing_portal.Session.create(**kwargs)
    except stripe.StripeError as exc:
        logger.exception("Stripe billing portal session creation failed")
        message = getattr(exc, "user_message", None) or (
            "Could not open the billing portal. Make sure the Stripe Customer Portal is activated in your Stripe dashboard."
        )
        return jsonify({"error": message, "code": "stripe_error"}), 502
    url = _session_value(portal, "url")
    if not url:
        return jsonify({"error": "Stripe returned an incomplete billing portal session."}), 502
    return jsonify({"url": url})


def _session_value(session, key, default=None):
    try:
        value = session.get(key) if hasattr(session, "get") else None
    except Exception:
        value = None
    if value is None:
        try:
            value = session[key]
        except Exception:
            value = default
    return value if value is not None else default


def _metadata_dict(metadata) -> dict:
    if metadata is None:
        return {}
    if isinstance(metadata, dict):
        return dict(metadata)
    try:
        return dict(metadata)
    except Exception:
        return {}


_REFUND_OUR_METADATA_KEYS = {"user_id", "pack_id", "tokens", "amount_cents", "purchase_id"}


def _collect_refund_metadata(obj) -> dict:
    """Gather metadata from a charge and its refund objects to identify our events."""
    metadata = _metadata_dict(_session_value(obj, "metadata"))
    refunds = _session_value(obj, "refunds")
    try:
        items = refunds.get("data") if hasattr(refunds, "get") else None
    except Exception:
        items = None
    if isinstance(items, (list, tuple)):
        for item in items[:3]:
            for key, value in _metadata_dict(_session_value(item, "metadata")).items():
                metadata.setdefault(key, value)
    return metadata


def _extract_refund_id(obj) -> str | None:
    refunds = _session_value(obj, "refunds")
    try:
        items = refunds.get("data") if hasattr(refunds, "get") else None
        if items:
            return _session_value(items[0], "id")
    except Exception:
        pass
    return None


def _looks_like_our_refund(metadata: dict) -> bool:
    return any(str(key) in _REFUND_OUR_METADATA_KEYS for key in (metadata or {}).keys())


def _purchase_intent_known(conn, payment_intent: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM purchases WHERE stripe_payment_intent = ? LIMIT 1",
        (str(payment_intent),),
    ).fetchone()
    return row is not None


def fulfill_checkout_session(session) -> dict:
    """Credit a paid Checkout Session exactly once. Returns the purchase row info.

    Raises ValueError for unusable sessions and RuntimeError for internal
    problems so the webhook returns 500 and Stripe retries.
    """
    session_id = _session_value(session, "id")
    payment_status = _session_value(session, "payment_status")
    if not session_id:
        raise ValueError("Stripe session has no id.")
    if payment_status != "paid":
        return {"paid": False, "session_id": session_id, "payment_status": payment_status}

    metadata = _metadata_dict(_session_value(session, "metadata"))
    try:
        user_id = int(metadata.get("user_id"))
    except (TypeError, ValueError):
        raise ValueError("Stripe session metadata is missing a valid user_id.")
    pack_id = str(metadata.get("pack_id") or "")
    pack = config.get_pack(pack_id)
    amount_total_raw = _session_value(session, "amount_total")
    amount_total = int(amount_total_raw) if amount_total_raw is not None else None
    amount_subtotal_raw = _session_value(session, "amount_subtotal")
    total_details = _session_value(session, "total_details")
    tax_cents = 0
    if total_details is not None:
        try:
            tax_raw = (
                total_details.get("amount_tax")
                if hasattr(total_details, "get")
                else None
            )
            if tax_raw is None and hasattr(total_details, "__getitem__"):
                tax_raw = total_details["amount_tax"]
            tax_cents = max(0, int(tax_raw or 0))
        except (KeyError, TypeError, ValueError, AttributeError):
            tax_cents = 0
    if amount_subtotal_raw is not None:
        amount_subtotal = int(amount_subtotal_raw)
    elif amount_total is not None:
        amount_subtotal = max(0, amount_total - tax_cents)
    else:
        amount_subtotal = None
    payment_intent = _session_value(session, "payment_intent")
    if isinstance(payment_intent, dict):
        payment_intent = payment_intent.get("id")
    payment_intent = str(payment_intent).strip() if payment_intent else None
    currency = str(_session_value(session, "currency") or "usd").lower()
    ts = time.time()

    already_fulfilled = False
    purchase_id = None
    tokens = 0
    amount_cents = 0
    stored_pack_id = ""
    refreshed = None
    with db.db_connection() as conn:
        with db.transaction(conn):
            purchase = conn.execute(
                "SELECT * FROM purchases WHERE stripe_session_id = ?", (session_id,)
            ).fetchone()
            if purchase is not None and purchase["user_id"] != user_id:
                raise ValueError("Stripe session user does not match the stored purchase.")
            if purchase is not None and (
                purchase["status"] in ("paid", "refunded", "partially_refunded")
                or purchase["paid_ts"] is not None
            ):
                already_fulfilled = True
                purchase_id = int(purchase["id"])
                tokens = int(purchase["tokens"])
                amount_cents = int(purchase["amount_cents"])
                stored_pack_id = purchase["pack_id"]
            else:
                # Entitlement comes from the server-side purchase created at
                # checkout (or from the server-side pack catalog if no local
                # row exists) — never from Stripe metadata or browser input.
                if purchase is not None:
                    tokens = int(purchase["tokens"])
                    expected_amount = int(purchase["amount_cents"])
                    stored_pack_id = purchase["pack_id"]
                else:
                    if pack is None:
                        raise ValueError("Stripe session references an unknown top-up pack.")
                    tokens = int(pack["tokens"])
                    expected_amount = int(pack["amount_cents"])
                    stored_pack_id = pack["id"]
                if tokens <= 0 or expected_amount <= 0:
                    raise ValueError("Stripe purchase has an invalid token or amount value.")
                # Check the pre-tax subtotal: when Stripe Tax is enabled,
                # amount_total includes tax while the pack price is the subtotal.
                if amount_subtotal is not None and amount_subtotal != expected_amount:
                    raise ValueError(
                        f"Stripe amount {amount_subtotal} does not match expected {expected_amount} cents."
                    )
                amount_cents = expected_amount if amount_subtotal is None else amount_subtotal

                user = db.get_user_by_id(conn, user_id)
                if user is None:
                    raise ValueError("Stripe session references an unknown user.")

                if purchase is None:
                    cur = conn.execute(
                        """
                        INSERT INTO purchases
                            (user_id, stripe_session_id, stripe_payment_intent, pack_id,
                             amount_cents, tax_cents, tokens, currency, status, created_at, created_ts)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
                        """,
                        (
                            user_id,
                            session_id,
                            payment_intent,
                            stored_pack_id,
                            amount_cents,
                            tax_cents,
                            tokens,
                            currency,
                            db.now_iso(ts),
                            ts,
                        ),
                    )
                    purchase_id = int(cur.lastrowid)
                else:
                    purchase_id = int(purchase["id"])
                    conn.execute(
                        """
                        UPDATE purchases SET
                            stripe_payment_intent = COALESCE(?, stripe_payment_intent),
                            currency = ?,
                            tax_cents = ?
                        WHERE id = ?
                        """,
                        (
                            payment_intent,
                            currency,
                            tax_cents,
                            purchase_id,
                        ),
                    )

                conn.execute(
                    "UPDATE purchases SET status = 'paid', paid_at = ?, paid_ts = ? WHERE id = ?",
                    (db.now_iso(ts), ts, purchase_id),
                )
                conn.execute(
                    "UPDATE users SET token_balance = token_balance + ? WHERE id = ?",
                    (tokens, user_id),
                )
                refreshed = db.get_user_by_id(conn, user_id)
                db.record_token_tx(
                    conn,
                    user_id,
                    tokens,
                    "purchase",
                    reason=f"Stripe top-up {stored_pack_id} ({tokens} tokens)",
                    purchase_id=purchase_id,
                    stripe_session_id=session_id,
                    balance_after=int(refreshed["token_balance"]) if refreshed else None,
                )

    # A charge.refunded webhook can arrive before checkout fulfilment and is
    # stored keyed by payment_intent. Apply it now that the purchase exists.
    pending_refund_result = None
    if payment_intent:
        pending_refund_result = _apply_pending_refund(payment_intent, int(purchase_id))
        if pending_refund_result is not None:
            logger.info(
                "Applied pending refund for purchase %s: %s",
                purchase_id,
                pending_refund_result,
            )

    if already_fulfilled:
        return {
            "paid": True,
            "already_fulfilled": True,
            "purchase_id": purchase_id,
            "user_id": user_id,
            "tokens": tokens,
            "amount_cents": amount_cents,
        }

    logger.info(
        "Stripe purchase fulfilled: session=%s user=%s tokens=%s amount_cents=%s purchase=%s",
        session_id,
        user_id,
        tokens,
        amount_cents,
        purchase_id,
    )
    if refreshed is None:
        with db.db_connection() as conn:
            refreshed = db.get_user_by_id(conn, user_id)
    # Receipt email is best-effort and never breaks fulfilment. Existing tests
    # assert it synchronously, so keep this call synchronous (SMTP timeout is
    # bounded to SMTP_TIMEOUT_SECONDS in email_service).
    fully_refunded_before_fulfilment = bool(
        pending_refund_result and pending_refund_result.get("status") == "refunded"
    )
    if (
        not fully_refunded_before_fulfilment
        and config.EMAIL_ENABLED
        and refreshed is not None
        and not refreshed["email"].endswith("@oauth.local")
    ):
        try:
            email_service.send_purchase_receipt(
                refreshed["email"],
                refreshed["name"] or "",
                tokens,
                amount_cents / 100.0,
                pack["label"] if pack else stored_pack_id,
                purchase_id,
                tax_usd=tax_cents / 100.0,
                currency=currency,
            )
        except Exception:
            logger.exception("Could not send receipt email for purchase %s", purchase_id)
    try:
        with db.db_connection() as event_conn:
            analytics.record_event(
                event_conn,
                "purchase_paid",
                user_id=user_id,
                meta={
                    "pack_id": stored_pack_id,
                    "tokens": tokens,
                    "amount_cents": amount_cents,
                    "tax_cents": tax_cents,
                },
            )
    except Exception:  # noqa: BLE001 - analytics must never break fulfilment
        logger.exception("Could not record purchase analytics for purchase %s", purchase_id)
    return {
        "paid": True,
        "already_fulfilled": False,
        "purchase_id": purchase_id,
        "user_id": user_id,
        "tokens": tokens,
        "amount_cents": amount_cents,
        "tax_cents": tax_cents,
    }


@billing_bp.post("/confirm")
def confirm_checkout():
    user, error = _require_user()
    if error:
        return error
    if not _stripe_ready():
        return jsonify({
            "error": "Stripe payments are not configured yet.",
            "code": "stripe_not_configured",
        }), 503
    data = request.get_json(silent=True) or {}
    session_id = str(data.get("session_id", "")).strip()
    if not session_id or len(session_id) > 255:
        return jsonify({"error": "Missing checkout session."}), 400

    try:
        session = stripe.checkout.Session.retrieve(session_id)
    except stripe.StripeError as exc:
        logger.warning("Stripe session retrieve failed: %s", getattr(exc, "user_message", exc))
        return jsonify({"error": "Could not verify that checkout session.", "code": "stripe_error"}), 400

    metadata = _metadata_dict(_session_value(session, "metadata"))
    session_user = str(metadata.get("user_id") or _session_value(session, "client_reference_id") or "")
    if session_user != str(user["id"]):
        return jsonify({"error": "That checkout session belongs to a different account."}), 403

    try:
        result = fulfill_checkout_session(session)
    except ValueError as exc:
        logger.error("Stripe fulfilment rejected for session %s: %s", session_id, exc)
        return jsonify({"error": "That checkout session could not be fulfilled."}), 400
    except Exception:
        logger.exception("Stripe fulfilment failed for session %s", session_id)
        return jsonify({"error": "Could not add your tokens yet. Please contact support."}), 500

    conn = db.get_db()
    refreshed = db.get_user_by_id(conn, user["id"])
    purchase = conn.execute(
        "SELECT * FROM purchases WHERE stripe_session_id = ?", (session_id,)
    ).fetchone()
    if not result.get("paid"):
        return jsonify({
            "paid": False,
            "payment_status": result.get("payment_status"),
            "user": db.public_user(refreshed, conn),
        }), 202
    return jsonify({
        "paid": True,
        "already_fulfilled": bool(result.get("already_fulfilled")),
        "tokens_added": int(result.get("tokens", 0)),
        "user": db.public_user(refreshed, conn),
        "purchase": _purchase_payload(purchase) if purchase else None,
    })


# ── Refunds ───────────────────────────────────────────────────────────
class RefundError(Exception):
    def __init__(self, message: str, status: int = 400, code: str = "refund_failed"):
        super().__init__(message)
        self.status = status
        self.code = code


# Serialize refund state changes in this single-process deployment. RLock is
# re-entrant because refund_purchase() calls _record_refund() while holding it.
_refund_lock = threading.RLock()
_PENDING_REFUND_PREFIX = "pending_refund:"


def _pending_refund_key(payment_intent: str) -> str:
    return f"{_PENDING_REFUND_PREFIX}{payment_intent}"


def _load_pending_refund(conn, payment_intent: str | None) -> dict | None:
    if not payment_intent:
        return None
    try:
        raw = db.get_meta(conn, _pending_refund_key(str(payment_intent)))
        if not raw:
            return None
        value = json.loads(raw)
        return value if isinstance(value, dict) else None
    except Exception:
        return None


def _store_pending_refund(
    conn,
    payment_intent: str,
    *,
    refunded_total_cents: int,
    refund_id: str | None = None,
    reason: str = "",
) -> dict:
    """Remember a refund that arrived before its purchase was fulfilled."""
    pi = str(payment_intent)
    with db.transaction(conn):
        existing = _load_pending_refund(conn, pi) or {}
        total = max(
            int(existing.get("refunded_total_cents") or 0),
            int(refunded_total_cents or 0),
        )
        payload = {
            "payment_intent": pi,
            "refunded_total_cents": total,
            "refund_id": refund_id or existing.get("refund_id"),
            "reason": reason or existing.get("reason") or "Refunded via Stripe",
            "updated_ts": time.time(),
        }
        db.set_meta(
            conn,
            _pending_refund_key(pi),
            json.dumps(payload, separators=(",", ":")),
        )
    return payload


def _delete_pending_refund(conn, payment_intent: str | None) -> None:
    if not payment_intent:
        return
    with db.transaction(conn):
        conn.execute(
            "DELETE FROM app_meta WHERE key = ?",
            (_pending_refund_key(str(payment_intent)),),
        )


def _apply_pending_refund(payment_intent: str | None, purchase_id: int) -> dict | None:
    if not payment_intent:
        return None
    with _refund_lock:
        with db.db_connection() as conn:
            pending = _load_pending_refund(conn, payment_intent)
        if not pending:
            return None
        result = _record_refund(
            refunded_total_cents=int(pending.get("refunded_total_cents") or 0),
            refund_id=pending.get("refund_id"),
            reason=pending.get("reason") or "Refunded via Stripe",
            revoke_tokens=True,
            purchase_id=int(purchase_id),
        )
        if result is None:
            logger.error(
                "Pending refund for payment intent %s could not be applied to purchase %s",
                payment_intent,
                purchase_id,
            )
            return None
        with db.db_connection() as conn:
            _delete_pending_refund(conn, payment_intent)
        return result


def _record_refund(
    *,
    refunded_total_cents: int,
    refund_id: str | None = None,
    reason: str = "",
    revoke_tokens: bool = True,
    purchase_id: int | None = None,
    payment_intent: str | None = None,
    actor_user_id: int | None = None,
) -> dict | None:
    """Persist a refund once and optionally claw back unused purchase tokens.

    `refunded_total_cents` is the cumulative amount refunded on the purchase
    (Stripe's charge.amount_refunded is cumulative), which makes this helper
    idempotent for both admin-initiated refunds and Stripe webhooks.
    Purchases that have not been fulfilled yet return None; the webhook layer
    stores those as a pending refund keyed by payment_intent and applies them
    once checkout fulfilment creates/marks the purchase paid.
    """
    ts = time.time()
    with _refund_lock:
        with db.db_connection() as conn:
            with db.transaction(conn):
                if purchase_id is not None:
                    purchase = conn.execute(
                        "SELECT * FROM purchases WHERE id = ?", (purchase_id,)
                    ).fetchone()
                else:
                    purchase = conn.execute(
                        "SELECT * FROM purchases WHERE stripe_payment_intent = ? ORDER BY id DESC LIMIT 1",
                        (str(payment_intent or ""),),
                    ).fetchone()
                if purchase is None:
                    return None
                if purchase["status"] not in ("paid", "refunded", "partially_refunded"):
                    return None
                amount_cents = max(0, int(purchase["amount_cents"] or 0))
                tax_cents = max(0, int(purchase["tax_cents"] or 0))
                # Stripe refunds the charge total, which includes any Stripe Tax.
                refundable_total = amount_cents + tax_cents
                current_refunded = max(0, int(purchase["refunded_cents"] or 0))
                requested = max(0, int(refunded_total_cents or 0))
                target = max(current_refunded, min(refundable_total, requested))
                if target <= current_refunded:
                    return {
                        "purchase_id": int(purchase["id"]),
                        "already_recorded": True,
                        "refunded_cents": current_refunded,
                        "status": purchase["status"],
                        "tokens_removed": 0,
                    }
                full = target >= refundable_total
                status = "refunded" if full else "partially_refunded"
                tokens_clawed = int(purchase["tokens_clawed"] or 0)
                tokens_removed = 0
                if revoke_tokens and full and not tokens_clawed:
                    user = db.get_user_by_id(conn, purchase["user_id"])
                    balance = int(user["token_balance"]) if user else 0
                    tokens_removed = min(
                        max(0, balance), max(0, int(purchase["tokens"] or 0))
                    )
                    if tokens_removed > 0:
                        conn.execute(
                            "UPDATE users SET token_balance = token_balance - ? WHERE id = ?",
                            (tokens_removed, purchase["user_id"]),
                        )
                        refreshed = db.get_user_by_id(conn, purchase["user_id"])
                        db.record_token_tx(
                            conn,
                            purchase["user_id"],
                            -tokens_removed,
                            "admin_debit",
                            reason=(
                                f"Purchase #{purchase['id']} refunded — "
                                f"{tokens_removed} unused token(s) removed"
                            ),
                            purchase_id=purchase["id"],
                            actor_user_id=actor_user_id,
                            balance_after=int(refreshed["token_balance"]) if refreshed else None,
                        )
                    tokens_clawed = 1
                reason_clean = " ".join(str(reason or "").split())[:300] or None
                conn.execute(
                    """
                    UPDATE purchases SET
                        refunded_cents = ?, status = ?,
                        refunded_at = COALESCE(refunded_at, ?),
                        refund_reason = COALESCE(?, refund_reason),
                        stripe_refund_id = COALESCE(?, stripe_refund_id),
                        tokens_clawed = ?,
                        refunded_by_user_id = COALESCE(?, refunded_by_user_id)
                    WHERE id = ?
                    """,
                    (
                        target,
                        status,
                        db.now_iso(ts),
                        reason_clean,
                        refund_id,
                        tokens_clawed,
                        actor_user_id,
                        purchase["id"],
                    ),
                )
                return {
                    "purchase_id": int(purchase["id"]),
                    "already_recorded": False,
                    "refunded_cents": target,
                    "status": status,
                    "tokens_removed": tokens_removed,
                }


def refund_purchase(
    purchase_id: int,
    reason: str = "",
    revoke_tokens: bool = True,
    actor_user_id: int | None = None,
) -> dict:
    """Refund the remaining balance of a paid purchase through Stripe."""
    if not _stripe_ready():
        raise RefundError(
            "Stripe payments are not configured yet.", 503, "stripe_not_configured"
        )
    reason_clean = " ".join(str(reason or "").split())[:300]
    with _refund_lock:
        with db.db_connection() as conn:
            # BEGIN IMMEDIATE makes the status/remaining check atomic with
            # respect to other database writers; the lock serializes the whole
            # Stripe call in this process.
            with db.transaction(conn):
                purchase = conn.execute(
                    "SELECT * FROM purchases WHERE id = ?", (purchase_id,)
                ).fetchone()
                if purchase is None:
                    raise RefundError("Purchase not found.", 404, "not_found")
                if purchase["status"] in ("pending", "expired", "failed"):
                    raise RefundError(
                        "Only paid purchases can be refunded.", 400, "not_refundable"
                    )
                refundable_total = max(0, int(purchase["amount_cents"] or 0)) + max(
                    0, int(purchase["tax_cents"] or 0)
                )
                current_refunded = max(0, int(purchase["refunded_cents"] or 0))
                remaining = refundable_total - current_refunded
                if remaining <= 0 or purchase["status"] == "refunded":
                    raise RefundError(
                        "This purchase has already been fully refunded.",
                        400,
                        "already_refunded",
                    )
                if not purchase["stripe_payment_intent"]:
                    raise RefundError(
                        "This purchase has no Stripe payment intent, so it can't be refunded automatically.",
                        400,
                        "no_payment_intent",
                    )
                payment_intent = str(purchase["stripe_payment_intent"])
                user_id = purchase["user_id"]
                # Deterministic key: retries of the same remaining-refund
                # attempt reuse Stripe's response instead of refunding twice.
                idempotency_key = (
                    f"8image-refund-purchase-{purchase_id}-{current_refunded}-{remaining}"
                )
        kwargs = {
            "payment_intent": payment_intent,
            "amount": remaining,
            "metadata": {
                "purchase_id": str(purchase_id),
            },
            "idempotency_key": idempotency_key,
        }
        if user_id is not None:
            kwargs["metadata"]["user_id"] = str(user_id)
        if reason_clean:
            kwargs["reason"] = "requested_by_customer"
            kwargs["metadata"]["reason"] = reason_clean
        try:
            refund = stripe.Refund.create(**kwargs)
        except stripe.StripeError as exc:
            err_code = str(getattr(exc, "code", "") or "").lower()
            err_message = str(getattr(exc, "user_message", None) or exc)
            err_lower = err_message.lower()
            if (
                err_code in ("charge_already_refunded", "payment_intent_already_refunded")
                or "already been refunded" in err_lower
                or "already refunded" in err_lower
            ):
                logger.warning(
                    "Stripe reports purchase %s already refunded: %s",
                    purchase_id,
                    err_message,
                )
                raise RefundError(
                    "This purchase has already been refunded in Stripe.",
                    400,
                    "already_refunded",
                ) from exc
            logger.exception("Stripe refund failed for purchase %s", purchase_id)
            message = (
                getattr(exc, "user_message", None)
                or "Stripe could not process the refund. Please try again."
            )
            raise RefundError(message, 502, "stripe_error") from exc
        refund_id = _session_value(refund, "id")
        amount_raw = _session_value(refund, "amount")
        try:
            refund_amount = int(amount_raw) if amount_raw is not None else remaining
        except (TypeError, ValueError):
            refund_amount = remaining
        result = _record_refund(
            refunded_total_cents=current_refunded + max(0, refund_amount),
            refund_id=refund_id,
            reason=reason_clean,
            revoke_tokens=revoke_tokens,
            purchase_id=purchase_id,
            actor_user_id=actor_user_id,
        )
        if result is None:
            raise RefundError("Purchase not found.", 404, "not_found")
        logger.info(
            "Stripe refund recorded: purchase=%s refund=%s amount_cents=%s tokens_removed=%s",
            purchase_id,
            refund_id,
            refund_amount,
            result.get("tokens_removed", 0),
        )
        return result


@stripe_bp.post("/webhook")
def stripe_webhook():
    secret = config.STRIPE_WEBHOOK_SECRET
    if not secret:
        logger.error("Stripe webhook received but STRIPE_WEBHOOK_SECRET is not configured")
        return jsonify({"error": "Webhook secret not configured."}), 503
    payload = request.get_data()
    sig_header = request.headers.get("Stripe-Signature", "")
    try:
        event = stripe.Webhook.construct_event(payload, sig_header, secret)
    except ValueError:
        logger.warning("Stripe webhook rejected: invalid payload")
        return jsonify({"error": "Invalid payload."}), 400
    except stripe.SignatureVerificationError:
        logger.warning("Stripe webhook rejected: invalid signature")
        return jsonify({"error": "Invalid signature."}), 400

    event_type = event["type"]
    obj = event["data"]["object"]
    logger.info("Stripe webhook received: %s", event_type)

    try:
        if event_type in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
            result = fulfill_checkout_session(obj)
            if not result.get("paid"):
                logger.info(
                    "Stripe session %s is %s — waiting for async payment",
                    result.get("session_id"),
                    result.get("payment_status"),
                )
        elif event_type == "checkout.session.expired":
            session_id = _session_value(obj, "id")
            if session_id:
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            "UPDATE purchases SET status = 'expired' WHERE stripe_session_id = ? AND status = 'pending'",
                            (session_id,),
                        )
        elif event_type == "checkout.session.async_payment_failed":
            session_id = _session_value(obj, "id")
            if session_id:
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            "UPDATE purchases SET status = 'failed' WHERE stripe_session_id = ? AND status = 'pending'",
                            (session_id,),
                        )
        elif event_type == "charge.refunded":
            payment_intent = _session_value(obj, "payment_intent")
            if isinstance(payment_intent, dict):
                payment_intent = payment_intent.get("id")
            payment_intent = str(payment_intent).strip() if payment_intent else ""
            amount_refunded = int(_session_value(obj, "amount_refunded") or 0)
            refund_id = _extract_refund_id(obj)
            if not payment_intent or amount_refunded <= 0:
                logger.warning(
                    "Stripe charge.refunded ignored: missing payment_intent or amount (intent=%r amount=%r)",
                    payment_intent,
                    amount_refunded,
                )
            else:
                result = _record_refund(
                    refunded_total_cents=amount_refunded,
                    refund_id=refund_id,
                    reason="Refunded via Stripe",
                    revoke_tokens=True,
                    payment_intent=payment_intent,
                )
                if result is not None:
                    try:
                        with db.db_connection() as meta_conn:
                            _delete_pending_refund(meta_conn, payment_intent)
                    except Exception:
                        logger.exception(
                            "Could not clear pending refund marker for intent %s",
                            payment_intent,
                        )
                    logger.info(
                        "Stripe charge.refunded processed: intent=%s amount=%s result=%s",
                        payment_intent,
                        amount_refunded,
                        result,
                    )
                else:
                    metadata = _collect_refund_metadata(obj)
                    with db.db_connection() as check_conn:
                        known_intent = _purchase_intent_known(check_conn, payment_intent)
                    if _looks_like_our_refund(metadata) or known_intent:
                        # Our purchase has not been fulfilled yet (or still has
                        # no payment_intent stored). Persist the refund so
                        # fulfil_checkout_session applies it once the purchase
                        # exists; Stripe receives a 2xx because it is safely
                        # recorded.
                        with _refund_lock:
                            with db.db_connection() as pending_conn:
                                pending = _store_pending_refund(
                                    pending_conn,
                                    payment_intent,
                                    refunded_total_cents=amount_refunded,
                                    refund_id=refund_id,
                                    reason="Refunded via Stripe",
                                )
                                purchase_row = pending_conn.execute(
                                    "SELECT id, status FROM purchases "
                                    "WHERE stripe_payment_intent = ? "
                                    "ORDER BY id DESC LIMIT 1",
                                    (payment_intent,),
                                ).fetchone()
                            applied = None
                            if purchase_row is not None and purchase_row["status"] in (
                                "paid",
                                "refunded",
                                "partially_refunded",
                            ):
                                # Fulfilment may have completed between our
                                # first lookup and storing the pending refund.
                                applied = _apply_pending_refund(
                                    payment_intent, int(purchase_row["id"])
                                )
                        logger.warning(
                            "Stripe charge.refunded arrived before purchase fulfilment: "
                            "intent=%s amount=%s stored=%s applied=%s",
                            payment_intent,
                            amount_refunded,
                            pending,
                            applied,
                        )
                    else:
                        logger.warning(
                            "Stripe charge.refunded ignored as unrelated: no matching purchase "
                            "for intent=%s metadata_keys=%s",
                            payment_intent,
                            sorted(metadata.keys()),
                        )
    except ValueError as exc:
        # Retrying will not repair bad metadata; acknowledge so Stripe stops.
        logger.error("Stripe webhook %s ignored: %s", event_type, exc)
        return jsonify({"received": True, "ignored": True})
    except Exception:
        logger.exception("Stripe webhook %s failed", event_type)
        return jsonify({"error": "Webhook processing failed."}), 500

    return jsonify({"received": True})
