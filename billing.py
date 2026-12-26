"""Stripe Checkout top-ups and webhook fulfilment.

Top-up packs (fixed dollar → token bundles with volume pricing) are defined
server-side in config.py. The client only sends a pack id; prices and token
amounts are never trusted from the browser or from Stripe metadata. Fulfilment
is idempotent and can be triggered by the Stripe webhook or by the
post-checkout confirmation call (useful for local testing without the Stripe
CLI).
"""

import logging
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
    kwargs = {"customer": customer_id, "return_url": f"{base}/billing"}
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
    currency = str(_session_value(session, "currency") or "usd").lower()
    ts = time.time()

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
                return {
                    "paid": True,
                    "already_fulfilled": True,
                    "purchase_id": int(purchase["id"]),
                    "user_id": user_id,
                    "tokens": int(purchase["tokens"]),
                    "amount_cents": int(purchase["amount_cents"]),
                }

            # Entitlement comes from the server-side purchase created at
            # checkout (or from the server-side pack catalog if no local row
            # exists) — never from Stripe metadata or browser input.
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
                        str(payment_intent) if payment_intent else None,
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
                        str(payment_intent) if payment_intent else None,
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

    logger.info(
        "Stripe purchase fulfilled: session=%s user=%s tokens=%s amount_cents=%s purchase=%s",
        session_id,
        user_id,
        tokens,
        amount_cents,
        purchase_id,
    )
    # Receipt email is best-effort and never breaks fulfilment.
    if config.EMAIL_ENABLED and refreshed is not None and not refreshed["email"].endswith("@oauth.local"):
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
    """
    ts = time.time()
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
            amount_cents = int(purchase["amount_cents"])
            tax_cents = int(purchase["tax_cents"] or 0)
            # Stripe refunds the charge total, which includes any Stripe Tax.
            refundable_total = amount_cents + tax_cents
            current_refunded = int(purchase["refunded_cents"] or 0)
            target = max(
                current_refunded, min(refundable_total, int(refunded_total_cents or 0))
            )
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
                tokens_removed = min(balance, int(purchase["tokens"]))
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
    with db.db_connection() as conn:
        purchase = conn.execute(
            "SELECT * FROM purchases WHERE id = ?", (purchase_id,)
        ).fetchone()
    if purchase is None:
        raise RefundError("Purchase not found.", 404, "not_found")
    if purchase["status"] in ("pending", "expired", "failed"):
        raise RefundError(
            "Only paid purchases can be refunded.", 400, "not_refundable"
        )
    refundable_total = int(purchase["amount_cents"]) + int(purchase["tax_cents"] or 0)
    remaining = refundable_total - int(purchase["refunded_cents"] or 0)
    if remaining <= 0 or purchase["status"] == "refunded":
        raise RefundError(
            "This purchase has already been fully refunded.", 400, "already_refunded"
        )
    if not purchase["stripe_payment_intent"]:
        raise RefundError(
            "This purchase has no Stripe payment intent, so it can't be refunded automatically.",
            400,
            "no_payment_intent",
        )
    reason_clean = " ".join(str(reason or "").split())[:300]
    kwargs = {
        "payment_intent": purchase["stripe_payment_intent"],
        "amount": remaining,
        "metadata": {
            "purchase_id": str(purchase["id"]),
            "user_id": str(purchase["user_id"]),
        },
    }
    if reason_clean:
        kwargs["reason"] = "requested_by_customer"
        kwargs["metadata"]["reason"] = reason_clean
    try:
        refund = stripe.Refund.create(**kwargs)
    except stripe.StripeError as exc:
        logger.exception("Stripe refund failed for purchase %s", purchase_id)
        message = getattr(exc, "user_message", None) or "Stripe could not process the refund. Please try again."
        raise RefundError(message, 502, "stripe_error") from exc
    refund_id = _session_value(refund, "id")
    amount_raw = _session_value(refund, "amount")
    refund_amount = int(amount_raw) if amount_raw is not None else remaining
    result = _record_refund(
        refunded_total_cents=int(purchase["refunded_cents"] or 0) + refund_amount,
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
            amount_refunded = int(_session_value(obj, "amount_refunded") or 0)
            refund_id = None
            refunds = _session_value(obj, "refunds")
            try:
                refund_items = refunds.get("data") if hasattr(refunds, "get") else None
                if refund_items:
                    refund_id = _session_value(refund_items[0], "id")
            except Exception:
                refund_id = None
            if payment_intent and amount_refunded > 0:
                result = _record_refund(
                    refunded_total_cents=amount_refunded,
                    refund_id=refund_id,
                    reason="Refunded via Stripe",
                    revoke_tokens=True,
                    payment_intent=str(payment_intent),
                )
                logger.info(
                    "Stripe charge.refunded processed: intent=%s amount=%s result=%s",
                    payment_intent,
                    amount_refunded,
                    result,
                )
    except ValueError as exc:
        # Retrying will not repair bad metadata; acknowledge so Stripe stops.
        logger.error("Stripe webhook %s ignored: %s", event_type, exc)
        return jsonify({"received": True, "ignored": True})
    except Exception:
        logger.exception("Stripe webhook %s failed", event_type)
        return jsonify({"error": "Webhook processing failed."}), 500

    return jsonify({"received": True})
