"""Privacy-friendly, first-party marketing analytics.

No cookies, no third-party scripts, no raw IP addresses and no cross-site
tracking. The browser sends a random local visitor id (stored in localStorage)
plus the page path and campaign parameters. Server-side funnel events
(signup, generation, checkout, purchase) are recorded alongside them so the
admin panel can answer: how many people visited, signed up, generated an image
and paid?
"""

import json
import logging
import re
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

from flask import Blueprint, jsonify, request, session

import config
import db

logger = logging.getLogger(__name__)

analytics_bp = Blueprint("analytics", __name__, url_prefix="/api/analytics")

CLIENT_EVENT_NAMES = {
    "page_view",
    "cta_click",
    "pricing_view",
    "signup_start",
    "login_start",
    "checkout_click",
    "contact_click",
    "faq_open",
}

_VISITOR_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_event_attempts: dict[str, deque] = defaultdict(deque)
_rate_lock = threading.Lock()


def _clean(value, max_len: int) -> str | None:
    if value is None:
        return None
    text = " ".join(str(value).split())
    if not text:
        return None
    return text[:max_len]


def _referrer_host(value) -> str | None:
    text = _clean(value, 300)
    if not text:
        return None
    try:
        parsed = urlparse(text if "//" in text else f"//{text}")
        host = (parsed.hostname or "").lower()
    except ValueError:
        return None
    if not host or len(host) > 120:
        return None
    return host[:120]


def _clean_path(value) -> str | None:
    text = _clean(value, 240)
    if not text:
        return None
    path = text.split("?", 1)[0].split("#", 1)[0]
    if not path.startswith("/"):
        return None
    return path[:200]


def record_event(
    conn,
    name: str,
    *,
    user_id: int | None = None,
    visitor_id: str | None = None,
    path: str | None = None,
    referrer: str | None = None,
    utm_source: str | None = None,
    utm_medium: str | None = None,
    utm_campaign: str | None = None,
    meta: dict | None = None,
) -> None:
    """Insert one analytics event. Never raises into business code."""
    if not config.ANALYTICS_ENABLED:
        return
    try:
        meta_json = None
        if meta:
            meta_json = json.dumps(meta, separators=(",", ":"), ensure_ascii=True)[:1000]
        ts = time.time()
        conn.execute(
            """
            INSERT INTO analytics_events
                (name, user_id, visitor_id, path, referrer, utm_source, utm_medium,
                 utm_campaign, meta, created_at, created_ts)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name[:48],
                user_id,
                visitor_id if visitor_id and _VISITOR_RE.match(visitor_id) else None,
                _clean_path(path),
                _referrer_host(referrer),
                _clean(utm_source, 80),
                _clean(utm_medium, 80),
                _clean(utm_campaign, 80),
                meta_json,
                db.now_iso(ts),
                ts,
            ),
        )
    except Exception:  # noqa: BLE001 - analytics must never break a request
        logger.exception("Could not record analytics event %r", name)


@analytics_bp.post("/event")
def client_event():
    """Receive a lightweight, first-party browser event."""
    if not config.ANALYTICS_ENABLED:
        return ("", 204)
    import abuse

    ip = abuse.client_ip(request)
    now = time.time()
    with _rate_lock:
        q = _event_attempts[ip]
        while q and now - q[0] > config.ANALYTICS_EVENT_WINDOW_SECONDS:
            q.popleft()
        if len(q) >= config.ANALYTICS_EVENT_IP_LIMIT:
            return jsonify({"error": "Too many analytics events."}), 429
        q.append(now)

    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    if name not in CLIENT_EVENT_NAMES:
        return jsonify({"error": "Unknown analytics event."}), 400

    attribution = data.get("attribution") if isinstance(data.get("attribution"), dict) else {}
    meta = data.get("meta") if isinstance(data.get("meta"), dict) else None
    if meta:
        meta = {
            str(k)[:40]: (str(v)[:160] if not isinstance(v, (int, float, bool)) else v)
            for k, v in list(meta.items())[:12]
        }
    conn = db.get_db()
    user_id = session.get("user_id")
    if user_id is not None:
        exists = conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,)).fetchone()
        if not exists:
            user_id = None
    record_event(
        conn,
        name,
        user_id=user_id,
        visitor_id=_clean(data.get("visitor_id"), 64),
        path=data.get("path"),
        referrer=attribution.get("referrer") or data.get("referrer"),
        utm_source=attribution.get("source") or data.get("utm_source"),
        utm_medium=attribution.get("medium") or data.get("utm_medium"),
        utm_campaign=attribution.get("campaign") or data.get("utm_campaign"),
        meta=meta,
    )
    return ("", 204)


def _pct(part: int, whole: int) -> float | None:
    if whole <= 0:
        return None
    return round(part / whole * 100.0, 1)


def admin_overview(conn, days: int) -> dict:
    """Aggregate visits, signups and cohort conversions for the admin panel."""
    now = time.time()
    start = now - days * 86400

    event_rows = conn.execute(
        "SELECT name, COUNT(*) AS c FROM analytics_events WHERE created_ts >= ? GROUP BY name",
        (start,),
    ).fetchall()
    event_counts = {row["name"]: int(row["c"]) for row in event_rows}

    visitor_row = conn.execute(
        """
        SELECT
            COUNT(DISTINCT CASE WHEN visitor_id IS NOT NULL THEN visitor_id END) AS visitors,
            COUNT(*) AS page_views
        FROM analytics_events
        WHERE name = 'page_view' AND created_ts >= ?
        """,
        (start,),
    ).fetchone()
    visitors = int(visitor_row["visitors"] or 0)
    page_views = int(visitor_row["page_views"] or 0)
    landing_row = conn.execute(
        "SELECT COUNT(*) AS c FROM analytics_events "
        "WHERE name = 'page_view' AND path = '/' AND created_ts >= ?",
        (start,),
    ).fetchone()
    landing_views = int(landing_row["c"] or 0)

    cohort = conn.execute(
        """
        SELECT
            u.id,
            u.email_verified,
            (SELECT COUNT(*) FROM generations g
             WHERE g.user_id = u.id AND g.status = 'success' AND g.mode != 'admin') AS successes,
            (SELECT COUNT(*) FROM generations g
             WHERE g.user_id = u.id AND g.mode != 'admin') AS attempts,
            (SELECT COUNT(*) FROM purchases p
             WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL) AS paid_count,
            (SELECT COALESCE(SUM(p.amount_cents), 0) FROM purchases p
             WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL) AS gross_revenue_cents,
            (SELECT COALESCE(SUM(CASE
                    WHEN p.amount_cents - p.refunded_cents > 0
                    THEN p.amount_cents - p.refunded_cents ELSE 0 END), 0) FROM purchases p
             WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL) AS net_revenue_cents,
            (SELECT COALESCE(SUM(p.refunded_cents), 0) FROM purchases p
             WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL) AS refunded_cents
        FROM users u
        WHERE u.is_admin = 0 AND u.created_ts >= ?
        """,
        (start,),
    ).fetchall()
    signups = len(cohort)
    verified = sum(1 for row in cohort if row["email_verified"])
    generated = sum(1 for row in cohort if int(row["successes"] or 0) > 0)
    tried = sum(1 for row in cohort if int(row["attempts"] or 0) > 0)
    paid = sum(1 for row in cohort if int(row["paid_count"] or 0) > 0)
    gross_revenue_cents = sum(int(row["gross_revenue_cents"] or 0) for row in cohort)
    revenue_cents = sum(int(row["net_revenue_cents"] or 0) for row in cohort)
    refunded_cents = sum(int(row["refunded_cents"] or 0) for row in cohort)

    # Daily series (UTC dates), zero-filled.
    start_day = datetime.fromtimestamp(start, tz=timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    end_day = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    days_list: list[str] = []
    cursor = start_day
    while cursor <= end_day:
        days_list.append(cursor.strftime("%Y-%m-%d"))
        cursor += timedelta(days=1)
    daily: dict[str, dict] = {
        day: {
            "date": day,
            "visitors": 0,
            "page_views": 0,
            "signups": 0,
            "generation_attempts": 0,
            "generations": 0,
            "purchases": 0,
            "gross_revenue_cents": 0,
            "revenue_cents": 0,
            "refunded_cents": 0,
        }
        for day in days_list
    }

    def fill(sql: str, fields: dict[str, str]):
        for row in conn.execute(sql, (start,)).fetchall():
            day = row["d"]
            if day not in daily:
                continue
            for key, column in fields.items():
                daily[day][key] = int(row[column] or 0)

    fill(
        """
        SELECT date(created_ts, 'unixepoch') AS d,
               COUNT(DISTINCT CASE WHEN visitor_id IS NOT NULL THEN visitor_id END) AS visitors,
               COUNT(*) AS page_views
        FROM analytics_events
        WHERE name = 'page_view' AND created_ts >= ?
        GROUP BY d
        """,
        {"visitors": "visitors", "page_views": "page_views"},
    )
    fill(
        """
        SELECT date(created_ts, 'unixepoch') AS d, COUNT(*) AS signups
        FROM users WHERE is_admin = 0 AND created_ts >= ? GROUP BY d
        """,
        {"signups": "signups"},
    )
    fill(
        """
        SELECT date(created_ts, 'unixepoch') AS d,
               COUNT(*) AS generation_attempts,
               COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS generations
        FROM generations WHERE mode != 'admin' AND created_ts >= ? GROUP BY d
        """,
        {"generation_attempts": "generation_attempts", "generations": "generations"},
    )
    fill(
        """
        SELECT date(paid_ts, 'unixepoch') AS d,
               COUNT(*) AS purchases,
               COALESCE(SUM(amount_cents), 0) AS gross_revenue_cents,
               COALESCE(SUM(CASE
                   WHEN amount_cents - refunded_cents > 0
                   THEN amount_cents - refunded_cents ELSE 0 END), 0) AS revenue_cents,
               COALESCE(SUM(refunded_cents), 0) AS refunded_cents
        FROM purchases
        WHERE paid_ts IS NOT NULL AND paid_ts >= ?
        GROUP BY d
        """,
        {
            "purchases": "purchases",
            "gross_revenue_cents": "gross_revenue_cents",
            "revenue_cents": "revenue_cents",
            "refunded_cents": "refunded_cents",
        },
    )

    source_rows = conn.execute(
        """
        SELECT
            COALESCE(NULLIF(u.signup_source, ''), NULLIF(u.signup_referrer, ''),
                     NULLIF(u.signup_medium, ''), 'direct / unknown') AS source,
            COUNT(*) AS signups,
            COALESCE(SUM(CASE WHEN EXISTS (
                SELECT 1 FROM generations g
                WHERE g.user_id = u.id AND g.status = 'success' AND g.mode != 'admin'
            ) THEN 1 ELSE 0 END), 0) AS generated,
            COALESCE(SUM(CASE WHEN EXISTS (
                SELECT 1 FROM purchases p
                WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL
            ) THEN 1 ELSE 0 END), 0) AS paid,
            COALESCE(SUM((
                SELECT COALESCE(SUM(p.amount_cents), 0)
                FROM purchases p WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL
            )), 0) AS gross_revenue_cents,
            COALESCE(SUM((
                SELECT COALESCE(SUM(CASE
                    WHEN p.amount_cents - p.refunded_cents > 0
                    THEN p.amount_cents - p.refunded_cents ELSE 0 END), 0)
                FROM purchases p WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL
            )), 0) AS revenue_cents,
            COALESCE(SUM((
                SELECT COALESCE(SUM(p.refunded_cents), 0)
                FROM purchases p WHERE p.user_id = u.id AND p.paid_ts IS NOT NULL
            )), 0) AS refunded_cents
        FROM users u
        WHERE u.is_admin = 0 AND u.created_ts >= ?
        GROUP BY source
        ORDER BY signups DESC, paid DESC
        LIMIT 12
        """,
        (start,),
    ).fetchall()
    sources = [
        {
            "source": row["source"],
            "signups": int(row["signups"]),
            "generated": int(row["generated"]),
            "paid": int(row["paid"]),
            "gross_revenue_cents": int(row["gross_revenue_cents"] or 0),
            "revenue_cents": int(row["revenue_cents"] or 0),
            "refunded_cents": int(row["refunded_cents"] or 0),
            "signup_to_paid_pct": _pct(int(row["paid"]), int(row["signups"])),
        }
        for row in source_rows
    ]

    page_rows = conn.execute(
        """
        SELECT path, COUNT(*) AS views,
               COUNT(DISTINCT CASE WHEN visitor_id IS NOT NULL THEN visitor_id END) AS visitors
        FROM analytics_events
        WHERE name = 'page_view' AND path IS NOT NULL AND created_ts >= ?
        GROUP BY path
        ORDER BY views DESC
        LIMIT 12
        """,
        (start,),
    ).fetchall()
    top_pages = [
        {
            "path": row["path"],
            "views": int(row["views"]),
            "visitors": int(row["visitors"] or 0),
        }
        for row in page_rows
    ]

    return {
        "range_days": days,
        "generated_at": db.now_iso(),
        "tracking_enabled": bool(config.ANALYTICS_ENABLED),
        "visitors": {
            "unique": visitors,
            "page_views": page_views,
            "landing_views": landing_views,
            "signup_cta_clicks": int(event_counts.get("cta_click", 0)),
        },
        "funnel": {
            "signups": signups,
            "verified": verified,
            "tried_generation": tried,
            "generated": generated,
            "paid": paid,
            "gross_revenue_cents": gross_revenue_cents,
            "revenue_cents": revenue_cents,
            "refunded_cents": refunded_cents,
            "signup_to_generated_pct": _pct(generated, signups),
            "generated_to_paid_pct": _pct(paid, generated),
            "signup_to_paid_pct": _pct(paid, signups),
            "visitor_to_signup_pct": _pct(signups, visitors),
        },
        "events": dict(sorted(event_counts.items(), key=lambda item: -item[1])),
        "daily": [daily[day] for day in days_list],
        "sources": sources,
        "top_pages": top_pages,
    }
