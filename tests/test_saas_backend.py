"""Backend integration checks for the 8image SaaS layer.

Run: .\\venv\\Scripts\\python.exe tests\\test_saas_backend.py

Uses an isolated temporary DATA_DIR. Kie.ai upload/createTask/recordInfo/stream,
Stripe and email sending are mocked; no real money, images or emails are sent.
"""

import base64
import contextlib
import hashlib
import hmac
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.parse import parse_qs, unquote, urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
TMP_DATA = tempfile.mkdtemp(prefix="8image-test-")
os.environ["DATA_DIR"] = TMP_DATA
os.environ["DISABLE_WORKER"] = "1"
os.environ["POLL_INTERVAL_SECONDS"] = "0.08"
os.environ["GENERATION_TIMEOUT_SECONDS"] = "30"
os.environ["MAX_ACTIVE_PER_USER"] = "2"

from PIL import Image  # noqa: E402

import app as app_module  # noqa: E402
import auth  # noqa: E402
import billing  # noqa: E402
import config  # noqa: E402
import db  # noqa: E402
import generation  # noqa: E402
import kie_service  # noqa: E402
import captcha  # noqa: E402
import moderation  # noqa: E402
import rate_limit  # noqa: E402
import two_factor  # noqa: E402

# The test harness must never point at the production database, even when the
# checkout has a .env file with DATA_DIR configured.
assert config.DATA_DIR == TMP_DATA, f"tests resolved DATA_DIR={config.DATA_DIR!r}"


def make_png(color=(120, 60, 30), size=(64, 48)):
    img = Image.new("RGB", size, color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def make_jpeg(color=(90, 140, 60), size=(320, 200)):
    img = Image.new("RGB", size, color)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def make_gradient_png(size=(400, 300)):
    """Non-uniform PNG so crop/rotate/tilt renders are visibly distinguishable."""
    width, height = size
    img = Image.new("RGB", size)
    px = img.load()
    denom_x = max(1, width - 1)
    denom_y = max(1, height - 1)
    denom_sum = max(1, (width - 1) + (height - 1))
    for y in range(height):
        for x in range(width):
            px[x, y] = (
                (x * 255) // denom_x,
                (y * 255) // denom_y,
                ((x + y) * 255) // denom_sum,
            )
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def make_heic(color=(30, 90, 160), size=(64, 48)):
    img = Image.new("RGB", size, color)
    buf = io.BytesIO()
    img.save(buf, format="HEIF", quality=80)
    return buf.getvalue()


PNG_BYTES = make_png()
DEVICE_TOKEN = "a" * 32
HEIC_BYTES = None
if generation.HEIF_SUPPORTED:
    try:
        HEIC_BYTES = make_heic()
    except Exception:  # pragma: no cover
        HEIC_BYTES = None


class FakeStream:
    """Minimal stand-in for a streaming requests.Response."""

    def __init__(self, data: bytes):
        self._data = data
        self.status_code = 200
        self.headers = {"Content-Length": str(len(data))}
        self.closed = False

    @property
    def content(self):
        return self._data

    def iter_content(self, chunk_size=256 * 1024):
        for offset in range(0, len(self._data), chunk_size):
            yield self._data[offset : offset + chunk_size]

    def close(self):
        self.closed = True


class SaasBackendTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = app_module.app
        cls.app.config["TESTING"] = True
        # Keep shared rate-limit buckets from interfering with independent tests.
        auth.SIGNUP_LIMIT = 10000
        auth.RESET_REQUEST_IP_LIMIT = 10000
        auth.RESET_REQUEST_EMAIL_LIMIT = 10000
        config.SIGNUPS_PER_IP_LIMIT = 10000
        config.SIGNUPS_PER_DEVICE_LIMIT = 10000
        config.SIGNUPS_PER_SUBNET_DAILY_LIMIT = 10000
        config.FREE_TRIAL_IP_LIMIT = 10000
        config.FREE_TRIAL_DEVICE_LIMIT = 10000
        config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT = 10000
        config.DEVICE_TRIAL_BLOCK_SIGNUP = False
        generation.worker.start()
        cls.client = cls.app.test_client()

    @classmethod
    def tearDownClass(cls):
        generation.worker.stop()
        shutil.rmtree(TMP_DATA, ignore_errors=True)

    # ── helpers ───────────────────────────────────────────────────────
    def csrf(self, client=None):
        client = client or self.client
        r = client.get("/api/auth/me")
        self.assertEqual(r.status_code, 200)
        return r.get_json()["csrf_token"]

    def headers(self, client=None):
        return {"X-CSRF-Token": self.csrf(client)}

    def register(
        self,
        email,
        password="Passw0rd!",
        name="Test",
        client=None,
        device_token=DEVICE_TOKEN,
        **extra,
    ):
        client = client or self.client
        payload = {
            "email": email,
            "password": password,
            "name": name,
            "device_token": device_token,
            **extra,
        }
        r = client.post(
            "/api/auth/register",
            json=payload,
            headers={"X-CSRF-Token": self.csrf(client)},
        )
        self.assertEqual(r.status_code, 201, r.get_json())
        return r.get_json()

    def logout(self, client=None):
        client = client or self.client
        client.post("/api/auth/logout", headers=self.headers(client))

    def login(self, email, password="Passw0rd!", client=None):
        client = client or self.client
        r = client.post(
            "/api/auth/login",
            json={"email": email, "password": password},
            headers={"X-CSRF-Token": self.csrf(client)},
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def login_admin(self, client=None):
        email, password = config.admin_credentials()
        return self.login(email, password, client=client)

    def enhance(
        self,
        watermark="off",
        raw=PNG_BYTES,
        filename="photo.png",
        client=None,
        device_token=DEVICE_TOKEN,
        idempotency_key=None,
    ):
        client = client or self.client
        data = {"image": (io.BytesIO(raw), filename), "watermark": watermark}
        if device_token is not None:
            data["device_token"] = device_token
        if idempotency_key is not None:
            data["idempotency_key"] = idempotency_key
        return client.post(
            "/api/enhance",
            data=data,
            headers=self.headers(client),
            content_type="multipart/form-data",
        )

    def add_paid_purchase(self, user_id, *, amount_cents=500, tokens=15, refunded_cents=0):
        ts = time.time()
        with db.db_connection() as conn:
            conn.execute(
                """
                INSERT INTO purchases
                    (user_id, stripe_session_id, pack_id, amount_cents, tokens,
                     currency, status, refunded_cents, created_at, created_ts,
                     paid_at, paid_ts)
                VALUES (?, ?, 'pack_5', ?, ?, 'usd', ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    f"cs_showcase_{user_id}_{ts}_{time.time_ns()}",
                    amount_cents,
                    tokens,
                    "refunded" if refunded_cents >= amount_cents else "paid",
                    refunded_cents,
                    db.now_iso(ts),
                    ts,
                    db.now_iso(ts),
                    ts,
                ),
            )

    def wait_generation(self, gen_id, timeout=10, client=None):
        client = client or self.client
        deadline = time.time() + timeout
        while time.time() < deadline:
            r = client.get(f"/api/generations/{gen_id}")
            self.assertEqual(r.status_code, 200)
            gen = r.get_json()["generation"]
            if gen["status"] in ("success", "failed"):
                return gen
            time.sleep(0.08)
        self.fail("generation did not finish in time")

    @contextlib.contextmanager
    def mock_kie(self, result_bytes=PNG_BYTES):
        """Replace all Kie network calls with in-memory fakes."""
        calls = {
            "uploads": 0,
            "creates": 0,
            "streams": 0,
            "last_upload": None,
        }
        state = {
            "create_error": None,
            "state": "success",
            "result_bytes": result_bytes,
            "stream_error": None,
            "fail_msg": "safety filter",
        }

        def fake_upload(raw, mime, ext, api_key=None):
            calls["uploads"] += 1
            calls["last_upload"] = (raw, mime, ext)
            return "https://kie.test/input.png"

        def fake_create(image_url, api_key=None):
            calls["creates"] += 1
            if state["create_error"] is not None:
                raise state["create_error"]
            return f"task-{calls['creates']}-{int(time.time() * 1000)}"

        def fake_get_task(task_id, api_key=None):
            if state["state"] == "fail":
                return {"state": "fail", "failMsg": state["fail_msg"], "creditsConsumed": 0}
            return {
                "state": "success",
                "resultJson": json.dumps(
                    {"resultUrls": [f"https://kie.test/results/{task_id}.png"]}
                ),
                "creditsConsumed": 18,
            }

        def fake_stream(url):
            calls["streams"] += 1
            if state["stream_error"] is not None:
                raise state["stream_error"]
            return FakeStream(state["result_bytes"])

        orig = (
            kie_service.upload_image,
            kie_service.create_task,
            kie_service.get_task,
            kie_service.stream_result,
            kie_service.download_result,
        )
        kie_service.upload_image = fake_upload
        kie_service.create_task = fake_create
        kie_service.get_task = fake_get_task
        kie_service.stream_result = fake_stream
        kie_service.download_result = lambda url: state["result_bytes"]
        generation._result_url_cache.clear()
        try:
            yield calls, state
        finally:
            (
                kie_service.upload_image,
                kie_service.create_task,
                kie_service.get_task,
                kie_service.stream_result,
                kie_service.download_result,
            ) = orig
            generation._result_url_cache.clear()

    @contextlib.contextmanager
    def patched_attr(self, target, name, value):
        old = getattr(target, name)
        setattr(target, name, value)
        try:
            yield
        finally:
            setattr(target, name, old)

    @contextlib.contextmanager
    def isolated_media_env(self, prefix="8image-cleanup-", *, init_db=True):
        """Isolated temp DB (+ MEDIA_DIR) for cleanup/migration tests.

        The global worker thread keeps running against the real test DB, so
        tests that call worker internals must not use this helper; cleanup
        helpers that accept an explicit connection can safely run here.
        """
        tmpdir = tempfile.mkdtemp(prefix=prefix)
        old_media = config.MEDIA_DIR
        db_path = os.path.join(tmpdir, "test.db")
        config.MEDIA_DIR = os.path.join(tmpdir, "media")
        conn = None
        try:
            if init_db:
                db.init_db(db_path)
                conn = db.connect(db_path)
            # The cleanup helpers also unlink landing rows through the
            # request-scoped db.get_db(); give them an app context so those
            # no-op lookups target the real test DB instead of logging errors.
            with self.app.app_context():
                yield conn, tmpdir
        finally:
            if conn is not None:
                conn.close()
            config.MEDIA_DIR = old_media
            shutil.rmtree(tmpdir, ignore_errors=True)

    def insert_showcase_entry(
        self,
        conn,
        entry_id,
        *,
        status="published",
        created_ts=None,
        files=True,
    ):
        """Insert a public-gallery row and optionally create its media files.

        Callers must use it with an isolated DB where ``config.MEDIA_DIR``
        points at that DB's media root.
        """
        ts = time.time() if created_ts is None else float(created_ts)
        dir_path = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
        before_rel = f"showcase/{entry_id}/before.png"
        after_rel = f"showcase/{entry_id}/after.png"
        master_rel = f"showcase/{entry_id}/after-master.png"
        if files:
            os.makedirs(dir_path, exist_ok=True)
            for name, color in (
                ("before.png", (10, 20, 30)),
                ("after.png", (90, 120, 150)),
                ("after-master.png", (90, 120, 150)),
            ):
                with open(os.path.join(dir_path, name), "wb") as fh:
                    fh.write(make_png(color=color, size=(32, 24)))
        published = status == "published"
        with db.transaction(conn):
            conn.execute(
                """
                INSERT INTO showcase_entries
                    (id, user_id, generation_id, status, display_name, caption,
                     featured, sort_order, is_admin,
                     before_full_path, after_full_path, after_master_path,
                     before_width, before_height, after_width, after_height,
                     created_at, created_ts, published_at, published_ts,
                     updated_at, updated_ts)
                VALUES (?, NULL, ?, ?, ?, '', 0, 0, 0, ?, ?, ?, 32, 24, 32, 24,
                        ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry_id,
                    f"gen-{entry_id}",
                    status,
                    f"Entry {entry_id}",
                    before_rel,
                    after_rel,
                    master_rel,
                    db.now_iso(ts),
                    ts,
                    db.now_iso(ts) if published else None,
                    ts if published else None,
                    db.now_iso(ts),
                    ts,
                ),
            )
        return dir_path

    # ── configuration ─────────────────────────────────────────────────
    def test_config_saas_mode_packs_and_retention(self):
        self.assertTrue(hasattr(config, "SAAS_MODE"))
        self.assertFalse(hasattr(config, "AUTO_SHUTDOWN_DEFAULT"))
        self.assertFalse(hasattr(config, "GENERATIONS_DIR"))
        self.assertEqual(config.HISTORY_RETENTION_DAYS, 14)
        self.assertEqual(config.KIE_MEDIA_RETENTION_DAYS, 14)
        self.assertEqual(
            [(p["amount_usd"], p["tokens"]) for p in config.topup_packs()],
            [(1, 2), (5, 15), (10, 40), (20, 90), (50, 250), (200, 1200)],
        )
        self.assertEqual(config.get_pack("pack_1")["tokens"], 2)
        self.assertEqual(config.get_pack("pack_1")["label"], "Trial")
        self.assertEqual(config.get_pack("pack_200")["tokens"], 1200)

    # ── auth & CSRF ───────────────────────────────────────────────────
    def test_csrf_required(self):
        self.logout()
        r = self.client.post(
            "/api/auth/register", json={"email": "x@y.com", "password": "Passw0rd!"}
        )
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.get_json()["code"], "csrf_failed")

    def test_register_login_logout_and_me(self):
        self.logout()
        data = self.register("alice@example.com", name="Alice")
        self.assertEqual(data["user"]["email"], "alice@example.com")
        self.assertEqual(data["user"]["free_generations_remaining"], 2)
        self.assertEqual(data["user"]["token_balance"], 0)
        self.assertFalse(data["user"]["is_admin"])
        self.assertEqual(data["history_retention_days"], 14)
        self.assertEqual(data["image_retention_days"], 14)
        self.assertNotIn("token_price_cents", data)
        self.assertEqual(len(data["token_packs"]), 6)
        # Duplicate registration
        r = self.client.post(
            "/api/auth/register",
            json={"email": "alice@example.com", "password": "Passw0rd!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 409)
        # Logout then wrong password
        self.logout()
        r = self.client.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "wrong-password"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 401)
        data = self.login("alice@example.com")
        self.assertEqual(data["user"]["email"], "alice@example.com")

    def test_public_pack_catalog_has_no_internal_economics(self):
        self.logout()
        data = self.register("catalog@example.com")
        expected = {
            "pack_1": (2, 0.5, 0),
            "pack_5": (15, 0.3333, 33),
            "pack_10": (40, 0.25, 50),
            "pack_20": (90, 0.2222, 56),
            "pack_50": (250, 0.2, 60),
            "pack_200": (1200, 0.1667, 67),
        }
        packs = {p["id"]: p for p in data["token_packs"]}
        self.assertEqual(set(packs), set(expected))
        internal_keys = {
            "kie_cost_usd",
            "gross_profit_usd",
            "gross_margin_pct",
            "stripe_fee_usd",
            "net_profit_usd",
            "after_stripe_margin_pct",
            "kie_cost_per_image_usd",
        }
        for pack_id, (tokens, unit_price, savings) in expected.items():
            pack = packs[pack_id]
            self.assertEqual(pack["tokens"], tokens)
            self.assertAlmostEqual(pack["unit_price_usd"], unit_price, places=4)
            self.assertEqual(pack["savings_pct"], savings)
            self.assertTrue(internal_keys.isdisjoint(pack.keys()), pack.keys())
        self.assertEqual(packs["pack_50"]["badge"], "Most popular")
        self.assertEqual(packs["pack_200"]["badge"], "Lowest per image")
        overview = self.client.get("/api/billing/overview").get_json()
        self.assertEqual([p["tokens"] for p in overview["packs"]], [2, 15, 40, 90, 250, 1200])
        self.assertNotIn("token_price_cents", overview)
        for pack in overview["packs"]:
            self.assertTrue(internal_keys.isdisjoint(pack.keys()))

    # ── admin spoofing / access control ───────────────────────────────
    def test_admin_spoofing_is_blocked_and_admin_guard_holds(self):
        self.logout()
        admin_email, admin_password = config.admin_credentials()

        # The configured admin address cannot be self-registered.
        r = self.client.post(
            "/api/auth/register",
            json={"email": admin_email, "password": "Passw0rd!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.get_json()["code"], "email_unavailable")

        # Internal OAuth placeholder addresses cannot be self-registered.
        r = self.client.post(
            "/api/auth/register",
            json={"email": "instagram_12345@oauth.local", "password": "Passw0rd!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.get_json()["code"], "email_unavailable")

        # Mass-assignment fields are ignored; only the server controls the role.
        data = self.register(
            "spoof@example.com",
            is_admin=True,
            role="admin",
            unlimited_tokens=True,
            token_balance=99999,
            free_generations_remaining=99,
        )
        self.assertFalse(data["user"]["is_admin"])
        self.assertFalse(data["user"]["unlimited_tokens"])
        self.assertEqual(data["user"]["token_balance"], 0)
        self.assertEqual(data["user"]["free_generations_remaining"], config.FREE_GENERATIONS)
        me = data["user"]

        # Even a signed session containing is_admin/role flags grants nothing.
        with self.client.session_transaction() as sess:
            sess["is_admin"] = True
            sess["role"] = "admin"
        me_after = self.client.get("/api/auth/me").get_json()["user"]
        self.assertFalse(me_after["is_admin"])

        for path in (
            "/api/admin/stats",
            "/api/admin/users",
            "/api/admin/generations",
            "/api/admin/purchases",
            f"/api/admin/users/{me['id']}/transactions",
        ):
            r = self.client.get(path)
            self.assertEqual(r.status_code, 403, f"{path} should be admin-only")
            self.assertEqual(r.get_json()["code"], "forbidden")
        r = self.client.post(
            f"/api/admin/users/{me['id']}/tokens",
            json={"delta": 1000},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 403)
        r = self.client.post(
            f"/api/admin/users/{me['id']}/status",
            json={"is_active": False},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 403)
        # The non-admin account is still active.
        self.assertTrue(self.client.get("/api/auth/me").get_json()["user"]["is_active"])

        # A forged/unsigned session cookie is ignored entirely.
        forged = self.app.test_client()
        forged.set_cookie(
            "8image_session",
            "eyJ1c2VyX2lkIjoxLCJzdjoxfQ.forged.signature",
            domain="localhost",
        )
        self.assertEqual(forged.get("/api/admin/stats").status_code, 401)
        self.assertIsNone(forged.get("/api/auth/me").get_json()["user"])

        # OAuth can never auto-link into the admin account by verified email.
        with self.assertRaises(auth.OAuthError):
            auth._provision_oauth_user(
                {
                    "provider": "google",
                    "provider_user_id": "evil-admin-google",
                    "email": admin_email,
                    "email_is_real": True,
                    "name": "Evil Admin",
                    "avatar_url": None,
                    "username": "evil",
                }
            )
        conn = db.connect()
        try:
            linked = conn.execute(
                "SELECT COUNT(*) AS c FROM oauth_accounts WHERE provider_user_id = ?",
                ("evil-admin-google",),
            ).fetchone()["c"]
            self.assertEqual(linked, 0)
            admin_row = db.get_user_by_email(conn, admin_email)
            self.assertEqual(admin_row["email"], admin_email)
            self.assertTrue(admin_row["is_admin"])
        finally:
            conn.close()

        # Legitimate admin login still works and reaches /api/admin.
        self.logout()
        self.login_admin()
        self.assertEqual(self.client.get("/api/admin/stats").status_code, 200)
        self.assertEqual(self.client.get("/api/admin/users").status_code, 200)
        # Admin password changed in .env invalidates old admin sessions.
        self.assertTrue(admin_password)

    def test_admin_stats_margins_user_management_and_ledger(self):
        self.logout()
        self.register("margins@example.com", name="Margin User")
        self.logout()
        self.login_admin()

        stats = self.client.get("/api/admin/stats").get_json()
        rev = stats["revenue"]
        self.assertEqual(
            rev["image_storage"], "temporary_full_res_14_days_plus_showcase"
        )
        self.assertEqual(rev["image_retention_days"], 14)
        self.assertNotIn("token_price_cents", rev)
        self.assertNotIn("markup_multiplier", rev)
        self.assertAlmostEqual(rev["kie_cost_per_image_usd"], 0.09, places=4)

        expected = {
            1: {
                "tokens": 2,
                "unit_price_usd": 0.5,
                "kie_cost_usd": 0.18,
                "gross_profit_usd": 0.82,
                "gross_margin_pct": 82.0,
                "stripe_fee_usd": 0.33,
                "net_revenue_usd": 0.67,
                "net_profit_usd": 0.49,
                "after_stripe_margin_pct": 49.1,
                "after_stripe_of_net_pct": 73.2,
                "savings_pct": 0,
            },
            5: {
                "tokens": 15,
                "unit_price_usd": 0.3333,
                "kie_cost_usd": 1.35,
                "gross_profit_usd": 3.65,
                "gross_margin_pct": 73.0,
                "stripe_fee_usd": 0.45,
                "net_revenue_usd": 4.56,
                "net_profit_usd": 3.21,
                "after_stripe_margin_pct": 64.1,
                "after_stripe_of_net_pct": 70.4,
                "savings_pct": 33,
            },
            10: {
                "tokens": 40,
                "unit_price_usd": 0.25,
                "kie_cost_usd": 3.6,
                "gross_profit_usd": 6.4,
                "gross_margin_pct": 64.0,
                "stripe_fee_usd": 0.59,
                "net_revenue_usd": 9.41,
                "net_profit_usd": 5.81,
                "after_stripe_margin_pct": 58.1,
                "after_stripe_of_net_pct": 61.7,
                "savings_pct": 50,
            },
            20: {
                "tokens": 90,
                "unit_price_usd": 0.2222,
                "kie_cost_usd": 8.1,
                "gross_profit_usd": 11.9,
                "gross_margin_pct": 59.5,
                "stripe_fee_usd": 0.88,
                "net_revenue_usd": 19.12,
                "net_profit_usd": 11.02,
                "after_stripe_margin_pct": 55.1,
                "after_stripe_of_net_pct": 57.6,
                "savings_pct": 56,
            },
            50: {
                "tokens": 250,
                "unit_price_usd": 0.2,
                "kie_cost_usd": 22.5,
                "gross_profit_usd": 27.5,
                "gross_margin_pct": 55.0,
                "stripe_fee_usd": 1.75,
                "net_revenue_usd": 48.25,
                "net_profit_usd": 25.75,
                "after_stripe_margin_pct": 51.5,
                "after_stripe_of_net_pct": 53.4,
                "savings_pct": 60,
            },
            200: {
                "tokens": 1200,
                "unit_price_usd": 0.1667,
                "kie_cost_usd": 108.0,
                "gross_profit_usd": 92.0,
                "gross_margin_pct": 46.0,
                "stripe_fee_usd": 6.1,
                "net_revenue_usd": 193.9,
                "net_profit_usd": 85.9,
                "after_stripe_margin_pct": 43.0,
                "after_stripe_of_net_pct": 44.3,
                "savings_pct": 67,
            },
        }
        packs = {p["amount_usd"]: p for p in rev["packs"]}
        self.assertEqual(set(packs), set(expected))
        for amount, fields in expected.items():
            pack = packs[amount]
            self.assertGreater(pack["net_profit_usd"], 0)
            for key, value in fields.items():
                if key in ("tokens", "savings_pct"):
                    self.assertEqual(pack[key], value, f"{amount} {key}")
                else:
                    self.assertAlmostEqual(pack[key], value, places=3, msg=f"{amount} {key}")

        users = self.client.get("/api/admin/users?q=margins@example.com").get_json()
        self.assertEqual(users["total"], 1)
        target = users["users"][0]
        self.assertFalse(target["is_admin"])
        self.assertEqual(target["providers"], ["password"])
        r = self.client.post(
            f"/api/admin/users/{target['id']}/tokens",
            json={"delta": 5, "reason": "goodwill"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["user"]["token_balance"], 5)
        r = self.client.post(
            f"/api/admin/users/{target['id']}/tokens",
            json={"delta": -9},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 400)

        ledger = self.client.get(
            f"/api/admin/users/{target['id']}/transactions?limit=25&page=1"
        ).get_json()
        self.assertEqual(ledger["total"], 1)
        self.assertEqual(ledger["transactions"][0]["delta"], 5)
        self.assertEqual(ledger["transactions"][0]["type"], "admin_credit")
        self.assertEqual(ledger["transactions"][0]["reason"], "goodwill")
        self.assertEqual(ledger["transactions"][0]["balance_after"], 5)

        # Disable then enable; disabled users cannot sign in, and an old copied
        # session cookie must not come back to life after re-enabling.
        user_c = self.app.test_client()
        self.login("margins@example.com", client=user_c)
        old_cookie = user_c.get_cookie("8image_session").value
        self.assertTrue(old_cookie)
        r = self.client.post(
            f"/api/admin/users/{target['id']}/status",
            json={"is_active": False},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.get_json()["user"]["is_active"])
        self.assertIsNone(user_c.get("/api/auth/me").get_json()["user"])
        self.logout()
        r = self.client.post(
            "/api/auth/login",
            json={"email": "margins@example.com", "password": "Passw0rd!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 403)
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{target['id']}/status",
            json={"is_active": True},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200)
        stale = self.app.test_client()
        stale.set_cookie("8image_session", old_cookie, domain="localhost")
        self.assertIsNone(stale.get("/api/auth/me").get_json()["user"])

        # The user's own ledger shows the same admin credit.
        self.logout()
        self.login("margins@example.com")
        own = self.client.get("/api/billing/transactions").get_json()
        self.assertEqual(own["total"], 1)
        self.assertEqual(own["items"][0]["delta"], 5)
        self.assertEqual(own["items"][0]["balance_after"], 5)

    # ── generation pipeline: no local images, retention, refunds ─────
    def test_generation_quota_watermark_refund_and_no_local_image_storage(self):
        self.logout()
        self.register("gen@example.com")

        with self.mock_kie() as (calls, state):
            # Free trial forces watermark even when the client asks for off.
            r = self.enhance(watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            body = r.get_json()
            self.assertEqual(body["generation"]["mode"], "free")
            self.assertEqual(body["generation"]["watermark"], True)
            self.assertEqual(body["user"]["free_generations_remaining"], 1)
            gen = self.wait_generation(body["generation"]["id"])
            self.assertEqual(gen["status"], "success", gen)
            self.assertTrue(gen["file_available"])
            self.assertTrue(gen["watermark"])
            self.assertIsNotNone(gen["expires_at"])
            self.assertGreaterEqual(calls["uploads"], 1)

            # Free-trial uploads are not retained at full resolution: only the
            # Kie task ID and metadata remain after the worker submits it.
            conn = db.connect()
            try:
                row = conn.execute(
                    "SELECT * FROM generations WHERE id = ?", (gen["id"],)
                ).fetchone()
                self.assertTrue(row["task_id"])
                self.assertIsNone(row["file_name"])
                self.assertIsNone(row["output_url"])
                self.assertIsNone(row["input_url"])
                self.assertIsNone(row["file_size"])
                self.assertIsNone(row["original_media_path"])
                self.assertIsNone(row["result_media_path"])
            finally:
                conn.close()
            self.assertFalse(os.path.exists(config.LEGACY_GENERATIONS_DIR))
            image_exts = (".png", ".jpg", ".jpeg", ".webp", ".heic", ".tmp")
            self.assertEqual(
                [name for name in os.listdir(TMP_DATA) if name.lower().endswith(image_exts)],
                [],
            )

            # Authenticated download streams from Kie and watermarks on the fly.
            f = self.client.get(gen["download_url"])
            self.assertEqual(f.status_code, 200)
            self.assertEqual(f.mimetype, "image/png")
            self.assertIn("attachment", f.headers.get("Content-Disposition", ""))
            self.assertNotEqual(f.data, PNG_BYTES)
            self.assertTrue(f.data.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertTrue(f.headers.get("Cache-Control", "").startswith("private"))
            self.assertGreaterEqual(calls["streams"], 1)
            # Plain image view streams too and is never cached publicly.
            view = self.client.get(gen["file_url"])
            self.assertEqual(view.status_code, 200)
            self.assertEqual(view.data, f.data)

            # History contains the generation with 14-day retention.
            hist = self.client.get("/api/history").get_json()
            self.assertEqual(hist["total"], 1)
            self.assertEqual(hist["items"][0]["id"], gen["id"])
            self.assertEqual(hist["retention_days"], 14)

            # Other users cannot view or fetch it.
            other = self.app.test_client()
            self.register("other-gen@example.com", client=other)
            self.assertEqual(other.get(f"/api/generations/{gen['id']}").status_code, 404)
            self.assertEqual(other.get(f"/api/generations/{gen['id']}/file").status_code, 404)
            self.assertEqual(other.get("/api/history").get_json()["total"], 0)

            # Exhaust the remaining free generation, then quota blocks.
            self.logout()
            self.login("gen@example.com")
            for _ in range(1):
                r = self.enhance()
                self.assertEqual(r.status_code, 202, r.get_json())
                self.wait_generation(r.get_json()["generation"]["id"])
            r = self.enhance()
            self.assertEqual(r.status_code, 402, r.get_json())
            self.assertEqual(r.get_json()["code"], "insufficient_tokens")
            self.assertIn("from $1", r.get_json()["error"])

            # Admin adds 2 tokens -> paid mode; watermark is honoured.
            self.logout()
            self.login_admin()
            conn = db.connect()
            target = db.get_user_by_email(conn, "gen@example.com")
            conn.close()
            r = self.client.post(
                f"/api/admin/users/{target['id']}/tokens",
                json={"delta": 2, "reason": "test credit"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["user"]["token_balance"], 2)

            self.logout()
            self.login("gen@example.com")
            r = self.enhance(watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            body = r.get_json()
            self.assertEqual(body["generation"]["mode"], "paid")
            self.assertEqual(body["generation"]["watermark"], False)
            self.assertEqual(body["user"]["token_balance"], 1)
            gen2 = self.wait_generation(body["generation"]["id"])
            self.assertEqual(gen2["status"], "success")
            self.assertFalse(gen2["watermark"])
            # Paid generations keep the full-res original + raw 8K PNG for 14 days.
            conn = db.connect()
            try:
                paid_row = conn.execute(
                    "SELECT * FROM generations WHERE id = ?", (gen2["id"],)
                ).fetchone()
                self.assertTrue(paid_row["original_media_path"])
                self.assertTrue(paid_row["result_media_path"])
                self.assertGreater(paid_row["media_expires_ts"], time.time())
            finally:
                conn.close()
            self.assertTrue(
                os.path.isfile(
                    os.path.join(config.MEDIA_DIR, paid_row["original_media_path"])
                )
            )
            self.assertTrue(
                os.path.isfile(
                    os.path.join(config.MEDIA_DIR, paid_row["result_media_path"])
                )
            )
            f = self.client.get(gen2["download_url"])
            self.assertEqual(f.status_code, 200)
            self.assertEqual(f.data, PNG_BYTES)  # unwatermarked full-res master
            f.close()

            # A failure during background Kie submission refunds the token once.
            state["create_error"] = kie_service.KieError("bad input", code=422)
            r = self.enhance(watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            self.assertEqual(r.get_json()["user"]["token_balance"], 0)
            failed = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(failed["status"], "failed")
            self.assertTrue(failed["refunded"])
            self.assertIn("credit was restored", failed["error"].lower())
            self.assertEqual(
                self.client.get("/api/auth/me").get_json()["user"]["token_balance"], 1
            )
            # Failed submissions keep no temporary full-res files.
            self.assertFalse(
                os.path.isdir(
                    os.path.join(config.MEDIA_DIR, "temp", failed["id"])
                )
            )
            state["create_error"] = None

            # Worker-detected failure also refunds.
            state["state"] = "fail"
            r = self.enhance(watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            self.assertEqual(r.get_json()["user"]["token_balance"], 0)
            gen3 = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen3["status"], "failed")
            self.assertTrue(gen3["refunded"])
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["token_balance"], 1)
            state["state"] = "success"

            # Admin generations are free and unlimited.
            self.logout()
            self.login_admin()
            r = self.enhance(watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            body = r.get_json()
            self.assertEqual(body["generation"]["mode"], "admin")
            self.assertEqual(body["generation"]["watermark"], False)
            gen4 = self.wait_generation(body["generation"]["id"])
            self.assertEqual(gen4["status"], "success")
            self.assertTrue(gen4["file_available"])

            # After 14 days the image expires even if cleanup hasn't run yet.
            conn = db.connect()
            try:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE generations SET finished_ts = ?, file_expired = 0 WHERE id = ?",
                        (time.time() - 15 * 86400, gen2["id"]),
                    )
            finally:
                conn.close()
            self.logout()
            self.login("gen@example.com")
            detail = self.client.get(f"/api/generations/{gen2['id']}").get_json()["generation"]
            self.assertFalse(detail["file_available"])
            self.assertTrue(detail["file_expired"])
            r = self.client.get(f"/api/generations/{gen2['id']}/file")
            self.assertEqual(r.status_code, 410)
            self.assertEqual(r.get_json()["code"], "image_expired")
            hist = self.client.get("/api/history").get_json()
            ids = [item["id"] for item in hist["items"]]
            self.assertNotIn(gen2["id"], ids)
            self.assertIn(gen["id"], ids)

            generation.worker._cleanup_expired(force=True)
            conn = db.connect()
            try:
                expired_row = conn.execute(
                    "SELECT * FROM generations WHERE id = ?", (gen2["id"],)
                ).fetchone()
                self.assertEqual(expired_row["file_expired"], 1)
                self.assertIsNone(expired_row["original_media_path"])
                self.assertIsNone(expired_row["result_media_path"])
                # Accounting metadata is retained after image expiry.
                self.assertIsNotNone(
                    conn.execute(
                        "SELECT cost_usd FROM generations WHERE id = ?", (gen2["id"],)
                    ).fetchone()["cost_usd"]
                )
            finally:
                conn.close()
            self.assertFalse(
                os.path.isdir(os.path.join(config.MEDIA_DIR, "temp", gen2["id"]))
            )
            # Still no image files were written at any point.
            self.assertEqual(
                [name for name in os.listdir(TMP_DATA) if name.lower().endswith(image_exts)],
                [],
            )

    def test_rejects_bad_upload(self):
        self.logout()
        self.register("bad@example.com")
        r = self.enhance(raw=b"not an image", filename="bad.txt")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Unsupported image format", r.get_json()["error"])

    def test_enhance_raw_and_json_upload_transports(self):
        self.logout()
        self.register("transports@example.com")
        with self.mock_kie():
            raw_headers = self.headers()
            raw_headers.update(
                {
                    "Content-Type": "image/png",
                    "X-Watermark": "off",
                    "X-Device-Token": DEVICE_TOKEN,
                }
            )
            r = self.client.post(
                "/api/enhance?filename=raw-photo.png",
                data=PNG_BYTES,
                headers=raw_headers,
                content_type="image/png",
            )
            self.assertEqual(r.status_code, 202, r.get_json())
            gen1 = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen1["status"], "success", gen1)
            self.assertEqual(gen1["original_filename"], "raw-photo.png")
            self.assertTrue(gen1["watermark"])

            payload = {
                "image_base64": base64.b64encode(PNG_BYTES).decode("ascii"),
                "filename": "json-photo.png",
                "watermark": "off",
                "device_token": DEVICE_TOKEN,
                "idempotency_key": "json-transport-1",
            }
            r = self.client.post("/api/enhance", json=payload, headers=self.headers())
            self.assertEqual(r.status_code, 202, r.get_json())
            gen2 = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen2["status"], "success", gen2)
            self.assertTrue(gen2["watermark"])
            self.assertEqual(gen2["original_filename"], "json-photo.png")

            # Replaying the same JSON/key returns the same generation, no extra charge.
            r2 = self.client.post("/api/enhance", json=payload, headers=self.headers())
            self.assertEqual(r2.status_code, 202, r2.get_json())
            self.assertTrue(r2.get_json()["idempotent_replay"])
            self.assertEqual(r2.get_json()["generation"]["id"], gen2["id"])

            # Invalid base64 JSON is rejected cleanly.
            bad = dict(payload, image_base64="not-base64!", idempotency_key="json-bad")
            r = self.client.post("/api/enhance", json=bad, headers=self.headers())
            self.assertEqual(r.status_code, 400, r.get_json())

    def test_heic_upload_is_converted_and_processed(self):
        if not HEIC_BYTES:
            self.skipTest("HEIC fixture could not be generated on this machine")
        self.logout()
        self.register("heic@example.com")
        with self.mock_kie() as (calls, _state):
            r = self.enhance(raw=HEIC_BYTES, filename="iphone-photo.heic", watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen["status"], "success")
            uploaded, mime, ext = calls["last_upload"]
            self.assertEqual(mime, "image/png")
            self.assertEqual(ext, "png")
            self.assertTrue(uploaded.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertEqual(gen["original_filename"], "iphone-photo.heic")

    # ── password change, reset, session revocation ────────────────────
    def test_password_change_and_session_revocation(self):
        self.logout()
        self.register("security@example.com", password="OldPassw0rd!")
        client_a = self.app.test_client()
        client_b = self.app.test_client()
        self.login("security@example.com", "OldPassw0rd!", client=client_a)
        self.login("security@example.com", "OldPassw0rd!", client=client_b)
        self.assertEqual(
            client_b.get("/api/auth/me").get_json()["user"]["email"], "security@example.com"
        )

        # Wrong current password is rejected and does not change anything.
        r = client_a.post(
            "/api/auth/password",
            json={"current_password": "wrong-password", "new_password": "NewPassw0rd!"},
            headers=self.headers(client_a),
        )
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.get_json()["code"], "invalid_current_password")

        # Changing the password rotates the session version.
        r = client_a.post(
            "/api/auth/password",
            json={"current_password": "OldPassw0rd!", "new_password": "NewPassw0rd!"},
            headers=self.headers(client_a),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()["password_updated"])
        self.assertTrue(r.get_json()["user"]["has_password"])

        # This browser stays signed in; the other browser is signed out.
        self.assertEqual(
            client_a.get("/api/auth/me").get_json()["user"]["email"], "security@example.com"
        )
        self.assertIsNone(client_b.get("/api/auth/me").get_json()["user"])
        r = client_b.get("/api/history")
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.get_json()["code"], "auth_required")

        # Old password no longer works; new password does.
        client_c = self.app.test_client()
        r = client_c.post(
            "/api/auth/login",
            json={"email": "security@example.com", "password": "OldPassw0rd!"},
            headers={"X-CSRF-Token": self.csrf(client_c)},
        )
        self.assertEqual(r.status_code, 401)
        self.login("security@example.com", "NewPassw0rd!", client=client_b)

        # "Sign out other devices" invalidates client_b but keeps client_a alive.
        r = client_a.post("/api/auth/sessions/revoke", headers=self.headers(client_a))
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()["sessions_revoked"])
        self.assertEqual(
            client_a.get("/api/auth/me").get_json()["user"]["email"], "security@example.com"
        )
        self.assertIsNone(client_b.get("/api/auth/me").get_json()["user"])

    def test_password_reset_email_flow(self):
        self.logout()
        self.register("reset-me@example.com", password="OldPassw0rd!")
        self.client.post("/api/auth/logout", headers=self.headers())

        sent = {}
        orig_send = auth.email_service.send_password_reset
        orig_enabled = config.EMAIL_ENABLED

        def fake_send(to_email, reset_url, expires_minutes):
            sent["to"] = to_email
            sent["url"] = reset_url
            sent["minutes"] = expires_minutes
            return True

        auth.email_service.send_password_reset = fake_send
        config.EMAIL_ENABLED = True
        try:
            r = self.client.post(
                "/api/auth/password/forgot",
                json={"email": "reset-me@example.com"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["ok"])
            self.assertTrue(r.get_json()["email_enabled"])
            self.assertEqual(sent["to"], "reset-me@example.com")
            self.assertEqual(sent["minutes"], config.PASSWORD_RESET_TTL_MINUTES)
            parsed = urlparse(sent["url"])
            token = parse_qs(parsed.query).get("token", [""])[0]
            self.assertTrue(token)
            self.assertTrue(sent["url"].endswith(f"/reset-password?token={token}"))

            # Unknown address returns the same generic response and sends nothing.
            sent.clear()
            r = self.client.post(
                "/api/auth/password/forgot",
                json={"email": "nobody@example.com"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200)
            self.assertTrue(r.get_json()["ok"])
            self.assertEqual(sent, {})

            # Weak password / bad token are rejected.
            r = self.client.post(
                "/api/auth/password/reset",
                json={"token": token, "new_password": "short"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "weak_password")
            r = self.client.post(
                "/api/auth/password/reset",
                json={"token": "not-a-real-token", "new_password": "NewPassw0rd!"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "invalid_token")

            # Valid token resets the password once.
            r = self.client.post(
                "/api/auth/password/reset",
                json={"token": token, "new_password": "NewPassw0rd!"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["ok"])
            # Reusing the same link fails.
            r = self.client.post(
                "/api/auth/password/reset",
                json={"token": token, "new_password": "AnotherPassw0rd!"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "invalid_token")

            # Old password fails; new password works.
            fresh = self.app.test_client()
            r = fresh.post(
                "/api/auth/login",
                json={"email": "reset-me@example.com", "password": "OldPassw0rd!"},
                headers={"X-CSRF-Token": self.csrf(fresh)},
            )
            self.assertIn(r.status_code, (401, 403))
            self.login("reset-me@example.com", "NewPassw0rd!", client=fresh)
        finally:
            auth.email_service.send_password_reset = orig_send
            config.EMAIL_ENABLED = orig_enabled

    # ── OAuth (mocked provider exchange) ──────────────────────────────
    def test_oauth_google_flow_state_and_admin_claim_block(self):
        self.logout()
        os.environ["GOOGLE_CLIENT_ID"] = "google-test-id"
        os.environ["GOOGLE_CLIENT_SECRET"] = "google-test-secret"
        try:
            r = self.client.post(
                "/api/auth/oauth/device",
                json={"device_token": DEVICE_TOKEN},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["tracked"])
            r = self.client.get("/api/auth/oauth/google/start?next=/history")
            self.assertEqual(r.status_code, 302)
            location = r.headers["Location"]
            self.assertIn("accounts.google.com", location)
            self.assertIn("state=", location)
            # Bad state rejected without creating a session.
            r = self.client.get("/api/auth/oauth/google/callback?code=abc&state=wrong")
            self.assertEqual(r.status_code, 302)
            self.assertIn("auth_error=", r.headers["Location"])

            # A provider profile claiming the admin email is rejected.
            r = self.client.get("/api/auth/oauth/google/start")
            state = parse_qs(urlparse(r.headers["Location"]).query)["state"][0]
            orig = auth._EXCHANGERS["google"]
            auth._EXCHANGERS["google"] = lambda code, uri, cid, secret: {
                "provider": "google",
                "provider_user_id": "evil-google-admin-claim",
                "email": config.admin_credentials()[0],
                "email_is_real": True,
                "name": "Evil",
                "avatar_url": None,
                "username": "evil",
            }
            try:
                r = self.client.get(f"/api/auth/oauth/google/callback?code=abc&state={state}")
                self.assertEqual(r.status_code, 302)
                self.assertIn("auth_error=", r.headers["Location"])
                message = unquote(r.headers["Location"].split("auth_error=")[1])
                self.assertIn("Admin accounts", message)
            finally:
                auth._EXCHANGERS["google"] = orig
            self.assertIsNone(self.client.get("/api/auth/me").get_json()["user"])
            conn = db.connect()
            try:
                count = conn.execute(
                    "SELECT COUNT(*) AS c FROM oauth_accounts WHERE provider_user_id = ?",
                    ("evil-google-admin-claim",),
                ).fetchone()["c"]
                self.assertEqual(count, 0)
            finally:
                conn.close()

            # Fresh state + mocked exchange for a normal user works.
            r = self.client.post(
                "/api/auth/oauth/device",
                json={"device_token": DEVICE_TOKEN},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = self.client.get("/api/auth/oauth/google/start?next=/history")
            state = parse_qs(urlparse(r.headers["Location"]).query)["state"][0]
            orig = auth._EXCHANGERS["google"]
            auth._EXCHANGERS["google"] = lambda code, uri, cid, secret: {
                "provider": "google",
                "provider_user_id": "google-999",
                "email": "oauth.user@example.com",
                "email_is_real": True,
                "name": "OAuth User",
                "avatar_url": "https://example.com/a.png",
                "username": "oauth.user",
            }
            try:
                r = self.client.get(f"/api/auth/oauth/google/callback?code=abc&state={state}")
                self.assertEqual(r.status_code, 302)
                self.assertEqual(r.headers["Location"], "/history")
            finally:
                auth._EXCHANGERS["google"] = orig
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["email"], "oauth.user@example.com")
            self.assertEqual(me["name"], "OAuth User")
            self.assertIn("google", me["oauth_providers"])
            self.assertFalse(me["has_password"])
            self.assertFalse(me["is_admin"])
            self.assertEqual(me["free_generations_remaining"], 2)
            conn = db.connect()
            try:
                row = db.get_user_by_email(conn, "oauth.user@example.com")
                self.assertEqual(row["signup_ip"], "127.0.0.1")
                self.assertEqual(row["signup_subnet"], "127.0.0.0/24")
                self.assertTrue(row["signup_device"])
                self.assertEqual(row["email_canonical"], "oauth.user@example.com")
            finally:
                conn.close()
        finally:
            os.environ.pop("GOOGLE_CLIENT_ID", None)
            os.environ.pop("GOOGLE_CLIENT_SECRET", None)

    def test_oauth_x_pkce_flow_and_provider_disable(self):
        self.logout()
        os.environ["X_CLIENT_ID"] = "x-test-id"
        os.environ["X_CLIENT_SECRET"] = "x-test-secret"
        old_disabled = config.OAUTH_DISABLED_PROVIDERS
        config.OAUTH_DISABLED_PROVIDERS = set()
        orig = auth._EXCHANGERS["x"]
        try:
            me = self.client.get("/api/auth/me").get_json()
            self.assertTrue(me["oauth"]["x"])

            r = self.client.get("/api/auth/oauth/x/start?next=/history")
            self.assertEqual(r.status_code, 302)
            location = r.headers["Location"]
            self.assertTrue(location.startswith("https://x.com/i/oauth2/authorize?"))
            query = parse_qs(urlparse(location).query)
            self.assertEqual(query["client_id"][0], "x-test-id")
            self.assertEqual(query["response_type"][0], "code")
            self.assertEqual(query["scope"][0], "tweet.read users.read users.email")
            self.assertEqual(query["code_challenge_method"][0], "S256")
            self.assertTrue(
                query["redirect_uri"][0].endswith("/api/auth/oauth/x/callback")
            )
            challenge = query["code_challenge"][0]
            self.assertGreaterEqual(len(challenge), 43)
            state = query["state"][0]

            seen = {}

            def fake_exchange(code, uri, cid, secret, code_verifier=None):
                seen.update(
                    code=code,
                    uri=uri,
                    cid=cid,
                    secret=secret,
                    verifier=code_verifier,
                )
                return {
                    "provider": "x",
                    "provider_user_id": "x-4242",
                    "email": "x.user@example.com",
                    "email_is_real": True,
                    "name": "X User",
                    "avatar_url": "https://example.com/x.png",
                    "username": "xuser",
                }

            auth._EXCHANGERS["x"] = fake_exchange
            r = self.client.get(f"/api/auth/oauth/x/callback?code=abc&state={state}")
            self.assertEqual(r.status_code, 302)
            self.assertEqual(r.headers["Location"], "/history")
            self.assertEqual(seen["code"], "abc")
            self.assertEqual(seen["cid"], "x-test-id")
            self.assertEqual(seen["secret"], "x-test-secret")
            self.assertTrue(seen["uri"].endswith("/api/auth/oauth/x/callback"))
            self.assertTrue(seen["verifier"])
            expected_challenge = (
                base64.urlsafe_b64encode(
                    hashlib.sha256(seen["verifier"].encode("ascii")).digest()
                )
                .rstrip(b"=")
                .decode("ascii")
            )
            self.assertEqual(expected_challenge, challenge)
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["email"], "x.user@example.com")
            self.assertEqual(me["name"], "X User")
            self.assertIn("x", me["oauth_providers"])
            self.assertFalse(me["has_password"])
            self.assertFalse(me["is_admin"])

            # A disabled provider disappears from /api/auth/me (so its button is
            # hidden) and cannot be started even though credentials remain set.
            self.logout()
            config.OAUTH_DISABLED_PROVIDERS = {"x"}
            me = self.client.get("/api/auth/me").get_json()
            self.assertFalse(me["oauth"]["x"])
            r = self.client.get("/api/auth/oauth/x/start")
            self.assertEqual(r.status_code, 302)
            self.assertIn("auth_error=", r.headers["Location"])
            message = unquote(r.headers["Location"].split("auth_error=")[1])
            self.assertIn("X sign-in is not configured yet", message)
        finally:
            auth._EXCHANGERS["x"] = orig
            config.OAUTH_DISABLED_PROVIDERS = old_disabled
            os.environ.pop("X_CLIENT_ID", None)
            os.environ.pop("X_CLIENT_SECRET", None)

    def test_oauth_x_exchange_and_placeholder_email(self):
        class FakeResponse:
            def __init__(self, payload=None, ok=True):
                self._payload = payload or {}
                self.ok = ok

            def json(self):
                return self._payload

        calls = {}
        orig_post = auth.requests.post
        orig_get = auth.requests.get
        try:
            def fake_post(url, auth=None, data=None, timeout=None, **kwargs):
                calls["post"] = {"url": url, "auth": auth, "data": data}
                return FakeResponse({"access_token": "x-access-token", "token_type": "bearer"})

            def fake_get(url, params=None, headers=None, timeout=None, **kwargs):
                calls["get"] = {"url": url, "params": params, "headers": headers}
                return FakeResponse(
                    {
                        "data": {
                            "id": "424242",
                            "username": "8thfloorhq",
                            "name": "8th Floor HQ",
                            "confirmed_email": "owner@example.com",
                            "profile_image_url": "https://pbs.twimg.com/profile.png",
                        }
                    }
                )

            auth.requests.post = fake_post
            auth.requests.get = fake_get
            profile = auth._exchange_x(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/x/callback",
                "x-client-id",
                "x-client-secret",
                code_verifier="pkce-verifier",
            )
            self.assertEqual(calls["post"]["url"], "https://api.x.com/2/oauth2/token")
            self.assertEqual(calls["post"]["auth"], ("x-client-id", "x-client-secret"))
            self.assertEqual(
                calls["post"]["data"],
                {
                    "code": "auth-code",
                    "grant_type": "authorization_code",
                    "redirect_uri": "https://image.8thfloorhq.com/api/auth/oauth/x/callback",
                    "code_verifier": "pkce-verifier",
                },
            )
            self.assertEqual(calls["get"]["url"], "https://api.x.com/2/users/me")
            self.assertEqual(
                calls["get"]["headers"], {"Authorization": "Bearer x-access-token"}
            )
            self.assertEqual(calls["get"]["params"]["user.fields"], "profile_image_url,confirmed_email")
            self.assertEqual(profile["provider"], "x")
            self.assertEqual(profile["provider_user_id"], "424242")
            self.assertEqual(profile["username"], "8thfloorhq")
            self.assertEqual(profile["email"], "owner@example.com")
            self.assertTrue(profile["email_is_real"])
            self.assertEqual(profile["avatar_url"], "https://pbs.twimg.com/profile.png")

            # X only returns confirmed_email for confirmed accounts; fall back
            # to a stable placeholder so login still works.
            auth.requests.get = lambda *a, **kw: FakeResponse(
                {"data": {"id": "424242", "username": "8thfloorhq"}}
            )
            fallback = auth._exchange_x(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/x/callback",
                "x-client-id",
                "x-client-secret",
                code_verifier="pkce-verifier",
            )
            self.assertEqual(fallback["email"], "x_424242@oauth.local")
            self.assertFalse(fallback["email_is_real"])
            self.assertEqual(fallback["name"], "8thfloorhq")

            with self.assertRaises(auth.OAuthError):
                auth._exchange_x(
                    "auth-code",
                    "https://image.8thfloorhq.com/api/auth/oauth/x/callback",
                    "x-client-id",
                    "x-client-secret",
                )
        finally:
            auth.requests.post = orig_post
            auth.requests.get = orig_get

    def test_oauth_tiktok_flow_and_provider_disable(self):
        self.logout()
        os.environ["TIKTOK_CLIENT_KEY"] = "tt-client-key"
        os.environ["TIKTOK_CLIENT_SECRET"] = "tt-client-secret"
        old_disabled = config.OAUTH_DISABLED_PROVIDERS
        config.OAUTH_DISABLED_PROVIDERS = set()
        orig = auth._EXCHANGERS["tiktok"]
        try:
            me = self.client.get("/api/auth/me").get_json()
            self.assertTrue(me["oauth"]["tiktok"])

            r = self.client.get("/api/auth/oauth/tiktok/start?next=/history")
            self.assertEqual(r.status_code, 302)
            location = r.headers["Location"]
            self.assertTrue(location.startswith("https://www.tiktok.com/v2/auth/authorize/?"))
            query = parse_qs(urlparse(location).query)
            self.assertEqual(query["client_key"][0], "tt-client-key")
            self.assertEqual(query["response_type"][0], "code")
            self.assertEqual(query["scope"][0], "user.info.basic")
            self.assertEqual(query["disable_auto_auth"][0], "1")
            self.assertTrue(
                query["redirect_uri"][0].endswith("/api/auth/oauth/tiktok/callback")
            )
            self.assertEqual(query["code_challenge_method"][0], "S256")
            challenge = query["code_challenge"][0]
            self.assertEqual(len(challenge), 64)
            self.assertRegex(challenge, r"^[0-9a-f]{64}$")
            state = query["state"][0]

            seen = {}

            def fake_exchange(code, uri, cid, secret, code_verifier=None):
                seen.update(
                    code=code, uri=uri, cid=cid, secret=secret, verifier=code_verifier
                )
                return {
                    "provider": "tiktok",
                    "provider_user_id": "tt-open-id-4242",
                    "email": "tiktok_tt-open-id-4242@oauth.local",
                    "email_is_real": False,
                    "name": "TikTok Creator",
                    "avatar_url": "https://p16.tiktokcdn.com/avatar.jpeg",
                    "username": "TikTok Creator",
                }

            auth._EXCHANGERS["tiktok"] = fake_exchange
            r = self.client.get(f"/api/auth/oauth/tiktok/callback?code=abc&state={state}")
            self.assertEqual(r.status_code, 302)
            self.assertEqual(r.headers["Location"], "/history")
            self.assertEqual(seen["code"], "abc")
            self.assertEqual(seen["cid"], "tt-client-key")
            self.assertEqual(seen["secret"], "tt-client-secret")
            self.assertTrue(seen["uri"].endswith("/api/auth/oauth/tiktok/callback"))
            self.assertTrue(seen["verifier"])
            self.assertEqual(
                hashlib.sha256(seen["verifier"].encode("ascii")).hexdigest(), challenge
            )
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["email"], "tiktok_tt-open-id-4242@oauth.local")
            self.assertEqual(me["name"], "TikTok Creator")
            self.assertIn("tiktok", me["oauth_providers"])
            self.assertFalse(me["has_password"])
            self.assertFalse(me["is_admin"])

            # A disabled provider disappears from /api/auth/me (so its button is
            # hidden) and cannot be started even though credentials remain set.
            self.logout()
            config.OAUTH_DISABLED_PROVIDERS = {"tiktok"}
            me = self.client.get("/api/auth/me").get_json()
            self.assertFalse(me["oauth"]["tiktok"])
            r = self.client.get("/api/auth/oauth/tiktok/start")
            self.assertEqual(r.status_code, 302)
            self.assertIn("auth_error=", r.headers["Location"])
            message = unquote(r.headers["Location"].split("auth_error=")[1])
            self.assertIn("TikTok sign-in is not configured yet", message)
        finally:
            auth._EXCHANGERS["tiktok"] = orig
            config.OAUTH_DISABLED_PROVIDERS = old_disabled
            os.environ.pop("TIKTOK_CLIENT_KEY", None)
            os.environ.pop("TIKTOK_CLIENT_SECRET", None)

    def test_oauth_tiktok_exchange_and_placeholder_email(self):
        class FakeResponse:
            def __init__(self, payload=None, ok=True):
                self._payload = payload if payload is not None else {}
                self.ok = ok

            def json(self):
                return self._payload

        calls = {}
        orig_post = auth.requests.post
        orig_get = auth.requests.get
        try:
            def fake_post(url, headers=None, data=None, timeout=None, **kwargs):
                calls["post"] = {"url": url, "headers": headers, "data": data}
                return FakeResponse(
                    {
                        "access_token": "tt-access-token",
                        "expires_in": 7200,
                        "open_id": "tt-open-id-123",
                        "refresh_token": "tt-refresh-token",
                        "refresh_expires_in": 15552000,
                        "scope": "user.info.basic",
                        "token_type": "Bearer",
                    }
                )

            def fake_get(url, params=None, headers=None, timeout=None, **kwargs):
                calls["get"] = {"url": url, "params": params, "headers": headers}
                return FakeResponse(
                    {
                        "data": {
                            "user": {
                                "open_id": "tt-open-id-123",
                                "union_id": "tt-union-id-123",
                                "display_name": "TikTok Creator",
                                "avatar_url": "https://p16.tiktokcdn.com/avatar.jpeg",
                            }
                        },
                        "error": {"code": "ok", "message": "", "log_id": "log-1"},
                    }
                )

            auth.requests.post = fake_post
            auth.requests.get = fake_get
            profile = auth._exchange_tiktok(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/tiktok/callback",
                "tt-client-key",
                "tt-client-secret",
                code_verifier="tt-pkce-verifier",
            )
            self.assertEqual(
                calls["post"]["url"], "https://open.tiktokapis.com/v2/oauth/token/"
            )
            self.assertEqual(
                calls["post"]["headers"]["Content-Type"],
                "application/x-www-form-urlencoded",
            )
            self.assertEqual(
                calls["post"]["data"],
                {
                    "client_key": "tt-client-key",
                    "client_secret": "tt-client-secret",
                    "code": "auth-code",
                    "grant_type": "authorization_code",
                    "redirect_uri": "https://image.8thfloorhq.com/api/auth/oauth/tiktok/callback",
                    "code_verifier": "tt-pkce-verifier",
                },
            )
            self.assertEqual(
                calls["get"]["url"], "https://open.tiktokapis.com/v2/user/info/"
            )
            self.assertEqual(
                calls["get"]["headers"],
                {"Authorization": "Bearer tt-access-token"},
            )
            self.assertEqual(
                calls["get"]["params"],
                {"fields": "open_id,union_id,avatar_url,display_name"},
            )
            self.assertEqual(
                profile,
                {
                    "provider": "tiktok",
                    "provider_user_id": "tt-open-id-123",
                    "email": "tiktok_tt-open-id-123@oauth.local",
                    "email_is_real": False,
                    "name": "TikTok Creator",
                    "avatar_url": "https://p16.tiktokcdn.com/avatar.jpeg",
                    "username": "TikTok Creator",
                },
            )

            # A failed profile lookup still logs in using the open_id from the
            # token response, with a stable placeholder name/email.
            auth.requests.get = lambda *a, **kw: FakeResponse(
                {
                    "error": {
                        "code": "access_token_invalid",
                        "message": "The access token is invalid.",
                        "log_id": "log-2",
                    }
                },
                ok=False,
            )
            fallback = auth._exchange_tiktok(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/tiktok/callback",
                "tt-client-key",
                "tt-client-secret",
                code_verifier="tt-pkce-verifier",
            )
            self.assertEqual(fallback["provider_user_id"], "tt-open-id-123")
            self.assertEqual(fallback["email"], "tiktok_tt-open-id-123@oauth.local")
            self.assertFalse(fallback["email_is_real"])
            self.assertEqual(fallback["name"], "tiktok_tt-open-id-123")
            self.assertEqual(fallback["username"], "tiktok_tt-open-id-123")
            self.assertIsNone(fallback["avatar_url"])

            # TikTok can report token errors as a top-level error string, even
            # with HTTP 200; surface its description as an OAuthError.
            auth.requests.post = lambda *a, **kw: FakeResponse(
                {
                    "error": "invalid_request",
                    "error_description": "Redirect_uri is not matched with the uri when requesting code.",
                    "log_id": "log-3",
                }
            )
            with self.assertRaises(auth.OAuthError) as ctx:
                auth._exchange_tiktok(
                    "auth-code",
                    "https://image.8thfloorhq.com/api/auth/oauth/tiktok/callback",
                    "tt-client-key",
                    "tt-client-secret",
                    code_verifier="tt-pkce-verifier",
                )
            self.assertIn("Redirect_uri is not matched", str(ctx.exception))

            with self.assertRaises(auth.OAuthError):
                auth._exchange_tiktok(
                    "auth-code",
                    "https://image.8thfloorhq.com/api/auth/oauth/tiktok/callback",
                    "tt-client-key",
                    "tt-client-secret",
                )
        finally:
            auth.requests.post = orig_post
            auth.requests.get = orig_get

    def test_oauth_github_flow_and_exchange(self):
        class FakeResponse:
            def __init__(self, payload=None, ok=True):
                self._payload = payload if payload is not None else {}
                self.ok = ok

            def json(self):
                return self._payload

        self.logout()
        os.environ["GITHUB_CLIENT_ID"] = "gh-client-id"
        os.environ["GITHUB_CLIENT_SECRET"] = "gh-client-secret"
        old_disabled = config.OAUTH_DISABLED_PROVIDERS
        config.OAUTH_DISABLED_PROVIDERS = set()
        orig = auth._EXCHANGERS["github"]
        orig_post = auth.requests.post
        orig_get = auth.requests.get
        try:
            me = self.client.get("/api/auth/me").get_json()
            self.assertTrue(me["oauth"]["github"])

            r = self.client.get("/api/auth/oauth/github/start?next=/billing")
            self.assertEqual(r.status_code, 302)
            location = r.headers["Location"]
            self.assertTrue(location.startswith("https://github.com/login/oauth/authorize?"))
            query = parse_qs(urlparse(location).query)
            self.assertEqual(query["client_id"][0], "gh-client-id")
            self.assertEqual(query["scope"][0], "read:user user:email")
            self.assertEqual(query["redirect_uri"][0].rsplit("/", 2)[-2:], ["github", "callback"])
            self.assertTrue(query["state"][0])
            state = query["state"][0]

            seen = {}

            def fake_exchange(code, uri, cid, secret):
                seen.update(code=code, uri=uri, cid=cid, secret=secret)
                return {
                    "provider": "github",
                    "provider_user_id": "gh-777",
                    "email": "octo@example.com",
                    "email_is_real": True,
                    "name": "Octo Cat",
                    "avatar_url": "https://avatars.githubusercontent.com/u/777",
                    "username": "octocat",
                }

            auth._EXCHANGERS["github"] = fake_exchange
            r = self.client.get(f"/api/auth/oauth/github/callback?code=abc&state={state}")
            self.assertEqual(r.status_code, 302)
            self.assertEqual(r.headers["Location"], "/billing")
            self.assertEqual(seen["code"], "abc")
            self.assertEqual(seen["cid"], "gh-client-id")
            self.assertEqual(seen["secret"], "gh-client-secret")
            self.assertTrue(seen["uri"].endswith("/api/auth/oauth/github/callback"))
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["email"], "octo@example.com")
            self.assertEqual(me["name"], "Octo Cat")
            self.assertIn("github", me["oauth_providers"])
            self.assertFalse(me["has_password"])
            self.assertFalse(me["is_admin"])

            # Disabled provider is hidden in /api/auth/me and cannot be started.
            self.logout()
            config.OAUTH_DISABLED_PROVIDERS = {"github"}
            me = self.client.get("/api/auth/me").get_json()
            self.assertFalse(me["oauth"]["github"])
            r = self.client.get("/api/auth/oauth/github/start")
            self.assertEqual(r.status_code, 302)
            self.assertIn("auth_error=", r.headers["Location"])
            message = unquote(r.headers["Location"].split("auth_error=")[1])
            self.assertIn("GitHub sign-in is not configured yet", message)

            # Direct exchange: verified primary email wins over unverified and
            # public profile emails, and the token request carries the code.
            self.logout()
            config.OAUTH_DISABLED_PROVIDERS = set()
            calls = []

            def fake_post(url, headers=None, data=None, timeout=None, **kwargs):
                calls.append(("post", url, data))
                return FakeResponse({"access_token": "gh-access-token"})

            def fake_get(url, params=None, headers=None, timeout=None, **kwargs):
                calls.append(("get", url, headers))
                if url.endswith("/user/emails"):
                    return FakeResponse(
                        [
                            {"email": "unverified@example.com", "verified": False, "primary": True},
                            {"email": "public@example.com", "verified": False, "primary": False},
                            {"email": "Primary@Example.com", "verified": True, "primary": True},
                        ]
                    )
                return FakeResponse(
                    {
                        "id": 12345,
                        "login": "octocat",
                        "name": "Octo Cat",
                        "email": "public@example.com",
                        "avatar_url": "https://avatars.githubusercontent.com/u/12345",
                    }
                )

            auth.requests.post = fake_post
            auth.requests.get = fake_get
            profile = auth._exchange_github(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/github/callback",
                "gh-client-id",
                "gh-client-secret",
            )
            self.assertEqual(calls[0][0], "post")
            self.assertEqual(calls[0][1], "https://github.com/login/oauth/access_token")
            self.assertEqual(calls[0][2]["code"], "auth-code")
            self.assertEqual(calls[0][2]["redirect_uri"], "https://image.8thfloorhq.com/api/auth/oauth/github/callback")
            self.assertEqual(calls[1][1], "https://api.github.com/user")
            self.assertEqual(calls[1][2]["Authorization"], "Bearer gh-access-token")
            self.assertEqual(calls[2][1], "https://api.github.com/user/emails")
            self.assertEqual(profile["provider"], "github")
            self.assertEqual(profile["provider_user_id"], "12345")
            self.assertEqual(profile["email"], "primary@example.com")
            self.assertTrue(profile["email_is_real"])
            self.assertEqual(profile["name"], "Octo Cat")
            self.assertEqual(profile["username"], "octocat")
            self.assertEqual(
                profile["avatar_url"], "https://avatars.githubusercontent.com/u/12345"
            )

            # Without a verified email, use a stable placeholder and never
            # treat a public profile email as verified.
            def get_without_verified_email(url, **kwargs):
                if url.endswith("/user/emails"):
                    return FakeResponse([{"email": "public@example.com", "verified": False}])
                return FakeResponse(
                    {
                        "id": 12345,
                        "login": "octocat",
                        "name": "",
                        "email": "public@example.com",
                    }
                )

            auth.requests.get = get_without_verified_email
            fallback = auth._exchange_github(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/github/callback",
                "gh-client-id",
                "gh-client-secret",
            )
            self.assertEqual(fallback["email"], "github_12345@oauth.local")
            self.assertFalse(fallback["email_is_real"])
            self.assertEqual(fallback["name"], "octocat")

            # Provider error and missing account id fail closed.
            auth.requests.post = lambda *a, **kw: FakeResponse(
                {"error": "bad_verification_code", "error_description": "Bad code"}
            )
            with self.assertRaises(auth.OAuthError) as ctx:
                auth._exchange_github(
                    "bad",
                    "https://image.8thfloorhq.com/api/auth/oauth/github/callback",
                    "gh-client-id",
                    "gh-client-secret",
                )
            self.assertIn("Bad code", str(ctx.exception))

            auth.requests.post = lambda *a, **kw: FakeResponse({"access_token": "tok"})
            auth.requests.get = lambda *a, **kw: (
                FakeResponse([])
                if a and str(a[0]).endswith("/user/emails")
                else FakeResponse({"login": "no-id", "email": "x@example.com"})
            )
            with self.assertRaises(auth.OAuthError):
                auth._exchange_github(
                    "code",
                    "https://image.8thfloorhq.com/api/auth/oauth/github/callback",
                    "gh-client-id",
                    "gh-client-secret",
                )
        finally:
            auth._EXCHANGERS["github"] = orig
            auth.requests.post = orig_post
            auth.requests.get = orig_get
            config.OAUTH_DISABLED_PROVIDERS = old_disabled
            os.environ.pop("GITHUB_CLIENT_ID", None)
            os.environ.pop("GITHUB_CLIENT_SECRET", None)

    def test_oauth_facebook_flow_and_exchange(self):
        class FakeResponse:
            def __init__(self, payload=None, ok=True):
                self._payload = payload if payload is not None else {}
                self.ok = ok

            def json(self):
                return self._payload

        self.logout()
        os.environ["FACEBOOK_CLIENT_ID"] = "fb-client-id"
        os.environ["FACEBOOK_CLIENT_SECRET"] = "fb-client-secret"
        old_disabled = config.OAUTH_DISABLED_PROVIDERS
        config.OAUTH_DISABLED_PROVIDERS = set()
        orig = auth._EXCHANGERS["facebook"]
        orig_get = auth.requests.get
        try:
            me = self.client.get("/api/auth/me").get_json()
            self.assertTrue(me["oauth"]["facebook"])

            r = self.client.get("/api/auth/oauth/facebook/start?next=/history")
            self.assertEqual(r.status_code, 302)
            location = r.headers["Location"]
            self.assertTrue(location.startswith("https://www.facebook.com/v25.0/dialog/oauth?"))
            query = parse_qs(urlparse(location).query)
            self.assertEqual(query["client_id"][0], "fb-client-id")
            self.assertEqual(query["scope"][0], "email public_profile")
            self.assertTrue(query["state"][0])
            self.assertTrue(
                query["redirect_uri"][0].endswith("/api/auth/oauth/facebook/callback")
            )
            state = query["state"][0]

            seen = {}

            def fake_exchange(code, uri, cid, secret):
                seen.update(code=code, uri=uri, cid=cid, secret=secret)
                return {
                    "provider": "facebook",
                    "provider_user_id": "fb-888",
                    "email": "fb.user@example.com",
                    "email_is_real": True,
                    "name": "FB User",
                    "avatar_url": "https://graph.facebook.com/888/picture",
                    "username": "fb.user",
                }

            auth._EXCHANGERS["facebook"] = fake_exchange
            r = self.client.get(f"/api/auth/oauth/facebook/callback?code=abc&state={state}")
            self.assertEqual(r.status_code, 302)
            self.assertEqual(r.headers["Location"], "/history")
            self.assertEqual(seen["code"], "abc")
            self.assertEqual(seen["cid"], "fb-client-id")
            self.assertEqual(seen["secret"], "fb-client-secret")
            self.assertTrue(seen["uri"].endswith("/api/auth/oauth/facebook/callback"))
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["email"], "fb.user@example.com")
            self.assertEqual(me["name"], "FB User")
            self.assertIn("facebook", me["oauth_providers"])
            self.assertFalse(me["has_password"])

            self.logout()
            config.OAUTH_DISABLED_PROVIDERS = {"facebook"}
            me = self.client.get("/api/auth/me").get_json()
            self.assertFalse(me["oauth"]["facebook"])
            r = self.client.get("/api/auth/oauth/facebook/start")
            self.assertEqual(r.status_code, 302)
            message = unquote(r.headers["Location"].split("auth_error=")[1])
            self.assertIn("Facebook sign-in is not configured yet", message)

            # Direct exchange with an email and nested picture object.
            calls = []

            def fake_get(url, params=None, timeout=None, **kwargs):
                calls.append((url, params))
                if "/oauth/access_token" in url:
                    return FakeResponse({"access_token": "fb-access-token"})
                return FakeResponse(
                    {
                        "id": "888",
                        "name": "FB User",
                        "email": "FB.User@Example.com",
                        "picture": {"data": {"url": "https://graph.facebook.com/888/picture"}},
                    }
                )

            auth.requests.get = fake_get
            profile = auth._exchange_facebook(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/facebook/callback",
                "fb-client-id",
                "fb-client-secret",
            )
            self.assertEqual(calls[0][0], "https://graph.facebook.com/v25.0/oauth/access_token")
            self.assertEqual(calls[0][1]["code"], "auth-code")
            self.assertEqual(
                calls[0][1]["redirect_uri"],
                "https://image.8thfloorhq.com/api/auth/oauth/facebook/callback",
            )
            self.assertEqual(calls[1][0], "https://graph.facebook.com/v25.0/me")
            self.assertEqual(calls[1][1]["access_token"], "fb-access-token")
            self.assertIn("email", calls[1][1]["fields"])
            self.assertEqual(profile["provider"], "facebook")
            self.assertEqual(profile["provider_user_id"], "888")
            self.assertEqual(profile["email"], "fb.user@example.com")
            self.assertTrue(profile["email_is_real"])
            self.assertEqual(profile["avatar_url"], "https://graph.facebook.com/888/picture")

            # Facebook can omit email (e.g. unverified account); use placeholder.
            auth.requests.get = lambda url, **kw: (
                FakeResponse({"access_token": "fb-access-token"})
                if "/oauth/access_token" in url
                else FakeResponse({"id": "888", "name": "FB User"})
            )
            fallback = auth._exchange_facebook(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/facebook/callback",
                "fb-client-id",
                "fb-client-secret",
            )
            self.assertEqual(fallback["email"], "facebook_888@oauth.local")
            self.assertFalse(fallback["email_is_real"])
            self.assertIsNone(fallback["avatar_url"])

            auth.requests.get = lambda *a, **kw: FakeResponse({})
            with self.assertRaises(auth.OAuthError):
                auth._exchange_facebook(
                    "auth-code",
                    "https://image.8thfloorhq.com/api/auth/oauth/facebook/callback",
                    "fb-client-id",
                    "fb-client-secret",
                )
        finally:
            auth._EXCHANGERS["facebook"] = orig
            auth.requests.get = orig_get
            config.OAUTH_DISABLED_PROVIDERS = old_disabled
            os.environ.pop("FACEBOOK_CLIENT_ID", None)
            os.environ.pop("FACEBOOK_CLIENT_SECRET", None)

    def test_oauth_instagram_flow_and_exchange(self):
        class FakeResponse:
            def __init__(self, payload=None, ok=True, status_code=200):
                self._payload = payload if payload is not None else {}
                self.ok = ok
                self.status_code = status_code

            def json(self):
                return self._payload

        self.logout()
        os.environ["INSTAGRAM_CLIENT_ID"] = "ig-client-id"
        os.environ["INSTAGRAM_CLIENT_SECRET"] = "ig-client-secret"
        old_disabled = config.OAUTH_DISABLED_PROVIDERS
        config.OAUTH_DISABLED_PROVIDERS = set()
        orig = auth._EXCHANGERS["instagram"]
        orig_post = auth.requests.post
        orig_get = auth.requests.get
        try:
            me = self.client.get("/api/auth/me").get_json()
            self.assertTrue(me["oauth"]["instagram"])

            r = self.client.get("/api/auth/oauth/instagram/start?next=/history")
            self.assertEqual(r.status_code, 302)
            location = r.headers["Location"]
            self.assertTrue(location.startswith("https://www.instagram.com/oauth/authorize?"))
            query = parse_qs(urlparse(location).query)
            self.assertEqual(query["client_id"][0], "ig-client-id")
            self.assertEqual(query["scope"][0], "instagram_business_basic")
            self.assertEqual(query["enable_fb_login"][0], "false")
            self.assertTrue(query["state"][0])
            self.assertTrue(
                query["redirect_uri"][0].endswith("/api/auth/oauth/instagram/callback")
            )
            state = query["state"][0]

            seen = {}

            def fake_exchange(code, uri, cid, secret):
                seen.update(code=code, uri=uri, cid=cid, secret=secret)
                return {
                    "provider": "instagram",
                    "provider_user_id": "ig-999",
                    "email": "instagram_ig-999@oauth.local",
                    "email_is_real": False,
                    "name": "igcreator",
                    "avatar_url": "https://scontent.cdninstagram.com/avatar.jpg",
                    "username": "igcreator",
                }

            auth._EXCHANGERS["instagram"] = fake_exchange
            r = self.client.get(f"/api/auth/oauth/instagram/callback?code=abc&state={state}")
            self.assertEqual(r.status_code, 302)
            self.assertEqual(r.headers["Location"], "/history")
            self.assertEqual(seen["code"], "abc")
            self.assertEqual(seen["cid"], "ig-client-id")
            self.assertEqual(seen["secret"], "ig-client-secret")
            self.assertTrue(seen["uri"].endswith("/api/auth/oauth/instagram/callback"))
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["email"], "instagram_ig-999@oauth.local")
            self.assertEqual(me["name"], "igcreator")
            self.assertIn("instagram", me["oauth_providers"])
            self.assertFalse(me["has_password"])

            self.logout()
            config.OAUTH_DISABLED_PROVIDERS = {"instagram"}
            me = self.client.get("/api/auth/me").get_json()
            self.assertFalse(me["oauth"]["instagram"])
            r = self.client.get("/api/auth/oauth/instagram/start")
            self.assertEqual(r.status_code, 302)
            message = unquote(r.headers["Location"].split("auth_error=")[1])
            self.assertIn("Instagram sign-in is not configured yet", message)

            # Real Instagram token shape wraps the token fields in a data list.
            calls = []

            def fake_post(url, data=None, timeout=None, **kwargs):
                calls.append(("post", url, data))
                return FakeResponse(
                    {
                        "data": [
                            {
                                "access_token": "ig-access-token",
                                "user_id": "17841400000000000",
                                "permissions": "instagram_business_basic",
                            }
                        ]
                    }
                )

            def fake_get(url, params=None, timeout=None, **kwargs):
                calls.append(("get", url, params))
                return FakeResponse(
                    {
                        "id": "17841400000000000",
                        "username": "igcreator",
                        "account_type": "BUSINESS",
                        "profile_picture_url": "https://scontent.cdninstagram.com/avatar.jpg",
                    }
                )

            auth.requests.post = fake_post
            auth.requests.get = fake_get
            profile = auth._exchange_instagram(
                "auth-code",
                "https://image.8thfloorhq.com/api/auth/oauth/instagram/callback",
                "ig-client-id",
                "ig-client-secret",
            )
            self.assertEqual(calls[0][0], "post")
            self.assertEqual(calls[0][1], "https://api.instagram.com/oauth/access_token")
            self.assertEqual(calls[0][2]["code"], "auth-code")
            self.assertEqual(calls[0][2]["grant_type"], "authorization_code")
            self.assertEqual(calls[1][1], "https://graph.instagram.com/me")
            self.assertEqual(calls[1][2]["access_token"], "ig-access-token")
            self.assertEqual(profile["provider"], "instagram")
            self.assertEqual(profile["provider_user_id"], "17841400000000000")
            self.assertEqual(
                profile["email"], "instagram_17841400000000000@oauth.local"
            )
            self.assertFalse(profile["email_is_real"])
            self.assertEqual(profile["name"], "igcreator")
            self.assertEqual(profile["username"], "igcreator")
            self.assertEqual(
                profile["avatar_url"], "https://scontent.cdninstagram.com/avatar.jpg"
            )

            # Token and profile failures fail closed with OAuthError.
            auth.requests.post = lambda *a, **kw: FakeResponse(
                {"error_message": "Invalid authorization code"}, ok=False
            )
            with self.assertRaises(auth.OAuthError) as ctx:
                auth._exchange_instagram(
                    "bad",
                    "https://image.8thfloorhq.com/api/auth/oauth/instagram/callback",
                    "ig-client-id",
                    "ig-client-secret",
                )
            self.assertIn("Invalid authorization code", str(ctx.exception))
        finally:
            auth._EXCHANGERS["instagram"] = orig
            auth.requests.post = orig_post
            auth.requests.get = orig_get
            config.OAUTH_DISABLED_PROVIDERS = old_disabled
            os.environ.pop("INSTAGRAM_CLIENT_ID", None)
            os.environ.pop("INSTAGRAM_CLIENT_SECRET", None)

    # ── Stripe checkout / confirmation / webhook ──────────────────────
    def test_stripe_checkout_and_webhook_idempotency(self):
        self.logout()
        self.register("buyer@example.com")
        uid = self.client.get("/api/auth/me").get_json()["user"]["id"]
        old_enabled = billing.config.STRIPE_ENABLED
        old_secret = billing.config.STRIPE_WEBHOOK_SECRET
        old_email_enabled = config.EMAIL_ENABLED
        old_receipt = billing.email_service.send_purchase_receipt
        billing.config.STRIPE_ENABLED = True
        billing.config.STRIPE_SECRET_KEY = "sk_test_fake"
        billing.config.STRIPE_WEBHOOK_SECRET = "whsec_test_secret"
        config.EMAIL_ENABLED = True
        receipts = []

        def fake_receipt(
            to_email,
            name,
            tokens,
            amount_usd,
            pack_label,
            purchase_id,
            *,
            tax_usd=0.0,
            currency="USD",
        ):
            receipts.append(
                (to_email, tokens, amount_usd, pack_label, purchase_id, tax_usd, currency)
            )
            return True

        billing.email_service.send_purchase_receipt = fake_receipt

        class FakeSession(dict):
            pass

        session_id = "cs_test_12345"
        # Tokens in metadata are deliberately wrong: the server must use its
        # own purchase/pack record, not client- or metadata-supplied counts.
        fake_session = FakeSession(
            id=session_id,
            payment_status="paid",
            amount_total=2000,
            currency="usd",
            metadata={"user_id": str(uid), "pack_id": "pack_20", "tokens": "99999"},
            client_reference_id=str(uid),
            payment_intent="pi_test_1",
            url="https://checkout.stripe.test/session",
        )

        orig_create = billing.stripe.checkout.Session.create
        orig_retrieve = billing.stripe.checkout.Session.retrieve
        orig_customer_create = billing.stripe.Customer.create
        sessions = {}
        customers = []
        create_calls = []

        def fake_customer_create(**kwargs):
            customers.append(kwargs)
            return {"id": "cus_test_1"}

        def fake_create(**kwargs):
            sessions[session_id] = fake_session
            create_calls.append(kwargs)
            self.assertIn("metadata", kwargs)
            self.assertEqual(kwargs["line_items"][0]["price_data"]["unit_amount"], 2000)
            self.assertEqual(kwargs["metadata"]["tokens"], "90")
            return fake_session

        def fake_retrieve(sid):
            return sessions[sid]

        billing.stripe.checkout.Session.create = staticmethod(fake_create)
        billing.stripe.checkout.Session.retrieve = staticmethod(fake_retrieve)
        billing.stripe.Customer.create = staticmethod(fake_customer_create)
        try:
            r = self.client.post(
                "/api/billing/checkout", json={"pack_id": "pack_20"}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertIn("checkout.stripe.test", r.get_json()["url"])
            self.assertEqual(r.get_json()["pack"]["tokens"], 90)
            self.assertEqual(len(customers), 1)
            self.assertEqual(customers[0]["email"], "buyer@example.com")
            self.assertEqual(create_calls[0]["customer"], "cus_test_1")
            overview = self.client.get("/api/billing/overview").get_json()
            # Unpaid/pending checkouts stay out of the customer's top-up history.
            self.assertEqual(overview["purchases"], [])
            self.assertEqual([p["tokens"] for p in overview["packs"]], [2, 15, 40, 90, 250, 1200])

            # Client confirmation credits the server-side pack amount (90), not metadata.
            r = self.client.post(
                "/api/billing/confirm", json={"session_id": session_id}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["user"]["token_balance"], 90)
            self.assertEqual(len(receipts), 1)
            self.assertEqual(receipts[0][0], "buyer@example.com")
            self.assertEqual(receipts[0][1], 90)
            self.assertEqual(receipts[0][2], 20.0)
            # Idempotent confirmation does not double credit or resend the receipt.
            r = self.client.post(
                "/api/billing/confirm", json={"session_id": session_id}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["user"]["token_balance"], 90)
            self.assertTrue(r.get_json()["already_fulfilled"])
            self.assertEqual(len(receipts), 1)

            # A second purchase fulfilled through a genuinely signed webhook.
            session2 = FakeSession(
                id="cs_test_webhook",
                payment_status="paid",
                amount_total=500,
                currency="usd",
                metadata={"user_id": str(uid), "pack_id": "pack_5", "tokens": "99999"},
                client_reference_id=str(uid),
                payment_intent="pi_test_2",
                url="https://checkout.stripe.test/session2",
            )

            def fake_create2(**kwargs):
                sessions["cs_test_webhook"] = session2
                self.assertEqual(kwargs["metadata"]["tokens"], "15")
                return session2

            billing.stripe.checkout.Session.create = staticmethod(fake_create2)
            r = self.client.post(
                "/api/billing/checkout", json={"pack_id": "pack_5"}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())

            payload = json.dumps(
                {
                    "id": "evt_test_1",
                    "type": "checkout.session.completed",
                    "data": {"object": session2},
                }
            )
            ts = int(time.time())
            sig = hmac.new(
                b"whsec_test_secret", f"{ts}.{payload}".encode(), hashlib.sha256
            ).hexdigest()
            headers = {
                "Stripe-Signature": f"t={ts},v1={sig}",
                "Content-Type": "application/json",
            }
            # Webhook does not need CSRF.
            r = self.client.post("/api/stripe/webhook", data=payload, headers=headers)
            self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
            # Same event again: no double credit.
            r = self.client.post("/api/stripe/webhook", data=payload, headers=headers)
            self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["token_balance"], 90 + 15)
            self.assertEqual(len(receipts), 2)
            self.assertEqual(receipts[1][1], 15)
            self.assertEqual(receipts[1][2], 5.0)
            # Confirmation after webhook stays idempotent.
            r = self.client.post(
                "/api/billing/confirm", json={"session_id": "cs_test_webhook"}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["user"]["token_balance"], 105)
            self.assertTrue(r.get_json()["already_fulfilled"])
            # Invalid signature rejected.
            r = self.client.post(
                "/api/stripe/webhook",
                data=payload,
                headers={"Stripe-Signature": "t=1,v1=deadbeef", "Content-Type": "application/json"},
            )
            self.assertEqual(r.status_code, 400)

            # A session whose amount does not match its pack is never fulfilled.
            bad = FakeSession(
                id="cs_test_bad_amount",
                payment_status="paid",
                amount_total=100,
                currency="usd",
                metadata={"user_id": str(uid), "pack_id": "pack_20", "tokens": "99999"},
                client_reference_id=str(uid),
                payment_intent="pi_test_bad",
            )
            with self.assertRaises(ValueError):
                billing.fulfill_checkout_session(bad)
            self.assertEqual(
                self.client.get("/api/auth/me").get_json()["user"]["token_balance"], 105
            )

            # Admin cannot buy tokens.
            self.logout()
            self.login_admin()
            r = self.client.post(
                "/api/billing/checkout", json={"pack_id": "pack_5"}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "admin_unlimited")
        finally:
            billing.stripe.checkout.Session.create = orig_create
            billing.stripe.checkout.Session.retrieve = orig_retrieve
            billing.stripe.Customer.create = orig_customer_create
            billing.config.STRIPE_ENABLED = old_enabled
            billing.config.STRIPE_SECRET_KEY = ""
            billing.config.STRIPE_WEBHOOK_SECRET = old_secret
            config.EMAIL_ENABLED = old_email_enabled
            billing.email_service.send_purchase_receipt = old_receipt

    # ── free-trial abuse controls / CAPTCHA ───────────────────────────
    def test_abuse_controls_disposable_domains_and_ip_limits(self):
        self.logout()
        r = self.client.post(
            "/api/auth/register",
            json={"email": "throwaway@mailinator.com", "password": "Passw0rd!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 400, r.get_json())
        self.assertEqual(r.get_json()["code"], "disposable_email")

        old_limits = (
            config.SIGNUPS_PER_IP_LIMIT,
            config.SIGNUPS_PER_DEVICE_LIMIT,
            config.SIGNUPS_PER_SUBNET_DAILY_LIMIT,
            config.FREE_TRIAL_IP_LIMIT,
            config.FREE_TRIAL_DEVICE_LIMIT,
            config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT,
        )
        try:
            # 1) Email aliases are deduplicated against the canonical address.
            config.SIGNUPS_PER_IP_LIMIT = 10000
            config.SIGNUPS_PER_DEVICE_LIMIT = 10000
            config.SIGNUPS_PER_SUBNET_DAILY_LIMIT = 10000
            config.FREE_TRIAL_IP_LIMIT = 10000
            config.FREE_TRIAL_DEVICE_LIMIT = 10000
            config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT = 10000
            old_device_block = config.DEVICE_TRIAL_BLOCK_SIGNUP
            config.DEVICE_TRIAL_BLOCK_SIGNUP = True
            self.register("alias.user@gmail.com", device_token="1" * 32)
            self.logout()
            for variant in ("alias.user+promo@gmail.com", "a.l.i.a.s.user@gmail.com"):
                r = self.client.post(
                    "/api/auth/register",
                    json={
                        "email": variant,
                        "password": "Passw0rd!",
                        "device_token": "1" * 32,
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 409, variant)
                self.assertEqual(r.get_json()["code"], "email_taken")
            self.register("plain@example.com", device_token="2" * 32)
            self.logout()
            r = self.client.post(
                "/api/auth/register",
                json={
                    "email": "plain+tag@example.com",
                    "password": "Passw0rd!",
                    "device_token": "2" * 32,
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "email_taken")

            # 2) Rolling account/trial caps per IP/device (2 accounts, 2 free
            # generations per IP; only the first account gets trial credits).
            # Account creation is never refused; over-cap accounts are created
            # without free credits and can still buy tokens.
            config.SIGNUPS_PER_IP_LIMIT = 2
            config.SIGNUPS_PER_DEVICE_LIMIT = 2
            config.FREE_TRIAL_IP_LIMIT = 2
            config.FREE_TRIAL_DEVICE_LIMIT = 2
            config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT = 10000

            ip_a = "198.51.100.20"
            c_a = self.app.test_client()
            c_a.environ_base["REMOTE_ADDR"] = ip_a
            first = self.register(
                "ip-a1@example.com", device_token="3" * 32, client=c_a
            )
            self.assertEqual(first["user"]["free_generations_remaining"], 2)
            self.logout(c_a)
            second = self.register(
                "ip-a2@example.com", device_token="4" * 32, client=c_a
            )
            self.assertEqual(second["user"]["free_generations_remaining"], 0)
            self.logout(c_a)
            r = c_a.post(
                "/api/auth/register",
                json={
                    "email": "ip-a3@example.com",
                    "password": "Passw0rd!",
                    "device_token": "5" * 32,
                },
                headers=self.headers(c_a),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertEqual(r.get_json()["user"]["free_generations_remaining"], 0)
            self.logout(c_a)

            # 3) A device that has spent a free generation can open a new
            # account (same IP or a different IP/VPN), but receives no trial.
            ip_b = "198.51.100.30"
            c_b = self.app.test_client()
            c_b.environ_base["REMOTE_ADDR"] = ip_b
            self.register("dev-b1@example.com", device_token="6" * 32, client=c_b)
            with self.mock_kie():
                r = self.enhance(client=c_b, device_token="6" * 32)
                self.assertEqual(r.status_code, 202, r.get_json())
                self.wait_generation(r.get_json()["generation"]["id"], client=c_b)
            self.logout(c_b)
            r = c_b.post(
                "/api/auth/register",
                json={
                    "email": "dev-b2@example.com",
                    "password": "Passw0rd!",
                    "device_token": "6" * 32,
                },
                headers=self.headers(c_b),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertEqual(r.get_json()["user"]["free_generations_remaining"], 0)
            self.logout(c_b)
            c_b_vpn = self.app.test_client()
            c_b_vpn.environ_base["REMOTE_ADDR"] = "203.0.113.40"
            r = c_b_vpn.post(
                "/api/auth/register",
                json={
                    "email": "dev-b3@example.com",
                    "password": "Passw0rd!",
                    "device_token": "6" * 32,
                },
                headers=self.headers(c_b_vpn),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertEqual(r.get_json()["user"]["free_generations_remaining"], 0)
            self.logout(c_b_vpn)

            # 4) Same device on the same IP can create a second (paid-only)
            # account, and a third account from the same device on a fresh IP
            # is created without free credits.
            ip_d = "198.51.100.40"
            c_d = self.app.test_client()
            c_d.environ_base["REMOTE_ADDR"] = ip_d
            self.register("dev-c1@example.com", device_token="7" * 32, client=c_d)
            self.logout(c_d)
            second_device = self.register(
                "dev-c2@example.com", device_token="7" * 32, client=c_d
            )
            self.assertEqual(second_device["user"]["free_generations_remaining"], 0)
            self.logout(c_d)
            c_d_vpn = self.app.test_client()
            c_d_vpn.environ_base["REMOTE_ADDR"] = "198.51.100.41"
            r = c_d_vpn.post(
                "/api/auth/register",
                json={
                    "email": "dev-c3@example.com",
                    "password": "Passw0rd!",
                    "device_token": "7" * 32,
                },
                headers=self.headers(c_d_vpn),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertEqual(r.get_json()["user"]["free_generations_remaining"], 0)
            self.logout(c_d_vpn)

            # 5) Free-trial credits belong to the account: they work from any
            # browser/device. The per-device/subnet/IP caps still apply, and a
            # missing device token is still refused fail-closed.
            ip_f = "198.51.100.50"
            c_f = self.app.test_client()
            c_f.environ_base["REMOTE_ADDR"] = ip_f
            self.register("dev-d1@example.com", device_token="8" * 32, client=c_f)
            with self.mock_kie():
                r = self.enhance(client=c_f, device_token="9" * 32)
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(
                    r.get_json()["generation"]["id"], client=c_f
                )
                self.assertEqual(gen["status"], "success")
                self.assertEqual(
                    c_f.get("/api/auth/me").get_json()["user"][
                        "free_generations_remaining"
                    ],
                    1,
                )
                r = self.enhance(client=c_f, device_token="")
                self.assertEqual(r.status_code, 403, r.get_json())
                self.assertEqual(r.get_json()["code"], "free_trial_unavailable")
                self.assertEqual(
                    c_f.get("/api/auth/me").get_json()["user"][
                        "free_generations_remaining"
                    ],
                    1,
                )
                config.FREE_TRIAL_IP_LIMIT = 1
                r = self.enhance(client=c_f, device_token="8" * 32)
                self.assertEqual(r.status_code, 403, r.get_json())
                self.assertEqual(r.get_json()["code"], "free_trial_unavailable")
                config.FREE_TRIAL_IP_LIMIT = 2
                r = self.enhance(client=c_f, device_token="8" * 32)
                self.assertEqual(r.status_code, 202, r.get_json())
                gen2 = self.wait_generation(
                    r.get_json()["generation"]["id"], client=c_f
                )
                self.assertEqual(gen2["status"], "success")
                self.assertEqual(
                    c_f.get("/api/auth/me").get_json()["user"][
                        "free_generations_remaining"
                    ],
                    0,
                )
                r = self.enhance(client=c_f, device_token="8" * 32)
                self.assertEqual(r.status_code, 402, r.get_json())
                self.assertEqual(r.get_json()["code"], "insufficient_tokens")
            config.FREE_TRIAL_IP_LIMIT = 2

            # 6) Subnet velocity: a second signup from the same /24 within 24h
            # is created without trial credits, while a different /24 is
            # unaffected.
            config.SIGNUPS_PER_IP_LIMIT = 10000
            config.SIGNUPS_PER_DEVICE_LIMIT = 10000
            config.SIGNUPS_PER_SUBNET_DAILY_LIMIT = 1
            c_s1 = self.app.test_client()
            c_s1.environ_base["REMOTE_ADDR"] = "192.0.2.10"
            self.register("subnet-1@example.com", device_token="a" * 32, client=c_s1)
            self.logout(c_s1)
            c_s2 = self.app.test_client()
            c_s2.environ_base["REMOTE_ADDR"] = "192.0.2.11"
            r = c_s2.post(
                "/api/auth/register",
                json={
                    "email": "subnet-2@example.com",
                    "password": "Passw0rd!",
                    "device_token": "b" * 32,
                },
                headers=self.headers(c_s2),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertEqual(r.get_json()["user"]["free_generations_remaining"], 0)
            self.logout(c_s2)
            c_s3 = self.app.test_client()
            c_s3.environ_base["REMOTE_ADDR"] = "192.0.3.10"
            self.register("subnet-3@example.com", device_token="c" * 32, client=c_s3)

            # 7) Missing device token is fail-closed: account works but gets no
            # free trial credits.
            self.logout(c_s3)
            config.SIGNUPS_PER_SUBNET_DAILY_LIMIT = 10000
            c_no_device = self.app.test_client()
            c_no_device.environ_base["REMOTE_ADDR"] = "192.0.4.20"
            no_device = self.register(
                "no-device@example.com", device_token="", client=c_no_device
            )
            self.assertEqual(no_device["user"]["free_generations_remaining"], 0)
        finally:
            (
                config.SIGNUPS_PER_IP_LIMIT,
                config.SIGNUPS_PER_DEVICE_LIMIT,
                config.SIGNUPS_PER_SUBNET_DAILY_LIMIT,
                config.FREE_TRIAL_IP_LIMIT,
                config.FREE_TRIAL_DEVICE_LIMIT,
                config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT,
            ) = old_limits
            config.DEVICE_TRIAL_BLOCK_SIGNUP = old_device_block

    def test_oauth_signup_respects_ip_limit(self):
        self.logout()
        os.environ["GOOGLE_CLIENT_ID"] = "google-test-id"
        os.environ["GOOGLE_CLIENT_SECRET"] = "google-test-secret"
        old_limits = (
            config.SIGNUPS_PER_IP_LIMIT,
            config.SIGNUPS_PER_DEVICE_LIMIT,
            config.SIGNUPS_PER_SUBNET_DAILY_LIMIT,
        )
        try:
            config.SIGNUPS_PER_IP_LIMIT = 1
            config.SIGNUPS_PER_DEVICE_LIMIT = 10000
            config.SIGNUPS_PER_SUBNET_DAILY_LIMIT = 10000
            c = self.app.test_client()
            c.environ_base["REMOTE_ADDR"] = "203.0.120.20"
            self.register("oauth-first@example.com", device_token="d" * 32, client=c)
            self.logout(c)
            r = c.post(
                "/api/auth/oauth/device",
                json={"device_token": "e" * 32},
                headers=self.headers(c),
            )
            self.assertEqual(r.status_code, 200)
            r = c.get("/api/auth/oauth/google/start")
            self.assertEqual(r.status_code, 302)
            state = parse_qs(urlparse(r.headers["Location"]).query)["state"][0]
            orig = auth._EXCHANGERS["google"]
            auth._EXCHANGERS["google"] = lambda code, uri, cid, secret: {
                "provider": "google",
                "provider_user_id": "google-ip-blocked",
                "email": "oauth-second@example.com",
                "email_is_real": True,
                "name": "Blocked OAuth",
                "avatar_url": None,
                "username": "blocked",
            }
            try:
                r = c.get(f"/api/auth/oauth/google/callback?code=abc&state={state}")
            finally:
                auth._EXCHANGERS["google"] = orig
            self.assertEqual(r.status_code, 302)
            # Over-cap OAuth signups are still created (the free trial is what
            # is limited), with zero free credits and no error redirect.
            self.assertNotIn("auth_error=", r.headers["Location"])
            me = c.get("/api/auth/me").get_json()["user"]
            self.assertIsNotNone(me)
            self.assertEqual(me["email"], "oauth-second@example.com")
            self.assertEqual(me["free_generations_remaining"], 0)
            conn = db.connect()
            try:
                self.assertEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM oauth_accounts WHERE provider_user_id = ?",
                        ("google-ip-blocked",),
                    ).fetchone()["c"],
                    1,
                )
            finally:
                conn.close()
        finally:
            os.environ.pop("GOOGLE_CLIENT_ID", None)
            os.environ.pop("GOOGLE_CLIENT_SECRET", None)
            (
                config.SIGNUPS_PER_IP_LIMIT,
                config.SIGNUPS_PER_DEVICE_LIMIT,
                config.SIGNUPS_PER_SUBNET_DAILY_LIMIT,
            ) = old_limits

    def test_client_ip_prefers_cloudflare_header_behind_proxy(self):
        self.logout()
        old_trust = config.TRUST_PROXY
        config.TRUST_PROXY = True
        try:
            c = self.app.test_client()
            c.environ_base["REMOTE_ADDR"] = "127.0.0.1"
            r = c.post(
                "/api/auth/register",
                json={
                    "email": "cf-ip@example.com",
                    "password": "Passw0rd!",
                    "device_token": "f" * 32,
                },
                headers={
                    **self.headers(c),
                    "CF-Connecting-IP": "203.0.120.30",
                    "X-Forwarded-For": "203.0.120.30",
                },
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            conn = db.connect()
            try:
                row = db.get_user_by_email(conn, "cf-ip@example.com")
                self.assertEqual(row["signup_ip"], "203.0.120.30")
                self.assertEqual(row["signup_subnet"], "203.0.120.0/24")
            finally:
                conn.close()
        finally:
            config.TRUST_PROXY = old_trust

    def test_captcha_required_for_signup_and_free_trial_not_paid(self):
        self.logout()
        old_site = config.TURNSTILE_SITE_KEY
        old_secret = config.TURNSTILE_SECRET_KEY
        old_post = captcha.requests.post
        seen = []

        class FakeResponse:
            def __init__(self, success):
                self._success = success

            def json(self):
                return {"success": self._success}

        state = {"success": True}

        def fake_post(url, data=None, timeout=None, **kwargs):
            seen.append(data)
            return FakeResponse(state["success"])

        config.TURNSTILE_SITE_KEY = "site-test-key"
        config.TURNSTILE_SECRET_KEY = "secret-test-key"
        captcha.requests.post = fake_post
        try:
            me = self.client.get("/api/auth/me").get_json()
            self.assertEqual(
                me["captcha"],
                {"enabled": True, "provider": "turnstile", "site_key": "site-test-key"},
            )
            r = self.client.post(
                "/api/auth/register",
                json={"email": "captcha1@example.com", "password": "Passw0rd!"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "captcha_failed")
            state["success"] = False
            r = self.client.post(
                "/api/auth/register",
                json={
                    "email": "captcha1@example.com",
                    "password": "Passw0rd!",
                    "captcha_token": "bad-token",
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "captcha_failed")
            state["success"] = True
            r = self.client.post(
                "/api/auth/register",
                json={
                    "email": "captcha1@example.com",
                    "password": "Passw0rd!",
                    "captcha_token": "good-token",
                    "device_token": DEVICE_TOKEN,
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertEqual(seen[-1]["response"], "good-token")
            self.assertEqual(seen[-1]["secret"], "secret-test-key")
            uid = r.get_json()["user"]["id"]

            with self.mock_kie():
                r = self.enhance()
                self.assertEqual(r.status_code, 400, r.get_json())
                self.assertEqual(r.get_json()["code"], "captcha_failed")
                self.assertEqual(
                    self.client.get("/api/auth/me").get_json()["user"][
                        "free_generations_remaining"
                    ],
                    2,
                )
                r = self.client.post(
                    "/api/enhance",
                    data={
                        "image": (io.BytesIO(PNG_BYTES), "photo.png"),
                        "watermark": "off",
                        "captcha_token": "free-token",
                        "device_token": DEVICE_TOKEN,
                    },
                    headers=self.headers(),
                    content_type="multipart/form-data",
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                self.assertEqual(seen[-1]["response"], "free-token")
                self.wait_generation(r.get_json()["generation"]["id"])

                # Paid generations never require a CAPTCHA.
                self.logout()
                self.login_admin()
                r = self.client.post(
                    f"/api/admin/users/{uid}/tokens",
                    json={"delta": 1, "reason": "captcha test"},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.logout()
                self.login("captcha1@example.com")
                r = self.enhance(watermark="off")
                self.assertEqual(r.status_code, 202, r.get_json())
                self.assertEqual(r.get_json()["generation"]["mode"], "paid")
                self.wait_generation(r.get_json()["generation"]["id"])
        finally:
            captcha.requests.post = old_post
            config.TURNSTILE_SITE_KEY = old_site
            config.TURNSTILE_SECRET_KEY = old_secret

    # ── admin 2FA ─────────────────────────────────────────────────────
    def test_admin_two_factor_authentication(self):
        self.logout()
        admin_email, admin_password = config.admin_credentials()
        try:
            self.login_admin()
            status = self.client.get("/api/admin/2fa/status").get_json()
            self.assertFalse(status["enabled"])
            setup = self.client.post("/api/admin/2fa/setup", headers=self.headers()).get_json()
            secret = setup["secret"]
            self.assertTrue(setup["otpauth_uri"].startswith("otpauth://totp/8image%3A"))
            self.assertIn("issuer=8image", setup["otpauth_uri"])
            self.assertTrue(setup["qr_data_url"].startswith("data:image/png;base64,"))
            step = two_factor.step_for()
            code = two_factor.totp_code(secret, step)
            r = self.client.post(
                "/api/admin/2fa/enable", json={"code": "abc"}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 400)
            r = self.client.post(
                "/api/admin/2fa/enable", json={"code": code}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            recovery_codes = r.get_json()["recovery_codes"]
            self.assertEqual(len(recovery_codes), 8)
            self.assertTrue(r.get_json()["status"]["enabled"])
            self.assertEqual(r.get_json()["status"]["recovery_codes_remaining"], 8)

            # Password alone no longer creates a full session.
            self.logout()
            r = self.client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": admin_password},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            body = r.get_json()
            self.assertTrue(body["two_factor_required"])
            self.assertNotIn("user", body)
            csrf = body["csrf_token"]
            me = self.client.get("/api/auth/me").get_json()
            self.assertIsNone(me["user"])
            self.assertTrue(me["two_factor_pending"])
            self.assertEqual(self.client.get("/api/admin/stats").status_code, 401)

            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": "abc"},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 401)
            self.assertEqual(r.get_json()["code"], "invalid_2fa_code")
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": code},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["user"]["email"], admin_email)
            self.assertEqual(self.client.get("/api/admin/stats").status_code, 200)

            # Replaying the same TOTP step is rejected; the next step works.
            self.logout()
            r = self.client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": admin_password},
                headers=self.headers(),
            )
            csrf = r.get_json()["csrf_token"]
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": code},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 401, r.get_json())
            next_code = two_factor.totp_code(secret, step + 1)
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": next_code},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 200, r.get_json())

            # A recovery code works once.
            self.logout()
            r = self.client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": admin_password},
                headers=self.headers(),
            )
            csrf = r.get_json()["csrf_token"]
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": recovery_codes[0]},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(
                self.client.get("/api/admin/2fa/status").get_json()["recovery_codes_remaining"], 7
            )
            self.logout()
            r = self.client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": admin_password},
                headers=self.headers(),
            )
            csrf = r.get_json()["csrf_token"]
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": recovery_codes[0]},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 401, r.get_json())
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": recovery_codes[1]},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 200, r.get_json())

            # Regenerate recovery codes, then disable with password + recovery code.
            r = self.client.post(
                "/api/admin/2fa/recovery-codes",
                json={"code": recovery_codes[2]},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            new_codes = r.get_json()["recovery_codes"]
            self.assertEqual(len(new_codes), 8)
            self.assertTrue(set(new_codes).isdisjoint(set(recovery_codes)))
            r = self.client.post(
                "/api/admin/2fa/disable",
                json={"password": "wrong-password", "code": new_codes[0]},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 403)
            r = self.client.post(
                "/api/admin/2fa/disable",
                json={"password": admin_password, "code": new_codes[0]},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(r.get_json()["status"]["enabled"])
            self.logout()
            r = self.client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": admin_password},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertIn("user", r.get_json())

            # Non-admins cannot touch admin 2FA endpoints.
            self.logout()
            self.register("nonadmin-2fa@example.com")
            self.assertEqual(self.client.get("/api/admin/2fa/status").status_code, 403)
            self.assertEqual(
                self.client.post("/api/admin/2fa/setup", headers=self.headers()).status_code,
                403,
            )
        finally:
            self.logout()
            conn = db.connect()
            try:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = 0 WHERE is_admin = 1"
                    )
                    conn.execute(
                        "DELETE FROM admin_recovery_codes WHERE user_id IN (SELECT id FROM users WHERE is_admin = 1)"
                    )
            finally:
                conn.close()

    # ── thumbnails / saved edits / direct CDN ─────────────────────────
    def test_saved_edits_thumbnails_and_direct_cdn(self):
        self.logout()
        uid = self.register("edits@example.com")["user"]["id"]
        old_limit = generation.MAX_EDITS_PER_GENERATION
        with self.mock_kie(result_bytes=make_png(size=(400, 300))) as (calls, _state):
            try:
                r = self.enhance()
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(r.get_json()["generation"]["id"])
                self.assertTrue(gen["thumb_url"].endswith("/thumb"))
                self.assertFalse(gen["direct_available"])
                r = self.client.get(gen["thumb_url"])
                self.assertEqual(r.status_code, 404)
                self.assertEqual(r.get_json()["code"], "thumb_missing")

                # Watermarked results reject client-uploaded previews and get a
                # server-generated preview with the watermark baked in.
                r = self.client.post(
                    gen["thumb_url"],
                    data=make_jpeg(),
                    headers={**self.headers(), "Content-Type": "image/jpeg"},
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "server_thumb_required")
                r = self.client.get(f"{gen['thumb_url']}?generate=1")
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.mimetype, "image/jpeg")
                self.assertTrue(r.data.startswith(b"\xff\xd8\xff"))
                expected_thumb = generation._make_thumbnail_jpeg(
                    make_png(size=(400, 300)), watermark=True
                )
                clean_thumb = generation._make_thumbnail_jpeg(
                    make_png(size=(400, 300)), watermark=False
                )
                self.assertNotEqual(expected_thumb, clean_thumb)
                self.assertEqual(r.data, expected_thumb)
                self.assertTrue(r.headers.get("Cache-Control", "").startswith("private"))
                etag = r.headers.get("ETag")
                self.assertTrue(etag)
                r304 = self.client.get(gen["thumb_url"], headers={"If-None-Match": etag})
                self.assertEqual(r304.status_code, 304)

                # Watermarked results cannot use the direct-CDN endpoint and
                # free-trial results cannot be cropped/edited into saved edits.
                r = self.client.get(f"/api/generations/{gen['id']}/source")
                self.assertEqual(r.status_code, 409)
                self.assertEqual(r.get_json()["code"], "watermark_required")
                payload = {
                    "label": "Instagram Post",
                    "preset_id": "instagram-post",
                    "rotation": 37.5,
                    "crop": {"x": 0.1, "y": 0.05, "w": 0.8, "h": 0.9},
                    "out_w": 1080,
                    "out_h": 1080,
                }
                r = self.client.post(
                    f"/api/generations/{gen['id']}/edits",
                    json=payload,
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 403, r.get_json())
                self.assertEqual(r.get_json()["code"], "free_trial_no_edit")
                r = self.client.post(
                    f"/api/generations/{gen['id']}/finalize",
                    json={"save_current": True, "expected_edit_revision": None},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 403, r.get_json())
                self.assertEqual(r.get_json()["code"], "free_trial_no_edit")

                # Paid clean generation (via admin-granted token): direct CDN
                # URL, thumbnail fallback and saved edits.
                admin_c = self.app.test_client()
                self.login_admin(client=admin_c)
                r = admin_c.post(
                    f"/api/admin/users/{uid}/tokens",
                    json={"delta": 1},
                    headers=self.headers(admin_c),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                r = self.enhance(watermark="off")
                self.assertEqual(r.status_code, 202, r.get_json())
                gen2 = self.wait_generation(r.get_json()["generation"]["id"])
                self.assertTrue(gen2["direct_available"])
                before_streams = calls["streams"]
                r = self.client.get(f"/api/generations/{gen2['id']}/source")
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertTrue(r.get_json()["url"].startswith("https://kie.test/results/"))
                self.assertGreaterEqual(calls["streams"], before_streams)
                # The local paid master must work without fetching a second
                # copy from Kie. A bare GET never triggers an expensive decode.
                before_streams = calls["streams"]
                self.assertEqual(self.client.get(gen2["thumb_url"]).status_code, 404)
                r = self.client.get(f"{gen2['thumb_url']}?generate=1")
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(r.mimetype, "image/jpeg")
                self.assertEqual(calls["streams"], before_streams)
                self.assertEqual(r.data, generation._make_thumbnail_jpeg(make_png(size=(400, 300))))
                self.assertEqual(self.client.get(gen2["thumb_url"]).data, r.data)

                r = self.client.post(
                    f"/api/generations/{gen2['id']}/edits",
                    json={**payload, "rotation": 999},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 400)
                self.assertEqual(r.get_json()["code"], "invalid_edit")
                r = self.client.post(
                    f"/api/generations/{gen2['id']}/edits",
                    json={**payload, "out_w": 99999, "out_h": 99999},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 400)
                r = self.client.post(
                    f"/api/generations/{gen2['id']}/edits",
                    json={
                        **payload,
                        "watermark": {
                            "enabled": True,
                            "text": "Paid marketing",
                            "font": "space-grotesk",
                            "weight": 700,
                        },
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                edit = r.get_json()["edit"]
                self.assertEqual(edit["label"], "Instagram Post")
                self.assertEqual((edit["out_w"], edit["out_h"]), (320, 270))
                self.assertEqual(edit["export_mode"], "max")
                self.assertAlmostEqual(edit["rotation"], 37.5)
                # Paid non-admins can attach a marketing watermark to saved edits.
                self.assertIsNotNone(edit["watermark_config"])
                self.assertTrue(edit["watermark_config"]["enabled"])
                self.assertEqual(edit["watermark_config"]["text"], "Paid marketing")
                detail = self.client.get(f"/api/generations/{gen2['id']}").get_json()["generation"]
                self.assertEqual([e["id"] for e in detail["edits"]], [edit["id"]])
                hist = self.client.get("/api/history").get_json()
                self.assertEqual(hist["items"][0]["edits"][0]["preset_id"], "instagram-post")

                # Saving again updates the single current edit recipe in place.
                r = self.client.post(
                    f"/api/generations/{gen2['id']}/edits",
                    json=payload,
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                updated = r.get_json()["edit"]
                self.assertEqual(updated["id"], edit["id"])
                self.assertIsNone(updated["watermark_config"])
                detail = self.client.get(f"/api/generations/{gen2['id']}").get_json()["generation"]
                self.assertEqual(len(detail["edits"]), 1)
                generation.MAX_EDITS_PER_GENERATION = old_limit

                other = self.app.test_client()
                self.register("edits-other@example.com", client=other)
                self.assertEqual(other.get(gen2["thumb_url"]).status_code, 404)
                self.assertEqual(
                    other.post(
                        f"/api/generations/{gen2['id']}/edits",
                        json=payload,
                        headers=self.headers(other),
                    ).status_code,
                    404,
                )
                self.assertEqual(
                    other.delete(
                        f"/api/generations/{gen2['id']}/edits/{edit['id']}",
                        headers=self.headers(other),
                    ).status_code,
                    404,
                )
                r = self.client.delete(
                    f"/api/generations/{gen2['id']}/edits/{edit['id']}",
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200)
                hist = self.client.get("/api/history").get_json()
                self.assertEqual(hist["items"][0]["edits"], [])
                with db.db_connection() as conn:
                    conn.execute("UPDATE generations SET file_expired = 1 WHERE id = ?", (gen2["id"],))
                r = self.client.get(f"{gen2['thumb_url']}?generate=1")
                self.assertEqual(r.status_code, 410)
                self.assertEqual(r.get_json()["code"], "image_expired")
            finally:
                generation.MAX_EDITS_PER_GENERATION = old_limit

    def test_local_thumbnail_keeps_portrait_orientation_after_downsampling(self):
        source = Image.new("RGB", (1600, 1200), (80, 120, 45))
        exif = Image.Exif()
        exif[274] = 6
        with tempfile.TemporaryDirectory() as tmp, self.patched_attr(config, "THUMBNAIL_MAX_DIM", 200):
            path = os.path.join(tmp, "master.jpg")
            source.save(path, format="JPEG", exif=exif)
            thumbnail = generation._make_thumbnail_jpeg(path)
            with Image.open(io.BytesIO(thumbnail)) as preview:
                self.assertEqual(preview.size, (150, 200))
                self.assertFalse(preview.getexif())

    def test_my_photos_confirm_current_and_check_revisions(self):
        client = self.app.test_client()
        uid = self.register("confirm-edit@example.com", client=client)["user"]["id"]
        admin = self.app.test_client()
        self.login_admin(client=admin)
        grant = admin.post(
            f"/api/admin/users/{uid}/tokens", json={"delta": 1}, headers=self.headers(admin)
        )
        self.assertEqual(grant.status_code, 200, grant.get_json())
        with self.mock_kie(result_bytes=make_gradient_png((400, 300))):
            accepted = self.enhance(client=client)
            self.assertEqual(accepted.status_code, 202, accepted.get_json())
            gen = self.wait_generation(accepted.get_json()["generation"]["id"], client=client)
            self.assertEqual(gen["mode"], "paid")
            gid = gen["id"]
            base = f"/api/generations/{gid}"
            share = "/api/showcase/submissions"
            headers = self.headers(client)

            def post(path, payload, expected=200):
                response = client.post(path, headers=headers, json=payload)
                self.assertEqual(response.status_code, expected, response.get_json())
                if expected == 409:
                    self.assertEqual(response.get_json()["code"], "edit_changed")
                return response

            first = {"save_current": True, "expected_edit_revision": None}
            post(base + "/finalize", {"save_current": True}, 400)
            post(base + "/edits", first, 400)
            post(base + "/finalize", {**first, "save_current": "true"}, 400)
            with self.patched_attr(rate_limit, "EDIT_MAX_OUTPUT_PIXELS", 70_000):
                post(base + "/finalize", {**first, "out_w": 320, "out_h": 180}, 400)
            untouched = post(base + "/finalize", first).get_json()["edit"]
            self.assertTrue(untouched["finalized"])
            self.assertTrue(untouched["revision"])
            self.assertEqual(untouched["crop"], {"x": 0, "y": 0, "w": 1, "h": 1})
            self.assertEqual((untouched["out_w"], untouched["out_h"]), (400, 300))
            self.assertEqual(untouched["preset_id"], "original")
            post(base + "/finalize", first, 409)

            # Two writes reuse the edit ID, even within a single second.
            previous = {"expected_edit_revision": untouched["revision"]}
            draft_payload = {
                "crop": {"x": 0.1, "y": 0.25, "w": 0.8, "h": 0.5},
                "rotation": 10, "zoom": 1.2, "pan_x": 0.1, "tilt_side": 4,
                "watermark": {"enabled": True, "text": "My brand"},
            }
            draft = post(base + "/edits", draft_payload, 201).get_json()["edit"]
            self.assertEqual(draft["id"], untouched["id"])
            self.assertNotEqual(draft["revision"], untouched["revision"])
            self.assertFalse(draft["finalized"])
            post(base + "/finalize", {**first, **previous}, 409)
            self.assertEqual(client.get(base).get_json()["generation"]["edits"], [draft])
            self.assertEqual(client.get("/api/history").get_json()["items"][0]["edits"], [draft])

            # A quick confirmation only uses the server recipe, ignoring
            # any geometry or branding supplied alongside it.
            quick = {**first, "expected_edit_revision": draft["revision"], "crop": {}, "watermark": None}
            saved = post(base + "/finalize", quick).get_json()["edit"]
            self.assertTrue(saved["finalized"])
            self.assertNotEqual(saved["revision"], draft["revision"])
            self.assertEqual((saved["out_w"], saved["out_h"]), (320, 150))
            self.assertEqual(saved["watermark_config"]["text"], "My brand")
            for key in ("crop", "rotation", "zoom", "pan_x", "tilt_side", "watermark_config"):
                self.assertEqual(saved[key], draft[key])
            current = {"expected_edit_revision": saved["revision"]}
            self.assertEqual(post(base + "/finalize", {**first, **current}).get_json()["edit"], saved)
            post(base + "/render", previous, 409)
            with post(base + "/render", current) as rendered:
                with Image.open(io.BytesIO(rendered.data)) as image:
                    self.assertEqual(image.size, (320, 150))

            submission = {"generation_id": gid, "consent": True, "caption": "First caption"}
            post(share, {**submission, **previous}, 409)
            self.assertTrue(client.get(base).get_json()["generation"]["showcase"]["eligible"])
            entry = post(share, {**submission, **current}, 201).get_json()["entry"]
            self.assertEqual(entry["status"], "pending")
            try:
                update = {**submission, "entry_id": entry["id"], "update": True, "caption": "New"}
                post(share, {**update, **previous}, 409)
                info = client.get(base).get_json()["generation"]["showcase"]
                self.assertEqual(info["caption"], "First caption")
                self.assertEqual(post(share, {**update, **current}).get_json()["entry"]["id"], entry["id"])
            finally:
                admin.delete(f"/api/admin/showcase/{entry['id']}", headers=self.headers(admin))

    # ── account export / self-service deletion ────────────────────────
    def test_account_export_and_self_delete(self):
        self.logout()
        registered = self.register("export@example.com", password="DeleteMe1!")
        uid = registered["user"]["id"]
        # Give the account a paid purchase and an admin-granted token so the
        # generation is paid mode and saved edits are allowed.
        self.add_paid_purchase(uid, amount_cents=500, tokens=15)
        admin_c = self.app.test_client()
        self.login_admin(client=admin_c)
        r = admin_c.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 1, "reason": "export test"},
            headers=self.headers(admin_c),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        with self.mock_kie():
            r = self.enhance()
            self.assertEqual(r.status_code, 202, r.get_json())
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.client.post(
                gen["thumb_url"],
                data=make_jpeg(),
                headers={**self.headers(), "Content-Type": "image/jpeg"},
            )
            r = self.client.post(
                f"/api/generations/{gen['id']}/edits",
                json={
                    "label": "Story",
                    "preset_id": "instagram-story",
                    "rotation": -12,
                    "crop": {"x": 0.2, "y": 0.1, "w": 0.6, "h": 0.8},
                    "out_w": 1080,
                    "out_h": 1920,
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())

        r = self.client.get("/api/account/export")
        self.assertEqual(r.status_code, 200)
        self.assertIn("attachment", r.headers.get("Content-Disposition", ""))
        payload = r.get_json()
        self.assertEqual(payload["user"]["email"], "export@example.com")
        self.assertEqual(len(payload["generations"]), 1)
        self.assertEqual(len(payload["generations"][0]["edits"]), 1)
        exported_edit = payload["generations"][0]["edits"][0]
        self.assertEqual((exported_edit["out_w"], exported_edit["out_h"]), (38, 38))
        self.assertEqual(exported_edit["export_mode"], "max")
        self.assertEqual(exported_edit["tilt_side"], 0.0)
        self.assertFalse(exported_edit["finalized"])
        self.assertIsNone(exported_edit["finalized_at"])
        self.assertGreaterEqual(len(payload["token_transactions"]), 2)
        self.assertEqual(len(payload["purchases"]), 1)
        raw = r.get_data(as_text=True)
        self.assertNotIn("password_hash", raw)
        self.assertNotIn("totp_secret", raw)
        self.assertNotIn("scrypt:", raw)

        conn = db.connect()
        try:
            purchase_ids = [
                row["id"]
                for row in conn.execute(
                    "SELECT id FROM purchases WHERE user_id = ?", (uid,)
                ).fetchall()
            ]
            tx_ids = [
                row["id"]
                for row in conn.execute(
                    "SELECT id FROM token_transactions WHERE user_id = ?", (uid,)
                ).fetchall()
            ]
        finally:
            conn.close()
        self.assertEqual(len(purchase_ids), 1)
        self.assertGreaterEqual(len(tx_ids), 2)

        r = self.client.post(
            "/api/account/delete",
            json={"password": "wrong-password"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.get_json()["code"], "invalid_password")

        self.logout()
        self.login_admin()
        r = self.client.post(
            "/api/account/delete",
            json={"password": config.admin_credentials()[1]},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.get_json()["code"], "admin_protected")
        self.logout()
        self.login("export@example.com", "DeleteMe1!")
        r = self.client.post(
            "/api/account/delete",
            json={"password": "DeleteMe1!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()["ok"])
        self.assertIsNone(self.client.get("/api/auth/me").get_json()["user"])
        self.assertEqual(self.client.get("/api/history").status_code, 401)

        conn = db.connect()
        try:
            self.assertEqual(
                conn.execute("SELECT COUNT(*) AS c FROM users WHERE id = ?", (uid,)).fetchone()["c"],
                0,
            )
            self.assertEqual(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM generations WHERE user_id = ?", (uid,)
                ).fetchone()["c"],
                0,
            )
            self.assertEqual(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM generation_edits WHERE generation_id = ?",
                    (gen["id"],),
                ).fetchone()["c"],
                0,
            )
            self.assertEqual(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM generation_thumbnails WHERE generation_id = ?",
                    (gen["id"],),
                ).fetchone()["c"],
                0,
            )
            self.assertEqual(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM token_transactions WHERE user_id = ?", (uid,)
                ).fetchone()["c"],
                0,
            )
            # Financial/audit rows survive anonymized for reconciliation.
            placeholders = ",".join("?" for _ in purchase_ids)
            self.assertEqual(
                conn.execute(
                    f"SELECT COUNT(*) AS c FROM purchases WHERE id IN ({placeholders}) "
                    "AND user_id IS NULL",
                    purchase_ids,
                ).fetchone()["c"],
                len(purchase_ids),
            )
            placeholders = ",".join("?" for _ in tx_ids)
            self.assertEqual(
                conn.execute(
                    f"SELECT COUNT(*) AS c FROM token_transactions WHERE id IN ({placeholders}) "
                    "AND user_id IS NULL",
                    tx_ids,
                ).fetchone()["c"],
                len(tx_ids),
            )
        finally:
            conn.close()
        fresh = self.app.test_client()
        r = fresh.post(
            "/api/auth/login",
            json={"email": "export@example.com", "password": "DeleteMe1!"},
            headers={"X-CSRF-Token": self.csrf(fresh)},
        )
        self.assertEqual(r.status_code, 401)

    def test_account_delete_removes_owned_community_use_reports(self):
        """Self-delete clears the departing owner's notes, not other owners'."""
        self.logout()
        owner = self.app.test_client()
        owner.environ_base["REMOTE_ADDR"] = "203.0.113.230"
        other = self.app.test_client()
        other.environ_base["REMOTE_ADDR"] = "203.0.113.231"
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.232"

        stamp = str(time.time_ns())
        owner_id = self.register(
            f"delete-notes-{stamp}@example.com",
            password="DeleteMe1!",
            device_token="d01d" * 8,
            client=owner,
        )["user"]["id"]
        other_id = self.register(
            f"keep-notes-{stamp}@example.com",
            device_token="d02d" * 8,
            client=other,
        )["user"]["id"]

        base = f"delcomm{int(time.time() * 1000)}"
        pub_owner = f"{base}-pub-owner"
        pending_owner = f"{base}-pending-owner"
        pub_other = f"{base}-pub-other"
        entry_ids = [pub_owner, pending_owner, pub_other]
        now = time.time()

        def add_entry(entry_id, user_id, status):
            # The existing helper creates the row+files under the shared test
            # media root; attach the owner afterwards.
            with db.db_connection() as conn:
                self.insert_showcase_entry(conn, entry_id, status=status)
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE showcase_entries SET user_id = ? WHERE id = ?",
                        (user_id, entry_id),
                    )

        def notes_for(entry_id):
            with db.db_connection() as conn:
                return [
                    dict(row)
                    for row in conn.execute(
                        "SELECT * FROM showcase_use_reports WHERE entry_id = ? "
                        "ORDER BY id",
                        (entry_id,),
                    ).fetchall()
                ]

        def add_note(entry_id, use_type, text, ts):
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "INSERT INTO showcase_use_reports "
                        "(entry_id, use_type, note, created_at, created_ts) "
                        "VALUES (?, ?, ?, ?, ?)",
                        (entry_id, use_type, text, db.now_iso(ts), ts),
                    )

        try:
            add_entry(pub_owner, owner_id, "published")
            add_entry(pending_owner, owner_id, "pending")
            add_entry(pub_other, other_id, "published")
            add_note(pub_owner, "personal", "Owner receipt one", now - 30)
            add_note(pub_owner, "social", "Owner receipt two", now - 20)
            add_note(pending_owner, "other", "Stray receipt on pending", now - 10)
            add_note(pub_other, "blog", "Other owner's receipt", now - 5)

            # Pre-delete sanity: both owners have notes and the public entry
            # can be downloaded (count 1).
            self.assertEqual(len(notes_for(pub_owner)), 2)
            self.assertEqual(len(notes_for(pending_owner)), 1)
            self.assertEqual(len(notes_for(pub_other)), 1)
            self.assertEqual(owner.get("/api/showcase/mine").get_json()["total"], 1)
            r = anon.get(f"/api/showcase/{pub_owner}/download/after")
            self.assertEqual(r.status_code, 200)
            r.close()

            r = owner.post(
                "/api/account/delete",
                json={"password": "DeleteMe1!"},
                headers=self.headers(owner),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["ok"])
            self.assertIsNone(owner.get("/api/auth/me").get_json()["user"])

            with db.db_connection() as conn:
                self.assertIsNone(
                    conn.execute(
                        "SELECT 1 FROM users WHERE id = ?", (owner_id,)
                    ).fetchone()
                )
                # Pending row is deleted; the published post survives ownerless.
                self.assertIsNone(
                    conn.execute(
                        "SELECT 1 FROM showcase_entries WHERE id = ?",
                        (pending_owner,),
                    ).fetchone()
                )
                survived = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (pub_owner,)
                ).fetchone()
                self.assertIsNotNone(survived)
                self.assertIsNone(survived["user_id"])
                self.assertEqual(survived["status"], "published")
                self.assertEqual(int(survived["download_count"]), 1)
                # The departing owner's notes are gone (published + pending).
                self.assertEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM showcase_use_reports "
                        "WHERE entry_id IN (?, ?)",
                        (pub_owner, pending_owner),
                    ).fetchone()["c"],
                    0,
                )
                # The other owner's post and note are untouched.
                other_row = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (pub_other,)
                ).fetchone()
                self.assertIsNotNone(other_row)
                self.assertEqual(other_row["user_id"], other_id)
                other_notes = notes_for(pub_other)
                self.assertEqual(len(other_notes), 1)
                self.assertEqual(other_notes[0]["note"], "Other owner's receipt")
                # Only the other owner's note remains in the shared test DB.
                self.assertEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM showcase_use_reports"
                    ).fetchone()["c"],
                    1,
                )

            # Entry behaviour is unchanged: pending files removed, published
            # files stay and the post remains public/downloadable.
            self.assertFalse(
                os.path.isdir(
                    os.path.join(config.MEDIA_DIR, "showcase", pending_owner)
                )
            )
            self.assertTrue(
                os.path.isdir(os.path.join(config.MEDIA_DIR, "showcase", pub_owner))
            )
            pub = anon.get("/api/showcase?limit=200").get_json()["items"]
            pub_item = next(item for item in pub if item["id"] == pub_owner)
            self.assertEqual(pub_item["download_count"], 1)
            r = anon.get(pub_item["after"]["download_url"])
            self.assertEqual(r.status_code, 200)
            r.close()
            pub = anon.get("/api/showcase?limit=200").get_json()["items"]
            self.assertEqual(
                next(item for item in pub if item["id"] == pub_owner)[
                    "download_count"
                ],
                2,
            )
            # The other owner's /mine still returns their receipt (and only
            # their own post).
            mine = other.get("/api/showcase/mine").get_json()
            self.assertEqual(mine["total"], 1)
            self.assertEqual(mine["items"][0]["id"], pub_other)
            self.assertEqual(mine["items"][0]["use_report_count"], 1)
            self.assertEqual(
                mine["items"][0]["use_reports"][0]["note"], "Other owner's receipt"
            )
        finally:
            for entry_id in entry_ids:
                shutil.rmtree(
                    os.path.join(config.MEDIA_DIR, "showcase", entry_id),
                    ignore_errors=True,
                )
            with db.db_connection() as conn:
                with db.transaction(conn):
                    placeholders = ",".join("?" for _ in entry_ids)
                    conn.execute(
                        f"DELETE FROM showcase_use_reports WHERE entry_id IN ({placeholders})",
                        tuple(entry_ids),
                    )
                    conn.execute(
                        f"DELETE FROM showcase_entries WHERE id IN ({placeholders})",
                        tuple(entry_ids),
                    )
                    conn.execute(
                        "DELETE FROM users WHERE id IN (?, ?)", (owner_id, other_id)
                    )

    # ── moderation ────────────────────────────────────────────────────
    def test_moderation_precheck_and_kie_policy_failures(self):
        self.logout()
        self.register("moderation@example.com")
        old_provider = config.MODERATION_PROVIDER
        old_key = config.OPENAI_API_KEY
        old_post = moderation.requests.post
        requests_seen = []

        class FakeModerationResponse:
            status_code = 200

            def json(self):
                return {
                    "results": [
                        {
                            "flagged": True,
                            "categories": {"sexual/minors": True, "sexual": True},
                            "category_scores": {"sexual/minors": 0.9, "sexual": 0.1},
                        }
                    ]
                }

        def fake_moderation_post(url, headers=None, json=None, timeout=None):
            requests_seen.append({"url": url, "json": json})
            return FakeModerationResponse()

        config.MODERATION_PROVIDER = "openai"
        config.OPENAI_API_KEY = "sk-test-moderation"
        moderation.requests.post = fake_moderation_post
        try:
            decision = moderation.moderate_image(PNG_BYTES, "image/png")
            self.assertFalse(decision["allowed"])
            self.assertIn("sexual/minors", decision["categories"])
            sent_url = requests_seen[0]["json"]["input"][0]["image_url"]["url"]
            self.assertTrue(sent_url.startswith("data:image/jpeg;base64,"))
            with self.mock_kie() as (kie_calls, _state):
                r = self.enhance()
                self.assertEqual(r.status_code, 400, r.get_json())
                self.assertEqual(r.get_json()["code"], "content_rejected")
                self.assertEqual(kie_calls["uploads"], 0)
                self.assertEqual(
                    self.client.get("/api/auth/me").get_json()["user"][
                        "free_generations_remaining"
                    ],
                    2,
                )
        finally:
            moderation.requests.post = old_post
            config.MODERATION_PROVIDER = old_provider
            config.OPENAI_API_KEY = old_key

        with self.mock_kie() as (_kie_calls, state):
            state["state"] = "fail"
            state["fail_msg"] = "safety filter triggered"
            r = self.enhance()
            self.assertEqual(r.status_code, 202, r.get_json())
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen["status"], "failed")
            self.assertTrue(gen["refunded"])
            self.assertEqual(gen["moderation_status"], "rejected")
            self.assertIn("content policy", gen["error"])
            self.assertEqual(
                self.client.get("/api/auth/me").get_json()["user"]["free_generations_remaining"], 2
            )

            state["fail_msg"] = "internal render timeout"
            r = self.enhance()
            self.assertEqual(r.status_code, 202, r.get_json())
            gen2 = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen2["status"], "failed")
            self.assertEqual(gen2["moderation_status"], "clear")
            self.assertTrue(gen2["refunded"])
            state["state"] = "success"
            state["fail_msg"] = "safety filter"

        self.logout()
        self.login_admin()
        rejected = self.client.get(
            "/api/admin/generations?moderation=rejected&q=moderation@example.com"
        ).get_json()
        self.assertEqual(rejected["total"], 1)
        item = rejected["generations"][0]
        self.assertEqual(item["moderation_status"], "rejected")
        self.assertIn("moderation_reason", item)
        clear = self.client.get(
            "/api/admin/generations?moderation=clear&q=moderation@example.com"
        ).get_json()
        self.assertEqual(clear["total"], 1)  # the generic (non-policy) failure
        stats = self.client.get("/api/admin/stats").get_json()
        self.assertGreaterEqual(stats["generations"]["moderation_rejected"], 1)

    # ── Stripe tax / portal / refunds ─────────────────────────────────
    def test_billing_tax_portal_and_admin_refund(self):
        self.logout()
        self.register("taxbuyer@example.com")
        uid = self.client.get("/api/auth/me").get_json()["user"]["id"]
        old_enabled = config.STRIPE_ENABLED
        old_secret = config.STRIPE_SECRET_KEY
        old_tax = config.STRIPE_TAX_ENABLED
        config.STRIPE_ENABLED = True
        config.STRIPE_SECRET_KEY = "sk_test_fake"
        config.STRIPE_TAX_ENABLED = True
        orig_create = billing.stripe.checkout.Session.create
        orig_retrieve = billing.stripe.checkout.Session.retrieve
        orig_customer = billing.stripe.Customer.create
        orig_portal = billing.stripe.billing_portal.Session.create
        orig_refund = billing.stripe.Refund.create

        class FakeSession(dict):
            pass

        session_id = "cs_tax_1"
        fake_session = FakeSession(
            id=session_id,
            payment_status="paid",
            amount_subtotal=2000,
            amount_total=2160,
            total_details={"amount_tax": 160},
            currency="usd",
            metadata={"user_id": str(uid), "pack_id": "pack_20", "tokens": "99999"},
            client_reference_id=str(uid),
            payment_intent="pi_tax_1",
            url="https://checkout.stripe.test/tax",
        )
        created = []
        portal_calls = []
        refund_calls = []
        customer_calls = []

        def fake_create(**kwargs):
            created.append(kwargs)
            return fake_session

        def fake_retrieve(sid):
            return fake_session

        def fake_customer(**kwargs):
            customer_calls.append(kwargs)
            return {"id": "cus_tax_1"}

        def fake_portal(**kwargs):
            portal_calls.append(kwargs)
            return {"url": "https://billing.stripe.test/portal"}

        def fake_refund(**kwargs):
            refund_calls.append(kwargs)
            return {"id": "re_tax_1", "amount": kwargs.get("amount")}

        billing.stripe.checkout.Session.create = staticmethod(fake_create)
        billing.stripe.checkout.Session.retrieve = staticmethod(fake_retrieve)
        billing.stripe.Customer.create = staticmethod(fake_customer)
        billing.stripe.billing_portal.Session.create = staticmethod(fake_portal)
        billing.stripe.Refund.create = staticmethod(fake_refund)
        try:
            r = self.client.post(
                "/api/billing/checkout", json={"pack_id": "pack_20"}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            kwargs = created[0]
            self.assertEqual(kwargs["customer"], "cus_tax_1")
            self.assertEqual(kwargs["automatic_tax"], {"enabled": True})
            self.assertEqual(kwargs["billing_address_collection"], "auto")
            self.assertEqual(kwargs["customer_update"], {"address": "auto", "name": "auto"})
            self.assertEqual(len(customer_calls), 1)

            r = self.client.post(
                "/api/billing/confirm", json={"session_id": session_id}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            body = r.get_json()
            self.assertEqual(body["tokens_added"], 90)
            self.assertEqual(body["user"]["token_balance"], 90)
            self.assertEqual(body["purchase"]["amount_cents"], 2000)
            self.assertEqual(body["purchase"]["tax_cents"], 160)
            purchase_id = body["purchase"]["id"]

            r = self.client.post("/api/billing/portal", headers=self.headers())
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["url"], "https://billing.stripe.test/portal")
            self.assertEqual(portal_calls[0]["customer"], "cus_tax_1")
            self.assertTrue(
                portal_calls[0]["return_url"].endswith("/account?tab=tokens"),
                portal_calls[0]["return_url"],
            )

            # A tax-inclusive total with the wrong pre-tax subtotal is rejected.
            bad = FakeSession(
                id="cs_tax_bad",
                payment_status="paid",
                amount_subtotal=100,
                amount_total=2160,
                total_details={"amount_tax": 160},
                currency="usd",
                metadata={"user_id": str(uid), "pack_id": "pack_20"},
                client_reference_id=str(uid),
                payment_intent="pi_bad",
            )
            with self.assertRaises(ValueError):
                billing.fulfill_checkout_session(bad)

            self.logout()
            self.login_admin()
            purchases = self.client.get("/api/admin/purchases").get_json()["purchases"]
            target = next(p for p in purchases if p["id"] == purchase_id)
            self.assertEqual(target["tax_cents"], 160)
            self.assertEqual(target["amount_cents"], 2000)
            r = self.client.post(
                f"/api/admin/purchases/{purchase_id}/refund",
                json={"reason": "duplicate purchase", "revoke_tokens": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            refund = r.get_json()["refund"]
            self.assertEqual(refund["status"], "refunded")
            # Stripe Tax is part of the charge and must be refunded too.
            self.assertEqual(refund["refunded_cents"], 2160)
            self.assertEqual(refund["tokens_removed"], 90)
            self.assertEqual(r.get_json()["purchase"]["refunded_cents"], 2160)
            self.assertEqual(refund_calls[0]["payment_intent"], "pi_tax_1")
            self.assertEqual(refund_calls[0]["amount"], 2160)
            self.assertEqual(refund_calls[0]["reason"], "requested_by_customer")
            self.assertEqual(refund_calls[0]["metadata"]["reason"], "duplicate purchase")
            conn = db.connect()
            try:
                refund_row = conn.execute(
                    "SELECT refunded_by_user_id FROM purchases WHERE id = ?", (purchase_id,)
                ).fetchone()
                self.assertIsNotNone(refund_row["refunded_by_user_id"])
            finally:
                conn.close()

            # A second refund is refused without calling Stripe again.
            r = self.client.post(
                f"/api/admin/purchases/{purchase_id}/refund",
                json={"reason": "again"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "already_refunded")
            self.assertEqual(len(refund_calls), 1)

            # Webhook-style repeated refund record is idempotent.
            again = billing._record_refund(
                refunded_total_cents=2160,
                refund_id="re_tax_webhook",
                reason="Refunded via Stripe",
                revoke_tokens=True,
                payment_intent="pi_tax_1",
            )
            self.assertTrue(again["already_recorded"])
            self.assertEqual(again["tokens_removed"], 0)

            stats = self.client.get("/api/admin/stats").get_json()["revenue"]
            self.assertGreaterEqual(stats["refunded_cents"], 2160)
            self.assertGreaterEqual(stats["refunded_purchases"], 1)

            self.logout()
            self.login("taxbuyer@example.com")
            me = self.client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["token_balance"], 0)
            ledger = self.client.get("/api/billing/transactions").get_json()["items"]
            debits = [tx for tx in ledger if tx["type"] == "admin_debit"]
            self.assertTrue(debits)
            self.assertEqual(debits[0]["delta"], -90)
            overview = self.client.get("/api/billing/overview").get_json()
            self.assertEqual(overview["purchases"][0]["status"], "refunded")
            self.assertEqual(overview["purchases"][0]["refunded_cents"], 2160)
        finally:
            billing.stripe.checkout.Session.create = orig_create
            billing.stripe.checkout.Session.retrieve = orig_retrieve
            billing.stripe.Customer.create = orig_customer
            billing.stripe.billing_portal.Session.create = orig_portal
            billing.stripe.Refund.create = orig_refund
            config.STRIPE_ENABLED = old_enabled
            config.STRIPE_SECRET_KEY = old_secret
            config.STRIPE_TAX_ENABLED = old_tax
            self.logout()

    # ── public landing / SEO / crawler files ──────────────────────────────
    def test_public_landing_seo_social_and_crawler_files(self):
        self.logout()
        old_base = config.PUBLIC_BASE_URL
        config.PUBLIC_BASE_URL = "https://8image.test"
        try:
            r = self.client.get("/")
            self.assertEqual(r.status_code, 200)
            html = r.get_data(as_text=True)
            self.assertIn('rel="canonical" href="https://8image.test/"', html)
            self.assertIn(
                'property="og:image" content="https://8image.test/og-image.png"', html
            )
            self.assertIn('property="og:url" content="https://8image.test/"', html)
            self.assertIn('name="twitter:card" content="summary_large_image"', html)
            self.assertIn('name="robots" content="index,follow"', html)
            self.assertIn(
                "Browse real before/after photos in the Community and download full-resolution results.",
                html,
            )
            self.assertNotIn("before/after public gallery", html)
            self.assertIn("application/ld+json", html)
            self.assertIn('"@type":"FAQPage"', html)
            self.assertIn('"@type":"SoftwareApplication"', html)
            self.assertIn('"price":"20"', html)
            self.assertNotIn("{{", html)
            # The curated landing demo is inlined into the shell so the hero
            # paints the admin-ordered first image without flashing the
            # built-in "City street" fallback on refresh.
            bootstrap_match = re.search(
                r'<script[^>]*id="landing-demo-bootstrap"[^>]*>(.*?)</script>',
                html,
                re.S,
            )
            self.assertIsNotNone(bootstrap_match)
            bootstrap = json.loads(bootstrap_match.group(1))
            public_demo = self.client.get("/api/landing/demo").get_json()
            self.assertTrue(public_demo["items"])
            # The HTML, API and search previews must describe the same controls.
            graph_match = re.search(
                r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S,
            )
            self.assertIsNotNone(graph_match)
            graph = json.loads(graph_match.group(1))["@graph"]
            questions = next(item["mainEntity"] for item in graph if item["@type"] == "FAQPage")
            self.assertEqual(bootstrap["faqs"], public_demo["faqs"])
            self.assertEqual(public_demo["faqs"], [
                {"q": question["name"], "a": question["acceptedAnswer"]["text"]}
                for question in questions
            ])
            answers = {item["q"]: item["a"] for item in public_demo["faqs"]}
            self.assertIn("resolution of the selected area", answers["What resolution and file format do I get?"])
            self.assertIn("four approvals earn 1 free token", answers["What is the Community?"])
            self.assertEqual(
                [item["id"] for item in bootstrap["items"]],
                [item["id"] for item in public_demo["items"]],
            )
            self.assertEqual(
                bootstrap["items"][0]["before"],
                public_demo["items"][0]["before"],
            )
            csp = r.headers.get("Content-Security-Policy", "")
            nonce_match = re.search(r"'nonce-([^']+)'", csp)
            self.assertIsNotNone(nonce_match)
            tag_match = re.search(
                r'<script[^>]*id="landing-demo-bootstrap"[^>]*nonce="([^"]+)"',
                html,
            )
            self.assertIsNotNone(tag_match)
            self.assertEqual(tag_match.group(1), nonce_match.group(1))
            r = self.client.get("/index.html")
            self.assertEqual(r.status_code, 200)
            index_html = r.get_data(as_text=True)
            self.assertNotIn("{{", index_html)
            self.assertIn('rel="canonical" href="https://8image.test/"', index_html)

            # App routes are noindex; legal/contact pages stay indexable.
            r = self.client.get("/admin")
            admin_html = r.get_data(as_text=True)
            self.assertIn('name="robots" content="noindex,nofollow"', admin_html)
            self.assertNotIn("application/ld+json", admin_html)
            r = self.client.get("/contact")
            contact_html = r.get_data(as_text=True)
            self.assertIn(
                'rel="canonical" href="https://8image.test/contact"', contact_html
            )
            self.assertIn('name="robots" content="index,follow"', contact_html)

            r = self.client.get("/robots.txt")
            self.assertEqual(r.status_code, 200)
            self.assertIn("text/plain", r.headers.get("Content-Type", ""))
            robots = r.get_data(as_text=True)
            self.assertIn("Disallow: /api/", robots)
            self.assertIn("Disallow: /admin", robots)
            self.assertIn("Sitemap: https://8image.test/sitemap.xml", robots)

            r = self.client.get("/sitemap.xml")
            self.assertEqual(r.status_code, 200)
            self.assertIn("xml", r.headers.get("Content-Type", ""))
            sitemap = r.get_data(as_text=True)
            self.assertIn("<loc>https://8image.test/</loc>", sitemap)
            self.assertIn("<loc>https://8image.test/signup</loc>", sitemap)
            self.assertIn("<loc>https://8image.test/privacy</loc>", sitemap)
            self.assertNotIn("/admin", sitemap)

            r = self.client.get("/og-image.png")
            self.assertEqual(r.status_code, 200)
            self.assertGreater(len(r.data), 10000)
            r.close()
            r = self.client.get("/samples/street-before.webp")
            self.assertEqual(r.status_code, 200)
            r.close()
            r = self.client.get("/samples/street-after.webp")
            self.assertEqual(r.status_code, 200)
            r.close()
            r = self.client.get("/showcase")
            self.assertEqual(r.status_code, 200)
            self.assertIn('name="robots" content="index,follow"', r.get_data(as_text=True))
            r.close()
            self.assertIn("<loc>https://8image.test/showcase</loc>", sitemap)
            r = self.client.get("/testimonials")
            self.assertEqual(r.status_code, 301)
            self.assertTrue(r.headers["Location"].endswith("/showcase"))
            r.close()
            r = self.client.get("/site.webmanifest")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.get_json()["short_name"], "8image")
            r.close()
        finally:
            config.PUBLIC_BASE_URL = old_base

    def test_help_tutorial_page_metadata_guide_and_demo_assets(self):
        self.logout()
        old_base = config.PUBLIC_BASE_URL
        config.PUBLIC_BASE_URL = "https://8image.test"
        try:
            r = self.client.get("/help")
            self.assertEqual(r.status_code, 200)
            html = r.get_data(as_text=True)
            self.assertIn("Help &amp; tutorials — How to use 8image", html)
            self.assertIn('rel="canonical" href="https://8image.test/help"', html)
            self.assertIn('property="og:url" content="https://8image.test/help"', html)
            self.assertIn(
                'property="og:title" content="Help &amp; tutorials — How to use 8image"',
                html,
            )
            self.assertIn('name="robots" content="index,follow"', html)
            self.assertIn("Learn 8image step by step", html)
            self.assertIn("full control reference", html)
            self.assertIn("application/ld+json", html)
            self.assertIn('"@type":"WebPage"', html)
            self.assertIn('"url":"https://8image.test/help"', html)
            self.assertNotIn("FAQPage", html)
            self.assertNotIn("{{", html)
            r.close()

            sitemap = self.client.get("/sitemap.xml").get_data(as_text=True)
            self.assertIn("<loc>https://8image.test/help</loc>", sitemap)

            guide = self.client.get("/help/8image-help-guide.txt")
            self.assertEqual(guide.status_code, 200)
            self.assertIn("text/plain", guide.headers.get("Content-Type", ""))
            guide_text = guide.get_data(as_text=True)
            self.assertGreater(len(guide_text), 10000)
            self.assertIn("Save photo", guide_text)
            self.assertIn("Other versions", guide_text)
            guide_copy = " ".join(guide_text.split())
            self.assertIn("Crop → Adjust → Brand → Finish", guide_copy)
            self.assertIn("pinch to zoom", guide_copy.lower())
            self.assertIn("drag the ruler", guide_copy.lower())
            self.assertNotIn("Press one more time to unlock", guide_copy)
            self.assertIn("Enhanced 8K", guide_text)
            self.assertIn("logo-only", guide_text.lower())
            guide.close()

            manifest_resp = self.client.get("/help/media-manifest.json")
            self.assertEqual(manifest_resp.status_code, 200)
            self.assertIn("json", manifest_resp.headers.get("Content-Type", ""))
            manifest = manifest_resp.get_json()
            demos = manifest.get("demos") or {}
            expected = {
                "enhance-desktop",
                "editor-desktop",
                "branding-logo-edge",
                "download-history",
                "gallery-desktop",
                "mobile-editor",
                "submit-gallery",
            }
            self.assertEqual(set(demos), expected)
            for demo_id in sorted(expected):
                entry = demos[demo_id]
                self.assertGreaterEqual(entry.get("durationSec", 0), 8, demo_id)
                self.assertGreaterEqual(len(entry.get("captions") or []), 3, demo_id)
                self.assertGreater(entry.get("webmBytes", 0), 100000, demo_id)
                self.assertGreater(entry.get("gifBytes", 0), 100000, demo_id)
                self.assertGreater(entry.get("posterBytes", 0), 5000, demo_id)
                for suffix, expected_type in (
                    (".webm", "video/webm"),
                    (".gif", "image/gif"),
                    ("-poster.jpg", "image/jpeg"),
                ):
                    asset = self.client.head(f"/help/{demo_id}{suffix}")
                    self.assertEqual(asset.status_code, 200, (demo_id, suffix))
                    self.assertIn(
                        expected_type,
                        asset.headers.get("Content-Type", "").lower(),
                        (demo_id, suffix),
                    )
                    self.assertGreater(
                        int(asset.headers.get("Content-Length", "0")),
                        10000,
                        (demo_id, suffix),
                    )
                    asset.close()

            # A help sub-path that is not a real asset stays a normal noindex 404.
            missing = self.client.get("/help/no-such-demo")
            self.assertEqual(missing.status_code, 404)
            self.assertIn(
                'name="robots" content="noindex,nofollow"',
                missing.get_data(as_text=True),
            )
        finally:
            config.PUBLIC_BASE_URL = old_base

    # ── first-party analytics / funnel ────────────────────────────────────
    def test_analytics_events_and_admin_funnel(self):
        self.logout()
        me = self.client.get("/api/auth/me").get_json()
        self.assertTrue(me["analytics_enabled"])
        headers = {"X-CSRF-Token": me["csrf_token"]}

        r = self.client.post(
            "/api/analytics/event", json={"name": "not_allowed"}, headers=headers
        )
        self.assertEqual(r.status_code, 400)

        r = self.client.post(
            "/api/analytics/event",
            json={
                "name": "page_view",
                "path": "/?utm_source=reddit",
                "visitor_id": "visitor_atlas_1",
                "attribution": {
                    "source": "reddit",
                    "medium": "social",
                    "campaign": "launch",
                    "referrer": "reddit.com",
                },
            },
            headers=headers,
        )
        self.assertEqual(r.status_code, 204)
        r = self.client.post(
            "/api/analytics/event",
            json={
                "name": "cta_click",
                "path": "/",
                "visitor_id": "visitor_atlas_1",
                "meta": {"location": "hero"},
            },
            headers=headers,
        )
        self.assertEqual(r.status_code, 204)

        registered = self.register(
            "funnel@example.com",
            attribution={
                "source": "reddit",
                "medium": "social",
                "campaign": "launch",
                "referrer": "reddit.com",
            },
            visitor_id="visitor_atlas_1",
        )
        uid = registered["user"]["id"]
        self.assertFalse(registered["user"]["email_verified"])
        self.assertFalse(registered["verification_email_sent"])

        conn = db.connect()
        try:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
            self.assertEqual(row["signup_source"], "reddit")
            self.assertEqual(row["signup_medium"], "social")
            self.assertEqual(row["signup_campaign"], "launch")
            self.assertEqual(row["signup_referrer"], "reddit.com")
        finally:
            conn.close()

        with self.mock_kie():
            r = self.enhance()
            self.assertEqual(r.status_code, 202, r.get_json())
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen["status"], "success")

        ts = time.time()
        with db.db_connection() as conn:
            conn.execute(
                """
                INSERT INTO purchases
                    (user_id, stripe_session_id, pack_id, amount_cents, tokens,
                     currency, status, created_at, created_ts, paid_at, paid_ts)
                VALUES (?, 'cs_analytics_test', 'pack_20', 2000, 90,
                        'usd', 'paid', ?, ?, ?, ?)
                """,
                (uid, db.now_iso(ts), ts, db.now_iso(ts), ts),
            )
            names = {
                row["name"]
                for row in conn.execute(
                    "SELECT DISTINCT name FROM analytics_events"
                ).fetchall()
            }
        self.assertTrue(
            {"page_view", "cta_click", "signup", "generation_started", "generation_succeeded"}
            <= names
        )

        self.logout()
        self.login_admin()
        r = self.client.get("/api/admin/analytics?days=30")
        self.assertEqual(r.status_code, 200, r.get_json())
        data = r.get_json()
        self.assertEqual(data["range_days"], 30)
        self.assertTrue(data["tracking_enabled"])
        self.assertGreaterEqual(data["visitors"]["unique"], 1)
        self.assertGreaterEqual(data["visitors"]["landing_views"], 1)
        funnel = data["funnel"]
        self.assertGreaterEqual(funnel["signups"], 1)
        self.assertGreaterEqual(funnel["generated"], 1)
        self.assertGreaterEqual(funnel["paid"], 1)
        self.assertGreaterEqual(funnel["revenue_cents"], 2000)
        self.assertIsNotNone(funnel["signup_to_paid_pct"])
        self.assertGreaterEqual(len(data["daily"]), 30)
        self.assertIn("signup", data["events"])
        source = next((s for s in data["sources"] if s["source"] == "reddit"), None)
        self.assertIsNotNone(source, data["sources"])
        self.assertGreaterEqual(source["signups"], 1)
        self.assertGreaterEqual(source["generated"], 1)
        self.assertGreaterEqual(source["paid"], 1)
        self.assertTrue(any(page["path"] == "/" for page in data["top_pages"]))

        # Non-admin users cannot read marketing analytics.
        self.logout()
        self.login("funnel@example.com")
        self.assertEqual(self.client.get("/api/admin/analytics").status_code, 403)

        # Turning analytics off stops event collection but leaves the funnel.
        old_enabled = config.ANALYTICS_ENABLED
        config.ANALYTICS_ENABLED = False
        try:
            self.logout()
            fresh = self.client.get("/api/auth/me").get_json()
            self.assertFalse(fresh["analytics_enabled"])
            before = db.connect()
            try:
                before_count = before.execute(
                    "SELECT COUNT(*) AS c FROM analytics_events"
                ).fetchone()["c"]
            finally:
                before.close()
            r = self.client.post(
                "/api/analytics/event",
                json={"name": "page_view", "path": "/"},
                headers={"X-CSRF-Token": fresh["csrf_token"]},
            )
            self.assertEqual(r.status_code, 204)
            after = db.connect()
            try:
                after_count = after.execute(
                    "SELECT COUNT(*) AS c FROM analytics_events"
                ).fetchone()["c"]
            finally:
                after.close()
            self.assertEqual(before_count, after_count)
        finally:
            config.ANALYTICS_ENABLED = old_enabled
            self.logout()

    # ── email verification ─────────────────────────────────────────────────
    def test_email_verification_unlocks_free_trial(self):
        self.logout()
        old_enabled = config.EMAIL_ENABLED
        old_required = config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL
        old_send = auth.email_service.send_verification_email
        sent = []

        def fake_send(to_email, verify_url, expires_hours, include_trial=True):
            sent.append((to_email, verify_url, expires_hours, include_trial))
            return True

        config.EMAIL_ENABLED = True
        config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL = True
        auth.email_service.send_verification_email = fake_send
        try:
            data = self.register("verify-me@example.com", password="Passw0rd!")
            self.assertFalse(data["user"]["email_verified"])
            self.assertTrue(data["verification_email_sent"])
            self.assertTrue(data["email_verification_required"])
            self.assertEqual(len(sent), 1)
            self.assertEqual(sent[0][0], "verify-me@example.com")
            self.assertIn("/verify-email?token=", sent[0][1])
            self.assertTrue(sent[0][3])
            first_token = parse_qs(urlparse(sent[0][1]).query)["token"][0]

            me = self.client.get("/api/auth/me").get_json()
            self.assertTrue(me["email_verification_required"])
            self.assertFalse(me["user"]["email_verified"])

            # Free trial is gated until the email address is verified.
            with self.mock_kie() as (calls, _state):
                r = self.enhance()
                self.assertEqual(r.status_code, 403, r.get_json())
                self.assertEqual(r.get_json()["code"], "email_verification_required")
                self.assertEqual(calls["uploads"], 0)
            self.assertEqual(self.client.get("/api/history").get_json()["total"], 0)

            # Resending issues a fresh token and invalidates the previous one.
            r = self.client.post("/api/auth/verify-email/resend", headers=self.headers())
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(len(sent), 2)
            second_token = parse_qs(urlparse(sent[1][1]).query)["token"][0]
            self.assertNotEqual(first_token, second_token)
            r = self.client.post(
                "/api/auth/verify-email",
                json={"token": first_token},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "invalid_token")

            r = self.client.post(
                "/api/auth/verify-email",
                json={"token": second_token},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["email_verified"])
            # Single-use token.
            r = self.client.post(
                "/api/auth/verify-email",
                json={"token": second_token},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertTrue(
                self.client.get("/api/auth/me").get_json()["user"]["email_verified"]
            )

            with self.mock_kie() as (calls, _state):
                r = self.enhance()
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(r.get_json()["generation"]["id"])
                self.assertEqual(gen["status"], "success")
                self.assertEqual(calls["uploads"], 1)

            r = self.client.post("/api/auth/verify-email/resend", headers=self.headers())
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["already_verified"])
            self.assertEqual(len(sent), 2)
        finally:
            auth.email_service.send_verification_email = old_send
            config.EMAIL_ENABLED = old_enabled
            config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL = old_required
            self.logout()

    def test_auth_hardening_and_failed_trial_accounting(self):
        # OAuth `next` sanitization rejects control characters and backslashes.
        self.assertEqual(auth._sanitize_next("/history"), "/history")
        self.assertEqual(auth._sanitize_next("/\t/evil.example"), "/")
        self.assertEqual(auth._sanitize_next("/\n//evil.example"), "/")
        self.assertEqual(auth._sanitize_next("//evil.example"), "/")
        self.assertEqual(auth._sanitize_next("/\\evil.example"), "/")

        # Non-object JSON bodies get a 400 instead of a 500.
        r = self.client.post(
            "/api/auth/login",
            data="[]",
            content_type="application/json",
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 400, r.get_json())

        # OAuth never auto-links into an unverified password account.
        self.logout()
        info = self.register("prehijack@example.com", device_token="0" * 32)
        uid = info["user"]["id"]
        profile = {
            "provider": "google",
            "provider_user_id": "google-prehijack",
            "email": "prehijack@example.com",
            "email_is_real": True,
            "name": "Prehijack",
            "avatar_url": None,
            "username": "prehijack",
        }
        with self.assertRaises(auth.OAuthError):
            auth._provision_oauth_user(profile)
        conn = db.connect()
        try:
            self.assertEqual(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM oauth_accounts WHERE provider_user_id = ?",
                    ("google-prehijack",),
                ).fetchone()["c"],
                0,
            )
            with db.transaction(conn):
                conn.execute(
                    "UPDATE users SET email_verified = 1 WHERE id = ?", (uid,)
                )
        finally:
            conn.close()
        self.assertEqual(auth._provision_oauth_user(profile), uid)
        self.logout()

        # A failed free-trial generation restores the credit and its anti-abuse
        # counters, so the user can actually retry the free trial.
        old_limits = (
            config.FREE_TRIAL_IP_LIMIT,
            config.FREE_TRIAL_DEVICE_LIMIT,
            config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT,
        )
        try:
            c = self.app.test_client()
            c.environ_base["REMOTE_ADDR"] = "198.51.100.70"
            self.register(
                "failed-free@example.com", device_token="deadbeef" * 4, client=c
            )
            config.FREE_TRIAL_IP_LIMIT = 1
            config.FREE_TRIAL_DEVICE_LIMIT = 1
            config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT = 10000
            with self.mock_kie() as (calls, state):
                state["create_error"] = kie_service.KieError("bad input", code=422)
                r = self.enhance(client=c, device_token="deadbeef" * 4)
                self.assertEqual(r.status_code, 202, r.get_json())
                failed = self.wait_generation(
                    r.get_json()["generation"]["id"], client=c
                )
                self.assertEqual(failed["status"], "failed")
                self.assertTrue(failed["refunded"])
                self.assertEqual(
                    c.get("/api/auth/me").get_json()["user"][
                        "free_generations_remaining"
                    ],
                    2,
                )
                state["create_error"] = None
                r = self.enhance(client=c, device_token="deadbeef" * 4)
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(
                    r.get_json()["generation"]["id"], client=c
                )
                self.assertEqual(gen["status"], "success")
                self.assertEqual(gen["mode"], "free")
                self.assertTrue(gen["watermark"])
                # A successful use still counts against the cap.
                r = self.enhance(client=c, device_token="deadbeef" * 4)
                self.assertEqual(r.status_code, 403, r.get_json())
                self.assertEqual(r.get_json()["code"], "free_trial_unavailable")
            self.logout(c)
        finally:
            (
                config.FREE_TRIAL_IP_LIMIT,
                config.FREE_TRIAL_DEVICE_LIMIT,
                config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT,
            ) = old_limits

    def test_auth_rate_limits_and_security_headers(self):
        old = (
            auth.LOGIN_FAILURE_LIMIT,
            auth.LOGIN_IP_FAILURE_LIMIT,
            auth.SIGNUP_LIMIT,
            auth.RESET_REQUEST_IP_LIMIT,
            auth.RESET_REQUEST_EMAIL_LIMIT,
            config.EMAIL_ENABLED,
        )
        try:
            # Login failures are capped per IP+email (and separately per IP).
            login_client = self.app.test_client()
            login_client.environ_base["REMOTE_ADDR"] = "203.0.113.201"
            auth.LOGIN_FAILURE_LIMIT = 2
            auth.LOGIN_IP_FAILURE_LIMIT = 100
            for _ in range(2):
                r = login_client.post(
                    "/api/auth/login",
                    json={"email": "ratelimit@example.com", "password": "WrongPass1!"},
                    headers={"X-CSRF-Token": self.csrf(login_client)},
                )
                self.assertEqual(r.status_code, 401, r.get_json())
            r = login_client.post(
                "/api/auth/login",
                json={"email": "ratelimit@example.com", "password": "WrongPass1!"},
                headers={"X-CSRF-Token": self.csrf(login_client)},
            )
            self.assertEqual(r.status_code, 429, r.get_json())
            self.assertEqual(r.get_json()["code"], "rate_limited")
            self.assertIn("Too many failed sign-in attempts", r.get_json()["error"])

            # Reset the failed-login buckets so the remaining checks start clean.
            auth._clear_attempts(auth._login_failures, "203.0.113.201:ratelimit@example.com")
            auth._clear_attempts(auth._login_ip_failures, "ip:203.0.113.201")
            self.register("rate-ok@example.com", client=login_client)
            self.login("rate-ok@example.com", client=login_client)

            # Sign-up attempts are capped per IP before validation.
            signup_client = self.app.test_client()
            signup_client.environ_base["REMOTE_ADDR"] = "203.0.113.202"
            auth.SIGNUP_LIMIT = 2
            for i in range(2):
                r = signup_client.post(
                    "/api/auth/register",
                    json={"email": f"not-an-email-{i}", "password": "Passw0rd!"},
                    headers={"X-CSRF-Token": self.csrf(signup_client)},
                )
                self.assertEqual(r.status_code, 400, r.get_json())
            r = signup_client.post(
                "/api/auth/register",
                json={"email": "not-an-email-3", "password": "Passw0rd!"},
                headers={"X-CSRF-Token": self.csrf(signup_client)},
            )
            self.assertEqual(r.status_code, 429, r.get_json())
            self.assertEqual(r.get_json()["code"], "rate_limited")

            # Password-reset requests are capped per email and per IP, even
            # when SMTP is disabled (to avoid email bombing / enumeration).
            reset_client = self.app.test_client()
            reset_client.environ_base["REMOTE_ADDR"] = "203.0.113.203"
            auth.RESET_REQUEST_EMAIL_LIMIT = 2
            auth.RESET_REQUEST_IP_LIMIT = 100
            config.EMAIL_ENABLED = False
            for _ in range(2):
                r = reset_client.post(
                    "/api/auth/password/forgot",
                    json={"email": "ratelimit@example.com"},
                    headers={"X-CSRF-Token": self.csrf(reset_client)},
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertFalse(r.get_json()["email_enabled"])
            r = reset_client.post(
                "/api/auth/password/forgot",
                json={"email": "ratelimit@example.com"},
                headers={"X-CSRF-Token": self.csrf(reset_client)},
            )
            self.assertEqual(r.status_code, 429, r.get_json())
            self.assertEqual(r.get_json()["code"], "rate_limited")

            auth.RESET_REQUEST_EMAIL_LIMIT = 100
            auth.RESET_REQUEST_IP_LIMIT = 1
            reset_client2 = self.app.test_client()
            reset_client2.environ_base["REMOTE_ADDR"] = "203.0.113.204"
            r = reset_client2.post(
                "/api/auth/password/forgot",
                json={"email": "first-reset@example.com"},
                headers={"X-CSRF-Token": self.csrf(reset_client2)},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = reset_client2.post(
                "/api/auth/password/forgot",
                json={"email": "second-reset@example.com"},
                headers={"X-CSRF-Token": self.csrf(reset_client2)},
            )
            self.assertEqual(r.status_code, 429, r.get_json())

            # Security headers on API and HTML responses; API responses are
            # never cached by browsers/proxies.
            r = self.client.get("/api/auth/me")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertEqual(r.headers.get("X-Frame-Options"), "DENY")
            self.assertEqual(
                r.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin"
            )
            self.assertEqual(
                r.headers.get("Permissions-Policy"),
                "camera=(), microphone=(), geolocation=()",
            )
            self.assertEqual(r.headers.get("Cache-Control"), "no-store")

            r = self.client.get("/api/does-not-exist")
            self.assertEqual(r.status_code, 404)
            self.assertEqual(r.headers.get("Cache-Control"), "no-store")
            self.assertEqual(r.headers.get("X-Content-Type-Options"), "nosniff")

            r = self.client.get("/")
            self.assertEqual(r.status_code, 200)
            self.assertIn("text/html", r.headers.get("Content-Type", ""))
            self.assertEqual(r.headers.get("Cache-Control"), "no-cache")
            self.assertEqual(r.headers.get("X-Frame-Options"), "DENY")
        finally:
            (
                auth.LOGIN_FAILURE_LIMIT,
                auth.LOGIN_IP_FAILURE_LIMIT,
                auth.SIGNUP_LIMIT,
                auth.RESET_REQUEST_IP_LIMIT,
                auth.RESET_REQUEST_EMAIL_LIMIT,
                config.EMAIL_ENABLED,
            ) = old
            for bucket, key in (
                (auth._login_failures, "203.0.113.201:ratelimit@example.com"),
                (auth._login_ip_failures, "ip:203.0.113.201"),
                (auth._signup_attempts, "203.0.113.202"),
                (auth._reset_requests, "ip:203.0.113.203"),
                (auth._reset_requests, "email:ratelimit@example.com"),
                (auth._reset_requests, "ip:203.0.113.204"),
                (auth._reset_requests, "email:first-reset@example.com"),
                (auth._reset_requests, "email:second-reset@example.com"),
            ):
                auth._clear_attempts(bucket, key)

    def test_existing_database_migrates_new_columns(self):
        """Old databases must migrate cleanly before new indexes are created."""
        import showcase as showcase_mod

        tmpdir = tempfile.mkdtemp(prefix="8image-migrate-")
        path = os.path.join(tmpdir, "old.db")
        conn = sqlite3.connect(path)
        try:
            conn.execute(
                """
                CREATE TABLE abuse_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL,
                    scope TEXT NOT NULL,
                    key TEXT NOT NULL,
                    amount INTEGER NOT NULL DEFAULT 1,
                    user_id INTEGER,
                    ts REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE purchases (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    stripe_session_id TEXT NOT NULL UNIQUE,
                    pack_id TEXT NOT NULL,
                    amount_cents INTEGER NOT NULL,
                    tokens INTEGER NOT NULL,
                    currency TEXT NOT NULL DEFAULT 'usd',
                    status TEXT NOT NULL DEFAULT 'pending',
                    created_at TEXT NOT NULL,
                    created_ts REAL NOT NULL
                )
                """
            )
            # Pre-final-edit generation_edits / showcase_entries schemas: the
            # startup migration must add the new columns without touching rows.
            conn.execute(
                """
                CREATE TABLE generation_edits (
                    id TEXT PRIMARY KEY,
                    generation_id TEXT NOT NULL,
                    user_id INTEGER NOT NULL,
                    label TEXT NOT NULL,
                    preset_id TEXT NOT NULL,
                    rotation REAL NOT NULL DEFAULT 0,
                    crop_x REAL NOT NULL DEFAULT 0,
                    crop_y REAL NOT NULL DEFAULT 0,
                    crop_w REAL NOT NULL DEFAULT 1,
                    crop_h REAL NOT NULL DEFAULT 1,
                    out_w INTEGER NOT NULL,
                    out_h INTEGER NOT NULL,
                    zoom REAL NOT NULL DEFAULT 1,
                    tilt REAL NOT NULL DEFAULT 0,
                    export_mode TEXT,
                    watermark_config TEXT,
                    created_at TEXT NOT NULL,
                    created_ts REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE showcase_entries (
                    id TEXT PRIMARY KEY,
                    user_id INTEGER,
                    generation_id TEXT NOT NULL UNIQUE,
                    status TEXT NOT NULL DEFAULT 'pending',
                    display_name TEXT,
                    caption TEXT,
                    featured INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    is_admin INTEGER NOT NULL DEFAULT 0,
                    before_full_path TEXT NOT NULL,
                    after_full_path TEXT NOT NULL,
                    after_master_path TEXT NOT NULL,
                    before_display_path TEXT,
                    after_display_path TEXT,
                    before_thumb_path TEXT,
                    after_thumb_path TEXT,
                    before_width INTEGER,
                    before_height INTEGER,
                    after_width INTEGER,
                    after_height INTEGER,
                    before_bytes INTEGER,
                    after_bytes INTEGER,
                    watermark_config TEXT,
                    credit_awarded INTEGER NOT NULL DEFAULT 0,
                    approved_by_user_id INTEGER,
                    created_at TEXT NOT NULL,
                    created_ts REAL NOT NULL,
                    reviewed_at TEXT,
                    reviewed_ts REAL,
                    published_at TEXT,
                    published_ts REAL,
                    updated_at TEXT,
                    updated_ts REAL
                )
                """
            )
            ts = time.time()
            conn.execute(
                """
                INSERT INTO generation_edits
                    (id, generation_id, user_id, label, preset_id, rotation,
                     crop_x, crop_y, crop_w, crop_h, out_w, out_h, zoom, tilt,
                     export_mode, watermark_config, created_at, created_ts)
                VALUES ('legacy-edit', 'legacy-gen', 1, 'Legacy', 'custom', 5,
                        0, 0, 1, 1, 32, 24, 1, 7, 'max', NULL, ?, ?)
                """,
                (db.now_iso(ts), ts),
            )
            conn.execute(
                """
                INSERT INTO showcase_entries
                    (id, user_id, generation_id, status, display_name, caption,
                     featured, sort_order, is_admin,
                     before_full_path, after_full_path, after_master_path,
                     before_width, before_height, after_width, after_height,
                     before_bytes, after_bytes, created_at, created_ts,
                     published_at, published_ts, updated_at, updated_ts)
                VALUES ('legacy-entry', NULL, 'legacy-gen', 'published', 'Legacy',
                        '', 0, 0, 0, 'showcase/legacy-entry/before.png',
                        'showcase/legacy-entry/after.png',
                        'showcase/legacy-entry/after.png', 32, 24, 32, 24, 10, 10,
                        ?, ?, ?, ?, ?, ?)
                """,
                (
                    db.now_iso(ts),
                    ts,
                    db.now_iso(ts),
                    ts,
                    db.now_iso(ts),
                    ts,
                ),
            )
            conn.commit()
        finally:
            conn.close()
        try:
            db.init_db(path)
            conn = sqlite3.connect(path)
            conn.row_factory = sqlite3.Row
            try:
                abuse_cols = {
                    row["name"] for row in conn.execute("PRAGMA table_info(abuse_events)")
                }
                self.assertIn("generation_id", abuse_cols)
                abuse_idx = {
                    row["name"] for row in conn.execute("PRAGMA index_list(abuse_events)")
                }
                self.assertIn("idx_abuse_events_generation", abuse_idx)
                purchase_cols = {
                    row["name"] for row in conn.execute("PRAGMA table_info(purchases)")
                }
                self.assertIn("refunded_by_user_id", purchase_cols)
                edit_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(generation_edits)")
                }
                for col in ("pan_x", "pan_y", "tilt_side", "finalized_at", "finalized_ts"):
                    self.assertIn(col, edit_cols)
                showcase_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(showcase_entries)")
                }
                for col in (
                    "edited_full_path",
                    "edited_display_path",
                    "edited_thumb_path",
                    "edited_width",
                    "edited_height",
                    "edited_bytes",
                    "edit_recipe",
                    "download_count",
                ):
                    self.assertIn(col, showcase_cols)
                use_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(showcase_use_reports)")
                }
                self.assertEqual(
                    use_cols,
                    {"id", "entry_id", "use_type", "note", "created_at", "created_ts"},
                )
                use_indexes = {
                    row["name"]
                    for row in conn.execute("PRAGMA index_list(showcase_use_reports)")
                }
                self.assertIn("idx_showcase_use_reports_entry", use_indexes)
                self.assertIn("idx_showcase_use_reports_ts", use_indexes)

                # Migrated legacy rows stay valid: defaults + legacy fallback.
                legacy_edit = conn.execute(
                    "SELECT * FROM generation_edits WHERE id = 'legacy-edit'"
                ).fetchone()
                self.assertEqual(legacy_edit["tilt_side"], 0)
                self.assertIsNone(legacy_edit["finalized_at"])
                self.assertIsNone(legacy_edit["finalized_ts"])
                edit_data = generation.serialize_edit(legacy_edit)
                self.assertEqual(edit_data["tilt"], 7.0)
                self.assertEqual(edit_data["tilt_side"], 0.0)
                self.assertEqual((edit_data["pan_x"], edit_data["pan_y"]), (0.0, 0.0))
                self.assertFalse(edit_data["finalized"])
                self.assertIsNone(edit_data["finalized_at"])
                legacy_entry = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = 'legacy-entry'"
                ).fetchone()
                self.assertEqual(int(legacy_entry["download_count"]), 0)
                self.assertIsNone(legacy_entry["edited_full_path"])
                pub_entry = showcase_mod.serialize_public_entry(legacy_entry)
                self.assertEqual(pub_entry["download_count"], 0)
                self.assertFalse(pub_entry["edited"]["has_edit"])
                self.assertEqual(pub_entry["edited"]["width"], 32)
                self.assertEqual(pub_entry["edited"]["height"], 24)
                self.assertEqual(pub_entry["edited"]["bytes"], 10)
                self.assertIn(
                    "/media/edited/display", pub_entry["edited"]["display_url"]
                )
                self.assertIn(
                    "/download/edited", pub_entry["edited"]["download_url"]
                )
            finally:
                conn.close()
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    def test_prior_release_database_gains_community_download_count_and_use_reports(self):
        """_migrate alone adds the Community column/table on a prior-release DB."""
        import showcase as showcase_mod

        tmpdir = tempfile.mkdtemp(prefix="8image-community-migrate-")
        path = os.path.join(tmpdir, "prior.db")
        try:
            db.init_db(path)
            ts = time.time()
            raw = sqlite3.connect(path)
            try:
                # Roll the fresh schema back to the release before the Community
                # loop: no download_count column and no use-report table. The
                # pre-existing row stands in for a deployed database's data.
                raw.execute("DROP TABLE showcase_use_reports")
                raw.execute("ALTER TABLE showcase_entries DROP COLUMN download_count")
                raw.execute(
                    """
                    INSERT INTO showcase_entries
                        (id, generation_id, status, before_full_path,
                         after_full_path, after_master_path, created_at, created_ts)
                    VALUES ('prior-entry', 'prior-gen', 'published',
                            'showcase/prior-entry/before.png',
                            'showcase/prior-entry/after.png',
                            'showcase/prior-entry/after.png', ?, ?)
                    """,
                    (db.now_iso(ts), ts),
                )
                raw.commit()
            finally:
                raw.close()

            conn = db.connect(path)
            try:
                db._migrate(conn)
                cols = {
                    row["name"]: row
                    for row in conn.execute("PRAGMA table_info(showcase_entries)")
                }
                self.assertIn("download_count", cols)
                self.assertEqual(int(cols["download_count"]["notnull"]), 1)
                self.assertEqual(int(cols["download_count"]["dflt_value"]), 0)
                use_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(showcase_use_reports)")
                }
                self.assertEqual(
                    use_cols,
                    {"id", "entry_id", "use_type", "note", "created_at", "created_ts"},
                )
                use_indexes = {
                    row["name"]
                    for row in conn.execute("PRAGMA index_list(showcase_use_reports)")
                }
                self.assertIn("idx_showcase_use_reports_entry", use_indexes)
                self.assertIn("idx_showcase_use_reports_ts", use_indexes)
                entry = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = 'prior-entry'"
                ).fetchone()
                self.assertEqual(int(entry["download_count"]), 0)
                self.assertEqual(
                    showcase_mod.serialize_public_entry(entry)["download_count"], 0
                )
                # The migrated table accepts notes and the row can be counted.
                with db.transaction(conn):
                    conn.execute(
                        "INSERT INTO showcase_use_reports "
                        "(entry_id, use_type, note, created_at, created_ts) "
                        "VALUES ('prior-entry', 'personal', 'test', ?, ?)",
                        (db.now_iso(ts), ts),
                    )
                    conn.execute(
                        "UPDATE showcase_entries SET download_count = download_count + 1 "
                        "WHERE id = 'prior-entry'"
                    )
                self.assertEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM showcase_use_reports "
                        "WHERE entry_id = 'prior-entry'"
                    ).fetchone()["c"],
                    1,
                )
                self.assertEqual(
                    int(
                        conn.execute(
                            "SELECT download_count FROM showcase_entries "
                            "WHERE id = 'prior-entry'"
                        ).fetchone()["download_count"]
                    ),
                    1,
                )
            finally:
                conn.close()
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    # ── pending checkout deletion guard / receipt tax breakdown ───────────
    def test_account_delete_pending_checkout_guard_and_receipt_tax(self):
        self.logout()
        data = self.register("pending-delete@example.com", password="DeleteMe1!")
        uid = data["user"]["id"]
        ts = time.time()
        with db.db_connection() as conn:
            conn.execute(
                """
                INSERT INTO purchases
                    (user_id, stripe_session_id, pack_id, amount_cents, tokens,
                     currency, status, created_at, created_ts)
                VALUES (?, 'cs_pending_delete', 'pack_5', 500, 15,
                        'usd', 'pending', ?, ?)
                """,
                (uid, db.now_iso(ts), ts),
            )
        r = self.client.post(
            "/api/account/delete",
            json={"password": "DeleteMe1!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 409, r.get_json())
        self.assertEqual(r.get_json()["code"], "pending_checkout")
        self.assertIsNotNone(self.client.get("/api/auth/me").get_json()["user"])

        with db.db_connection() as conn:
            conn.execute(
                "UPDATE purchases SET status = 'expired' WHERE user_id = ?", (uid,)
            )
        r = self.client.post(
            "/api/account/delete",
            json={"password": "DeleteMe1!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertIsNone(self.client.get("/api/auth/me").get_json()["user"])

        old_send = auth.email_service.send_email
        captured = []

        def fake_send(to_email, subject, text_body, html_body=None):
            captured.append((to_email, subject, text_body, html_body))
            return True

        auth.email_service.send_email = fake_send
        try:
            ok = auth.email_service.send_purchase_receipt(
                "buyer@example.com",
                "Buyer",
                90,
                20.0,
                "Growth",
                42,
                tax_usd=1.6,
                currency="usd",
            )
            self.assertTrue(ok)
            self.assertEqual(len(captured), 1)
            text, html = captured[0][2], captured[0][3]
            self.assertIn("Subtotal: $20.00 USD", text)
            self.assertIn("Tax: $1.60 USD", text)
            self.assertIn("Total paid: $21.60 USD", text)
            self.assertIn("$21.60 USD", html)
            self.assertIn("$1.60 USD", html)
            self.assertIn("Total paid", html)
            self.assertIn("logo-email.png", html)
            # Receipt links now open the Account hub's Tokens & billing tab.
            base = f"http://127.0.0.1:{config.PORT}"
            self.assertIn(f"{base}/account?tab=tokens", text)
            self.assertIn(f"{base}/account?tab=tokens", html)
            self.assertNotIn(f"{base}/billing", text)
            self.assertNotIn(f"{base}/billing", html)

            captured.clear()
            auth.email_service.send_purchase_receipt(
                "buyer@example.com", "Buyer", 15, 5.0, "Starter", 43
            )
            self.assertIn("Amount paid: $5.00 USD", captured[0][2])
            self.assertNotIn("Tax:", captured[0][2])
        finally:
            auth.email_service.send_email = old_send
            self.logout()

    # ── password policy + branded transactional emails ─────────────────
    def test_password_policy_everywhere_and_branded_emails(self):
        self.logout()
        import email_service

        # Policy helper: all four character classes + length 8..128.
        self.assertIsNotNone(auth.password_policy_error("short1!"))
        self.assertIsNotNone(auth.password_policy_error("alllower1!"))
        self.assertIsNotNone(auth.password_policy_error("ALLUPPER1!"))
        self.assertIsNotNone(auth.password_policy_error("NoNumber!"))
        self.assertIsNotNone(auth.password_policy_error("NoSymbol1"))
        self.assertIsNotNone(auth.password_policy_error("A1!" * 50))
        self.assertIsNone(auth.password_policy_error("GoodPass1!"))
        self.assertIsNone(auth.password_policy_error("An0ther!Pass"))

        for weak in ("short1!", "alllower1!", "ALLUPPER1!", "NoNumber!", "NoSymbol1"):
            r = self.client.post(
                "/api/auth/register",
                json={
                    "email": "policy@example.com",
                    "password": weak,
                    "device_token": "cafe" * 8,
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, (weak, r.get_json()))
            self.assertEqual(r.get_json()["code"], "weak_password")

        data = self.register(
            "policy@example.com", password="GoodPass1!", device_token="cafe" * 8
        )
        self.assertEqual(data["user"]["email"], "policy@example.com")

        # Change password enforces the same policy.
        r = self.client.post(
            "/api/auth/password",
            json={"current_password": "GoodPass1!", "new_password": "weakpass1!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 400, r.get_json())
        self.assertEqual(r.get_json()["code"], "weak_password")
        r = self.client.post(
            "/api/auth/password",
            json={"current_password": "GoodPass1!", "new_password": "NewPassw0rd!"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()["password_updated"])

        # Reset password enforces the same policy.
        old_enabled = config.EMAIL_ENABLED
        old_send = auth.email_service.send_password_reset
        sent = []

        def fake_reset(to_email, reset_url, expires_minutes):
            sent.append((to_email, reset_url, expires_minutes))
            return True

        config.EMAIL_ENABLED = True
        auth.email_service.send_password_reset = fake_reset
        try:
            r = self.client.post(
                "/api/auth/password/forgot",
                json={"email": "policy@example.com"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(len(sent), 1)
            token = parse_qs(urlparse(sent[0][1]).query)["token"][0]
            r = self.client.post(
                "/api/auth/password/reset",
                json={"token": token, "new_password": "NoSymbol1"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "weak_password")
            r = self.client.post(
                "/api/auth/password/reset",
                json={"token": token, "new_password": "ResetPass1!"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
        finally:
            auth.email_service.send_password_reset = old_send
            config.EMAIL_ENABLED = old_enabled

        # Branded HTML template: sender name "8image", absolute logo URL,
        # orange CTA, footer and plain-text fallback for all three emails.
        captured = []
        old_mail = email_service.send_email
        old_from = config.SMTP_FROM
        config.SMTP_FROM = "no-reply@example.com"
        email_service.send_email = lambda to, subject, text, html=None: (
            captured.append((to, subject, text, html)) or True
        )
        try:
            self.assertEqual(email_service._sender(), "8image <no-reply@example.com>")
            email_service.send_verification_email(
                "v@example.com", "https://image.example/verify-email?token=abc", 48
            )
            email_service.send_password_reset(
                "r@example.com", "https://image.example/reset-password?token=xyz", 30
            )
            email_service.send_purchase_receipt(
                "b@example.com", "Buyer", 15, 5.0, "Starter", 77
            )
        finally:
            email_service.send_email = old_mail
            config.SMTP_FROM = old_from
        self.assertEqual(len(captured), 3)
        for _to, subject, text, html in captured:
            self.assertTrue(subject)
            self.assertTrue(text)
            self.assertIn("<!doctype html>", html.lower())
            self.assertIn("/logo-email.png", html)
            self.assertIn("http://127.0.0.1:5000/logo-email.png", html)
            self.assertIn("#f97316", html)
            self.assertIn("8image", html)
            self.assertIn("Terms", html)
            self.assertIn("Privacy", html)
        self.assertIn("Verify my email", captured[0][3])
        self.assertIn("Choose a new password", captured[1][3])
        self.assertIn("View your balance", captured[2][3])
        self.assertIn("1 token = 1 8K photo enhancement", captured[2][2])
        self.assertIn("/account?tab=tokens", captured[2][2])
        self.assertIn("/account?tab=tokens", captured[2][3])

    # ── async enhance, idempotency, EXIF/GPS stripping ─────────────────
    def test_enhance_async_idempotency_and_exif_stripped(self):
        self.logout()
        registered = self.register("async@example.com", device_token="beef" * 8)
        uid = registered["user"]["id"]
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 2},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.logout()
        self.login("async@example.com")

        # JPEG with identifying EXIF metadata.
        exif = Image.Exif()
        exif[0x010F] = "SecretCameraMaker"
        exif[0x013B] = "secret-owner@example.com"
        exif[0x0112] = 1
        buf = io.BytesIO()
        Image.new("RGB", (320, 200), (120, 80, 40)).save(
            buf, format="JPEG", quality=92, exif=exif.tobytes()
        )
        raw_jpeg = buf.getvalue()
        self.assertIn(b"Exif", raw_jpeg)
        self.assertIn(b"SecretCameraMaker", raw_jpeg)
        result_png = make_png(color=(20, 90, 140), size=(400, 300))

        with self.mock_kie(result_bytes=result_png) as (calls, _state):
            orig_upload = kie_service.upload_image

            def slow_upload(raw, mime, ext, api_key=None):
                time.sleep(0.55)
                return orig_upload(raw, mime, ext, api_key=api_key)

            kie_service.upload_image = slow_upload
            try:
                started = time.time()
                r = self.enhance(
                    watermark="off",
                    raw=raw_jpeg,
                    filename="exif-photo.jpg",
                    idempotency_key="attempt-001",
                )
                elapsed = time.time() - started
                self.assertEqual(r.status_code, 202, r.get_json())
                # The request returns immediately; Kie upload happens in the
                # background worker (which sleeps 0.55s in this test).
                self.assertLess(elapsed, 0.4)
                body = r.get_json()
                gen_id = body["generation"]["id"]
                self.assertEqual(body["generation"]["status"], "processing")
                self.assertEqual(body["user"]["token_balance"], 1)

                # A replay with the same idempotency key returns the same
                # generation without charging another token.
                replay = self.enhance(
                    watermark="off",
                    raw=raw_jpeg,
                    filename="exif-photo.jpg",
                    idempotency_key="attempt-001",
                )
                self.assertEqual(replay.status_code, 202, replay.get_json())
                self.assertEqual(replay.get_json()["generation"]["id"], gen_id)
                self.assertTrue(replay.get_json()["idempotent_replay"])
                self.assertEqual(replay.get_json()["user"]["token_balance"], 1)

                gen = self.wait_generation(gen_id)
                self.assertEqual(gen["status"], "success", gen)
                self.assertEqual(calls["creates"], 1)
                self.assertEqual(calls["uploads"], 1)
            finally:
                kie_service.upload_image = orig_upload

            conn = db.connect()
            try:
                rows = conn.execute(
                    "SELECT * FROM generations WHERE user_id = ? AND idempotency_key = ?",
                    (uid, "attempt-001"),
                ).fetchall()
                self.assertEqual(len(rows), 1)
                row = rows[0]
                self.assertTrue(row["original_media_path"])
                self.assertTrue(row["result_media_path"])
                original_abs = os.path.join(config.MEDIA_DIR, row["original_media_path"])
                result_abs = os.path.join(config.MEDIA_DIR, row["result_media_path"])
                self.assertTrue(os.path.isfile(original_abs))
                self.assertTrue(os.path.isfile(result_abs))
                stored_original = open(original_abs, "rb").read()
                self.assertNotIn(b"Exif", stored_original)
                self.assertNotIn(b"SecretCameraMaker", stored_original)
                self.assertNotIn(b"secret-owner@example.com", stored_original)
                self.assertEqual(open(result_abs, "rb").read(), result_png)
                self.assertGreater(row["media_expires_ts"], time.time() + 13 * 86400)
            finally:
                conn.close()
            # The worker uploaded the EXIF-stripped original to Kie.
            uploaded_bytes = calls["last_upload"][0]
            self.assertNotIn(b"Exif", uploaded_bytes)
            self.assertNotIn(b"SecretCameraMaker", uploaded_bytes)
            # Serving uses the local full-res master.
            f = self.client.get(gen["download_url"])
            self.assertEqual(f.status_code, 200)
            self.assertEqual(f.data, result_png)
            f.close()
            # Paid history exposes the stored original for before/after comparison.
            self.assertTrue(gen["original_available"])
            self.assertTrue(gen["compare_available"])
            self.assertTrue(gen["original_url"].endswith("/original"))
            o = self.client.get(gen["original_url"])
            self.assertEqual(o.status_code, 200)
            self.assertEqual(o.data, stored_original)
            self.assertIn("private", o.headers.get("Cache-Control", ""))
            o.close()
            o = self.client.get(gen["original_url"] + "?download=1")
            self.assertEqual(o.status_code, 200)
            self.assertIn("attachment", o.headers.get("Content-Disposition", ""))
            o.close()

    # ── Community copy fallbacks on landing payloads ─────────────────────
    def test_landing_community_fallback_labels(self):
        """Unnamed showcase entries use Community wording on landing surfaces."""
        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.216"
        entry_id = f"commfallback{int(time.time() * 1000)}"
        entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
        os.makedirs(entry_dir, exist_ok=True)
        for name, color in (
            ("before.png", (10, 20, 30)),
            ("after.png", (90, 120, 150)),
        ):
            with open(os.path.join(entry_dir, name), "wb") as fh:
                fh.write(make_png(color=color, size=(64, 48)))
        ts = time.time()
        rel_before = f"showcase/{entry_id}/before.png"
        rel_after = f"showcase/{entry_id}/after.png"
        with db.db_connection() as conn:
            with db.transaction(conn):
                conn.execute(
                    """
                    INSERT INTO showcase_entries
                        (id, user_id, generation_id, status, display_name, caption,
                         featured, sort_order, is_admin,
                         before_full_path, after_full_path, after_master_path,
                         before_width, before_height, after_width, after_height,
                         created_at, created_ts, published_at, published_ts,
                         updated_at, updated_ts)
                    VALUES (?, NULL, ?, 'published', NULL, '', 0, 0, 1, ?, ?, ?,
                            64, 48, 64, 48, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        entry_id,
                        f"gen-{entry_id}",
                        rel_before,
                        rel_after,
                        rel_after,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                    ),
                )
        demo_item_id = None
        detail_item_id = None
        try:
            self.login_admin()

            # 1) Landing demo: admin item label + source, and public item label.
            r = self.client.post(
                "/api/admin/landing-demo/from-showcase",
                json={"showcase_entry_id": entry_id},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            added = next(
                item
                for item in r.get_json()["items"]
                if item.get("showcase_entry_id") == entry_id
            )
            demo_item_id = added["id"]
            self.assertEqual(added["label"], "Community photo")
            self.assertEqual(added["source"], "Community")
            pub_demo = anon.get("/api/landing/demo").get_json()["items"]
            pub_demo_item = next(
                item for item in pub_demo if item["id"] == demo_item_id
            )
            self.assertEqual(pub_demo_item["label"], "Community photo")

            # 2) Detail spotlight: admin source + public source_label fallback.
            r = self.client.post(
                "/api/admin/landing-details",
                json={
                    "kind": "showcase",
                    "showcase_entry_id": entry_id,
                    "title": "Community detail",
                    "description": "Fallback label check",
                    "crop": {"x": 0.1, "y": 0.1, "w": 0.3, "h": 0.3},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            detail_item = next(
                item
                for item in r.get_json()["items"]
                if item.get("showcase_entry_id") == entry_id
            )
            detail_item_id = detail_item["id"]
            admin_details = self.client.get("/api/admin/landing-details").get_json()
            detail_source = next(
                source
                for source in admin_details["sources"]
                if source.get("showcase_entry_id") == entry_id
            )
            self.assertEqual(detail_source["label"], "Community photo")
            pub_details = anon.get("/api/landing/details").get_json()["items"]
            pub_detail = next(
                item for item in pub_details if item["id"] == detail_item_id
            )
            self.assertEqual(pub_detail["source_label"], "Community photo")

            # 3) How-it-works pipeline: admin and public side labels.
            r = self.client.post(
                "/api/admin/landing-pipeline",
                json={"showcase_entry_id": entry_id},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pipeline = r.get_json()
            self.assertEqual(pipeline["before"]["source"], "showcase")
            self.assertEqual(pipeline["before"]["label"], "Community photo")
            self.assertEqual(pipeline["after"]["label"], "Community photo")
            public_pipeline = anon.get("/api/landing/how-it-works").get_json()
            self.assertEqual(public_pipeline["before"]["label"], "Community photo")
            self.assertEqual(public_pipeline["after"]["label"], "Community photo")
        finally:
            try:
                self.client.delete(
                    "/api/admin/landing-pipeline", headers=self.headers()
                )
            except Exception:
                pass
            with db.db_connection() as conn:
                with db.transaction(conn):
                    if demo_item_id:
                        conn.execute(
                            "DELETE FROM landing_demo_items WHERE id = ?",
                            (demo_item_id,),
                        )
                    if detail_item_id:
                        conn.execute(
                            "DELETE FROM landing_detail_items WHERE id = ?",
                            (detail_item_id,),
                        )
                    conn.execute(
                        "DELETE FROM landing_detail_items WHERE showcase_entry_id = ?",
                        (entry_id,),
                    )
                    conn.execute(
                        "DELETE FROM landing_demo_items WHERE showcase_entry_id = ?",
                        (entry_id,),
                    )
                    conn.execute(
                        "DELETE FROM showcase_entries WHERE id = ?", (entry_id,)
                    )
            shutil.rmtree(entry_dir, ignore_errors=True)
            self.logout()

    # ── landing demo curation: seed defaults, reorder/remove, showcase add ──
    def test_landing_demo_admin_controls(self):
        import landing_demo

        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.210"

        expected_ids = [
            "street",
            "mountain",
            "coffee",
            "buddha",
            "valley",
            "garden",
            "architecture",
            "portrait",
            "car",
        ]
        r = anon.get("/api/landing/demo")
        self.assertEqual(r.status_code, 200, r.get_json())
        initial = r.get_json()["items"]
        self.assertEqual([item["id"] for item in initial], expected_ids)
        self.assertEqual(initial[0]["label"], "City street")
        self.assertEqual(initial[0]["before"], "/samples/street-before.webp")
        self.assertEqual(initial[0]["after"], "/samples/street-after.webp")

        # Prepare a published and a pending showcase entry directly (files on disk
        # so the public media URLs resolve without running a real generation).
        entry_id = f"demopub{int(time.time() * 1000)}"
        pending_id = f"demopend{int(time.time() * 1000)}"
        ts = time.time()
        entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
        os.makedirs(entry_dir, exist_ok=True)
        before_file = os.path.join(entry_dir, "before.png")
        after_file = os.path.join(entry_dir, "after.png")
        with open(before_file, "wb") as fh:
            fh.write(make_png(color=(20, 60, 100), size=(64, 48)))
        with open(after_file, "wb") as fh:
            fh.write(make_png(color=(120, 60, 20), size=(128, 96)))
        rel_before = f"showcase/{entry_id}/before.png"
        rel_after = f"showcase/{entry_id}/after.png"
        with db.db_connection() as conn:
            with db.transaction(conn):
                conn.execute(
                    """
                    INSERT INTO showcase_entries
                        (id, user_id, generation_id, status, display_name, caption,
                         featured, sort_order, is_admin,
                         before_full_path, after_full_path, after_master_path,
                         before_width, before_height, after_width, after_height,
                         created_at, created_ts, published_at, published_ts,
                         updated_at, updated_ts)
                    VALUES (?, NULL, ?, 'published', 'Demo Person', 'Demo caption',
                            0, 0, 0, ?, ?, ?, 64, 48, 128, 96,
                            ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        entry_id,
                        f"demo-gen-{entry_id}",
                        rel_before,
                        rel_after,
                        rel_after,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO showcase_entries
                        (id, user_id, generation_id, status, display_name, caption,
                         featured, sort_order, is_admin,
                         before_full_path, after_full_path, after_master_path,
                         created_at, created_ts, updated_at, updated_ts)
                    VALUES (?, NULL, ?, 'pending', 'Pending Person', '',
                            0, 0, 0, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        pending_id,
                        f"demo-gen-{pending_id}",
                        rel_before,
                        rel_after,
                        rel_after,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                    ),
                )

        try:
            # Non-admins are locked out.
            self.assertEqual(anon.get("/api/admin/landing-demo").status_code, 401)
            self.assertEqual(
                anon.post(
                    "/api/admin/landing-demo/reorder",
                    json={"ids": []},
                    headers=self.headers(anon),
                ).status_code,
                401,
            )

            self.login_admin()
            admin = self.client.get("/api/admin/landing-demo").get_json()
            self.assertEqual(admin["counts"]["demo"], 9)
            self.assertEqual(admin["counts"]["builtin_in_demo"], 9)
            self.assertEqual(len(admin["builtin_catalog"]), 9)
            self.assertTrue(all(item["in_demo"] for item in admin["builtin_catalog"]))
            showcase_ids = [entry["id"] for entry in admin["showcase_catalog"]]
            self.assertIn(entry_id, showcase_ids)
            self.assertNotIn(pending_id, showcase_ids)

            # Pending/unpublished showcase entries cannot be added.
            r = self.client.post(
                "/api/admin/landing-demo/from-showcase",
                json={"showcase_entry_id": pending_id},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "not_published")

            # Add a published showcase entry; it lands last in the demo.
            r = self.client.post(
                "/api/admin/landing-demo/from-showcase",
                json={"showcase_entry_id": entry_id},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            payload = r.get_json()
            added = next(
                item
                for item in payload["items"]
                if item.get("showcase_entry_id") == entry_id
            )
            self.assertEqual(added["kind"], "showcase")
            self.assertEqual(added["label"], "Demo Person")
            self.assertEqual(added["note"], "Demo caption")
            self.assertEqual(payload["items"][-1]["id"], added["id"])
            # Admin + public "after" surfaces all point at the final-edit route
            # (which falls back to raw after for this legacy, edited-less row).
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/display",
                added["after"],
            )
            catalog_item = next(
                entry
                for entry in payload["showcase_catalog"]
                if entry["id"] == entry_id
            )
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/display",
                catalog_item["after"]["display_url"],
            )
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/thumb",
                catalog_item["after"]["thumb_url"],
            )
            r = self.client.post(
                "/api/admin/landing-demo/from-showcase",
                json={"showcase_entry_id": entry_id},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "already_in_demo")

            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertEqual(len(pub), 10)
            self.assertEqual(pub[-1]["id"], added["id"])
            self.assertEqual(pub[-1]["label"], "Demo Person")
            self.assertEqual(pub[-1]["note"], "Demo caption")
            self.assertTrue(
                pub[-1]["after"].startswith(
                    f"/api/showcase/{entry_id}/media/edited/display"
                ),
                pub[-1]["after"],
            )
            self.assertTrue(
                pub[-1]["after_thumb"].startswith(
                    f"/api/showcase/{entry_id}/media/edited/thumb"
                ),
                pub[-1]["after_thumb"],
            )
            media = anon.get(pub[-1]["after"])
            self.assertEqual(media.status_code, 200)
            self.assertEqual(media.mimetype, "image/png")
            media.close()

            # Rename the caption and reorder the showcase entry to the top.
            r = self.client.post(
                f"/api/admin/landing-demo/{added['id']}",
                json={"label": "Recent result", "note": "Moved to the front"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            top = next(item for item in pub if item["id"] == added["id"])
            self.assertEqual(top["label"], "Recent result")
            self.assertEqual(top["note"], "Moved to the front")

            new_order = [added["id"]] + [
                item["id"] for item in pub if item["id"] != added["id"]
            ]
            r = self.client.post(
                "/api/admin/landing-demo/reorder",
                json={"ids": new_order},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertEqual([item["id"] for item in pub], new_order)

            # Remove a built-in and restore it at the end.
            r = self.client.delete(
                "/api/admin/landing-demo/street", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertNotIn("street", [item["id"] for item in pub])
            self.assertEqual(len(pub), 9)
            r = self.client.post(
                "/api/admin/landing-demo/builtin",
                json={"sample_id": "street"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertEqual(pub[-1]["id"], "street")
            self.assertEqual(pub[-1]["label"], "City street")
            r = self.client.post(
                "/api/admin/landing-demo/builtin",
                json={"sample_id": "street"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())

            # Unpublishing hides the showcase-backed demo item publicly while
            # keeping the link in the admin list; republishing restores it.
            r = self.client.post(
                f"/api/admin/showcase/{entry_id}/publish",
                json={"published": False},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertNotIn(added["id"], [item["id"] for item in pub])
            admin = self.client.get("/api/admin/landing-demo").get_json()
            hidden = next(item for item in admin["items"] if item["id"] == added["id"])
            self.assertFalse(hidden["available"])
            self.assertIn("published again", hidden["unavailable_reason"])
            r = self.client.post(
                f"/api/admin/showcase/{entry_id}/publish",
                json={"published": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertEqual(pub[0]["id"], added["id"])

            # Deleting the showcase entry removes the demo link too.
            r = self.client.delete(
                f"/api/admin/showcase/{entry_id}", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/demo").get_json()["items"]
            self.assertNotIn(added["id"], [item["id"] for item in pub])
            r = anon.get(f"/api/showcase/{entry_id}/media/after/display")
            self.assertEqual(r.status_code, 404)
            r.close()
        finally:
            # Restore the seeded default order for any tests that run after this.
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "DELETE FROM showcase_entries WHERE id IN (?, ?)",
                        (entry_id, pending_id),
                    )
                    conn.execute("DELETE FROM landing_demo_items")
                    landing_demo.seed_defaults(conn)
            shutil.rmtree(entry_dir, ignore_errors=True)

    def test_landing_how_it_works_custom_images(self):
        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.213"
        r = anon.get("/api/landing/how-it-works")
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.headers.get("Cache-Control"), "no-store")
        initial = r.get_json()
        self.assertFalse(initial["custom"])
        self.assertEqual(initial["before"]["src"], "/samples/display/street-before.webp")
        self.assertEqual(initial["after"]["src"], "/samples/display/street-after.webp")
        demo = anon.get("/api/landing/demo").get_json()
        self.assertFalse(demo["how_it_works"]["custom"])

        self.assertEqual(anon.get("/api/admin/landing-pipeline").status_code, 401)
        self.login_admin()
        admin_default = self.client.get("/api/admin/landing-pipeline").get_json()
        self.assertIn("defaults", admin_default)
        try:
            before_png = make_png(color=(12, 34, 56), size=(640, 480))
            after_png = make_png(color=(210, 120, 40), size=(800, 600))
            r = self.client.post(
                "/api/admin/landing-pipeline",
                data={
                    "before": (io.BytesIO(before_png), "before.png"),
                    "after": (io.BytesIO(after_png), "after.png"),
                },
                content_type="multipart/form-data",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            payload = r.get_json()
            self.assertTrue(payload["custom"])
            self.assertTrue(payload["before"]["custom"])
            self.assertTrue(payload["after"]["custom"])
            self.assertEqual(payload["before"]["width"], 640)
            self.assertEqual(payload["before"]["height"], 480)
            self.assertEqual(payload["after"]["width"], 800)
            self.assertEqual(payload["after"]["height"], 600)
            self.assertIn("/api/landing/how-it-works/media/before?v=", payload["before"]["src"])

            public = anon.get("/api/landing/how-it-works").get_json()
            self.assertTrue(public["custom"])
            media_before = anon.get(public["before"]["src"])
            self.assertEqual(media_before.status_code, 200)
            self.assertEqual(media_before.mimetype, "image/webp")
            with Image.open(io.BytesIO(media_before.data)) as img:
                self.assertEqual(img.size, (640, 480))
            media_before.close()
            media_after = anon.get(public["after"]["src"])
            self.assertEqual(media_after.status_code, 200)
            with Image.open(io.BytesIO(media_after.data)) as img:
                self.assertEqual(img.size, (800, 600))
            media_after.close()

            # The server-inlined bootstrap includes the custom pipeline too.
            page = anon.get("/")
            match = re.search(
                r'<script[^>]*id="landing-demo-bootstrap"[^>]*>(.*?)</script>',
                page.get_data(as_text=True),
                re.S,
            )
            self.assertIsNotNone(match)
            bootstrap = json.loads(match.group(1))
            self.assertTrue(bootstrap["how_it_works"]["custom"])
            self.assertEqual(
                bootstrap["how_it_works"]["before"]["src"], public["before"]["src"]
            )

            # Replacing just one side keeps the other custom image.
            replacement = make_png(color=(70, 90, 110), size=(400, 300))
            r = self.client.post(
                "/api/admin/landing-pipeline",
                data={"before": (io.BytesIO(replacement), "replacement.png")},
                content_type="multipart/form-data",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            one_side = r.get_json()
            self.assertIn("v=", one_side["before"]["src"])
            self.assertEqual(one_side["after"]["src"], public["after"]["src"])
            self.assertEqual(one_side["before"]["width"], 400)

            # Invalid files are rejected with a helpful admin error.
            r = self.client.post(
                "/api/admin/landing-pipeline",
                data={"after": (io.BytesIO(b"not an image"), "bad.txt")},
                content_type="multipart/form-data",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "invalid_image")
            r = self.client.post(
                "/api/admin/landing-pipeline",
                data={},
                content_type="multipart/form-data",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "missing_image")

            # Reset restores the default demo pair and removes custom files.
            r = self.client.delete(
                "/api/admin/landing-pipeline", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(r.get_json()["custom"])
            self.assertEqual(
                r.get_json()["before"]["src"], "/samples/display/street-before.webp"
            )
            old_media = anon.get(public["before"]["src"])
            self.assertEqual(old_media.status_code, 404)
            old_media.close()
            self.assertFalse(anon.get("/api/landing/how-it-works").get_json()["custom"])
        finally:
            try:
                self.client.delete(
                    "/api/admin/landing-pipeline", headers=self.headers()
                )
            except Exception:
                pass
            self.logout()

    def test_landing_how_it_works_from_showcase(self):
        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.214"
        entry_ids = []
        entry_dirs = []

        def make_entry(label, color, size, status="published"):
            entry_id = f"pipeline{int(time.time() * 1000000)}{len(entry_ids)}"
            entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
            os.makedirs(entry_dir, exist_ok=True)
            entry_ids.append(entry_id)
            entry_dirs.append(entry_dir)
            before_rel = f"showcase/{entry_id}/before.png"
            after_rel = f"showcase/{entry_id}/after.png"
            with open(os.path.join(config.MEDIA_DIR, before_rel), "wb") as fh:
                fh.write(make_png(color=color, size=size))
            with open(os.path.join(config.MEDIA_DIR, after_rel), "wb") as fh:
                fh.write(make_png(color=(200, 180, 160), size=(size[0] * 2, size[1] * 2)))
            ts = time.time()
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        """
                        INSERT INTO showcase_entries
                            (id, user_id, generation_id, status, display_name, caption,
                             featured, sort_order, is_admin,
                             before_full_path, after_full_path, after_master_path,
                             before_width, before_height, after_width, after_height,
                             created_at, created_ts, published_at, published_ts,
                             updated_at, updated_ts)
                        VALUES (?, NULL, ?, ?, ?, 'Pipeline caption', 0, 0, 1,
                                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            entry_id,
                            f"pipeline-gen-{entry_id}",
                            status,
                            label,
                            before_rel,
                            after_rel,
                            after_rel,
                            size[0],
                            size[1],
                            size[0] * 2,
                            size[1] * 2,
                            db.now_iso(ts),
                            ts,
                            db.now_iso(ts),
                            ts,
                            db.now_iso(ts),
                            ts,
                        ),
                    )
            return entry_id

        entry_a = make_entry("Pipeline Pair A", (20, 40, 60), (320, 240))
        entry_b = make_entry("Pipeline Pair B", (90, 70, 50), (400, 300))
        self.login_admin()
        try:
            # A pair selection applies the same published showcase entry to both sides.
            r = self.client.post(
                "/api/admin/landing-pipeline",
                json={"showcase_entry_id": entry_a},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            payload = r.get_json()
            self.assertTrue(payload["custom"])
            self.assertEqual(payload["before"]["source"], "showcase")
            self.assertEqual(payload["after"]["source"], "showcase")
            self.assertEqual(payload["before"]["showcase_entry_id"], entry_a)
            self.assertEqual(payload["before"]["label"], "Pipeline Pair A")
            self.assertEqual(payload["before"]["width"], 320)
            self.assertEqual(payload["after"]["width"], 640)
            self.assertIn(f"/api/showcase/{entry_a}/media/before/display?v=", payload["before"]["src"])
            self.assertIn(f"/api/showcase/{entry_a}/media/after/display?v=", payload["after"]["src"])

            # Per-side selection can mix or override one side.
            r = self.client.post(
                "/api/admin/landing-pipeline",
                json={"before_showcase_entry_id": entry_b},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            mixed = r.get_json()
            self.assertEqual(mixed["before"]["showcase_entry_id"], entry_b)
            self.assertEqual(mixed["after"]["showcase_entry_id"], entry_a)
            r = self.client.post(
                "/api/admin/landing-pipeline",
                json={"after_showcase_entry_id": entry_b},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["after"]["showcase_entry_id"], entry_b)

            public = anon.get("/api/landing/how-it-works").get_json()
            self.assertTrue(public["custom"])
            self.assertEqual(public["before"]["source"], "showcase")
            self.assertIn(f"/api/showcase/{entry_b}/media/before/display?v=", public["before"]["src"])
            media_before = anon.get(public["before"]["src"])
            self.assertEqual(media_before.status_code, 200)
            with Image.open(io.BytesIO(media_before.data)) as img:
                self.assertEqual(img.size, (400, 300))
            media_before.close()
            media_after = anon.get(public["after"]["src"])
            self.assertEqual(media_after.status_code, 200)
            with Image.open(io.BytesIO(media_after.data)) as img:
                self.assertEqual(img.size, (800, 600))
            media_after.close()

            demo = anon.get("/api/landing/demo").get_json()
            self.assertEqual(demo["how_it_works"]["before"]["src"], public["before"]["src"])
            page = anon.get("/")
            match = re.search(
                r'<script[^>]*id="landing-demo-bootstrap"[^>]*>(.*?)</script>',
                page.get_data(as_text=True),
                re.S,
            )
            self.assertIsNotNone(match)
            bootstrap = json.loads(match.group(1))
            self.assertEqual(
                bootstrap["how_it_works"]["before"]["src"], public["before"]["src"]
            )

            # An unpublished showcase source falls back to the default sample.
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE showcase_entries SET status = 'unpublished' WHERE id = ?",
                        (entry_b,),
                    )
            hidden = anon.get("/api/landing/how-it-works").get_json()
            self.assertFalse(hidden["custom"])
            self.assertEqual(hidden["before"]["src"], "/samples/display/street-before.webp")
            self.assertTrue(hidden["before"]["showcase_unavailable"])
            admin_hidden = self.client.get("/api/admin/landing-pipeline").get_json()
            self.assertTrue(admin_hidden["custom"])
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE showcase_entries SET status = 'published' WHERE id = ?",
                        (entry_b,),
                    )
            self.assertTrue(anon.get("/api/landing/how-it-works").get_json()["custom"])

            # Uploading one side replaces its showcase source and keeps the other.
            uploaded = make_png(color=(7, 8, 9), size=(300, 200))
            r = self.client.post(
                "/api/admin/landing-pipeline",
                data={"before": (io.BytesIO(uploaded), "custom.png")},
                content_type="multipart/form-data",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            upload_payload = r.get_json()
            self.assertEqual(upload_payload["before"]["source"], "upload")
            self.assertIn("/api/landing/how-it-works/media/before?v=", upload_payload["before"]["src"])
            self.assertEqual(upload_payload["after"]["source"], "showcase")
            self.assertEqual(upload_payload["after"]["showcase_entry_id"], entry_b)

            # Validation errors are explicit.
            r = self.client.post(
                "/api/admin/landing-pipeline", json={}, headers=self.headers()
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "missing_showcase")
            r = self.client.post(
                "/api/admin/landing-pipeline",
                json={"showcase_entry_id": "missing-entry"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 404, r.get_json())
            self.assertEqual(r.get_json()["code"], "not_found")
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE showcase_entries SET status = 'unpublished' WHERE id = ?",
                        (entry_a,),
                    )
            r = self.client.post(
                "/api/admin/landing-pipeline",
                json={"showcase_entry_id": entry_a},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "not_published")
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE showcase_entries SET status = 'published' WHERE id = ?",
                        (entry_a,),
                    )

            # Reset clears showcase selections and uploaded files.
            r = self.client.delete("/api/admin/landing-pipeline", headers=self.headers())
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(r.get_json()["custom"])
            self.assertEqual(
                r.get_json()["before"]["src"], "/samples/display/street-before.webp"
            )
            self.assertFalse(anon.get("/api/landing/how-it-works").get_json()["custom"])
        finally:
            try:
                self.client.delete("/api/admin/landing-pipeline", headers=self.headers())
            except Exception:
                pass
            try:
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        for entry_id in entry_ids:
                            conn.execute(
                                "DELETE FROM showcase_entries WHERE id = ?", (entry_id,)
                            )
            except Exception:
                pass
            for entry_dir in entry_dirs:
                shutil.rmtree(entry_dir, ignore_errors=True)
            self.logout()

    # ── showcase end-to-end: eligibility, moderation, public downloads,
    #    quarter credits, watermark, temp cleanup, account deletion ─────
    def test_showcase_full_flow_credits_watermark_downloads_and_deletion(self):
        import showcase as showcase_mod

        self.logout()
        user_client = self.app.test_client()
        user_client.environ_base["REMOTE_ADDR"] = "198.51.100.90"
        reg = self.register(
            "showcase@example.com",
            password="Showcase1!",
            device_token="d00d" * 8,
            client=user_client,
        )
        uid = reg["user"]["id"]
        # Own password different from default helper; log back in with it.
        self.logout(user_client)
        self.login("showcase@example.com", "Showcase1!", client=user_client)

        result_png = make_png(color=(130, 70, 20), size=(400, 300))
        png_input = make_png(color=(90, 120, 50), size=(320, 240))
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.200"

        default_edit = {
            "label": "Original",
            "preset_id": "original",
            "rotation": 0,
            "zoom": 1,
            "tilt": 0,
            "tilt_side": 0,
            "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
            "out_w": 400,
            "out_h": 300,
            "export_mode": "max",
        }

        def finalize_default_edit(generation_id, client=None, **overrides):
            client = client or user_client
            detail = client.get(f"/api/generations/{generation_id}")
            dims = {"out_w": 400, "out_h": 300}
            if detail.status_code == 200:
                gen = detail.get_json().get("generation") or {}
                dims = {
                    "out_w": int(gen.get("result_width") or 400),
                    "out_h": int(gen.get("result_height") or 300),
                }
            return client.post(
                f"/api/generations/{generation_id}/finalize",
                json={**default_edit, **dims, **overrides},
                headers=self.headers(client),
            )

        def submit(generation_id, consent=True, **extra):
            # Submissions require a finalized edit; create a no-op one when the
            # test has not already saved/finalized a specific edit. Failures
            # (free-trial, non-owner, expired, ...) are left for submit_entry
            # to report exactly as before.
            finalize_default_edit(generation_id)
            return user_client.post(
                "/api/showcase/submissions",
                json={
                    "generation_id": generation_id,
                    "consent": consent,
                    **extra,
                },
                headers=self.headers(user_client),
            )

        def admin_add_tokens(delta):
            self.logout()
            self.login_admin()
            r = self.client.post(
                f"/api/admin/users/{uid}/tokens",
                json={"delta": delta, "reason": "showcase test"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())

        with self.mock_kie(result_bytes=result_png):
            # 1) Free trial generation is never showcase-eligible.
            r = self.enhance(
                client=user_client, raw=png_input, device_token="d00d" * 8
            )
            self.assertEqual(r.status_code, 202, r.get_json())
            free_gen = self.wait_generation(
                r.get_json()["generation"]["id"], client=user_client
            )
            self.assertEqual(free_gen["status"], "success")
            self.assertFalse(free_gen["showcase"]["eligible"])
            self.assertEqual(free_gen["showcase"]["reason"], "free_trial")
            r = submit(free_gen["id"])
            self.assertEqual(r.status_code, 403, r.get_json())
            self.assertEqual(r.get_json()["code"], "free_trial")

            # 2) Paid generation funded by admin-granted tokens is eligible
            # without any purchase row (regression: admin-granted token users
            # used to be blocked by a purchase_required gate).
            admin_add_tokens(2)
            self.login("showcase@example.com", "Showcase1!", client=user_client)
            r = self.enhance(
                client=user_client,
                raw=png_input,
                watermark="off",
                device_token="d00d" * 8,
            )
            self.assertEqual(r.status_code, 202, r.get_json())
            gen_ids = [r.get_json()["generation"]["id"]]
            gen1 = self.wait_generation(gen_ids[0], client=user_client)
            self.assertEqual(gen1["status"], "success")
            self.assertTrue(gen1["showcase"]["eligible"], gen1["showcase"])
            self.assertIsNone(gen1["showcase"]["reason"])
            detail = user_client.get(f"/api/generations/{gen1['id']}").get_json()[
                "generation"
            ]
            self.assertTrue(detail["showcase"]["eligible"], detail["showcase"])
            self.assertIsNotNone(detail["showcase"]["expires_at"])

            # Consent must be explicit and boolean true.
            r = submit(gen1["id"], consent=False)
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "consent_required")
            r = submit(gen1["id"], consent="yes")
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "consent_required")
            # Force a small display derivative so the public marketing-copy bake
            # below proves it starts from the full-resolution master, not display.
            old_display_max = config.SHOWCASE_DISPLAY_MAX_DIM
            config.SHOWCASE_DISPLAY_MAX_DIM = 256
            try:
                r = submit(
                    gen1["id"],
                    consent=True,
                    display_name="Alex",
                    caption="Golden hour",
                )
            finally:
                config.SHOWCASE_DISPLAY_MAX_DIM = old_display_max
            self.assertEqual(r.status_code, 201, r.get_json())
            entry = r.get_json()["entry"]
            entry1_id = entry["id"]
            self.assertEqual(entry["status"], "pending")
            self.assertEqual(entry["submitted_name"], "Alex")
            self.assertEqual(entry["submitted_caption"], "Golden hour")
            self.assertTrue(
                os.path.isdir(
                    os.path.join(config.MEDIA_DIR, "showcase", entry1_id)
                )
            )
            # Pending entries are not public.
            pub = anon.get("/api/showcase")
            self.assertEqual(pub.status_code, 200, pub.get_json())
            self.assertNotIn(entry1_id, [x["id"] for x in pub.get_json()["items"]])
            self.assertEqual(
                anon.get(f"/api/showcase/{entry1_id}/media/before/thumb").status_code,
                404,
            )
            self.assertEqual(
                anon.get(f"/api/showcase/{entry1_id}/download/after").status_code, 404
            )
            r = submit(gen1["id"])
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "already_submitted")
            status = user_client.get(f"/api/generations/{gen1['id']}").get_json()[
                "generation"
            ]["showcase"]
            self.assertEqual(status["status"], "pending")
            self.assertTrue(status["can_update"])
            self.assertEqual(status["display_name"], "Alex")
            self.assertEqual(status["caption"], "Golden hour")

            # 4) Non-admins cannot access admin showcase endpoints.
            self.assertEqual(
                user_client.get("/api/admin/showcase").status_code, 403
            )

            # 5) Admin approval publishes the entry and awards 0.25 credit.
            self.logout()
            self.login_admin()
            pending = self.client.get("/api/admin/showcase?status=pending").get_json()
            self.assertIn(entry1_id, [e["id"] for e in pending["entries"]])
            r = self.client.post(
                f"/api/admin/showcase/{entry1_id}/approve",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            body = r.get_json()
            self.assertTrue(body["award"]["quarter_awarded"])
            self.assertFalse(body["award"]["token_awarded"])
            self.assertEqual(body["award"]["quarters"], 1)
            self.assertEqual(body["entry"]["status"], "published")
            self.assertEqual(body["entry"]["label"], "Community photo")

            me = user_client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["showcase_quarters"], 1)
            self.assertAlmostEqual(me["showcase_credit"], 0.25)
            self.assertEqual(me["showcase_approved_total"], 1)

            # 6) Public showcase + full-res downloads work without login.
            pub = anon.get("/api/showcase")
            self.assertEqual(pub.status_code, 200)
            items = pub.get_json()["items"]
            pub_entry = next(x for x in items if x["id"] == entry1_id)
            self.assertEqual(pub_entry["label"], "Community photo")
            self.assertEqual(pub_entry["display_name"], "Alex")
            self.assertEqual(pub_entry["caption"], "Golden hour")
            self.assertNotIn("is_admin", pub_entry)
            display = anon.get(pub_entry["after"]["display_url"])
            self.assertEqual(display.status_code, 200)
            self.assertEqual(display.mimetype, "image/webp")
            self.assertTrue(display.headers.get("Cache-Control", "").startswith("public"))
            self.assertTrue(display.data.startswith(b"RIFF"))
            display.close()
            thumb = anon.get(pub_entry["before"]["thumb_url"])
            self.assertEqual(thumb.status_code, 200)
            self.assertEqual(thumb.mimetype, "image/webp")
            thumb.close()
            dl_before = anon.get(pub_entry["before"]["download_url"])
            self.assertEqual(dl_before.status_code, 200)
            self.assertIn("attachment", dl_before.headers.get("Content-Disposition", ""))
            self.assertTrue(dl_before.headers.get("Cache-Control", "").startswith("public"))
            self.assertEqual(dl_before.data, png_input)
            dl_before.close()
            dl_after = anon.get(pub_entry["after"]["download_url"])
            self.assertEqual(dl_after.status_code, 200)
            self.assertEqual(dl_after.data, result_png)
            self.assertIn("8k", dl_after.headers.get("Content-Disposition", "").lower())
            dl_after.close()

            # 6b) Anyone can bake a cropped/watermarked marketing copy without login.
            anon_headers = {
                "X-CSRF-Token": anon.get("/api/auth/me").get_json()["csrf_token"]
            }
            with Image.open(io.BytesIO(result_png)) as base_img:
                base_w, base_h = base_img.size
            crop_cfg = {"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5}
            r = anon.post(
                f"/api/showcase/{entry1_id}/marketing-copy",
                json={
                    "config": {
                        "enabled": True,
                        "text": "Public promo",
                        "font": "space-grotesk",
                        "weight": 700,
                        "crop": crop_cfg,
                    }
                },
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.mimetype, "image/png")
            self.assertIn("attachment", r.headers.get("Content-Disposition", ""))
            self.assertIn(
                "8image-marketing-", r.headers.get("Content-Disposition", "")
            )
            self.assertEqual(r.headers.get("Cache-Control"), "no-store")
            watermarked_bytes = r.data
            with Image.open(io.BytesIO(watermarked_bytes)) as promo_img:
                self.assertEqual(promo_img.format, "PNG")
                self.assertEqual(
                    promo_img.size,
                    (int(round(base_w * 0.5)), int(round(base_h * 0.5))),
                )
            r.close()
            r = anon.post(
                f"/api/showcase/{entry1_id}/marketing-copy",
                json={"config": {"enabled": False, "crop": crop_cfg}},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200)
            self.assertNotEqual(r.data, watermarked_bytes)
            r.close()
            # The public showcase files stay unchanged after marketing bakes.
            after_again = anon.get(f"/api/showcase/{entry1_id}/download/after")
            self.assertEqual(after_again.data, result_png)
            after_again.close()
            r = anon.post(
                f"/api/showcase/{entry1_id}/marketing-copy",
                json={},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "invalid_config")
            r = anon.post(
                "/api/showcase/missing-entry/marketing-copy",
                json={"config": {"enabled": True}},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 404, r.get_json())
            self.assertEqual(r.get_json()["code"], "not_found")

            # 7) Feature, unpublish/republish (no double credit) and reorder.
            r = self.client.post(
                f"/api/admin/showcase/{entry1_id}/feature",
                json={"featured": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["entry"]["featured"])
            featured = anon.get("/api/showcase?featured=1").get_json()["items"]
            self.assertIn(entry1_id, [x["id"] for x in featured])
            r = self.client.post(
                f"/api/admin/showcase/{entry1_id}/publish",
                json={"published": False},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["entry"]["status"], "unpublished")
            self.assertNotIn(
                entry1_id, [x["id"] for x in anon.get("/api/showcase").get_json()["items"]]
            )
            r = anon.post(
                f"/api/showcase/{entry1_id}/marketing-copy",
                json={"config": {"enabled": True}},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 404, r.get_json())
            r = self.client.post(
                f"/api/admin/showcase/{entry1_id}/publish",
                json={"published": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["entry"]["status"], "published")
            self.assertFalse(r.get_json()["award"]["quarter_awarded"])
            me = user_client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["showcase_quarters"], 1)
            self.assertEqual(me["showcase_approved_total"], 1)

            # 8) Approve three more submissions; the 4th adds +1 token and
            # resets quarter slots to 0.
            admin_add_tokens(3)
            self.login("showcase@example.com", "Showcase1!", client=user_client)
            expected_balances = []
            for index in range(3):
                r = self.enhance(
                    client=user_client,
                    raw=png_input,
                    watermark="off",
                    device_token="d00d" * 8,
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                gid = r.get_json()["generation"]["id"]
                gen_ids.append(gid)
                g = self.wait_generation(gid, client=user_client)
                self.assertEqual(g["status"], "success", g)
                r = submit(gid)
                self.assertEqual(r.status_code, 201, r.get_json())
                eid = r.get_json()["entry"]["id"]
                r = self.client.post(
                    f"/api/admin/showcase/{eid}/approve", headers=self.headers()
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                award = r.get_json()["award"]
                if index < 2:
                    self.assertTrue(award["quarter_awarded"])
                    self.assertFalse(award["token_awarded"])
                else:
                    self.assertTrue(award["token_awarded"])
                    self.assertEqual(award["quarters"], 0)
                expected_balances.append(
                    user_client.get("/api/auth/me").get_json()["user"]["token_balance"]
                )
            me = user_client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["showcase_quarters"], 0)
            self.assertAlmostEqual(me["showcase_credit"], 0.0)
            self.assertEqual(me["showcase_approved_total"], 4)
            # Token ledger records the fourth-approval reward.
            conn = db.connect()
            try:
                reward = conn.execute(
                    "SELECT * FROM token_transactions WHERE user_id = ? AND type = 'showcase_reward'",
                    (uid,),
                ).fetchone()
                self.assertIsNotNone(reward)
                self.assertEqual(reward["delta"], 1)
            finally:
                conn.close()
            # Reorder accepts an ordered id list.
            listed = self.client.get("/api/admin/showcase?status=published").get_json()
            pub_ids = [e["id"] for e in listed["entries"]]
            reversed_ids = list(reversed(pub_ids))
            r = self.client.post(
                "/api/admin/showcase/reorder",
                json={"ids": reversed_ids},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())

            # 9) Marketing copies can be made for any showcase entry (customer or admin).
            r = self.client.post(
                f"/api/admin/showcase/{entry1_id}/watermark",
                json={"config": {"enabled": True, "text": "customer promo"}},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            customer_marketing = r.get_json()["entry"]
            self.assertTrue(customer_marketing["marketing"]["available"])
            self.assertFalse(customer_marketing["after"]["is_modified"])
            clean_after = anon.get(f"/api/showcase/{entry1_id}/download/after")
            self.assertEqual(clean_after.data, result_png)
            clean_after.close()

            admin_gen_resp = self.enhance(
                watermark="off", raw=make_png(size=(320, 240))
            )
            self.assertEqual(admin_gen_resp.status_code, 202, admin_gen_resp.get_json())
            admin_gen = self.wait_generation(admin_gen_resp.get_json()["generation"]["id"])
            self.assertEqual(admin_gen["mode"], "admin")
            r = finalize_default_edit(admin_gen["id"], client=self.client)
            self.assertEqual(r.status_code, 200, r.get_json())
            r = user_client.post(
                "/api/showcase/submissions",
                json={"generation_id": admin_gen["id"], "consent": True},
                headers=self.headers(user_client),
            )
            self.assertEqual(r.status_code, 404, r.get_json())
            r = self.client.post(
                "/api/showcase/submissions",
                json={
                    "generation_id": admin_gen["id"],
                    "consent": True,
                    "display_name": "",
                    "caption": "",
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            admin_entry = r.get_json()["entry"]
            admin_entry_id = admin_entry["id"]
            self.assertEqual(admin_entry["status"], "published")
            self.assertTrue(admin_entry["is_admin_generated"])
            self.assertEqual(admin_entry["label"], "Community photo")
            before_resp = anon.get(
                f"/api/showcase/{admin_entry_id}/download/after"
            )
            before_bake = before_resp.data
            before_resp.close()
            self.assertEqual(before_bake, result_png)
            r = self.client.post(
                f"/api/admin/showcase/{admin_entry_id}/watermark",
                json={
                    "config": {
                        "enabled": True,
                        "case": "uppercase",
                        "mark": True,
                        "text": "custom promo text",
                        "font": "inter",
                        "weight": 650,
                        "color": "orange",
                        "background": "orange",
                        "background_opacity": 0.8,
                        "outline": True,
                        "outline_color": "white",
                        "outline_width": 0.1,
                        "opacity": 0.75,
                        "x": 0.3,
                        "y": 0.8,
                        "scale": 0.5,
                        "letter_spacing": 0.05,
                        "line_height": 1.3,
                        "padding_x": 0.4,
                        "padding_y": 0.25,
                        "radius": 0.5,
                        "align": "right",
                        "rotation": 12,
                    }
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            cfg = r.get_json()["entry"]["watermark_config"]
            self.assertTrue(cfg["enabled"])
            self.assertEqual(cfg["case"], "uppercase")
            self.assertTrue(cfg["mark"])
            self.assertEqual(cfg["text"], "custom promo text")
            self.assertEqual(cfg["font"], "inter")
            self.assertEqual(cfg["weight"], 650)
            self.assertEqual(cfg["color"], "#f97316")
            self.assertEqual(cfg["background"], "#f97316")
            self.assertAlmostEqual(cfg["background_opacity"], 0.8)
            self.assertTrue(cfg["outline"])
            self.assertEqual(cfg["outline_color"], "#ffffff")
            self.assertAlmostEqual(cfg["outline_width"], 0.1)
            self.assertAlmostEqual(cfg["opacity"], 0.75)
            self.assertAlmostEqual(cfg["x"], 0.3)
            self.assertAlmostEqual(cfg["y"], 0.8)
            self.assertAlmostEqual(cfg["scale"], 0.5)
            self.assertAlmostEqual(cfg["letter_spacing"], 0.05)
            self.assertAlmostEqual(cfg["line_height"], 1.3)
            self.assertAlmostEqual(cfg["padding_x"], 0.4)
            self.assertAlmostEqual(cfg["padding_y"], 0.25)
            self.assertAlmostEqual(cfg["radius"], 0.5)
            self.assertEqual(cfg["align"], "right")
            self.assertEqual(cfg["rotation"], 12)
            # The public showcase must always stay the clean generated result.
            public_after = anon.get(f"/api/showcase/{admin_entry_id}/download/after")
            self.assertEqual(public_after.data, result_png)
            public_after.close()
            self.assertTrue(r.get_json()["entry"]["marketing"]["available"])
            self.assertFalse(r.get_json()["entry"]["after"]["is_modified"])
            baked = self.client.get(
                f"/api/admin/showcase/{admin_entry_id}/marketing?download=1"
            )
            self.assertEqual(baked.status_code, 200)
            self.assertTrue(baked.data.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertNotEqual(baked.data, result_png)
            baked.close()
            # Disabling removes the marketing copy; the showcase stays unchanged.
            r = self.client.post(
                f"/api/admin/showcase/{admin_entry_id}/watermark",
                json={"config": {"enabled": False}},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(r.get_json()["entry"]["watermark_config"]["enabled"])
            self.assertFalse(r.get_json()["entry"]["marketing"]["available"])
            missing_marketing = self.client.get(
                f"/api/admin/showcase/{admin_entry_id}/marketing"
            )
            self.assertEqual(missing_marketing.status_code, 404)
            missing_marketing.close()
            restored = anon.get(f"/api/showcase/{admin_entry_id}/download/after")
            self.assertEqual(restored.data, result_png)
            restored.close()
            # Crop can be saved together with the watermark on the marketing copy.
            r = self.client.post(
                f"/api/admin/showcase/{admin_entry_id}/watermark",
                json={
                    "config": {
                        "enabled": True,
                        "crop": {"x": 0.25, "y": 0.25, "w": 0.5, "h": 0.5},
                    }
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            crop_cfg = r.get_json()["entry"]["watermark_config"]
            self.assertTrue(crop_cfg["enabled"])
            self.assertAlmostEqual(crop_cfg["crop"]["w"], 0.5)
            self.assertAlmostEqual(crop_cfg["crop"]["h"], 0.5)
            self.assertEqual(r.get_json()["entry"]["after"]["width"], 400)
            self.assertEqual(r.get_json()["entry"]["after"]["height"], 300)
            public_cropped = anon.get(f"/api/showcase/{admin_entry_id}/download/after")
            self.assertEqual(public_cropped.data, result_png)
            public_cropped.close()
            cropped_marketing = self.client.get(
                f"/api/admin/showcase/{admin_entry_id}/marketing"
            )
            self.assertEqual(cropped_marketing.status_code, 200)
            with Image.open(io.BytesIO(cropped_marketing.data)) as cropped_img:
                self.assertEqual(cropped_img.size, (200, 150))
            cropped_marketing.close()

            # Restoring a legacy modified entry moves its baked after.png to the
            # marketing copy and rebuilds the public showcase from the clean master.
            entry_dir = os.path.join(config.MEDIA_DIR, "showcase", admin_entry_id)
            legacy_after = os.path.join(entry_dir, "after.png")
            shutil.copy2(os.path.join(entry_dir, "marketing.png"), legacy_after)
            conn = db.connect()
            try:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE showcase_entries SET after_full_path = ? WHERE id = ?",
                        (f"showcase/{admin_entry_id}/after.png", admin_entry_id),
                    )
            finally:
                conn.close()
            legacy_admin = next(
                e
                for e in self.client.get("/api/admin/showcase").get_json()["entries"]
                if e["id"] == admin_entry_id
            )
            self.assertTrue(legacy_admin["after"]["is_modified"])
            r = self.client.post(
                f"/api/admin/showcase/{admin_entry_id}/restore-clean",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(r.get_json()["entry"]["after"]["is_modified"])
            self.assertTrue(r.get_json()["entry"]["marketing"]["available"])
            self.assertFalse(os.path.exists(legacy_after))
            restored_public = anon.get(
                f"/api/showcase/{admin_entry_id}/download/after"
            )
            self.assertEqual(restored_public.data, result_png)
            restored_public.close()
            restored_marketing = self.client.get(
                f"/api/admin/showcase/{admin_entry_id}/marketing"
            )
            with Image.open(io.BytesIO(restored_marketing.data)) as restored_img:
                self.assertEqual(restored_img.size, (200, 150))
            restored_marketing.close()

            # Turning the watermark off keeps the crop as a clean marketing PNG.
            r = self.client.post(
                f"/api/admin/showcase/{admin_entry_id}/watermark",
                json={
                    "config": {
                        "enabled": False,
                        "crop": {"x": 0.25, "y": 0.25, "w": 0.5, "h": 0.5},
                    }
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(r.get_json()["entry"]["watermark_config"]["enabled"])
            clean_crop = self.client.get(
                f"/api/admin/showcase/{admin_entry_id}/marketing"
            )
            with Image.open(io.BytesIO(clean_crop.data)) as clean_crop_img:
                self.assertEqual(clean_crop_img.size, (200, 150))
            clean_crop.close()
            # Clearing the crop and watermark removes the marketing file.
            r = self.client.post(
                f"/api/admin/showcase/{admin_entry_id}/watermark",
                json={
                    "config": {
                        "enabled": False,
                        "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                    }
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertIsNone(r.get_json()["entry"]["watermark_config"]["crop"])
            self.assertFalse(r.get_json()["entry"]["marketing"]["available"])
            cleared_marketing = self.client.get(
                f"/api/admin/showcase/{admin_entry_id}/marketing"
            )
            self.assertEqual(cleared_marketing.status_code, 404)
            cleared_marketing.close()
            restored_again = anon.get(f"/api/showcase/{admin_entry_id}/download/after")
            self.assertEqual(restored_again.data, result_png)
            restored_again.close()
            self.assertEqual(
                showcase_mod.watermark_text_for("lower", False),
                "image.8thfloorhq.com",
            )
            self.assertEqual(
                showcase_mod.watermark_text_for("upper", True),
                "∞  Image.8thfloorhq.com",
            )
            self.assertEqual(
                showcase_mod.watermark_text_for("uppercase", False),
                "IMAGE.8THFLOORHQ.COM",
            )
            self.assertEqual(
                showcase_mod.watermark_text_for("original", False, "My Custom Text"),
                "My Custom Text",
            )
            self.assertEqual(
                showcase_mod.watermark_text_for("lower", True, "My Custom Text"),
                "∞  my custom text",
            )
            legacy = showcase_mod.normalize_watermark_config(
                {"color": "black", "background": "orange", "weight": 9999}
            )
            self.assertEqual(legacy["color"], "#000000")
            self.assertEqual(legacy["background"], "#f97316")
            self.assertEqual(legacy["weight"], 700)  # default font max weight

            # 10) Rejecting a pending entry deletes its row and files.
            admin_add_tokens(1)
            self.login("showcase@example.com", "Showcase1!", client=user_client)
            r = self.enhance(
                client=user_client,
                raw=png_input,
                watermark="off",
                device_token="d00d" * 8,
            )
            self.assertEqual(r.status_code, 202, r.get_json())
            gid = r.get_json()["generation"]["id"]
            gen_ids.append(gid)
            self.wait_generation(gid, client=user_client)
            r = submit(gid)
            self.assertEqual(r.status_code, 201, r.get_json())
            rejected_id = r.get_json()["entry"]["id"]
            r = self.client.post(
                f"/api/admin/showcase/{rejected_id}/reject",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertFalse(
                os.path.isdir(os.path.join(config.MEDIA_DIR, "showcase", rejected_id))
            )
            self.assertNotIn(
                rejected_id,
                [e["id"] for e in self.client.get("/api/admin/showcase").get_json()["entries"]],
            )

            # 11) 14-day temp cleanup deletes generation masters but not
            # permanent showcase files.
            conn = db.connect()
            try:
                with db.transaction(conn):
                    conn.execute(
                        """
                        UPDATE generations SET finished_ts = ?, media_expires_ts = ?
                        WHERE id = ?
                        """,
                        (time.time() - 15 * 86400, time.time() - 86400, gen_ids[0]),
                    )
                showcase_mod.cleanup_generation_temp_files(conn)
            finally:
                conn.close()
            self.assertFalse(
                os.path.isdir(
                    os.path.join(config.MEDIA_DIR, "temp", gen_ids[0])
                )
            )
            still = anon.get(f"/api/showcase/{entry1_id}/download/after")
            self.assertEqual(still.status_code, 200)
            self.assertEqual(still.data, result_png)
            still.close()
            expired_detail = user_client.get(
                f"/api/generations/{gen_ids[0]}"
            ).get_json()["generation"]
            self.assertFalse(expired_detail["showcase"]["eligible"])
            self.assertFalse(expired_detail["showcase"]["can_update"])
            r = submit(gen_ids[0])
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "already_submitted")

            # 12) Support removal deletes files and does not claw back credit.
            r = self.client.delete(
                f"/api/admin/showcase/{entry1_id}", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(
                anon.get(f"/api/showcase/{entry1_id}/download/after").status_code, 404
            )
            self.assertFalse(
                os.path.isdir(os.path.join(config.MEDIA_DIR, "showcase", entry1_id))
            )
            me = user_client.get("/api/auth/me").get_json()["user"]
            self.assertEqual(me["showcase_approved_total"], 4)

            # 13) Account deletion removes pending showcase entries and all
            # temp media, but approved entries stay public with user_id NULL.
            del_client = self.app.test_client()
            del_client.environ_base["REMOTE_ADDR"] = "198.51.100.91"
            reg2 = self.register(
                "showcase-del@example.com",
                password="DeleteMe1!",
                device_token="feed" * 8,
                client=del_client,
            )
            del_uid = reg2["user"]["id"]
            self.add_paid_purchase(del_uid, amount_cents=500, tokens=15)
            r = self.client.post(
                f"/api/admin/users/{del_uid}/tokens",
                json={"delta": 2, "reason": "delete test"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.login("showcase-del@example.com", "DeleteMe1!", client=del_client)
            approved_id = pending_id = None
            del_gen_ids = []
            for idx in range(2):
                r = self.enhance(
                    client=del_client,
                    raw=png_input,
                    watermark="off",
                    device_token="feed" * 8,
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                gid = r.get_json()["generation"]["id"]
                del_gen_ids.append(gid)
                gg = self.wait_generation(gid, client=del_client)
                self.assertEqual(gg["status"], "success")
                r = finalize_default_edit(gid, client=del_client)
                self.assertEqual(r.status_code, 200, r.get_json())
                r = del_client.post(
                    "/api/showcase/submissions",
                    json={"generation_id": gid, "consent": True},
                    headers=self.headers(del_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                eid = r.get_json()["entry"]["id"]
                if idx == 0:
                    approved_id = eid
                else:
                    pending_id = eid
            r = self.client.post(
                f"/api/admin/showcase/{approved_id}/approve",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = del_client.post(
                "/api/account/delete",
                json={"password": "DeleteMe1!"},
                headers=self.headers(del_client),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            for gid in del_gen_ids:
                self.assertFalse(
                    os.path.isdir(os.path.join(config.MEDIA_DIR, "temp", gid))
                )
            self.assertFalse(
                os.path.isdir(os.path.join(config.MEDIA_DIR, "showcase", pending_id))
            )
            self.assertTrue(
                os.path.isdir(os.path.join(config.MEDIA_DIR, "showcase", approved_id))
            )
            conn = db.connect()
            try:
                row = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (approved_id,)
                ).fetchone()
                self.assertIsNotNone(row)
                self.assertIsNone(row["user_id"])
                self.assertEqual(row["status"], "published")
                self.assertIsNone(
                    conn.execute(
                        "SELECT id FROM showcase_entries WHERE id = ?", (pending_id,)
                    ).fetchone()
                )
                self.assertIsNone(
                    conn.execute(
                        "SELECT id FROM users WHERE id = ?", (del_uid,)
                    ).fetchone()
                )
            finally:
                conn.close()
            survivor = anon.get(f"/api/showcase/{approved_id}/download/after")
            self.assertEqual(survivor.status_code, 200)
            self.assertEqual(survivor.data, result_png)
            survivor.close()

            # Admin can delete the admin-generated entry; pending delete cleans files.
            r = self.client.delete(
                f"/api/admin/showcase/{admin_entry_id}", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())

    # ── regression tests for the repair batch ─────────────────────────
    def test_showcase_admin_meta_reports_pagination_and_clean_preview(self):
        import showcase as showcase_mod

        self.logout()
        self.login_admin()
        created = []
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.222"
        result_png = make_png(color=(44, 88, 132), size=(240, 180))
        try:
            with self.mock_kie(result_bytes=result_png):
                for idx in range(2):
                    r = self.enhance(watermark="off")
                    self.assertEqual(r.status_code, 202, r.get_json())
                    gen = self.wait_generation(r.get_json()["generation"]["id"])
                    self.assertEqual(gen["status"], "success")
                    r = self.client.post(
                        f"/api/generations/{gen['id']}/finalize",
                        json={
                            "label": "Original",
                            "preset_id": "original",
                            "rotation": 0,
                            "zoom": 1,
                            "tilt": 0,
                            "tilt_side": 0,
                            "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                            "out_w": 240,
                            "out_h": 180,
                        },
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 200, r.get_json())
                    r = self.client.post(
                        "/api/showcase/submissions",
                        json={
                            "generation_id": gen["id"],
                            "display_name": f"Admin Example {idx}",
                            "caption": "Old caption",
                            "consent": True,
                        },
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 201, r.get_json())
                    created.append(r.get_json()["entry"]["id"])

            first = created[0]
            admin_list = self.client.get("/api/admin/showcase?status=published").get_json()
            entry = next(e for e in admin_list["entries"] if e["id"] == first)
            self.assertTrue(
                entry["after"]["clean_url"].startswith(
                    f"/api/admin/showcase/{first}/media/clean"
                )
            )
            # Clean master is admin-only and returns the exact baked source.
            self.assertIn(
                anon.get(entry["after"]["clean_url"]).status_code, (401, 403)
            )
            clean = self.client.get(entry["after"]["clean_url"])
            self.assertEqual(clean.status_code, 200)
            self.assertEqual(clean.data, result_png)
            clean.close()

            # Admin can edit the public display name/caption.
            r = self.client.post(
                f"/api/admin/showcase/{first}/meta",
                json={"display_name": "  Renamed   Example  ", "caption": "New caption"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["entry"]["display_name"], "Renamed Example")
            pub = anon.get("/api/showcase?limit=100").get_json()
            item = next(x for x in pub["items"] if x["id"] == first)
            self.assertEqual(item["display_name"], "Renamed Example")
            self.assertEqual(item["caption"], "New caption")
            self.assertIn("?v=", item["after"]["display_url"])
            media = anon.get(item["after"]["display_url"])
            self.assertEqual(media.status_code, 200)
            self.assertNotIn("Cookie", media.headers.get("Vary", ""))
            media.close()

            # Public reporting is stored, visible to admins, and resolvable.
            r = anon.post(
                f"/api/showcase/{first}/report",
                json={"reason": "privacy", "details": "Please review this."},
                headers={"X-CSRF-Token": self.csrf(anon)},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["ok"])
            r = anon.post(
                f"/api/showcase/{first}/report",
                json={"reason": "not-a-reason"},
                headers={"X-CSRF-Token": self.csrf(anon)},
            )
            self.assertEqual(r.status_code, 400)
            admin_entry = next(
                e
                for e in self.client.get("/api/admin/showcase").get_json()["entries"]
                if e["id"] == first
            )
            self.assertEqual(admin_entry["report_count"], 1)
            self.assertEqual(admin_entry["unresolved_report_count"], 1)
            report_id = admin_entry["reports"][0]["id"]
            r = self.client.post(
                f"/api/admin/showcase/reports/{report_id}/resolve",
                json={"resolved": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            admin_entry = next(
                e
                for e in self.client.get("/api/admin/showcase").get_json()["entries"]
                if e["id"] == first
            )
            self.assertEqual(admin_entry["unresolved_report_count"], 0)

            # Public showcase pagination exposes offset/has_more.
            page1 = anon.get("/api/showcase?limit=1&offset=0").get_json()
            self.assertEqual(len(page1["items"]), 1)
            self.assertTrue(page1["has_more"])
            self.assertEqual(page1["offset"], 0)
            page2 = anon.get("/api/showcase?limit=1&offset=1").get_json()
            self.assertEqual(len(page2["items"]), 1)
            self.assertNotEqual(page1["items"][0]["id"], page2["items"][0]["id"])

            # Watermark can be remapped on/off repeatedly (re-enable after off).
            for enabled in (True, False, True):
                r = self.client.post(
                    f"/api/admin/showcase/{first}/watermark",
                    json={
                        "config": {
                            "enabled": enabled,
                            "case": "uppercase",
                            "mark": True,
                            "text": "test",
                            "font": "inter",
                            "weight": 650,
                            "color": "orange",
                            "background": "none",
                            "outline": False,
                            "opacity": 0.75,
                            "x": 0.5,
                            "y": 0.8,
                            "scale": 0.5,
                        }
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                saved = r.get_json()["entry"]["watermark_config"]
                self.assertEqual(bool(saved["enabled"]), enabled)
        finally:
            for entry_id in created:
                try:
                    self.client.delete(
                        f"/api/admin/showcase/{entry_id}", headers=self.headers()
                    )
                except Exception:
                    pass
            self.logout()

    # ── Community recognition loop: download counts, use notes, owner receipts ──
    def test_showcase_community_downloads_use_reports_and_mine(self):
        import showcase as showcase_mod

        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.240"
        owner = self.app.test_client()
        owner.environ_base["REMOTE_ADDR"] = "203.0.113.241"
        other = self.app.test_client()
        other.environ_base["REMOTE_ADDR"] = "203.0.113.242"
        admin = self.app.test_client()
        admin.environ_base["REMOTE_ADDR"] = "203.0.113.243"

        stamp = str(time.time_ns())
        owner_id = self.register(
            f"community-owner-{stamp}@example.com", client=owner
        )["user"]["id"]
        other_id = self.register(
            f"community-other-{stamp}@example.com", client=other
        )["user"]["id"]
        self.login_admin(admin)

        base = f"comm{int(time.time() * 1000)}"
        pub_new = f"{base}-new"
        pub_old = f"{base}-old"
        pending = f"{base}-pending"
        unpublished = f"{base}-unpublished"
        other_pub = f"{base}-otherpub"
        other_missing = f"{base}-othermissing"
        all_ids = [pub_new, pub_old, pending, unpublished, other_pub, other_missing]
        all_dirs = [
            os.path.join(config.MEDIA_DIR, "showcase", entry_id) for entry_id in all_ids
        ]

        now = time.time()
        # id -> (user_id, status, created_ts, published_ts, files_on_disk)
        specs = {
            pub_new: (owner_id, "published", now - 40, now - 10, True),
            pub_old: (owner_id, "published", now - 50, now - 20, True),
            pending: (owner_id, "pending", now - 5, None, True),
            unpublished: (owner_id, "unpublished", now - 60, now - 30, True),
            other_pub: (other_id, "published", now - 30, now - 15, True),
            other_missing: (other_id, "published", now - 20, now - 5, False),
        }

        def insert_entry(entry_id):
            uid, status, created_ts, published_ts, files = specs[entry_id]
            dir_path = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
            before_rel = f"showcase/{entry_id}/before.png"
            after_rel = f"showcase/{entry_id}/after.png"
            if files:
                os.makedirs(dir_path, exist_ok=True)
                for name, color in (
                    ("before.png", (10, 20, 30)),
                    ("after.png", (90, 120, 150)),
                ):
                    with open(os.path.join(dir_path, name), "wb") as fh:
                        fh.write(make_png(color=color, size=(32, 24)))
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        """
                        INSERT INTO showcase_entries
                            (id, user_id, generation_id, status, display_name, caption,
                             featured, sort_order, is_admin,
                             before_full_path, after_full_path, after_master_path,
                             before_width, before_height, after_width, after_height,
                             created_at, created_ts, published_at, published_ts,
                             updated_at, updated_ts)
                        VALUES (?, ?, ?, ?, ?, '', 0, 0, 0, ?, ?, ?, 32, 24, 32, 24,
                                ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            entry_id,
                            uid,
                            f"gen-{entry_id}",
                            status,
                            f"Entry {entry_id}",
                            before_rel,
                            after_rel,
                            after_rel,
                            db.now_iso(created_ts),
                            created_ts,
                            db.now_iso(published_ts)
                            if published_ts is not None
                            else None,
                            published_ts,
                            db.now_iso(created_ts),
                            created_ts,
                        ),
                    )

        def count_for(entry_id):
            with db.db_connection() as conn:
                row = conn.execute(
                    "SELECT download_count FROM showcase_entries WHERE id = ?",
                    (entry_id,),
                ).fetchone()
                return int(row["download_count"]) if row is not None else None

        def use_rows(entry_id):
            with db.db_connection() as conn:
                return [
                    dict(row)
                    for row in conn.execute(
                        "SELECT * FROM showcase_use_reports WHERE entry_id = ? "
                        "ORDER BY id",
                        (entry_id,),
                    ).fetchall()
                ]

        def csrf_headers(client):
            return {"X-CSRF-Token": self.csrf(client)}

        try:
            for entry_id in all_ids:
                insert_entry(entry_id)

            # /mine requires authentication.
            r = anon.get("/api/showcase/mine")
            self.assertEqual(r.status_code, 401)
            self.assertEqual(
                r.get_json(),
                {"error": "Please sign in to continue.", "code": "auth_required"},
            )

            # Public list exposes download_count from the start (and the
            # Community label).
            pub = anon.get("/api/showcase?limit=200")
            self.assertEqual(pub.status_code, 200)
            pub_by_id = {item["id"]: item for item in pub.get_json()["items"]}
            for entry_id in (pub_new, pub_old, other_pub, other_missing):
                self.assertIn(entry_id, pub_by_id)
                self.assertEqual(pub_by_id[entry_id]["download_count"], 0)
            self.assertNotIn(pending, pub_by_id)
            self.assertNotIn(unpublished, pub_by_id)
            self.assertEqual(pub_by_id[pub_new]["label"], "Community photo")

            # Original / Raw 8K / Final edit downloads each count once, only
            # for a published entry whose full file was actually served.
            for side in ("before", "after", "edited"):
                r = anon.get(f"/api/showcase/{pub_new}/download/{side}")
                self.assertEqual(r.status_code, 200, (side, r.get_json()))
                self.assertIn("attachment", r.headers.get("Content-Disposition", ""))
                r.close()
            self.assertEqual(count_for(pub_new), 3)

            # HEAD is not a download (no body served).
            r = anon.head(f"/api/showcase/{pub_old}/download/before")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(count_for(pub_old), 0)

            # Missing full files, invalid sides and unknown entries are 404s
            # and never increment the counter.
            r = anon.get(f"/api/showcase/{other_missing}/download/before")
            self.assertEqual(r.status_code, 404)
            r.close()
            self.assertEqual(count_for(other_missing), 0)
            self.assertEqual(
                anon.get(f"/api/showcase/{pub_old}/download/nope").status_code, 404
            )
            self.assertEqual(
                anon.get(f"/api/showcase/{base}-nope/download/before").status_code, 404
            )
            self.assertEqual(count_for(pub_old), 0)

            # Pending/unpublished entries are hidden from anonymous downloads;
            # the admin preview path serves them but must not count.
            for entry_id in (pending, unpublished):
                self.assertEqual(
                    anon.get(f"/api/showcase/{entry_id}/download/after").status_code,
                    404,
                )
                r = admin.get(f"/api/showcase/{entry_id}/download/after")
                self.assertEqual(r.status_code, 200, entry_id)
                r.close()
                self.assertEqual(count_for(entry_id), 0)

            pub_by_id = {
                item["id"]: item
                for item in anon.get("/api/showcase?limit=200").get_json()["items"]
            }
            self.assertEqual(pub_by_id[pub_new]["download_count"], 3)
            self.assertEqual(pub_by_id[pub_old]["download_count"], 0)

            # ── POST /api/showcase/<id>/use-report ──
            report_url = f"/api/showcase/{pub_new}/use-report"
            anon_headers = csrf_headers(anon)
            for bad_body in (
                {},
                {"note": "No type"},
                {"use_type": "advertising"},
                {"use_type": ["personal"]},
            ):
                r = anon.post(report_url, json=bad_body, headers=anon_headers)
                self.assertEqual(r.status_code, 400, bad_body)
                self.assertEqual(r.get_json()["code"], "invalid_use_type")
                self.assertIn("error", r.get_json())
            # Malformed / missing JSON bodies are rejected as invalid_body.
            r = anon.post(
                report_url,
                data="not json",
                content_type="application/json",
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "invalid_body")
            r = anon.post(report_url, headers=anon_headers)
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "invalid_body")
            # A JSON array is caught by the existing global JSON body guard.
            r = anon.post(report_url, json=["personal"], headers=anon_headers)
            self.assertEqual(r.status_code, 400)
            self.assertEqual(use_rows(pub_new), [])

            # Unknown, pending and unpublished entries are not reportable.
            for entry_id in (pending, unpublished, f"{base}-nope"):
                r = anon.post(
                    f"/api/showcase/{entry_id}/use-report",
                    json={"use_type": "personal", "note": "not allowed"},
                    headers=anon_headers,
                )
                self.assertEqual(r.status_code, 404, entry_id)
                self.assertEqual(r.get_json()["code"], "not_found")
                self.assertIn("Community", r.get_json()["error"])
            self.assertEqual(use_rows(pending), [])
            self.assertEqual(use_rows(unpublished), [])

            # Valid notes: use_type is normalized, note whitespace is
            # collapsed and long notes are capped at 240 chars.
            r = anon.post(
                report_url,
                json={"use_type": " personal ", "note": "  Family   album\nprint  "},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(
                r.get_json(),
                {
                    "ok": True,
                    "message": "Thanks — the photographer will see how you're using it.",
                },
            )
            r = anon.post(
                report_url,
                json={"use_type": "social", "note": "   "},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = anon.post(
                report_url,
                json={"use_type": "commercial", "note": "L" * 300},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            rows = use_rows(pub_new)
            self.assertEqual(
                [row["use_type"] for row in rows],
                ["personal", "social", "commercial"],
            )
            self.assertEqual(rows[0]["note"], "Family album print")
            self.assertIsNone(rows[1]["note"])
            self.assertEqual(rows[2]["note"], "L" * 240)
            self.assertEqual(len(rows[2]["note"]), 240)
            # No IP, account or email data is stored with the note.
            self.assertNotIn("ip", rows[0])
            self.assertNotIn("user_id", rows[0])

            # A note on another user's entry is stored but never shown to the
            # owner.
            r = anon.post(
                f"/api/showcase/{other_pub}/use-report",
                json={"use_type": "blog", "note": "Other user's note"},
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200, r.get_json())

            # 101 direct notes on the older owner entry exercise the 100-item
            # response cap while use_report_count stays the full total.
            with db.db_connection() as conn:
                with db.transaction(conn):
                    for index in range(101):
                        ts = now + index * 0.001
                        conn.execute(
                            "INSERT INTO showcase_use_reports "
                            "(entry_id, use_type, note, created_at, created_ts) "
                            "VALUES (?, 'other', ?, ?, ?)",
                            (pub_old, f"direct-{index}", db.now_iso(ts), ts),
                        )

            # ── GET /api/showcase/mine ──
            r = owner.get("/api/showcase/mine")
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.headers.get("Cache-Control"), "no-store")
            mine = r.get_json()
            self.assertEqual(set(mine), {"items", "total"})
            self.assertEqual(mine["total"], 2)
            self.assertEqual(
                [item["id"] for item in mine["items"]], [pub_new, pub_old]
            )
            mine_new, mine_old = mine["items"]
            # Every public entry field is included unchanged.
            for key, value in pub_by_id[pub_new].items():
                self.assertEqual(mine_new[key], value, key)
            self.assertEqual(mine_new["status"], "published")
            self.assertEqual(mine_new["download_count"], 3)
            self.assertEqual(mine_new["use_report_count"], 3)
            self.assertEqual(
                [note["use_type"] for note in mine_new["use_reports"]],
                ["commercial", "social", "personal"],
            )
            self.assertEqual(
                [note["note"] for note in mine_new["use_reports"]],
                ["L" * 240, "", "Family album print"],
            )
            self.assertTrue(
                all(
                    isinstance(note["created_at"], str)
                    and note["created_at"].endswith("Z")
                    for note in mine_new["use_reports"]
                )
            )
            self.assertEqual(mine_old["download_count"], 0)
            self.assertEqual(mine_old["use_report_count"], 101)
            self.assertEqual(len(mine_old["use_reports"]), 100)
            self.assertEqual(mine_old["use_reports"][0]["note"], "direct-100")
            self.assertEqual(mine_old["use_reports"][-1]["note"], "direct-1")
            # Pending/unpublished/other users' entries and account data are
            # not exposed.
            self.assertNotIn(other_pub, [item["id"] for item in mine["items"]])
            self.assertNotIn(other_missing, [item["id"] for item in mine["items"]])
            for item in mine["items"]:
                self.assertNotIn("email", item)
                self.assertNotIn("user_id", item)
                self.assertNotIn("owner_email", item)
            # Notes are owner-only: the public list and admin serializer carry
            # download_count but not use reports.
            for key in ("use_reports", "use_report_count"):
                self.assertNotIn(key, pub_by_id[pub_new])
            admin_entry = next(
                entry
                for entry in admin.get(
                    "/api/admin/showcase?status=published"
                ).get_json()["entries"]
                if entry["id"] == pub_new
            )
            self.assertEqual(admin_entry["download_count"], 3)
            self.assertNotIn("use_reports", admin_entry)
            self.assertNotIn("use_report_count", admin_entry)

            # ── Per-IP rate limit (30/hour, its own bucket) ──
            self.assertEqual(showcase_mod._USE_RATE_LIMIT, 30)
            self.assertEqual(showcase_mod._USE_RATE_WINDOW_SECONDS, 3600)
            self.assertEqual(
                set(showcase_mod._USE_REPORT_TYPES),
                {"personal", "social", "blog", "education", "commercial", "other"},
            )
            self.assertIsNot(
                showcase_mod._use_attempts, showcase_mod._report_attempts
            )
            burst = self.app.test_client()
            burst.environ_base["REMOTE_ADDR"] = "203.0.113.244"
            burst_headers = csrf_headers(burst)
            burst_url = f"/api/showcase/{other_missing}/use-report"
            for index in range(showcase_mod._USE_RATE_LIMIT):
                r = burst.post(
                    burst_url, json={"use_type": "other"}, headers=burst_headers
                )
                self.assertEqual(r.status_code, 200, (index, r.get_json()))
            r = burst.post(burst_url, json={"use_type": "other"}, headers=burst_headers)
            self.assertEqual(r.status_code, 429, r.get_json())
            self.assertEqual(r.get_json()["code"], "rate_limited")
            self.assertIn("error", r.get_json())
            self.assertEqual(
                len(use_rows(other_missing)), showcase_mod._USE_RATE_LIMIT
            )
            # The abuse-report bucket is untouched.
            self.assertNotIn("203.0.113.244", showcase_mod._report_attempts)

            # A different client IP is not affected by that bucket.
            visitor = self.app.test_client()
            visitor.environ_base["REMOTE_ADDR"] = "203.0.113.245"
            r = visitor.post(
                burst_url,
                json={"use_type": "other", "note": "fresh ip"},
                headers=csrf_headers(visitor),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(
                len(use_rows(other_missing)), showcase_mod._USE_RATE_LIMIT + 1
            )

            # The other user's /mine sees only their own two published posts.
            r = other.get("/api/showcase/mine")
            self.assertEqual(r.status_code, 200, r.get_json())
            other_mine = r.get_json()
            self.assertEqual(other_mine["total"], 2)
            self.assertEqual(
                [item["id"] for item in other_mine["items"]],
                [other_missing, other_pub],
            )
            other_items = {item["id"]: item for item in other_mine["items"]}
            self.assertEqual(
                other_items[other_missing]["use_report_count"],
                showcase_mod._USE_RATE_LIMIT + 1,
            )
            self.assertEqual(other_items[other_missing]["download_count"], 0)
            self.assertEqual(other_items[other_pub]["use_report_count"], 1)
            self.assertEqual(
                [note["note"] for note in other_items[other_pub]["use_reports"]],
                ["Other user's note"],
            )
            self.assertNotIn(pub_new, other_items)
            self.assertNotIn(pub_old, other_items)

            # ── Admin delete removes the entry and its use notes ──
            r = admin.delete(
                f"/api/admin/showcase/{pub_new}", headers=self.headers(admin)
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(use_rows(pub_new), [])
            self.assertIsNone(count_for(pub_new))
            self.assertEqual(
                [
                    item["id"]
                    for item in owner.get("/api/showcase/mine").get_json()["items"]
                ],
                [pub_old],
            )
            self.assertNotIn(
                pub_new,
                {
                    item["id"]
                    for item in anon.get("/api/showcase?limit=200").get_json()["items"]
                },
            )
        finally:
            for dir_path in all_dirs:
                shutil.rmtree(dir_path, ignore_errors=True)
            with db.db_connection() as conn:
                with db.transaction(conn):
                    placeholders = ",".join("?" for _ in all_ids)
                    conn.execute(
                        f"DELETE FROM showcase_use_reports WHERE entry_id IN ({placeholders})",
                        tuple(all_ids),
                    )
                    conn.execute(
                        f"DELETE FROM showcase_entries WHERE id IN ({placeholders})",
                        tuple(all_ids),
                    )
            with showcase_mod._use_attempts_lock:
                showcase_mod._use_attempts.clear()

    def test_showcase_use_reports_cleanup_and_missing_table_tolerance(self):
        import showcase as showcase_mod

        # _delete_entry_reports_in_tx tolerates either table being absent and
        # deletes from both when present.
        mem = sqlite3.connect(":memory:")
        try:
            showcase_mod._delete_entry_reports_in_tx(mem, "missing-both")
            mem.execute("CREATE TABLE showcase_reports (entry_id TEXT)")
            mem.execute("INSERT INTO showcase_reports (entry_id) VALUES ('e1')")
            showcase_mod._delete_entry_reports_in_tx(mem, "e1")
            self.assertEqual(
                mem.execute("SELECT COUNT(*) FROM showcase_reports").fetchone()[0], 0
            )
            mem.execute(
                "CREATE TABLE showcase_use_reports "
                "(entry_id TEXT, use_type TEXT, note TEXT)"
            )
            mem.execute("INSERT INTO showcase_reports (entry_id) VALUES ('e2')")
            mem.execute(
                "INSERT INTO showcase_use_reports (entry_id, use_type, note) "
                "VALUES ('e2', 'personal', 'hi')"
            )
            showcase_mod._delete_entry_reports_in_tx(mem, "e2")
            self.assertEqual(
                mem.execute("SELECT COUNT(*) FROM showcase_reports").fetchone()[0], 0
            )
            self.assertEqual(
                mem.execute(
                    "SELECT COUNT(*) FROM showcase_use_reports"
                ).fetchone()[0],
                0,
            )
            mem.commit()
        finally:
            mem.close()

        # The owner-view helper tolerates an un-migrated DB without the table.
        mem = sqlite3.connect(":memory:")
        mem.row_factory = sqlite3.Row
        try:
            self.assertEqual(
                showcase_mod._entry_use_reports(mem, ["entry-without-table"]),
                ({}, {}),
            )
            self.assertEqual(showcase_mod._entry_use_reports(mem, []), ({}, {}))
        finally:
            mem.close()

        # Expired-pending cleanup removes the entry's use notes with its row.
        now = time.time()
        with self.isolated_media_env(prefix="8image-community-cleanup-") as (
            conn,
            _tmpdir,
        ):
            self.insert_showcase_entry(
                conn,
                "old-pending-community",
                status="pending",
                created_ts=now - 30 * 86400,
            )
            self.insert_showcase_entry(
                conn, "anchor-community", status="published", created_ts=now - 60
            )
            with db.transaction(conn):
                conn.execute(
                    "INSERT INTO showcase_use_reports "
                    "(entry_id, use_type, note, created_at, created_ts) "
                    "VALUES ('old-pending-community', 'other', 'stray', ?, ?)",
                    (db.now_iso(now), now),
                )
            self.assertEqual(
                showcase_mod.cleanup_expired_pending_entries(conn, now=now), 1
            )
            self.assertIsNone(
                conn.execute(
                    "SELECT 1 FROM showcase_entries WHERE id = 'old-pending-community'"
                ).fetchone()
            )
            self.assertEqual(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM showcase_use_reports "
                    "WHERE entry_id = 'old-pending-community'"
                ).fetchone()["c"],
                0,
            )

    def test_tiled_free_watermark_and_free_edit_guards(self):
        from PIL import Image as PILImage

        # Tiled math: watermark changes pixels in multiple rows and columns.
        base_bytes = make_png(color=(30, 70, 110), size=(900, 1200))
        first = generation.apply_watermark(base_bytes)
        second = generation.apply_watermark(base_bytes)
        self.assertEqual(first, second)
        with PILImage.open(io.BytesIO(base_bytes)) as b_img, PILImage.open(
            io.BytesIO(first)
        ) as w_img:
            base_rgb = b_img.convert("RGB")
            mark_rgb = w_img.convert("RGB")
            w, h = base_rgb.size
            cols, rows = 5, 6
            cells = set()
            for y in range(0, h, 4):
                for x in range(0, w, 4):
                    if base_rgb.getpixel((x, y)) != mark_rgb.getpixel((x, y)):
                        cells.add((x * cols // w, y * rows // h))
            self.assertGreaterEqual(len({c[0] for c in cells}), 2, cells)
            self.assertGreaterEqual(len({c[1] for c in cells}), 3, cells)

        # Free-trial saved edits are rejected and legacy free edits are hidden.
        self.logout()
        uid = self.register("free-edit-guard@example.com")["user"]["id"]
        with self.mock_kie():
            r = self.enhance()
            self.assertEqual(r.status_code, 202, r.get_json())
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen["mode"], "free")
            r = self.client.post(
                f"/api/generations/{gen['id']}/edits",
                json={
                    "label": "Nope",
                    "preset_id": "custom",
                    "rotation": 0,
                    "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                    "out_w": 100,
                    "out_h": 100,
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 403, r.get_json())
            self.assertEqual(r.get_json()["code"], "free_trial_no_edit")
            edit_id = "legacyfreeedit" + str(int(time.time() * 1000))
            ts = time.time()
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        """
                        INSERT INTO generation_edits
                            (id, generation_id, user_id, label, preset_id, rotation,
                             crop_x, crop_y, crop_w, crop_h, out_w, out_h,
                             watermark_config, created_at, created_ts)
                        VALUES (?, ?, ?, 'Legacy', 'custom', 0, 0, 0, 1, 1, 100, 100,
                                NULL, ?, ?)
                        """,
                        (edit_id, gen["id"], uid, db.now_iso(ts), ts),
                    )
            detail = self.client.get(f"/api/generations/{gen['id']}").get_json()[
                "generation"
            ]
            self.assertEqual(detail["edits"], [])
            hist = self.client.get("/api/history").get_json()
            self.assertEqual(hist["items"][0]["edits"], [])
            r = self.client.delete(
                f"/api/generations/{gen['id']}/edits/{edit_id}",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200)
        self.logout()

    def test_upload_dimension_validation_and_orphan_sweep(self):
        import struct
        import zlib

        bad = bytearray(PNG_BYTES)
        bad[16:24] = struct.pack(">II", 20001, 1)
        bad[29:33] = struct.pack(">I", zlib.crc32(bytes(bad[12:29])) & 0xFFFFFFFF)
        with self.assertRaises(ValueError) as ctx:
            generation.validate_image_dimensions(bytes(bad), "image/png")
        self.assertIn("dimensions are too large", str(ctx.exception).lower())
        self.logout()
        self.register("huge-dims@example.com")
        r = self.enhance(raw=bytes(bad), filename="huge.png")
        self.assertEqual(r.status_code, 400, r.get_json())
        self.assertIn("dimensions are too large", r.get_json()["error"].lower())
        self.logout()

        temp_root = os.path.join(config.MEDIA_DIR, "temp")
        os.makedirs(temp_root, exist_ok=True)
        now = time.time()
        old_dir = os.path.join(temp_root, "sweep-old-" + str(int(now)))
        recent_dir = os.path.join(temp_root, "sweep-recent-" + str(int(now)))
        for path in (old_dir, recent_dir):
            os.makedirs(path, exist_ok=True)
            with open(os.path.join(path, "result.png"), "wb") as fh:
                fh.write(b"x")
        old_time = now - 7200
        os.utime(os.path.join(old_dir, "result.png"), (old_time, old_time))
        os.utime(old_dir, (old_time, old_time))
        try:
            generation.sweep_orphan_temp_dirs(now=now, safe_age_seconds=600)
            self.assertFalse(os.path.exists(old_dir))
            self.assertTrue(os.path.isdir(recent_dir))
        finally:
            shutil.rmtree(recent_dir, ignore_errors=True)

    def test_photo_emails_follow_the_available_actions(self):
        import email_service
        from html import unescape
        from unittest.mock import patch

        with patch.object(email_service, "send_email", return_value=True) as send:
            for mode in ("free", "paid", "admin"):
                email_service.send_generation_ready_email(
                    "test@example.com", mode=mode, watermarked=mode == "free",
                    retention_days=7,
                )
                _, _, plain, rich = send.call_args.args
                for body in (plain, unescape(rich)):
                    self.assertIn("My photos", body)
                    self.assertIn("/history", body)
                    self.assertIn("7 days", body)
                    self.assertIn("Download", body)
                    self.assertNotIn("Edit & download", body)
                    if mode == "free":
                        self.assertIn("watermarked", body)
                        self.assertNotIn("Share with Community", body)
                        self.assertNotIn("Save photo", body)
                    else:
                        self.assertIn("choose Download", body)
                        self.assertIn("choose Edit", body)
                        self.assertIn("Share with Community", body)
                        self.assertNotIn("Finish", body)
                        self.assertNotIn("watermarked", body)
            email_service.send_expiry_reminder_email(
                "test@example.com", hours_left=1, retention_days=7,
            )
            for body in send.call_args.args[2:]:
                self.assertIn("My photos", body)
                self.assertIn("/history", body)
                self.assertIn("1 hour", body)
                self.assertIn("7 days", body)

    def test_lifecycle_emails_ready_and_expiry_reminder(self):
        import email_service

        self.logout()
        uid = self.register("lifecycle-mail@example.com")["user"]["id"]
        admin_c = self.app.test_client()
        self.login_admin(client=admin_c)
        r = admin_c.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 1, "reason": "lifecycle test"},
            headers=self.headers(admin_c),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        old_enabled = config.EMAIL_ENABLED
        orig_ready = email_service.send_generation_ready_email
        orig_expiry = email_service.send_expiry_reminder_email
        orig_async = email_service.send_async
        ready_calls = []
        expiry_calls = []
        expiry_ok = {"value": False}

        def fake_ready(to_email, name="", generation_id="", **kwargs):
            ready_calls.append((to_email, generation_id, kwargs))
            return True

        def fake_expiry(to_email, name="", generation_id="", **kwargs):
            expiry_calls.append((to_email, generation_id, kwargs))
            return expiry_ok["value"]

        def fake_async(fn, *args, **kwargs):
            return fn(*args, **kwargs)

        email_service.send_generation_ready_email = fake_ready
        email_service.send_expiry_reminder_email = fake_expiry
        email_service.send_async = fake_async
        config.EMAIL_ENABLED = True
        try:
            with self.mock_kie():
                r = self.enhance(watermark="off")
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(r.get_json()["generation"]["id"])
                self.assertEqual(gen["status"], "success")
                self.assertEqual(gen["mode"], "paid")
            self.assertEqual(len(ready_calls), 1, ready_calls)
            self.assertEqual(ready_calls[0][0], "lifecycle-mail@example.com")
            self.assertEqual(ready_calls[0][1], gen["id"])
            self.assertEqual(ready_calls[0][2].get("retention_days"), 14)

            now = time.time()
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE generations SET media_expires_ts = ?, "
                        "expiry_reminder_sent = 0 WHERE id = ?",
                        (now + 3600, gen["id"]),
                    )
                first = generation.send_expiry_reminders(conn, now=now)
                self.assertEqual(first, 0)
                row = conn.execute(
                    "SELECT expiry_reminder_sent FROM generations WHERE id = ?",
                    (gen["id"],),
                ).fetchone()
                self.assertEqual(row["expiry_reminder_sent"], 0)
                expiry_ok["value"] = True
                second = generation.send_expiry_reminders(conn, now=now)
                self.assertEqual(second, 1)
                row = conn.execute(
                    "SELECT expiry_reminder_sent FROM generations WHERE id = ?",
                    (gen["id"],),
                ).fetchone()
                self.assertEqual(row["expiry_reminder_sent"], 1)
                third = generation.send_expiry_reminders(conn, now=now)
                self.assertEqual(third, 0)
            self.assertGreaterEqual(len(expiry_calls), 2)
        finally:
            email_service.send_generation_ready_email = orig_ready
            email_service.send_expiry_reminder_email = orig_expiry
            email_service.send_async = orig_async
            config.EMAIL_ENABLED = old_enabled
            self.logout()

    def test_contact_endpoint_validation_storage_and_rate_limit(self):
        import email_service

        app_module._contact_attempts.clear()
        old_enabled = config.EMAIL_ENABLED
        orig_send = email_service.send_email
        sent = []

        def fake_send(to_email, subject, text_body, html_body=None):
            sent.append((to_email, subject, text_body, html_body))
            return True

        email_service.send_email = fake_send
        config.EMAIL_ENABLED = True
        try:
            c = self.app.test_client()
            c.environ_base["REMOTE_ADDR"] = "198.51.100.77"
            r = c.post(
                "/api/contact",
                json={
                    "name": "Contact Tester",
                    "email": "tester@example.com",
                    "topic": "support",
                    "message": "Hello from the regression test.",
                },
                headers={"X-CSRF-Token": self.csrf(c)},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertTrue(r.get_json()["ok"])
            self.assertTrue(r.get_json()["email_sent"])
            self.assertEqual(len(sent), 1)
            self.assertIn("Hello from the regression test.", sent[0][2])
            with db.db_connection() as conn:
                row = conn.execute(
                    "SELECT * FROM contact_messages WHERE email = ? "
                    "ORDER BY id DESC LIMIT 1",
                    ("tester@example.com",),
                ).fetchone()
                self.assertIsNotNone(row)
                self.assertEqual(row["email_sent"], 1)
                self.assertEqual(row["topic"], "support")
                conn.execute(
                    "DELETE FROM contact_messages WHERE email = ?",
                    ("tester@example.com",),
                )

            bad = self.app.test_client()
            bad.environ_base["REMOTE_ADDR"] = "198.51.100.78"
            r = bad.post(
                "/api/contact",
                json={"name": "X", "email": "not-an-email", "message": "Hi"},
                headers={"X-CSRF-Token": self.csrf(bad)},
            )
            self.assertEqual(r.status_code, 400, r.get_json())

            rate = self.app.test_client()
            rate.environ_base["REMOTE_ADDR"] = "198.51.100.79"
            payload = {
                "name": "Rate Tester",
                "email": "rate@example.com",
                "topic": "general",
                "message": "Rate limit test message.",
            }
            for i in range(app_module.CONTACT_RATE_LIMIT):
                r = rate.post(
                    "/api/contact",
                    json={**payload, "email": f"rate{i}@example.com"},
                    headers={"X-CSRF-Token": self.csrf(rate)},
                )
                self.assertEqual(r.status_code, 200, r.get_json())
            r = rate.post(
                "/api/contact",
                json={**payload, "email": "rate-over@example.com"},
                headers={"X-CSRF-Token": self.csrf(rate)},
            )
            self.assertEqual(r.status_code, 429, r.get_json())
            self.assertEqual(r.get_json()["code"], "rate_limited")
            with db.db_connection() as conn:
                conn.execute(
                    "DELETE FROM contact_messages WHERE email LIKE 'rate%@example.com'"
                )
        finally:
            email_service.send_email = orig_send
            config.EMAIL_ENABLED = old_enabled
            app_module._contact_attempts.clear()

    def test_security_headers_route_meta_and_unknown_paths(self):
        old_base = config.PUBLIC_BASE_URL
        config.PUBLIC_BASE_URL = "https://8image.test"
        try:
            r = self.client.get("/", base_url="https://8image.test")
            self.assertEqual(r.status_code, 200)
            html = r.get_data(as_text=True)
            self.assertIn("strict-transport-security", {k.lower() for k in r.headers.keys()})
            csp = r.headers.get("Content-Security-Policy", "")
            self.assertIn("challenges.cloudflare.com", csp)
            nonce_match = re.search(r"'nonce-([^']+)'", csp)
            self.assertIsNotNone(nonce_match, csp)
            self.assertIn(f'nonce="{nonce_match.group(1)}"', html)
            self.assertIn("application/ld+json", html)
            self.assertIn("FAQPage", html)
            self.assertNotIn("fonts.googleapis.com", html)
            self.assertNotIn("fonts.gstatic.com", html)
            self.assertNotIn("{{", html)
            home_title = re.search(r"<title>(.*?)</title>", html).group(1)

            # /account now carries the Account hub metadata; legacy /billing
            # still serves the SPA shell (the client redirects it to /account).
            account_resp = self.client.get("/account")
            self.assertEqual(account_resp.status_code, 200)
            account_html = account_resp.get_data(as_text=True)
            self.assertIn("<title>Your account — 8image</title>", account_html)
            self.assertIn(
                'name="description" content="Manage your 8image profile and security, '
                'tokens and billing, help and sign out."',
                account_html,
            )
            billing_resp = self.client.get("/billing")
            self.assertEqual(billing_resp.status_code, 200)
            self.assertIn(
                "<title>Billing &amp; tokens — 8image</title>",
                billing_resp.get_data(as_text=True),
            )

            titles = {home_title}
            for path in ("/login", "/signup", "/showcase", "/privacy"):
                resp = self.client.get(path)
                self.assertEqual(resp.status_code, 200, path)
                body = resp.get_data(as_text=True)
                self.assertNotIn("FAQPage", body, path)
                titles.add(re.search(r"<title>(.*?)</title>", body).group(1))
            self.assertEqual(len(titles), 5, titles)

            missing = self.client.get("/this-route-does-not-exist-8image")
            self.assertEqual(missing.status_code, 404)
            missing_body = missing.get_data(as_text=True)
            self.assertIn('name="robots" content="noindex,nofollow"', missing_body)
            self.assertNotIn("FAQPage", missing_body)

            sitemap1 = self.client.get("/sitemap.xml").get_data(as_text=True)
            sitemap2 = self.client.get("/sitemap.xml").get_data(as_text=True)
            lastmods1 = re.findall(r"<lastmod>(.*?)</lastmod>", sitemap1)
            lastmods2 = re.findall(r"<lastmod>(.*?)</lastmod>", sitemap2)
            self.assertTrue(lastmods1)
            self.assertEqual(lastmods1, lastmods2)
        finally:
            config.PUBLIC_BASE_URL = old_base

    def test_production_config_validation_and_retention_pruning(self):
        old_saas = config.SAAS_MODE
        old_secret = config.SECRET_KEY
        try:
            config.SAAS_MODE = True
            config.SECRET_KEY = "dev-insecure-change-me"
            with self.assertRaises(RuntimeError) as ctx:
                app_module.validate_production_config()
            self.assertIn("SECRET_KEY", str(ctx.exception))
        finally:
            config.SAAS_MODE = old_saas
            config.SECRET_KEY = old_secret

        now = time.time()
        old_ts = now - 400 * 86400
        old_analytics_ts = now - 800 * 86400
        with db.db_connection() as conn:
            with db.transaction(conn):
                conn.execute(
                    "INSERT INTO abuse_events (kind, scope, key, amount, user_id, "
                    "generation_id, ts) VALUES ('signup', 'ip', '198.51.100.250', 1, NULL, NULL, ?)",
                    (old_ts,),
                )
                conn.execute(
                    "INSERT INTO abuse_events (kind, scope, key, amount, user_id, "
                    "generation_id, ts) VALUES ('signup', 'ip', '198.51.100.251', 1, NULL, NULL, ?)",
                    (now,),
                )
                conn.execute(
                    "INSERT INTO analytics_events (name, path, created_at, created_ts) "
                    "VALUES ('page_view', '/old-prune', ?, ?)",
                    (db.now_iso(old_analytics_ts), old_analytics_ts),
                )
            counts = db.prune_old_data(conn, now=now)
            self.assertGreaterEqual(counts["abuse_events"], 1)
            self.assertGreaterEqual(counts["analytics_events"], 1)
            self.assertIsNone(
                conn.execute(
                    "SELECT id FROM abuse_events WHERE key = '198.51.100.250'"
                ).fetchone()
            )
            self.assertIsNotNone(
                conn.execute(
                    "SELECT id FROM abuse_events WHERE key = '198.51.100.251'"
                ).fetchone()
            )
            with db.transaction(conn):
                conn.execute(
                    "DELETE FROM abuse_events WHERE key = '198.51.100.251'"
                )
                conn.execute(
                    "DELETE FROM analytics_events WHERE path = '/old-prune'"
                )

    def test_admin_2fa_step_up_replay_and_enable_session_revocation(self):
        self.logout()
        admin_email, admin_password = config.admin_credentials()
        old_session = self.app.test_client()
        try:
            self.login_admin(client=old_session)
            self.login_admin()
            setup = self.client.post("/api/admin/2fa/setup", headers=self.headers()).get_json()
            secret = setup["secret"]
            enable_code = two_factor.totp_code(secret, two_factor.step_for())
            r = self.client.post(
                "/api/admin/2fa/enable",
                json={"code": enable_code},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertIn("csrf_token", r.get_json())
            # Enabling 2FA revoked the older admin session immediately.
            self.assertEqual(old_session.get("/api/admin/stats").status_code, 401)
            self.logout()
            r = self.client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": admin_password},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            csrf = r.get_json()["csrf_token"]
            step = two_factor.step_for()
            login_code = two_factor.totp_code(secret, step)
            r = self.client.post(
                "/api/auth/2fa/verify",
                json={"code": login_code},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            # Step-up consumes the TOTP step and rejects replaying the same code.
            step_up_code = two_factor.totp_code(secret, step + 1)
            r = self.client.post(
                "/api/admin/2fa/recovery-codes",
                json={"code": step_up_code},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = self.client.post(
                "/api/admin/2fa/recovery-codes",
                json={"code": step_up_code},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["code"], "invalid_2fa_code")
        finally:
            self.logout()
            conn = db.connect()
            try:
                with db.transaction(conn):
                    conn.execute(
                        "UPDATE users SET totp_enabled = 0, totp_secret = NULL, "
                        "totp_last_step = 0 WHERE is_admin = 1"
                    )
                    conn.execute(
                        "DELETE FROM admin_recovery_codes WHERE user_id IN "
                        "(SELECT id FROM users WHERE is_admin = 1)"
                    )
            finally:
                conn.close()

    def test_background_maintenance_passes_db_connection(self):
        """The maintenance thread is outside Flask's app context; cleanup
        helpers must receive the open DB connection instead of calling
        db.get_db() (which raises "Working outside of application context")."""
        import showcase as showcase_mod

        seen = []
        orig_pending = showcase_mod.cleanup_expired_pending_entries
        orig_full = showcase_mod.cleanup_expired_showcase_entries

        def spy_pending(conn=None, now=None):
            seen.append(("pending", conn is not None))
            return 0

        def spy_full(conn=None, now=None):
            seen.append(("full", conn is not None))
            return 0

        showcase_mod.cleanup_expired_pending_entries = spy_pending
        showcase_mod.cleanup_expired_showcase_entries = spy_full
        try:
            app_module._run_maintenance_once()
        finally:
            showcase_mod.cleanup_expired_pending_entries = orig_pending
            showcase_mod.cleanup_expired_showcase_entries = orig_full
        self.assertIn(("pending", True), seen)
        self.assertIn(("full", True), seen)

    # ── maintenance safety, retention clock, migration/repair atomicity ──
    def test_cleanup_protects_published_gallery_entries_and_waits_grace(self):
        """Missing media never auto-deletes published rows; other rows wait a
        persistent grace period; old pending rows still get age-based cleanup."""
        import showcase as showcase_mod

        now = time.time()
        with self.isolated_media_env(prefix="8image-gallery-safe-") as (conn, _tmpdir):
            self.insert_showcase_entry(conn, "anchor-entry", status="published")
            self.insert_showcase_entry(
                conn, "published-missing", status="published", files=False
            )
            self.insert_showcase_entry(
                conn, "unpublished-missing", status="unpublished", files=False
            )
            self.insert_showcase_entry(
                conn,
                "old-pending",
                status="pending",
                created_ts=now - 15 * 86400,
            )

            removed = showcase_mod.cleanup_expired_showcase_entries(conn, now=now)
            self.assertEqual(removed, 1)
            remaining = {
                row["id"]
                for row in conn.execute("SELECT id FROM showcase_entries").fetchall()
            }
            self.assertEqual(
                remaining,
                {"anchor-entry", "published-missing", "unpublished-missing"},
            )
            # Old pending entry and its files were cleaned up normally.
            self.assertFalse(
                os.path.isdir(
                    os.path.join(config.MEDIA_DIR, "showcase", "old-pending")
                )
            )
            # First missing observation starts the grace timer; nothing is
            # deleted in the same run that discovers the missing files.
            self.assertIsNotNone(
                db.get_meta(conn, "showcase_missing_since_v1:published-missing")
            )
            self.assertIsNotNone(
                db.get_meta(conn, "showcase_missing_since_v1:unpublished-missing")
            )

            grace = showcase_mod.SHOWCASE_MISSING_FILE_GRACE_SECONDS
            self.assertEqual(
                showcase_mod.cleanup_expired_showcase_entries(
                    conn, now=now + grace - 60
                ),
                0,
            )
            self.assertEqual(
                {
                    row["id"]
                    for row in conn.execute("SELECT id FROM showcase_entries").fetchall()
                },
                {"anchor-entry", "published-missing", "unpublished-missing"},
            )

            # After the grace period only the non-published broken row goes;
            # published rows are never auto-deleted, no matter how old the loss.
            removed = showcase_mod.cleanup_expired_showcase_entries(
                conn, now=now + grace + 60
            )
            self.assertEqual(removed, 1)
            remaining = {
                row["id"]
                for row in conn.execute("SELECT id FROM showcase_entries").fetchall()
            }
            self.assertEqual(remaining, {"anchor-entry", "published-missing"})
            self.assertEqual(
                showcase_mod.cleanup_expired_showcase_entries(
                    conn, now=now + 10 * grace
                ),
                0,
            )
            self.assertIsNotNone(
                conn.execute(
                    "SELECT id FROM showcase_entries WHERE id = 'published-missing'"
                ).fetchone()
            )
            # Marker stays for operator visibility; no cleanup state is lost.
            self.assertIsNotNone(
                db.get_meta(conn, "showcase_missing_since_v1:published-missing")
            )

    def test_cleanup_skips_unhealthy_media_storage(self):
        """Absent/empty MEDIA_DIR or showcase/temp roots skip destructive work."""
        import showcase as showcase_mod

        now = time.time()
        with self.isolated_media_env(prefix="8image-gallery-unhealthy-") as (
            conn,
            _tmpdir,
        ):
            self.insert_showcase_entry(
                conn,
                "old-pending",
                status="pending",
                created_ts=now - 15 * 86400,
            )
            self.insert_showcase_entry(
                conn, "broken-published", status="published", files=False
            )

            showcase_root = os.path.join(config.MEDIA_DIR, "showcase")
            # 1) showcase root absent entirely (wrong/unmounted MEDIA_DIR).
            shutil.rmtree(showcase_root, ignore_errors=True)
            self.assertEqual(
                showcase_mod.cleanup_expired_showcase_entries(conn, now=now), 0
            )
            self.assertEqual(
                showcase_mod.cleanup_expired_pending_entries(conn, now=now), 0
            )
            self.assertIsNotNone(
                conn.execute(
                    "SELECT id FROM showcase_entries WHERE id = 'old-pending'"
                ).fetchone()
            )
            self.assertFalse(
                os.path.exists(showcase_root),
                "the media health check must not recreate MEDIA_DIR/showcase",
            )

            # 2) showcase root exists but is empty while rows exist.
            os.makedirs(showcase_root, exist_ok=True)
            self.assertEqual(
                showcase_mod.cleanup_expired_showcase_entries(conn, now=now), 0
            )
            self.assertIsNotNone(
                conn.execute(
                    "SELECT id FROM showcase_entries WHERE id = 'old-pending'"
                ).fetchone()
            )

            # 3) Temporary media: missing root, then empty root, then healthy.
            temp_dir = os.path.join(config.MEDIA_DIR, "temp")
            gen_id = "gen-health-guard"
            user_ts = now - 30 * 86400
            with db.transaction(conn):
                conn.execute(
                    "INSERT INTO users (email, password_hash, created_at, created_ts) "
                    "VALUES ('temp-health@example.com', 'x', ?, ?)",
                    (db.now_iso(user_ts), user_ts),
                )
                user_id = conn.execute(
                    "SELECT id FROM users WHERE email = 'temp-health@example.com'"
                ).fetchone()["id"]
                conn.execute(
                    """
                    INSERT INTO generations
                        (id, user_id, task_id, status, mode, tokens_charged,
                         created_at, created_ts, finished_at, finished_ts,
                         original_media_path, result_media_path, media_expires_ts,
                         media_deleted, file_expired)
                    VALUES (?, ?, 'task-health-guard', 'success', 'admin', 0,
                            ?, ?, ?, ?, ?, ?, ?, 0, 0)
                    """,
                    (
                        gen_id,
                        user_id,
                        db.now_iso(now - 20 * 86400),
                        now - 20 * 86400,
                        db.now_iso(now - 20 * 86400),
                        now - 20 * 86400,
                        f"temp/{gen_id}/original.png",
                        f"temp/{gen_id}/result.png",
                        now - 6 * 86400,
                    ),
                )

            def temp_row():
                return conn.execute(
                    "SELECT * FROM generations WHERE id = ?", (gen_id,)
                ).fetchone()

            self.assertEqual(
                showcase_mod.cleanup_generation_temp_files(conn, now=now), 0
            )
            self.assertIsNotNone(temp_row()["result_media_path"])
            os.makedirs(temp_dir, exist_ok=True)
            self.assertEqual(
                showcase_mod.cleanup_generation_temp_files(conn, now=now), 0
            )
            self.assertIsNotNone(temp_row()["result_media_path"])
            self.assertEqual(temp_row()["media_deleted"], 0)

            gen_dir = os.path.join(temp_dir, gen_id)
            os.makedirs(gen_dir, exist_ok=True)
            for name in ("original.png", "result.png"):
                with open(os.path.join(gen_dir, name), "wb") as fh:
                    fh.write(make_png())
            self.assertEqual(
                showcase_mod.cleanup_generation_temp_files(conn, now=now), 1
            )
            self.assertIsNone(temp_row()["result_media_path"])
            self.assertEqual(temp_row()["media_deleted"], 1)

            # 4) Once a healthy anchor entry exists, normal gallery cleanup
            # resumes (old pending deleted, broken published entry kept).
            self.insert_showcase_entry(conn, "anchor-entry", status="published")
            self.assertEqual(
                showcase_mod.cleanup_expired_showcase_entries(conn, now=now), 1
            )
            self.assertIsNone(
                conn.execute(
                    "SELECT id FROM showcase_entries WHERE id = 'old-pending'"
                ).fetchone()
            )
            self.assertIsNotNone(
                conn.execute(
                    "SELECT id FROM showcase_entries WHERE id = 'broken-published'"
                ).fetchone()
            )

    def test_media_retention_window_is_fixed_and_coherent(self):
        """An old MEDIA_RETENTION_DAYS override cannot diverge cleanup from 14d."""
        import showcase as showcase_mod

        self.assertEqual(config.MEDIA_RETENTION_DAYS, 14)
        self.assertEqual(config.MEDIA_RETENTION_DAYS, config.HISTORY_RETENTION_DAYS)
        with self.assertLogs("config", level="WARNING") as logs:
            self.assertEqual(
                config.resolve_media_retention_days(3), config.HISTORY_RETENTION_DAYS
            )
        self.assertTrue(
            any(
                "MEDIA_RETENTION_DAYS=3" in line and "ignored" in line
                for line in logs.output
            ),
            logs.output,
        )
        self.assertEqual(
            config.resolve_media_retention_days(14), config.HISTORY_RETENTION_DAYS
        )

        now = time.time()
        # Simulate a stale runtime override: cleanup must still use 14 days.
        with self.patched_attr(config, "MEDIA_RETENTION_DAYS", 3):
            with self.isolated_media_env(prefix="8image-retention-clock-") as (
                conn,
                _tmpdir,
            ):
                self.insert_showcase_entry(
                    conn,
                    "pending-5d",
                    status="pending",
                    created_ts=now - 5 * 86400,
                )
                self.insert_showcase_entry(
                    conn,
                    "pending-15d",
                    status="pending",
                    created_ts=now - 15 * 86400,
                )
                self.assertEqual(
                    showcase_mod.cleanup_expired_pending_entries(conn, now=now), 1
                )
                remaining = {
                    row["id"]
                    for row in conn.execute("SELECT id FROM showcase_entries").fetchall()
                }
                self.assertEqual(remaining, {"pending-5d"})

                temp_dir = os.path.join(config.MEDIA_DIR, "temp")
                user_ts = now - 30 * 86400
                with db.transaction(conn):
                    conn.execute(
                        "INSERT INTO users (email, password_hash, created_at, created_ts) "
                        "VALUES ('temp-clock@example.com', 'x', ?, ?)",
                        (db.now_iso(user_ts), user_ts),
                    )
                    user_id = conn.execute(
                        "SELECT id FROM users WHERE email = 'temp-clock@example.com'"
                    ).fetchone()["id"]
                    for gen_id, age_days in (("temp-5d", 5), ("temp-15d", 15)):
                        gen_dir = os.path.join(temp_dir, gen_id)
                        os.makedirs(gen_dir, exist_ok=True)
                        for name in ("original.png", "result.png"):
                            with open(os.path.join(gen_dir, name), "wb") as fh:
                                fh.write(make_png())
                        finished = now - age_days * 86400
                        conn.execute(
                            """
                            INSERT INTO generations
                                (id, user_id, task_id, status, mode, tokens_charged,
                                 created_at, created_ts, finished_at, finished_ts,
                                 original_media_path, result_media_path,
                                 media_expires_ts, media_deleted, file_expired)
                            VALUES (?, ?, ?, 'success', 'admin', 0, ?, ?, ?, ?, ?, ?, ?, 0, 0)
                            """,
                            (
                                gen_id,
                                user_id,
                                f"task-{gen_id}",
                                db.now_iso(finished),
                                finished,
                                db.now_iso(finished),
                                finished,
                                f"temp/{gen_id}/original.png",
                                f"temp/{gen_id}/result.png",
                                None,
                            ),
                        )
                # media_expires_ts is NULL: expiry is derived from finished_ts
                # plus the fixed 14-day window.
                self.assertEqual(
                    showcase_mod.cleanup_generation_temp_files(conn, now=now), 1
                )
                rows = {
                    row["id"]: row
                    for row in conn.execute("SELECT * FROM generations").fetchall()
                }
                self.assertIsNotNone(rows["temp-5d"]["result_media_path"])
                self.assertIsNone(rows["temp-15d"]["result_media_path"])
                self.assertEqual(rows["temp-15d"]["media_deleted"], 1)
                self.assertTrue(os.path.isdir(os.path.join(temp_dir, "temp-5d")))
                self.assertFalse(os.path.isdir(os.path.join(temp_dir, "temp-15d")))

    def test_worker_retention_skips_unhealthy_temp_storage(self):
        """_cleanup_expired keeps DB media pointers when MEDIA_DIR/temp is unavailable."""
        gen_id = f"healthguard{time.time_ns()}"
        old_ts = time.time() - 20 * 86400
        with self.isolated_media_env(
            prefix="8image-worker-guard-", init_db=False
        ):
            # config.MEDIA_DIR now points at a non-existent directory.
            with db.db_connection() as conn:
                admin = conn.execute(
                    "SELECT id FROM users WHERE is_admin = 1 LIMIT 1"
                ).fetchone()
                self.assertIsNotNone(admin)
                with db.transaction(conn):
                    conn.execute(
                        """
                        INSERT INTO generations
                            (id, user_id, task_id, status, mode, tokens_charged,
                             created_at, created_ts, finished_at, finished_ts,
                             original_media_path, result_media_path, media_expires_ts,
                             media_deleted, file_expired)
                        VALUES (?, ?, 'task-health-guard', 'success', 'admin', 0,
                                ?, ?, ?, ?, ?, ?, ?, 0, 0)
                        """,
                        (
                            gen_id,
                            admin["id"],
                            db.now_iso(old_ts),
                            old_ts,
                            db.now_iso(old_ts),
                            old_ts,
                            f"temp/{gen_id}/original.png",
                            f"temp/{gen_id}/result.png",
                            old_ts + 14 * 86400,
                        ),
                    )
            try:
                generation.worker._cleanup_expired(force=True)
                with db.db_connection() as conn:
                    row = conn.execute(
                        "SELECT * FROM generations WHERE id = ?", (gen_id,)
                    ).fetchone()
                    self.assertEqual(
                        row["original_media_path"], f"temp/{gen_id}/original.png"
                    )
                    self.assertEqual(
                        row["result_media_path"], f"temp/{gen_id}/result.png"
                    )
                    self.assertEqual(row["media_deleted"], 0)
                    self.assertEqual(row["file_expired"], 0)
            finally:
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            "DELETE FROM generations WHERE id = ?", (gen_id,)
                        )

    def test_migration_restart_is_atomic_and_idempotent(self):
        """A failed migration rolls back DDL/backfill/seeds; a retry applies once."""
        tmpdir = tempfile.mkdtemp(prefix="8image-migrate-tx-")
        path = os.path.join(tmpdir, "old.db")
        now = time.time()
        iso = db.now_iso(now)
        try:
            raw = sqlite3.connect(path)
            try:
                raw.executescript(
                    """
                    CREATE TABLE users (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        password_hash TEXT,
                        name TEXT,
                        is_admin INTEGER NOT NULL DEFAULT 0,
                        is_active INTEGER NOT NULL DEFAULT 1,
                        token_balance INTEGER NOT NULL DEFAULT 0,
                        free_generations_remaining INTEGER NOT NULL DEFAULT 2,
                        signup_ip TEXT,
                        signup_device TEXT,
                        created_at TEXT NOT NULL,
                        created_ts REAL NOT NULL
                    );
                    CREATE TABLE generations (
                        id TEXT PRIMARY KEY,
                        user_id INTEGER NOT NULL,
                        task_id TEXT,
                        status TEXT NOT NULL DEFAULT 'processing',
                        mode TEXT NOT NULL,
                        tokens_charged INTEGER NOT NULL DEFAULT 0,
                        refunded INTEGER NOT NULL DEFAULT 0,
                        watermark INTEGER NOT NULL DEFAULT 0,
                        ip TEXT,
                        created_at TEXT NOT NULL,
                        created_ts REAL NOT NULL,
                        finished_at TEXT,
                        finished_ts REAL
                    );
                    CREATE TABLE purchases (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        user_id INTEGER NOT NULL,
                        stripe_session_id TEXT NOT NULL UNIQUE,
                        pack_id TEXT NOT NULL,
                        amount_cents INTEGER NOT NULL,
                        tokens INTEGER NOT NULL,
                        currency TEXT NOT NULL DEFAULT 'usd',
                        status TEXT NOT NULL DEFAULT 'pending',
                        created_at TEXT NOT NULL,
                        created_ts REAL NOT NULL
                    );
                    CREATE TABLE abuse_events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        kind TEXT NOT NULL,
                        scope TEXT NOT NULL,
                        key TEXT NOT NULL,
                        amount INTEGER NOT NULL DEFAULT 1,
                        user_id INTEGER,
                        ts REAL NOT NULL
                    );
                    """
                )
                raw.execute(
                    "INSERT INTO users (email, password_hash, name, is_admin, "
                    "token_balance, free_generations_remaining, signup_ip, "
                    "signup_device, created_at, created_ts) VALUES "
                    "('legacy@example.com', 'x', 'Legacy', 0, 0, 2, '203.0.113.7', "
                    "'device-backfill', ?, ?)",
                    (iso, now),
                )
                raw.execute(
                    "INSERT INTO generations (id, user_id, task_id, status, mode, "
                    "tokens_charged, ip, created_at, created_ts, finished_at, "
                    "finished_ts) VALUES ('oldgen1', 1, 'task-old', 'success', "
                    "'free', 0, '203.0.113.7', ?, ?, ?, ?)",
                    (iso, now, iso, now),
                )
                raw.execute(
                    "INSERT INTO purchases (user_id, stripe_session_id, pack_id, "
                    "amount_cents, tokens, created_at, created_ts) VALUES "
                    "(1, 'cs_old', 'pack_5', 500, 15, ?, ?)",
                    (iso, now),
                )
                raw.commit()
            finally:
                raw.close()

            original_set_meta = db.set_meta
            fail_key = "abuse_events_backfilled_v1"

            def failing_set_meta(conn, key, value):
                if key == fail_key:
                    raise RuntimeError("simulated crash before backfill marker")
                return original_set_meta(conn, key, value)

            db.set_meta = failing_set_meta
            try:
                with self.assertRaises(RuntimeError):
                    db.init_db(path)
            finally:
                db.set_meta = original_set_meta

            conn = db.connect(path)
            try:
                self.assertIsNone(db.get_meta(conn, fail_key))
                self.assertIsNone(db.get_meta(conn, "landing_demo_seeded_v1"))
                self.assertIsNone(db.get_meta(conn, "landing_details_seeded_v1"))
                counts = {
                    table: conn.execute(
                        f"SELECT COUNT(*) AS c FROM {table}"
                    ).fetchone()["c"]
                    for table in (
                        "abuse_events",
                        "landing_demo_items",
                        "landing_detail_items",
                        "users",
                        "generations",
                        "purchases",
                    )
                }
                self.assertEqual(counts["abuse_events"], 0)
                self.assertEqual(counts["landing_demo_items"], 0)
                self.assertEqual(counts["landing_detail_items"], 0)
                self.assertEqual(counts["users"], 1)
                self.assertEqual(counts["generations"], 1)
                self.assertEqual(counts["purchases"], 1)
                user_cols = {
                    row["name"] for row in conn.execute("PRAGMA table_info(users)")
                }
                self.assertNotIn("session_version", user_cols)
                self.assertNotIn("email_verified", user_cols)
                gen_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(generations)")
                }
                self.assertNotIn("media_expires_ts", gen_cols)
                purchase_cols = {
                    row["name"]: row
                    for row in conn.execute("PRAGMA table_info(purchases)")
                }
                self.assertNotIn("tax_cents", purchase_cols)
                self.assertEqual(int(purchase_cols["user_id"]["notnull"]), 1)
                abuse_cols = {
                    row["name"]
                    for row in conn.execute("PRAGMA table_info(abuse_events)")
                }
                self.assertNotIn("generation_id", abuse_cols)
                abuse_indexes = {
                    row["name"]
                    for row in conn.execute("PRAGMA index_list(abuse_events)")
                }
                self.assertNotIn("idx_abuse_events_generation", abuse_indexes)
            finally:
                conn.close()

            # Retry applies everything exactly once.
            db.init_db(path)
            conn = db.connect(path)
            try:
                self.assertEqual(db.get_meta(conn, fail_key), "1")
                self.assertEqual(db.get_meta(conn, "landing_demo_seeded_v1"), "1")
                self.assertEqual(db.get_meta(conn, "landing_details_seeded_v1"), "1")
                events = conn.execute(
                    "SELECT kind, scope, key, amount, user_id, ts FROM abuse_events "
                    "ORDER BY id"
                ).fetchall()
                self.assertEqual(len(events), 6, [tuple(r) for r in events])
                self.assertEqual(
                    sorted((row["kind"], row["scope"]) for row in events),
                    [
                        ("free_gen", "ip"),
                        ("free_gen", "subnet"),
                        ("signup", "device"),
                        ("signup", "ip"),
                        ("signup", "subnet"),
                        ("trial_grant", "ip"),
                    ],
                )
                trial = next(row for row in events if row["kind"] == "trial_grant")
                self.assertEqual(trial["amount"], 2)
                user = conn.execute(
                    "SELECT * FROM users WHERE email = 'legacy@example.com'"
                ).fetchone()
                self.assertEqual(user["email_verified"], 1)
                self.assertEqual(user["email_canonical"], "legacy@example.com")
                purchase = conn.execute(
                    "SELECT * FROM purchases WHERE stripe_session_id = 'cs_old'"
                ).fetchone()
                self.assertIsNotNone(purchase)
                self.assertEqual(purchase["user_id"], 1)
                self.assertEqual(purchase["tax_cents"], 0)
                purchase_cols = {
                    row["name"]: row
                    for row in conn.execute("PRAGMA table_info(purchases)")
                }
                self.assertEqual(int(purchase_cols["user_id"]["notnull"]), 0)
                fks = [
                    row
                    for row in conn.execute("PRAGMA foreign_key_list(purchases)")
                    if row["from"] == "user_id"
                ]
                self.assertTrue(fks)
                self.assertEqual(str(fks[0]["on_delete"]).upper(), "SET NULL")
                self.assertGreaterEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM landing_demo_items"
                    ).fetchone()["c"],
                    1,
                )
                self.assertGreaterEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM landing_detail_items"
                    ).fetchone()["c"],
                    1,
                )
            finally:
                conn.close()

            # Normal restart (marker present) is a no-op.
            db.init_db(path)
            conn = db.connect(path)
            try:
                self.assertEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM abuse_events"
                    ).fetchone()["c"],
                    6,
                )
                # Even if the marker is lost, re-running the backfill does not
                # double-count (covers old partially-backfilled databases too).
                with db.transaction(conn):
                    conn.execute(
                        "DELETE FROM app_meta WHERE key = ?", (fail_key,)
                    )
            finally:
                conn.close()
            db.init_db(path)
            conn = db.connect(path)
            try:
                self.assertEqual(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM abuse_events"
                    ).fetchone()["c"],
                    6,
                )
                self.assertEqual(db.get_meta(conn, fail_key), "1")
            finally:
                conn.close()
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    def test_legacy_showcase_repair_retries_until_all_succeed(self):
        """The clean-showcase marker is only written after every repair succeeds."""
        import showcase as showcase_mod

        suffix = str(time.time_ns())
        good_id = f"legacygood{suffix}"
        bad_id = f"legacybad{suffix}"
        created = [good_id, bad_id]
        dirs = []
        with db.db_connection() as conn:
            old_meta = db.get_meta(conn, "showcase_clean_invariant_v1")
            try:
                for entry_id in created:
                    dir_path = os.path.join(
                        config.MEDIA_DIR, "showcase", entry_id
                    )
                    os.makedirs(dir_path, exist_ok=True)
                    dirs.append(dir_path)
                    for name, color in (
                        ("before.png", (10, 20, 30)),
                        ("after-dirty.png", (200, 60, 20)),
                        ("after-master.png", (60, 100, 140)),
                    ):
                        with open(os.path.join(dir_path, name), "wb") as fh:
                            fh.write(make_png(color=color, size=(64, 48)))
                    ts = time.time()
                    with db.transaction(conn):
                        conn.execute(
                            """
                            INSERT INTO showcase_entries
                                (id, user_id, generation_id, status, display_name,
                                 caption, featured, sort_order, is_admin,
                                 before_full_path, after_full_path,
                                 after_master_path, before_width, before_height,
                                 after_width, after_height, created_at, created_ts,
                                 published_at, published_ts, updated_at, updated_ts)
                            VALUES (?, NULL, ?, 'published', ?, '', 0, 0, 0,
                                    ?, ?, ?, 64, 48, 64, 48, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                entry_id,
                                f"legacy-gen-{entry_id}",
                                f"Legacy {entry_id}",
                                f"showcase/{entry_id}/before.png",
                                f"showcase/{entry_id}/after-dirty.png",
                                f"showcase/{entry_id}/after-master.png",
                                db.now_iso(ts),
                                ts,
                                db.now_iso(ts),
                                ts,
                                db.now_iso(ts),
                                ts,
                            ),
                        )
                with db.transaction(conn):
                    conn.execute(
                        "DELETE FROM app_meta WHERE key = 'showcase_clean_invariant_v1'"
                    )

                original = showcase_mod.admin_restore_clean

                def flaky_restore(entry_id, conn=None):
                    if entry_id == bad_id:
                        raise RuntimeError("simulated repair failure")
                    return original(entry_id, conn=conn)

                showcase_mod.admin_restore_clean = flaky_restore
                try:
                    restored = showcase_mod.restore_legacy_modified_entries()
                finally:
                    showcase_mod.admin_restore_clean = original
                # One entry was repaired, one failed: the marker must stay unset.
                self.assertEqual(restored, 1)
                self.assertIsNone(db.get_meta(conn, "showcase_clean_invariant_v1"))
                good_row = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (good_id,)
                ).fetchone()
                bad_row = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (bad_id,)
                ).fetchone()
                self.assertEqual(
                    good_row["after_full_path"], good_row["after_master_path"]
                )
                self.assertNotEqual(
                    bad_row["after_full_path"], bad_row["after_master_path"]
                )
                self.assertFalse(
                    os.path.isfile(
                        os.path.join(
                            config.MEDIA_DIR,
                            "showcase",
                            bad_id,
                            "marketing.png",
                        )
                    )
                )

                # Next startup retries only the failed entry and then marks success.
                restored = showcase_mod.restore_legacy_modified_entries()
                self.assertEqual(restored, 1)
                self.assertEqual(
                    db.get_meta(conn, "showcase_clean_invariant_v1"), "1"
                )
                bad_row = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (bad_id,)
                ).fetchone()
                self.assertEqual(
                    bad_row["after_full_path"], bad_row["after_master_path"]
                )
                self.assertTrue(
                    os.path.isfile(
                        os.path.join(
                            config.MEDIA_DIR,
                            "showcase",
                            bad_id,
                            "marketing.png",
                        )
                    )
                )
                # Once the marker is recorded, later startups are no-ops.
                self.assertEqual(
                    showcase_mod.restore_legacy_modified_entries(), 0
                )
            finally:
                with db.transaction(conn):
                    for entry_id in created:
                        conn.execute(
                            "DELETE FROM showcase_entries WHERE id = ?", (entry_id,)
                        )
                        conn.execute(
                            "DELETE FROM app_meta WHERE key = ?",
                            (f"showcase_missing_since_v1:{entry_id}",),
                        )
                    if old_meta is not None:
                        db.set_meta(
                            conn, "showcase_clean_invariant_v1", old_meta
                        )
                    else:
                        db.set_meta(
                            conn, "showcase_clean_invariant_v1", "1"
                        )
                for dir_path in dirs:
                    shutil.rmtree(dir_path, ignore_errors=True)

    # ── landing detail spotlights + multi-featured showcase + font catalog ──
    def test_landing_details_admin_public_and_showcase_cleanup(self):
        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.211"
        self.assertEqual(anon.get("/api/admin/landing-details").status_code, 401)

        r = anon.get("/api/landing/details")
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.headers.get("Cache-Control"), "no-store")
        initial_public = r.get_json()["items"]
        self.assertGreaterEqual(len(initial_public), 2)
        first = initial_public[0]
        self.assertTrue(first["before"]["src"])
        self.assertGreater(first["before"]["width"], 0)
        self.assertTrue(first["crop"]["w"] > 0)

        self.login_admin()
        admin = self.client.get("/api/admin/landing-details").get_json()
        original_ids = [item["id"] for item in admin["items"]]
        self.assertTrue(
            any(
                source["kind"] == "builtin" and source["sample_id"] == "coffee"
                for source in admin["sources"]
            )
        )

        created_item_id = None
        created_entry_id = None
        entry_dir = None
        try:
            # Create a built-in detail spotlight.
            r = self.client.post(
                "/api/admin/landing-details",
                json={
                    "kind": "builtin",
                    "sample_id": "coffee",
                    "title": "  Crema detail  ",
                    "description": "Microfoam texture close-up",
                    "crop": {"x": 0.3, "y": 0.25, "w": 0.4, "h": 0.45},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            created = r.get_json()["items"][-1]
            created_item_id = created["id"]
            self.assertEqual(created["title"], "Crema detail")
            self.assertEqual(created["kind"], "builtin")
            self.assertAlmostEqual(created["crop"]["w"], 0.4)
            self.assertEqual(created["crop_mode"], "tracking")
            self.assertEqual(created["after_crop"], created["crop"])

            pub = anon.get("/api/landing/details").get_json()["items"]
            pub_item = next(item for item in pub if item["id"] == created_item_id)
            self.assertEqual(pub_item["title"], "Crema detail")
            self.assertEqual(pub_item["crop_mode"], "tracking")
            self.assertEqual(pub_item["after_crop"], pub_item["before_crop"])
            self.assertTrue(
                pub_item["before"]["src"].startswith("/samples/display/coffee-before")
            )

            # Validation errors.
            # Blank title/description is allowed as a draft and hidden publicly.
            r = self.client.post(
                "/api/admin/landing-details",
                json={
                    "kind": "builtin",
                    "sample_id": "coffee",
                    "title": " ",
                    "description": "",
                    "crop_mode": "free",
                    "crop": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2},
                    "after_crop": {"x": 0.4, "y": 0.3, "w": 0.3, "h": 0.25},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            draft = r.get_json()["items"][-1]
            draft_id = draft["id"]
            self.assertEqual(draft["title"], "")
            self.assertTrue(draft["needs_copy"])
            self.assertEqual(draft["crop_mode"], "free")
            self.assertAlmostEqual(draft["before_crop"]["w"], 0.2)
            self.assertAlmostEqual(draft["after_crop"]["x"], 0.4)
            self.assertAlmostEqual(draft["after_crop"]["w"], 0.3)
            pub = anon.get("/api/landing/details").get_json()["items"]
            self.assertNotIn(draft_id, [item["id"] for item in pub])
            # Adding copy later publishes it with both free-mode crops preserved.
            r = self.client.post(
                f"/api/admin/landing-details/{draft_id}",
                json={"title": "Free crop detail", "description": "Copy added later"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            draft_updated = next(
                item for item in r.get_json()["items"] if item["id"] == draft_id
            )
            self.assertFalse(draft_updated["needs_copy"])
            self.assertEqual(draft_updated["crop_mode"], "free")
            self.assertAlmostEqual(draft_updated["before_crop"]["w"], 0.2)
            self.assertAlmostEqual(draft_updated["after_crop"]["w"], 0.3)
            pub = anon.get("/api/landing/details").get_json()["items"]
            pub_draft = next(item for item in pub if item["id"] == draft_id)
            self.assertEqual(pub_draft["crop_mode"], "free")
            self.assertAlmostEqual(pub_draft["before_crop"]["w"], 0.2)
            self.assertAlmostEqual(pub_draft["after_crop"]["x"], 0.4)
            r = self.client.delete(
                f"/api/admin/landing-details/{draft_id}", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            # Free mode can also be switched back to tracking (after_crop syncs).
            r = self.client.post(
                "/api/admin/landing-details",
                json={
                    "kind": "builtin",
                    "sample_id": "coffee",
                    "title": "Mode switch draft",
                    "crop_mode": "free",
                    "crop": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2},
                    "after_crop": {"x": 0.4, "y": 0.3, "w": 0.3, "h": 0.25},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            switch_id = r.get_json()["items"][-1]["id"]
            r = self.client.post(
                f"/api/admin/landing-details/{switch_id}",
                json={"crop_mode": "tracking"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            switched = next(
                item for item in r.get_json()["items"] if item["id"] == switch_id
            )
            self.assertEqual(switched["crop_mode"], "tracking")
            self.assertEqual(switched["after_crop"], switched["before_crop"])
            self.client.delete(
                f"/api/admin/landing-details/{switch_id}", headers=self.headers()
            )
            r = self.client.post(
                "/api/admin/landing-details",
                json={
                    "kind": "builtin",
                    "sample_id": "does-not-exist",
                    "title": "Nope",
                    "crop": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 404, r.get_json())

            # Update title/crop; out-of-bounds crops are clamped inside the image.
            r = self.client.post(
                f"/api/admin/landing-details/{created_item_id}",
                json={
                    "title": "Updated crema",
                    "description": "Sharper foam",
                    "crop": {"x": 0.9, "y": 0.9, "w": 0.5, "h": 0.5},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            updated = next(
                item for item in r.get_json()["items"] if item["id"] == created_item_id
            )
            self.assertEqual(updated["title"], "Updated crema")
            self.assertLessEqual(updated["crop"]["x"] + updated["crop"]["w"], 1.0001)
            self.assertLessEqual(updated["crop"]["y"] + updated["crop"]["h"], 1.0001)

            # Reorder to the front.
            all_ids = [item["id"] for item in r.get_json()["items"]]
            new_order = [created_item_id] + [
                item_id for item_id in all_ids if item_id != created_item_id
            ]
            r = self.client.post(
                "/api/admin/landing-details/reorder",
                json={"ids": new_order},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/details").get_json()["items"]
            self.assertEqual(pub[0]["id"], created_item_id)

            # Add a published showcase entry directly with files on disk.
            entry_id = f"detailpub{int(time.time() * 1000)}"
            created_entry_id = entry_id
            entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
            os.makedirs(entry_dir, exist_ok=True)
            before_file = os.path.join(entry_dir, "before.png")
            after_file = os.path.join(entry_dir, "after.png")
            with open(before_file, "wb") as fh:
                fh.write(make_png(color=(10, 20, 30), size=(320, 240)))
            with open(after_file, "wb") as fh:
                fh.write(make_png(color=(90, 120, 150), size=(640, 480)))
            ts = time.time()
            rel_before = f"showcase/{entry_id}/before.png"
            rel_after = f"showcase/{entry_id}/after.png"
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        """
                        INSERT INTO showcase_entries
                            (id, user_id, generation_id, status, display_name, caption,
                             featured, sort_order, is_admin,
                             before_full_path, after_full_path, after_master_path,
                             before_width, before_height, after_width, after_height,
                             created_at, created_ts, published_at, published_ts,
                             updated_at, updated_ts)
                        VALUES (?, NULL, ?, 'published', 'Detail Person', 'Detail caption',
                                0, 0, 0, ?, ?, ?, 320, 240, 640, 480,
                                ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            entry_id,
                            f"detail-gen-{entry_id}",
                            rel_before,
                            rel_after,
                            rel_after,
                            db.now_iso(ts),
                            ts,
                            db.now_iso(ts),
                            ts,
                            db.now_iso(ts),
                            ts,
                        ),
                    )

            admin = self.client.get("/api/admin/landing-details").get_json()
            self.assertTrue(
                any(
                    source.get("showcase_entry_id") == entry_id
                    for source in admin["sources"]
                )
            )
            admin_source = next(
                source
                for source in admin["sources"]
                if source.get("showcase_entry_id") == entry_id
            )
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/display",
                admin_source["after"],
            )
            # Legacy rows without edited files report the after dimensions.
            self.assertEqual(admin_source["after_width"], 640)
            self.assertEqual(admin_source["after_height"], 480)
            r = self.client.post(
                "/api/admin/landing-details",
                json={
                    "kind": "showcase",
                    "showcase_entry_id": entry_id,
                    "title": "Sign detail",
                    "description": "Tiny lettering",
                    "crop": {"x": 0.1, "y": 0.2, "w": 0.3, "h": 0.3},
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            showcase_item = next(
                item
                for item in r.get_json()["items"]
                if item.get("showcase_entry_id") == entry_id
            )
            showcase_item_id = showcase_item["id"]
            pub = anon.get("/api/landing/details").get_json()["items"]
            pub_sc = next(item for item in pub if item["id"] == showcase_item_id)
            self.assertIn(
                f"/api/showcase/{entry_id}/media/before/display",
                pub_sc["before"]["src"],
            )
            # Public Detail "after" must be the final edit (route falls back to
            # raw after for legacy rows) and report its dimensions.
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/display",
                pub_sc["after"]["src"],
            )
            self.assertEqual(pub_sc["after"]["width"], 640)
            self.assertEqual(pub_sc["after"]["height"], 480)
            after_media = anon.get(pub_sc["after"]["src"])
            self.assertEqual(after_media.status_code, 200)
            with Image.open(io.BytesIO(after_media.data)) as after_img:
                self.assertEqual(after_img.size, (640, 480))
            after_media.close()
            media = anon.get(pub_sc["before"]["src"])
            self.assertEqual(media.status_code, 200)
            self.assertEqual(media.mimetype, "image/png")
            media.close()

            admin_after = self.client.get("/api/admin/landing-details").get_json()
            admin_item = next(
                item for item in admin_after["items"] if item["id"] == showcase_item_id
            )
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/display",
                admin_item["after"],
            )
            self.assertEqual(admin_item["after_width"], 640)
            self.assertEqual(admin_item["after_height"], 480)

            # Unpublishing hides the public spotlight while keeping it in admin.
            r = self.client.post(
                f"/api/admin/showcase/{entry_id}/publish",
                json={"published": False},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/details").get_json()["items"]
            self.assertNotIn(showcase_item_id, [item["id"] for item in pub])
            admin = self.client.get("/api/admin/landing-details").get_json()
            hidden = next(
                item for item in admin["items"] if item["id"] == showcase_item_id
            )
            self.assertFalse(hidden["available"])
            self.assertIn("published again", hidden["unavailable_reason"])
            r = self.client.post(
                f"/api/admin/showcase/{entry_id}/publish",
                json={"published": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            pub = anon.get("/api/landing/details").get_json()["items"]
            self.assertIn(showcase_item_id, [item["id"] for item in pub])

            # Deleting the showcase entry removes its detail spotlights too.
            r = self.client.delete(
                f"/api/admin/showcase/{entry_id}", headers=self.headers()
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            created_entry_id = None
            admin = self.client.get("/api/admin/landing-details").get_json()
            self.assertNotIn(
                showcase_item_id, [item["id"] for item in admin["items"]]
            )

            r = self.client.delete(
                f"/api/admin/landing-details/{created_item_id}",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            created_item_id = None
        finally:
            if created_item_id:
                try:
                    self.client.delete(
                        f"/api/admin/landing-details/{created_item_id}",
                        headers=self.headers(),
                    )
                except Exception:
                    pass
            if created_entry_id:
                try:
                    self.client.delete(
                        f"/api/admin/showcase/{created_entry_id}",
                        headers=self.headers(),
                    )
                except Exception:
                    pass
            try:
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        if created_entry_id:
                            conn.execute(
                                "DELETE FROM landing_detail_items WHERE showcase_entry_id = ?",
                                (created_entry_id,),
                            )
                            conn.execute(
                                "DELETE FROM showcase_entries WHERE id = ?",
                                (created_entry_id,),
                            )
            except Exception:
                pass
            if entry_dir:
                shutil.rmtree(entry_dir, ignore_errors=True)
            if original_ids:
                try:
                    self.client.post(
                        "/api/admin/landing-details/reorder",
                        json={"ids": original_ids},
                        headers=self.headers(),
                    )
                except Exception:
                    pass
            self.logout()

    def test_featured_showcase_allows_multiple_entries(self):
        self.logout()
        self.login_admin()
        ids = []
        dirs = []
        try:
            for index, label in enumerate(("First", "Second")):
                entry_id = f"feature{index}{int(time.time() * 1000)}"
                entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
                os.makedirs(entry_dir, exist_ok=True)
                dirs.append(entry_dir)
                with open(os.path.join(entry_dir, "before.png"), "wb") as fh:
                    fh.write(make_png(color=(20, 40, 60), size=(64, 48)))
                with open(os.path.join(entry_dir, "after.png"), "wb") as fh:
                    fh.write(make_png(color=(120, 140, 160), size=(128, 96)))
                ts = time.time()
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            """
                            INSERT INTO showcase_entries
                                (id, user_id, generation_id, status, display_name, caption,
                                 featured, sort_order, is_admin,
                                 before_full_path, after_full_path, after_master_path,
                                 before_width, before_height, after_width, after_height,
                                 created_at, created_ts, published_at, published_ts,
                                 updated_at, updated_ts)
                            VALUES (?, NULL, ?, 'published', ?, '',
                                    0, ?, 0, ?, ?, ?, 64, 48, 128, 96,
                                    ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                entry_id,
                                f"feature-gen-{entry_id}",
                                label,
                                index,
                                f"showcase/{entry_id}/before.png",
                                f"showcase/{entry_id}/after.png",
                                f"showcase/{entry_id}/after.png",
                                db.now_iso(ts),
                                ts,
                                db.now_iso(ts),
                                ts,
                                db.now_iso(ts),
                                ts,
                            ),
                        )
                ids.append(entry_id)

            anon = self.app.test_client()
            for entry_id in ids:
                r = self.client.post(
                    f"/api/admin/showcase/{entry_id}/feature",
                    json={"featured": True},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertTrue(r.get_json()["entry"]["featured"])

            published = self.client.get("/api/admin/showcase?status=published").get_json()[
                "entries"
            ]
            by_id = {entry["id"]: entry for entry in published}
            self.assertTrue(by_id[ids[0]]["featured"])
            self.assertTrue(by_id[ids[1]]["featured"])
            featured = anon.get("/api/showcase?featured=1&limit=50").get_json()["items"]
            self.assertTrue(set(ids).issubset({item["id"] for item in featured}))

            r = self.client.post(
                f"/api/admin/showcase/{ids[0]}/feature",
                json={"featured": False},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            published = self.client.get("/api/admin/showcase?status=published").get_json()[
                "entries"
            ]
            by_id = {entry["id"]: entry for entry in published}
            self.assertFalse(by_id[ids[0]]["featured"])
            self.assertTrue(by_id[ids[1]]["featured"])
        finally:
            for entry_id in ids:
                try:
                    self.client.delete(
                        f"/api/admin/showcase/{entry_id}", headers=self.headers()
                    )
                except Exception:
                    pass
            for entry_dir in dirs:
                shutil.rmtree(entry_dir, ignore_errors=True)
            self.logout()

    def test_public_gallery_is_newest_first_and_ignores_featured_order(self):
        """Public order is purely newest published; landing asks for the same list.

        Featured/sort_order used to pin older entries to the top. They must no
        longer affect the public gallery or the landing latest-12 block.
        """
        self.logout()
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.211"
        stamp = int(time.time() * 1000)
        ids = [f"newest-order-{stamp}-{index}" for index in range(3)]
        dirs: list[str] = []
        conn = db.connect()
        try:
            base = time.time() + 10
            for index, entry_id in enumerate(ids):
                dirs.append(
                    self.insert_showcase_entry(conn, entry_id, created_ts=base + index)
                )
            # Pin every entry in the old curation order: newest must still win.
            with db.transaction(conn):
                conn.execute(
                    "UPDATE showcase_entries SET featured = 1 WHERE id IN (?, ?, ?)",
                    ids,
                )
                conn.execute(
                    "UPDATE showcase_entries SET sort_order = 0 WHERE id = ?", (ids[0],)
                )
                conn.execute(
                    "UPDATE showcase_entries SET sort_order = 1 WHERE id = ?", (ids[1],)
                )
                conn.execute(
                    "UPDATE showcase_entries SET sort_order = 2 WHERE id = ?", (ids[2],)
                )

            def ours(path: str) -> list[str]:
                response = anon.get(path)
                self.assertEqual(response.status_code, 200, response.get_json())
                found = [
                    item["id"]
                    for item in response.get_json()["items"]
                    if item["id"] in ids
                ]
                response.close()
                return found

            expected = [ids[2], ids[1], ids[0]]
            self.assertEqual(ours("/api/showcase?limit=100"), expected)
            # The landing block uses /api/showcase?limit=12 and inherits the
            # exact same newest-first order.
            self.assertEqual(ours("/api/showcase?limit=12"), expected)
            # Even the legacy featured filter keeps newest-first order.
            self.assertEqual(ours("/api/showcase?featured=1&limit=100"), expected)
        finally:
            with db.transaction(conn):
                conn.execute(
                    f"DELETE FROM showcase_entries WHERE id IN ({','.join('?' for _ in ids)})",
                    ids,
                )
            conn.close()
            for entry_dir in dirs:
                shutil.rmtree(entry_dir, ignore_errors=True)

    def test_watermark_font_catalog_and_dynamic_font_bake(self):
        import showcase as showcase_mod
        import watermark_fonts as wf

        self.logout()
        anon = self.app.test_client()
        self.assertEqual(anon.get("/api/admin/watermark/fonts").status_code, 401)
        self.login_admin()

        fake_raw = [
            {
                "id": "bebas-neue",
                "family": "Bebas Neue",
                "category": "display",
                "weights": [400],
                "variable": False,
                "license": "OFL-1.1",
            },
            {
                "id": "cinzel",
                "family": "Cinzel",
                "category": "serif",
                "weights": [400, 700, 900],
                "variable": True,
                "license": "OFL-1.1",
            },
        ]
        orig_catalog_raw = wf._get_catalog_raw
        wf._get_catalog_raw = lambda: fake_raw
        try:
            # Public catalog endpoint works without login and supports paging.
            r = anon.get("/api/watermark/fonts?q=bebas")
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertIn(
                "bebas-neue", {item["id"] for item in r.get_json()["items"]}
            )
            page_one = anon.get("/api/watermark/fonts?limit=2&offset=0").get_json()
            page_two = anon.get("/api/watermark/fonts?limit=2&offset=2").get_json()
            self.assertEqual(len(page_one["items"]), 2)
            self.assertEqual(len(page_two["items"]), 2)
            self.assertEqual(page_one["total"], page_two["total"])
            self.assertTrue(
                set(item["id"] for item in page_one["items"]).isdisjoint(
                    item["id"] for item in page_two["items"]
                )
            )
            r = self.client.get("/api/admin/watermark/fonts?q=bebas")
            self.assertEqual(r.status_code, 200, r.get_json())
            data = r.get_json()
            items = {item["id"]: item for item in data["items"]}
            self.assertIn("bebas-neue", items)
            self.assertEqual(items["bebas-neue"]["family"], "Bebas Neue")
            self.assertEqual(items["bebas-neue"]["weights"], [400])
            self.assertFalse(items["bebas-neue"]["builtin"])

            r = self.client.get("/api/admin/watermark/fonts?category=serif&q=cinzel")
            self.assertEqual(r.status_code, 200, r.get_json())
            ids = [item["id"] for item in r.get_json()["items"]]
            self.assertEqual(ids, ["cinzel"])
            r = self.client.get("/api/admin/watermark/fonts?limit=100")
            builtins = [
                item for item in r.get_json()["items"] if item.get("builtin")
            ]
            self.assertGreaterEqual(len(builtins), 7)
        finally:
            wf._get_catalog_raw = orig_catalog_raw

        r = self.client.get("/api/watermark/fonts/Bad_Slug")
        self.assertEqual(r.status_code, 400, r.get_json())

        cfg = showcase_mod.normalize_watermark_config(
            {"font": "bebas-neue", "weight": 700}
        )
        self.assertEqual(cfg["font"], "bebas-neue")
        self.assertEqual(cfg["weight"], 700)
        cfg = showcase_mod.normalize_watermark_config({"font": "Not A Font!"})
        self.assertEqual(cfg["font"], showcase_mod.WATERMARK_DEFAULT_FONT)

        orig_meta = wf.get_font_meta
        orig_fetch = wf._http_fetch_font_bytes
        orig_cache = config.FONT_CACHE_DIR
        cache_dir = os.path.join(TMP_DATA, f"fonts-test-{time.time_ns()}")
        config.FONT_CACHE_DIR = cache_dir
        wf._META_MEMORY.clear()

        def fake_meta(font_id):
            if font_id == "bebas-neue":
                return {
                    "id": "bebas-neue",
                    "family": "Bebas Neue",
                    "category": "display",
                    "weights": [400],
                    "variable": False,
                    "license": "OFL-1.1",
                    "builtin": False,
                    "variants": {
                        "400": {
                            "normal": {
                                "latin": {
                                    "url": {
                                        "ttf": "https://example.test/bebas-neue-400.ttf"
                                    }
                                }
                            }
                        }
                    },
                }
            if font_id == "allura":
                return {
                    "id": "allura",
                    "family": "Allura",
                    "category": "display",
                    "weights": [400],
                    "variable": False,
                    "license": "OFL-1.1",
                    "builtin": False,
                    # Current Fontsource metadata may advertise only WOFF2.
                    "variants": {
                        "400": {
                            "normal": {
                                "latin": {
                                    "url": {
                                        "woff2": "https://example.test/allura-400.woff2"
                                    }
                                }
                            }
                        }
                    },
                }
            return orig_meta(font_id)

        with open(
            os.path.join(config.ASSETS_DIR, "fonts", "Inter-Variable.ttf"), "rb"
        ) as fh:
            ttf_bytes = fh.read()
        with open(
            os.path.join(ROOT, "tests", "fixtures", "space-grotesk-400-normal.woff2"),
            "rb",
        ) as fh:
            woff2_bytes = fh.read()
        wf.get_font_meta = fake_meta
        wf._http_fetch_font_bytes = lambda url: ttf_bytes
        master_path = os.path.join(TMP_DATA, "detail-bake-master.png")
        out_path = os.path.join(TMP_DATA, "detail-bake-out.png")
        try:
            r = anon.get("/api/watermark/fonts/bebas-neue")
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["family"], "Bebas Neue")
            self.assertEqual(r.get_json()["weights"], [400])

            with open(master_path, "wb") as fh:
                fh.write(make_png(color=(80, 90, 100), size=(320, 240)))
            baked = showcase_mod.bake_watermark_file(
                master_path,
                out_path,
                {
                    "enabled": True,
                    "font": "bebas-neue",
                    "weight": 700,
                    "text": "promo",
                    "scale": 0.5,
                },
            )
            self.assertEqual(baked["font"], "bebas-neue")
            self.assertEqual(baked["weight"], 400)
            self.assertTrue(os.path.isfile(out_path))

            r = anon.get("/api/watermark/fonts/bebas-neue/700.ttf")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.headers.get("X-Watermark-Font-Weight"), "400")
            self.assertEqual(r.data, ttf_bytes)
            r.close()

            # WOFF2-only Fontsource metadata: derive and try the matching TTF
            # first, then fall back to the advertised WOFF2 when that 404s.
            seen_urls = []

            def fetch_woff2_fallback(url):
                seen_urls.append(url)
                if url.endswith(".woff2"):
                    return woff2_bytes
                self.assertTrue(url.endswith(".ttf"), url)
                raise wf.FontError(
                    f"Font download returned HTTP 404 for {url}.", status=404
                )

            wf._http_fetch_font_bytes = fetch_woff2_fallback
            r = anon.get("/api/watermark/fonts/allura/400.ttf")
            self.assertEqual(r.status_code, 200)
            self.assertTrue(r.headers.get("Content-Type", "").startswith("font/woff2"))
            self.assertEqual(r.data, woff2_bytes)
            r.close()
            self.assertEqual(
                seen_urls,
                [
                    "https://example.test/allura-400.ttf",
                    "https://example.test/allura-400.woff2",
                ],
            )
        finally:
            wf.get_font_meta = orig_meta
            wf._http_fetch_font_bytes = orig_fetch
            config.FONT_CACHE_DIR = orig_cache
            wf._META_MEMORY.clear()
            shutil.rmtree(cache_dir, ignore_errors=True)
            for path in (master_path, out_path):
                try:
                    os.remove(path)
                except OSError:
                    pass
            self.logout()


    def test_heic_convert_branding_edit_render_and_gallery_edits(self):
        import base64
        import showcase as showcase_mod

        self.logout()
        registered = self.register("features@example.com")
        uid = registered["user"]["id"]
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 3, "reason": "feature test"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.logout()
        self.login("features@example.com")

        # HEIC conversion endpoint works server-side (same path all browsers use).
        if HEIC_BYTES:
            r = self.client.post(
                "/api/convert-heic?filename=phone.heic",
                data=HEIC_BYTES,
                headers={**self.headers(), "Content-Type": "application/octet-stream"},
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.mimetype, "image/jpeg")
            with Image.open(io.BytesIO(r.data)) as converted:
                self.assertEqual(converted.format, "JPEG")
                self.assertGreater(converted.width, 0)
            anon = self.app.test_client()
            r = anon.post(
                "/api/convert-heic",
                data=HEIC_BYTES,
                content_type="application/octet-stream",
            )
            self.assertIn(r.status_code, (401, 403))
            r = self.client.post(
                "/api/convert-heic",
                data=PNG_BYTES,
                headers={**self.headers(), "Content-Type": "application/octet-stream"},
            )
            self.assertEqual(r.status_code, 400)
            self.assertEqual(r.get_json()["code"], "not_heic")

        # Per-user branding profile + SVG/PNG logo upload.
        r = self.client.put(
            "/api/branding",
            json={
                "config": {
                    "text": "My Brand",
                    "font": "oswald",
                    "weight": 700,
                    "color": "#22c55e",
                    "logo": True,
                    "mark": False,
                    "case": "original",
                    "enabled": True,
                }
            },
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.get_json()["branding"]["config"]["text"], "My Brand")
        self.assertTrue(r.get_json()["branding"]["config"]["logo"])
        me = self.client.get("/api/auth/me").get_json()["user"]
        self.assertEqual(me["branding"]["config"]["text"], "My Brand")

        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40">'
            '<rect width="120" height="40" fill="#22c55e"/></svg>'
        )
        logo_png = io.BytesIO()
        Image.new("RGBA", (120, 40), (34, 197, 94, 255)).save(logo_png, format="PNG")
        logo_b64 = base64.b64encode(logo_png.getvalue()).decode("ascii")
        r = self.client.post(
            "/api/branding/logo",
            json={"svg": svg, "png_base64": logo_b64},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()["branding"]["has_logo"])
        r = self.client.get("/api/branding/logo")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.mimetype, "image/svg+xml")
        self.assertIn(b"<svg", r.data)
        r = self.client.post(
            "/api/branding/logo",
            json={"svg": "<svg><script>alert(1)</script></svg>", "png_base64": logo_b64},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200)
        self.assertNotIn(b"<script", self.client.get("/api/branding/logo").data)
        r = self.client.post(
            "/api/branding/logo",
            json={"svg": "<div>nope</div>", "png_base64": "abc"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 400)

        # Paid generations are always clean, even when an old client asks for on.
        with self.mock_kie(result_bytes=make_png(size=(400, 300))) as (calls, state):
            r = self.enhance(watermark="on")
            self.assertEqual(r.status_code, 202, r.get_json())
            self.assertFalse(r.get_json()["generation"]["watermark"])
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen["status"], "success")
            self.assertFalse(gen["watermark"])

            edit_payload = {
                "label": "Branded edit",
                "preset_id": "instagram-post",
                "rotation": 12,
                "zoom": 1.35,
                "tilt": 15,
                "tilt_side": 10,
                "crop": {"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8},
                "export_mode": "custom",
                "out_w": 160,
                "out_h": 120,
                "watermark": {
                    "enabled": True,
                    "text": "My Brand",
                    "font": "oswald",
                    "weight": 700,
                    "color": "#22c55e",
                    "logo": True,
                    "mark": False,
                    "case": "original",
                },
            }
            r = self.client.post(
                f"/api/generations/{gen['id']}/edits",
                json=edit_payload,
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            edit = r.get_json()["edit"]
            self.assertAlmostEqual(edit["zoom"], 1.35)
            self.assertAlmostEqual(edit["tilt"], 15)
            self.assertAlmostEqual(edit["tilt_side"], 10)
            self.assertEqual(edit["export_mode"], "max")
            self.assertEqual((edit["out_w"], edit["out_h"]), (320, 240))
            self.assertTrue(edit["watermark_config"]["logo"])
            self.assertFalse(edit["finalized"])
            self.assertIsNone(edit["finalized_at"])

            # Draft edits are not downloadable/final until finalized.
            r = self.client.post(
                f"/api/generations/{gen['id']}/render",
                json={**edit_payload, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "edit_not_finalized")
            r = self.client.post(
                f"/api/generations/{gen['id']}/finalize",
                json=edit_payload,
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            finalized_edit = r.get_json()["edit"]
            self.assertTrue(r.get_json()["finalized"])
            self.assertTrue(finalized_edit["finalized"])
            self.assertIsNotNone(finalized_edit["finalized_at"])
            self.assertEqual(finalized_edit["id"], edit["id"])
            self.assertAlmostEqual(finalized_edit["tilt_side"], 10)

            # Server-side full-resolution edited render using the profile logo.
            r = self.client.post(
                f"/api/generations/{gen['id']}/render",
                json={**edit_payload, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.mimetype, "image/png")
            branded_render = r.data
            with Image.open(io.BytesIO(r.data)) as rendered:
                self.assertEqual(rendered.size, (320, 240))
            # /render only reads ``format``: a tampered request body (different
            # crop/rotation/out dims, no watermark) still renders the finalized
            # saved recipe, including its enabled branding.
            ignored = self.client.post(
                f"/api/generations/{gen['id']}/render",
                json={
                    "crop": {"x": 0.0, "y": 0.0, "w": 0.2, "h": 0.2},
                    "rotation": 999,
                    "zoom": 3,
                    "tilt": -30,
                    "tilt_side": 40,
                    "out_w": 100,
                    "out_h": 100,
                    "watermark": None,
                    "format": "png",
                },
                headers=self.headers(),
            )
            self.assertEqual(ignored.status_code, 200, ignored.get_json())
            self.assertEqual(ignored.mimetype, "image/png")
            self.assertEqual(ignored.data, branded_render)

            # Public gallery edited downloads render from the clean 8K master
            # without changing the published entry.
            r = self.client.post(
                "/api/showcase/submissions",
                json={
                    "generation_id": gen["id"],
                    "display_name": "Feature Test",
                    "caption": "edited copy test",
                    "consent": True,
                },
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            entry_id = r.get_json()["entry"]["id"]
            self.logout()
            self.login_admin()
            r = self.client.post(
                f"/api/admin/showcase/{entry_id}/approve",
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = self.client.post(
                f"/api/admin/showcase/{entry_id}/publish",
                json={"published": True},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            before_dims = r.get_json()["entry"]["after"]["width"], r.get_json()["entry"]["after"]["height"]
            anon = self.app.test_client()
            anon_headers = {
                "X-CSRF-Token": anon.get("/api/auth/me").get_json()["csrf_token"]
            }
            r = anon.post(
                f"/api/showcase/{entry_id}/marketing-copy",
                json={
                    "config": edit_payload["watermark"],
                    "edit": {
                        "crop": edit_payload["crop"],
                        "rotation": 10,
                        "zoom": 1.2,
                        "tilt": 12,
                        "out_w": 300,
                        "out_h": 300,
                        "watermark": edit_payload["watermark"],
                    },
                    "logo_png_base64": logo_b64,
                    "format": "png",
                },
                headers=anon_headers,
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertIn("8image-edited-", r.headers.get("Content-Disposition", ""))
            with Image.open(io.BytesIO(r.data)) as pub_edit:
                self.assertEqual(pub_edit.size, (320, 240))
            listed = anon.get("/api/showcase?limit=100").get_json()["items"]
            pub = next(item for item in listed if item["id"] == entry_id)
            self.assertEqual(
                (pub["after"]["width"], pub["after"]["height"]),
                before_dims,
            )
            # The public "edited" version is the unbranded render of the saved
            # recipe, while the raw after/8K version is untouched.
            self.assertTrue(pub["edited"]["has_edit"])
            self.assertEqual(
                (pub["edited"]["width"], pub["edited"]["height"]), (320, 240)
            )
            self.assertIn(
                f"/api/showcase/{entry_id}/media/edited/display",
                pub["edited"]["display_url"],
            )
            self.assertIn(
                f"/api/showcase/{entry_id}/download/edited",
                pub["edited"]["download_url"],
            )
            dl_edited = anon.get(pub["edited"]["download_url"])
            self.assertEqual(dl_edited.status_code, 200)
            self.assertIn(
                "final-edit", dl_edited.headers.get("Content-Disposition", "")
            )
            self.assertEqual(dl_edited.mimetype, "image/png")
            edited_render = dl_edited.data
            dl_edited.close()
            self.assertNotEqual(edited_render, branded_render)
            with Image.open(io.BytesIO(edited_render)) as edited_img:
                self.assertEqual(edited_img.size, (320, 240))
                edited_pixels = edited_img.convert("RGB").tobytes()
            conn = db.connect()
            try:
                entry_row = conn.execute(
                    "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                ).fetchone()
            finally:
                conn.close()
            recipe = json.loads(entry_row["edit_recipe"])
            master_abs = os.path.join(
                config.MEDIA_DIR, "showcase", entry_id, "after-master.png"
            )
            ref_path = os.path.join(TMP_DATA, f"heic-edited-ref-{time.time_ns()}.png")
            try:
                showcase_mod.bake_edit_file(master_abs, ref_path, recipe, fmt="png")
                with open(ref_path, "rb") as fh:
                    ref_bytes = fh.read()
            finally:
                try:
                    os.remove(ref_path)
                except OSError:
                    pass
            with Image.open(io.BytesIO(ref_bytes)) as ref_img:
                ref_pixels = ref_img.convert("RGB").tobytes()
            # Same geometry as the authoritative unbranded bake of the saved
            # recipe, with branding fully stripped from the public version.
            self.assertEqual(edited_pixels, ref_pixels)
            raw_after = anon.get(pub["after"]["download_url"])
            self.assertEqual(raw_after.status_code, 200)
            self.assertEqual(raw_after.mimetype, "image/png")
            raw_after.close()

        # Font catalog exposes extra style categories sorted by popularity.
        wf = __import__("watermark_fonts")
        orig_catalog_raw = wf._get_catalog_raw
        try:
            wf._get_catalog_raw = lambda: [
                {
                    "id": "bebas-neue",
                    "family": "Bebas Neue",
                    "category": "display",
                    "weights": [400],
                    "variable": False,
                    "license": "OFL-1.1",
                },
                {
                    "id": "cinzel",
                    "family": "Cinzel",
                    "category": "serif",
                    "weights": [400, 700, 900],
                    "variable": True,
                    "license": "OFL-1.1",
                },
            ]
            r = self.app.test_client().get(
                "/api/watermark/fonts?limit=100&category=condensed"
            )
            self.assertEqual(r.status_code, 200)
            data = r.get_json()
            self.assertIn("condensed", data["categories"])
            self.assertIn("bold-headline", data["categories"])
            ids = [item["id"] for item in data["items"]]
            self.assertIn("oswald", ids)
            self.assertIn("bebas-neue", ids)
            self.assertLess(ids.index("oswald"), ids.index("bebas-neue"))
            bebas = next(item for item in data["items"] if item["id"] == "bebas-neue")
            self.assertIn("condensed", bebas["categories"])
        finally:
            wf._get_catalog_raw = orig_catalog_raw


    def test_branding_default_infinity_logo_and_side(self):
        import showcase as showcase_mod

        cfg = showcase_mod.normalize_watermark_config(
            {"logo": True, "mark": False, "logo_side": "right"}
        )
        self.assertTrue(cfg["logo"])
        self.assertEqual(cfg["logo_side"], "right")
        cfg = showcase_mod.normalize_watermark_config({"logo_side": "diagonal"})
        self.assertEqual(cfg["logo_side"], "left")
        # Branding rotation preserves one decimal (0.1-degree editor step);
        # whole-degree inputs behave exactly as before.
        self.assertEqual(
            showcase_mod.normalize_watermark_config({"rotation": 12.3})[
                "rotation"
            ],
            12.3,
        )
        self.assertEqual(
            showcase_mod.normalize_watermark_config({"rotation": 12})["rotation"], 12
        )
        self.assertEqual(
            showcase_mod.normalize_watermark_config({"rotation": 999})["rotation"],
            180,
        )

        self.logout()
        self.login_admin()
        r = self.client.put(
            "/api/branding",
            json={
                "config": {
                    "text": "Infinity",
                    "logo": True,
                    "mark": False,
                    "logo_side": "right",
                    "rotation": 12.3,
                    "enabled": True,
                }
            },
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        saved = r.get_json()["branding"]["config"]
        self.assertEqual(saved["logo_side"], "right")
        self.assertEqual(saved["rotation"], 12.3)
        self.assertEqual(
            self.client.get("/api/branding").get_json()["branding"]["config"][
                "logo_side"
            ],
            "right",
        )

        # "Show logo" without an uploaded SVG renders the built-in infinity
        # mark on the left or right of the text (scaled with the text).
        stamp = time.time_ns()
        master_path = os.path.join(TMP_DATA, f"infinity-master-{stamp}.png")
        paths = {
            "left": os.path.join(TMP_DATA, f"infinity-left-{stamp}.png"),
            "right": os.path.join(TMP_DATA, f"infinity-right-{stamp}.png"),
            "plain": os.path.join(TMP_DATA, f"infinity-plain-{stamp}.png"),
            "frac": os.path.join(TMP_DATA, f"infinity-frac-{stamp}.png"),
        }
        with open(master_path, "wb") as fh:
            fh.write(make_png(color=(40, 40, 40), size=(480, 320)))
        base_cfg = {
            "enabled": True,
            "text": "AB",
            "font": "space-grotesk",
            "weight": 700,
            "color": "#f97316",
            "scale": 0.6,
            "x": 0.5,
            "y": 0.5,
            "logo": True,
            "mark": False,
        }
        try:
            showcase_mod.bake_watermark_file(
                master_path, paths["left"], {**base_cfg, "logo_side": "left"}
            )
            showcase_mod.bake_watermark_file(
                master_path, paths["right"], {**base_cfg, "logo_side": "right"}
            )
            showcase_mod.bake_watermark_file(
                master_path, paths["plain"], {**base_cfg, "logo": False}
            )
            showcase_mod.bake_watermark_file(
                master_path,
                paths["frac"],
                {**base_cfg, "logo": False, "rotation": 12.3},
            )
            with open(paths["left"], "rb") as fh:
                left_bytes = fh.read()
            with open(paths["right"], "rb") as fh:
                right_bytes = fh.read()
            with open(paths["plain"], "rb") as fh:
                plain_bytes = fh.read()
            with open(paths["frac"], "rb") as fh:
                frac_bytes = fh.read()
            self.assertNotEqual(left_bytes, plain_bytes)
            self.assertNotEqual(right_bytes, plain_bytes)
            self.assertNotEqual(left_bytes, right_bytes)
            self.assertNotEqual(frac_bytes, plain_bytes)
            for key in ("left", "right"):
                with Image.open(paths[key]) as baked:
                    rgb = baked.convert("RGB")
                    orange = 0
                    for r_px, g_px, b_px in rgb.getdata():
                        if r_px > 170 and 60 < g_px < 190 and b_px < 100:
                            orange += 1
                    self.assertGreater(orange, 40, key)
        finally:
            for path in (master_path, *paths.values()):
                try:
                    os.remove(path)
                except OSError:
                    pass
            self.logout()


    def test_branding_logo_only_and_visible_ink_edge_bounds(self):
        import showcase as showcase_mod

        # ── normalization: logo-only text vs the seeded default ──────────
        cfg = showcase_mod.normalize_watermark_config(
            {"enabled": True, "text": "", "logo": True, "mark": False}
        )
        self.assertEqual(cfg["text"], "")
        self.assertTrue(cfg["logo"])
        self.assertFalse(cfg["mark"])
        cfg = showcase_mod.normalize_watermark_config({"text": "  \n ", "mark": True})
        self.assertEqual(cfg["text"], "")
        self.assertTrue(cfg["mark"])
        # Without text and without a logo/mark the seeded domain is kept.
        for raw in (
            {"text": ""},
            {"text": "   ", "logo": False, "mark": False},
            {},
        ):
            self.assertEqual(
                showcase_mod.normalize_watermark_config(raw)["text"],
                showcase_mod.WATERMARK_BASE_TEXT,
            )
        # Only an explicit empty string means logo-only; a missing text key
        # still keeps the seeded default for older/partial configs.
        self.assertEqual(
            showcase_mod.normalize_watermark_config({"logo": True})["text"],
            showcase_mod.WATERMARK_BASE_TEXT,
        )
        self.assertEqual(
            showcase_mod.watermark_text_for("original", False, "", allow_empty=True), ""
        )
        self.assertEqual(
            showcase_mod.watermark_text_for("original", False, ""),
            showcase_mod.WATERMARK_BASE_TEXT,
        )

        # A logo-only branding config survives edit-recipe parsing/persistence.
        parsed = generation._parse_edit_payload(
            {
                "crop": {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0},
                "out_w": 64,
                "out_h": 64,
                "watermark": {"enabled": True, "text": "", "logo": True, "mark": False},
            },
            allow_watermark=True,
        )
        saved_wm = json.loads(parsed["watermark_config"])
        self.assertEqual(saved_wm["text"], "")
        self.assertTrue(saved_wm["logo"])

        # ── per-user branding profile persists the logo-only config ─────
        self.logout()
        self.register(f"logo-only-{time.time_ns()}@example.com")
        r = self.client.put(
            "/api/branding",
            json={
                "config": {
                    "enabled": True,
                    "text": "",
                    "logo": True,
                    "mark": False,
                    "scale": 0.45,
                    "color": "#f97316",
                }
            },
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        saved = r.get_json()["branding"]["config"]
        self.assertEqual(saved["text"], "")
        self.assertTrue(saved["logo"])
        self.assertEqual(saved["scale"], 0.45)
        fetched = self.client.get("/api/branding").get_json()["branding"]["config"]
        self.assertEqual(fetched["text"], "")
        self.assertTrue(fetched["logo"])
        self.logout()

        # ── Pillow bake: logo-only draws the logo and no fallback text ──
        def is_orange(r_px, g_px, b_px):
            return r_px > 170 and 60 < g_px < 190 and b_px < 100

        def is_white(r_px, g_px, b_px):
            return r_px > 235 and g_px > 235 and b_px > 235

        def is_blue(r_px, g_px, b_px):
            return b_px > 180 and r_px < 90 and g_px < 140

        def pixel_bbox(path, predicate):
            with Image.open(path) as im:
                rgb = im.convert("RGB")
            px = rgb.load()
            minx, miny = rgb.width, rgb.height
            maxx = maxy = -1
            count = 0
            for y in range(rgb.height):
                for x in range(rgb.width):
                    if predicate(*px[x, y]):
                        count += 1
                        minx = min(minx, x)
                        maxx = max(maxx, x)
                        miny = min(miny, y)
                        maxy = max(maxy, y)
            return {
                "size": rgb.size,
                "minx": minx,
                "miny": miny,
                "maxx": maxx,
                "maxy": maxy,
                "count": count,
            }

        stamp = time.time_ns()
        master_path = os.path.join(TMP_DATA, f"branding-edge-master-{stamp}.png")
        names = (
            "logo_only",
            "mark_only",
            "text_logo",
            "default",
            "explicit_default",
            "custom_logo_only",
            "hhh_center",
            "hhh_left",
            "hhh_right",
            "hhh_bottom",
            "hhh_rot45_center",
            "hhh_rot45_edge",
            "hhh_rot30_center",
            "hhh_rot30_edge",
            "hhh_bg_center",
            "hhh_bg_edge",
            "hhh_bg_rot_center",
            "hhh_bg_rot_edge",
        )
        paths = {
            name: os.path.join(TMP_DATA, f"branding-edge-{name}-{stamp}.png")
            for name in names
        }
        # Dark plain master so text/logo/background pixels can be measured
        # without interfering photo content.
        with open(master_path, "wb") as fh:
            fh.write(make_png(color=(25, 25, 25), size=(600, 400)))
        base = {
            "enabled": True,
            "text": "",
            "font": "space-grotesk",
            "weight": 700,
            "color": "#f97316",
            "scale": 0.5,
            "x": 0.5,
            "y": 0.5,
            "padding_x": 0.28,
            "padding_y": 0.16,
        }
        try:
            showcase_mod.bake_watermark_file(
                master_path, paths["logo_only"], {**base, "logo": True}
            )
            showcase_mod.bake_watermark_file(
                master_path,
                paths["mark_only"],
                {**base, "mark": True, "logo": False},
            )
            showcase_mod.bake_watermark_file(
                master_path,
                paths["text_logo"],
                {**base, "text": "HHH", "logo": True},
            )
            showcase_mod.bake_watermark_file(
                master_path,
                paths["default"],
                {**base, "logo": False, "mark": False},
            )
            showcase_mod.bake_watermark_file(
                master_path,
                paths["explicit_default"],
                {
                    **base,
                    "text": showcase_mod.WATERMARK_BASE_TEXT,
                    "logo": False,
                    "mark": False,
                },
            )
            with open(paths["logo_only"], "rb") as fh:
                logo_only_bytes = fh.read()
            with open(paths["mark_only"], "rb") as fh:
                mark_only_bytes = fh.read()
            with open(paths["text_logo"], "rb") as fh:
                text_logo_bytes = fh.read()
            with open(paths["default"], "rb") as fh:
                default_bytes = fh.read()
            with open(paths["explicit_default"], "rb") as fh:
                explicit_default_bytes = fh.read()
            # The built-in mark only (legacy `mark`) is pixel-identical to
            # logo-only: no fallback text is drawn for either.
            self.assertEqual(logo_only_bytes, mark_only_bytes)
            self.assertNotEqual(logo_only_bytes, text_logo_bytes)
            self.assertNotEqual(logo_only_bytes, default_bytes)
            # Empty text without any logo/mark still bakes the seeded default.
            self.assertEqual(default_bytes, explicit_default_bytes)
            logo_box = pixel_bbox(paths["logo_only"], is_orange)
            default_box = pixel_bbox(paths["default"], is_orange)
            self.assertGreater(logo_box["count"], 500)
            # Logo-only is the tall infinity mark, not a line of default text.
            self.assertGreater(
                logo_box["maxy"] - logo_box["miny"],
                2 * (default_box["maxy"] - default_box["miny"]),
            )
            # Logo-only fills the requested overlay width (= scale * image
            # width) and is centred on its own.
            self.assertLessEqual(
                abs((logo_box["maxx"] - logo_box["minx"] + 1) - 301), 2
            )
            self.assertLessEqual(abs((logo_box["minx"] + logo_box["maxx"]) / 2.0 - 300), 2)

            # Custom uploaded logo + empty text: only the logo is baked (the
            # orange text colour never appears).
            custom_logo_png = make_png(color=(20, 80, 240), size=(120, 120))
            showcase_mod.bake_watermark_file(
                master_path,
                paths["custom_logo_only"],
                {**base, "logo": True, "mark": False, "text": ""},
                logo_png_bytes=custom_logo_png,
            )
            self.assertGreater(pixel_bbox(paths["custom_logo_only"], is_blue)["count"], 500)
            self.assertEqual(pixel_bbox(paths["custom_logo_only"], is_orange)["count"], 0)

            # ── visible-ink edge clamping in the Pillow bake ─────────────
            # Huge invisible padding must not stop "HHH" from reaching the
            # edge, and visible ink must never be clipped outside the image.
            edge_base = {
                "enabled": True,
                "text": "HHH",
                "font": "space-grotesk",
                "weight": 700,
                "color": "#f97316",
                "scale": 0.4,
                "logo": False,
                "mark": False,
                "padding_x": 1.0,
                "padding_y": 0.8,
            }
            edge_cases = {
                "hhh_center": {"x": 0.5, "y": 0.5},
                "hhh_left": {"x": 0.0, "y": 0.5},
                "hhh_right": {"x": 1.0, "y": 0.5},
                "hhh_bottom": {"x": 0.5, "y": 1.0},
                "hhh_rot45_center": {"x": 0.5, "y": 0.5, "rotation": 45},
                "hhh_rot45_edge": {"x": 1.0, "y": 0.0, "rotation": 45},
                "hhh_rot30_center": {"x": 0.5, "y": 0.5, "rotation": -30},
                "hhh_rot30_edge": {"x": 0.0, "y": 1.0, "rotation": -30},
            }
            for name, overrides in edge_cases.items():
                showcase_mod.bake_watermark_file(
                    master_path, paths[name], {**edge_base, **overrides}
                )
            boxes = {name: pixel_bbox(paths[name], is_orange) for name in edge_cases}
            for name, box in boxes.items():
                with self.subTest(edge=name):
                    self.assertGreater(box["count"], 1000)
                    self.assertGreaterEqual(box["minx"], 0)
                    self.assertGreaterEqual(box["miny"], 0)
                    self.assertLessEqual(box["maxx"], 599)
                    self.assertLessEqual(box["maxy"], 399)
            center = boxes["hhh_center"]
            for name in ("hhh_left", "hhh_right", "hhh_bottom"):
                with self.subTest(not_clipped=name):
                    self.assertLessEqual(
                        abs(
                            (boxes[name]["maxx"] - boxes[name]["minx"])
                            - (center["maxx"] - center["minx"])
                        ),
                        1,
                    )
                    self.assertLessEqual(
                        abs(
                            (boxes[name]["maxy"] - boxes[name]["miny"])
                            - (center["maxy"] - center["miny"])
                        ),
                        1,
                    )
            # The visible ink touches the exact image edges (no padding gap).
            self.assertLessEqual(boxes["hhh_left"]["minx"], 1)
            self.assertGreaterEqual(boxes["hhh_right"]["maxx"], 598)
            self.assertGreaterEqual(boxes["hhh_bottom"]["maxy"], 398)
            # Rotated blocks clamp by their rotated AABB: a rotated edge bake
            # is fully inside and has the same size as the centred one.
            for suffix in ("rot45", "rot30"):
                with self.subTest(rotated=suffix):
                    rot_center = boxes[f"hhh_{suffix}_center"]
                    rot_edge = boxes[f"hhh_{suffix}_edge"]
                    self.assertLessEqual(
                        abs(
                            (rot_edge["maxx"] - rot_edge["minx"])
                            - (rot_center["maxx"] - rot_center["minx"])
                        ),
                        1,
                    )
                    self.assertLessEqual(
                        abs(
                            (rot_edge["maxy"] - rot_edge["miny"])
                            - (rot_center["maxy"] - rot_center["miny"])
                        ),
                        1,
                    )

            # A *visible* background box must stay fully inside and is clamped
            # inwards instead of being clipped at the requested edge.
            bg_base = {
                **edge_base,
                "background": "#ffffff",
                "background_opacity": 1.0,
                "opacity": 1.0,
            }
            bg_cases = {
                "hhh_bg_center": {"x": 0.5, "y": 0.5},
                "hhh_bg_edge": {"x": 1.0, "y": 0.5},
                "hhh_bg_rot_center": {"x": 0.5, "y": 0.5, "rotation": 45},
                "hhh_bg_rot_edge": {"x": 1.0, "y": 0.0, "rotation": 45},
            }
            for name, overrides in bg_cases.items():
                showcase_mod.bake_watermark_file(
                    master_path, paths[name], {**bg_base, **overrides}
                )
            bg_boxes = {name: pixel_bbox(paths[name], is_white) for name in bg_cases}
            for name, box in bg_boxes.items():
                with self.subTest(background=name):
                    self.assertGreater(box["count"], 10000)
                    self.assertGreaterEqual(box["minx"], 0)
                    self.assertGreaterEqual(box["miny"], 0)
                    self.assertLessEqual(box["maxx"], 599)
                    self.assertLessEqual(box["maxy"], 399)
            bg_center = bg_boxes["hhh_bg_center"]
            bg_edge = bg_boxes["hhh_bg_edge"]
            self.assertLessEqual(
                abs(
                    (bg_edge["maxx"] - bg_edge["minx"])
                    - (bg_center["maxx"] - bg_center["minx"])
                ),
                1,
            )
            self.assertGreaterEqual(bg_edge["maxx"], 598)
            self.assertGreater(bg_edge["minx"], 50)
            bg_rot_center = bg_boxes["hhh_bg_rot_center"]
            bg_rot_edge = bg_boxes["hhh_bg_rot_edge"]
            self.assertLessEqual(
                abs(
                    (bg_rot_edge["maxx"] - bg_rot_edge["minx"])
                    - (bg_rot_center["maxx"] - bg_rot_center["minx"])
                ),
                1,
            )
        finally:
            for path in (master_path, *paths.values()):
                try:
                    os.remove(path)
                except OSError:
                    pass


    def test_native_crop_dimensions_at_8k_and_rounding_boundaries(self):
        from showcase import native_crop_dimensions

        # A centered 4:5 crop keeps all 6144 columns of a portrait 8K master.
        portrait = {"x": 0.0, "y": 1 / 32, "w": 1.0, "h": 15 / 16}
        self.assertEqual(native_crop_dimensions(6144, 8192, portrait), (6144, 7680))

        # Match the browser's round-half-up rule on both axes, including .5
        # values for which Python's round() would otherwise round down.
        half = {"x": 0.25, "y": 0.25, "w": 0.5, "h": 0.5}
        self.assertEqual(native_crop_dimensions(405, 305, half), (203, 153))
        self.assertEqual(native_crop_dimensions(64, 48, {**half, "w": 0.001}), (1, 24))

        full = {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
        self.assertEqual(native_crop_dimensions(9984, 6656, full), (9984, 6656))
        # A wide 8K photo can exceed the old 9,984-pixel edge limit
        # while staying under the existing area limit in either orientation.
        for size in ((10880, 6120), (6120, 10880)):
            self.assertEqual(native_crop_dimensions(*size, full), size)
        # A 9:16 Story retains 3442.5 columns. Storing only four decimal
        # places in the admin crop would round it down to 3442 instead.
        from showcase import normalize_watermark_config
        story = {"x": 0.1, "y": 0.0, "w": 3442.5 / 10880, "h": 1.0}
        saved_crop = normalize_watermark_config({"crop": story})["crop"]
        self.assertEqual(native_crop_dimensions(10880, 6120, saved_crop), (3443, 6120))
        for size in ((10881, 100), (100, 10881), (9984, 9984)):
            with self.subTest(size=size), self.assertRaises(ValueError):
                native_crop_dimensions(*size, full)

    def test_ratio_only_edit_saves_and_downloads_the_exact_master_crop(self):
        self.logout()
        self.login_admin()
        master = make_gradient_png(size=(400, 300))
        try:
            with self.mock_kie(result_bytes=master) as (calls, _):
                r = self.enhance()
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(r.get_json()["generation"]["id"])
                self.assertEqual(gen["status"], "success")
                gid = gen["id"]
                crop = {"x": 0.2, "y": 0.0, "w": 0.6, "h": 1.0}
                payload = {"label": "4:5", "preset_id": "instagram-portrait", "crop": crop}
                hinted = {**payload, "out_w": 120, "out_h": 150, "export_mode": "platform"}
                # The actual crop is 72,000 pixels, regardless of the small hint.
                with self.patched_attr(rate_limit, "EDIT_MAX_OUTPUT_PIXELS", 70_000):
                    for action in ("edits", "finalize"):
                        r = self.client.post(
                            f"/api/generations/{gid}/{action}",
                            json=hinted,
                            headers=self.headers(),
                        )
                        self.assertEqual(r.status_code, 400, r.get_json())
                        self.assertEqual(r.get_json()["code"], "invalid_edit")

                for action, expected in (("edits", 201), ("finalize", 200)):
                    r = self.client.post(
                        f"/api/generations/{gid}/{action}",
                        json=payload,
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, expected, r.get_json())
                    edit = r.get_json()["edit"]
                    self.assertEqual(edit["crop"], crop)
                    self.assertEqual((edit["out_w"], edit["out_h"]), (240, 300))
                    self.assertEqual(edit["export_mode"], "max")
                    self.assertEqual(edit["finalized"], action == "finalize")

                with db.db_connection() as conn:
                    row = conn.execute(
                        "SELECT out_w, out_h, export_mode FROM generation_edits WHERE generation_id = ?",
                        (gid,),
                    ).fetchone()
                self.assertEqual(tuple(row), (240, 300, "max"))

                # A preset chooses shape only. Plain cropping should preserve
                # every source pixel, including those along all four edges.
                with Image.open(io.BytesIO(master)) as src:
                    expected_pixels = src.crop((80, 0, 320, 300)).tobytes()

                def check_native_download():
                    r = self.client.post(
                        f"/api/generations/{gid}/render",
                        json={"format": "png"},
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 200, r.get_json())
                    with Image.open(io.BytesIO(r.data)) as out:
                        self.assertEqual(out.size, (240, 300))
                        self.assertEqual(out.convert("RGB").tobytes(), expected_pixels)
                    r.close()

                check_native_download()

                # Legacy rows can have only a provider result. Saving needs a
                # size hint until the renderer can read the master itself.
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            "UPDATE generations SET result_media_path = NULL WHERE id = ?",
                            (gid,),
                        )
                # Without a local master, uncached thumbnails still use Kie.
                before_streams = calls["streams"]
                r = self.client.get(f"{gen['thumb_url']}?generate=1")
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(calls["streams"], before_streams + 1)
                r = self.client.post(
                    f"/api/generations/{gid}/finalize", json=payload, headers=self.headers()
                )
                self.assertEqual(r.status_code, 400, r.get_json())
                self.assertEqual(r.get_json()["code"], "invalid_edit")
                r = self.client.post(
                    f"/api/generations/{gid}/finalize", json=hinted, headers=self.headers()
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                check_native_download()
        finally:
            self.logout()

    # ── render resource caps, rate limits and concurrency guards ──────
    def test_edit_output_caps_and_render_limits(self):
        import showcase as showcase_mod

        self.assertEqual(rate_limit.EDIT_MAX_OUTPUT_DIMENSION, 10880)
        self.assertEqual(rate_limit.EDIT_MAX_OUTPUT_PIXELS, 8192 * 8192)

        crop = {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
        base = {"crop": crop, "rotation": 0, "zoom": 1, "tilt": 0}

        def parse(out_w, out_h):
            return generation._parse_edit_payload(
                {**base, "out_w": out_w, "out_h": out_h}
            )

        # Well-formed legacy size hints remain valid when master size is unavailable.
        for size in ((9984, 6656), (10880, 6120), (6120, 10880)):
            native = parse(*size)
            self.assertEqual((native["out_w"], native["out_h"]), size)
        custom = parse(8192, 8192)
        self.assertEqual((custom["out_w"], custom["out_h"]), (8192, 8192))
        for out_w, out_h in (
            (16384, 16384),
            (9984, 9984),
            (9000, 9000),
            (10881, 100),
            (0, 100),
        ):
            with self.subTest(parse=(out_w, out_h)), self.assertRaises(ValueError):
                parse(out_w, out_h)

        # Standalone recipes must enforce both the side and area limits.
        norm_native = showcase_mod.normalize_edit_recipe({"out_w": 9984, "out_h": 6656})
        self.assertEqual((norm_native["out_w"], norm_native["out_h"]), (9984, 6656))
        norm_custom = showcase_mod.normalize_edit_recipe({"out_w": 8192, "out_h": 8192})
        self.assertEqual((norm_custom["out_w"], norm_custom["out_h"]), (8192, 8192))
        for out_w, out_h in ((20000, 100), (16384, 16384), (9984, 9984), (9000, 9000)):
            with self.subTest(normalize=(out_w, out_h)), self.assertRaises(ValueError):
                showcase_mod.normalize_edit_recipe({"out_w": out_w, "out_h": out_h})

        # bake_edit_file rejects oversized outputs before transforming/writing;
        # shrinking the caps also proves the native-master default is checked
        # before a full decode.
        stamp = time.time_ns()
        master = os.path.join(TMP_DATA, f"cap-master-{stamp}.png")
        out = os.path.join(TMP_DATA, f"cap-out-{stamp}.png")
        with open(master, "wb") as fh:
            fh.write(make_png(size=(40, 40)))
        try:
            for recipe in (
                {"out_w": 16384, "out_h": 16384},
                {"out_w": 9000, "out_h": 9000},
                {"out_w": 20000, "out_h": 100},
            ):
                with self.subTest(bake=recipe), self.assertRaises(
                    showcase_mod.ShowcaseError
                ) as ctx:
                    showcase_mod.bake_edit_file(master, out, {"crop": crop, **recipe})
                self.assertEqual(ctx.exception.code, "invalid_edit")
                self.assertEqual(ctx.exception.status, 400)
                self.assertFalse(os.path.exists(out))
            with self.patched_attr(rate_limit, "EDIT_MAX_OUTPUT_DIMENSION", 50), (
                self.patched_attr(rate_limit, "EDIT_MAX_OUTPUT_PIXELS", 1000)
            ):
                with self.assertRaises(showcase_mod.ShowcaseError) as ctx:
                    showcase_mod.bake_edit_file(master, out, {"crop": crop})
                self.assertEqual(ctx.exception.code, "invalid_edit")
                self.assertFalse(os.path.exists(out))
                with self.assertRaises(showcase_mod.ShowcaseError):
                    showcase_mod.bake_edit_file(
                        master, out, {"crop": crop, "out_w": 40, "out_h": 40}
                    )
                self.assertFalse(os.path.exists(out))
                # A small size hint cannot bypass the actual output budget.
                with self.assertRaises(showcase_mod.ShowcaseError) as ctx:
                    showcase_mod.bake_edit_file(
                        master, out, {"crop": crop, "out_w": 30, "out_h": 30}
                    )
                self.assertEqual(ctx.exception.code, "invalid_edit")
                self.assertFalse(os.path.exists(out))

                # A real 30 × 30 crop fits, even if a legacy client asks for less.
                meta = showcase_mod.bake_edit_file(
                    master, out,
                    {"crop": {**crop, "w": 0.75, "h": 0.75}, "out_w": 10, "out_h": 10},
                )
                self.assertEqual((meta["width"], meta["height"]), (30, 30))
        finally:
            for path in (master, out):
                try:
                    os.remove(path)
                except OSError:
                    pass

        # Signed-in render route: it renders the finalized saved recipe (request
        # geometry/out dims/watermark are ignored; only format is read), over-cap
        # recipes fail at save/finalize time, and the route enforces a per-user
        # request window plus a per-user/global concurrency gate.
        self.logout()
        registered = self.register("render-limits@example.com")
        uid = registered["user"]["id"]
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 2},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.logout()
        self.login("render-limits@example.com")
        rate_limit.reset_all()
        try:
            with self.mock_kie(result_bytes=make_png(size=(64, 48))):
                r = self.enhance(watermark="off")
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(r.get_json()["generation"]["id"])
                self.assertEqual(gen["status"], "success")
                gid = gen["id"]

                for out_w, out_h in ((9984, 6656), (8192, 8192)):
                    r = self.client.post(
                        f"/api/generations/{gid}/edits",
                        json={**base, "out_w": out_w, "out_h": out_h},
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 201, r.get_json())
                    edit = r.get_json()["edit"]
                    self.assertEqual((edit["out_w"], edit["out_h"]), (64, 48))
                    self.assertEqual(edit["export_mode"], "max")

                for out_w, out_h in ((16384, 16384), (9984, 9984), (9000, 9000)):
                    for path in ("edits", "finalize"):
                        r = self.client.post(
                            f"/api/generations/{gid}/{path}",
                            json={
                                **base,
                                "out_w": out_w,
                                "out_h": out_h,
                                "format": "png",
                            },
                            headers=self.headers(),
                        )
                        self.assertEqual(r.status_code, 400, r.get_json())
                        self.assertEqual(r.get_json()["code"], "invalid_edit")
                    # /render ignores the request's out dims, but the saved
                    # draft is not finalized, so it is blocked with 409 first.
                    r = self.client.post(
                        f"/api/generations/{gid}/render",
                        json={
                            **base,
                            "out_w": out_w,
                            "out_h": out_h,
                            "format": "png",
                        },
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 409, r.get_json())
                    self.assertEqual(r.get_json()["code"], "edit_not_finalized")

                # A draft (not finalized) edit cannot be rendered.
                r = self.client.post(
                    f"/api/generations/{gid}/render",
                    json={**base, "out_w": 64, "out_h": 48, "format": "png"},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "edit_not_finalized")
                # Finalization stores actual master pixels despite an 8192² hint.
                r = self.client.post(
                    f"/api/generations/{gid}/finalize",
                    json={**base, "out_w": 8192, "out_h": 8192},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertTrue(r.get_json()["finalized"])

                # Check the recipe passed to the renderer and count gated calls.
                baked = []
                orig_bake = showcase_mod.bake_edit_file

                def fake_bake(master_abs, out_abs, edit_obj, **kwargs):
                    baked.append((edit_obj["out_w"], edit_obj["out_h"]))
                    os.makedirs(os.path.dirname(out_abs), exist_ok=True)
                    with open(out_abs, "wb") as fh:
                        fh.write(make_png(size=(8, 8)))
                    return {
                        "width": edit_obj["out_w"],
                        "height": edit_obj["out_h"],
                        "bytes": 1,
                        "format": "png",
                    }

                showcase_mod.bake_edit_file = fake_bake
                try:
                    # Only format is read. Every call uses the saved 64 × 48 recipe.
                    for out_w, out_h in ((9984, 6656), (8192, 8192)):
                        r = self.client.post(
                            f"/api/generations/{gid}/render",
                            json={
                                **base,
                                "out_w": out_w,
                                "out_h": out_h,
                                "format": "png",
                            },
                            headers=self.headers(),
                        )
                        self.assertEqual(r.status_code, 200)
                        self.assertEqual(r.mimetype, "image/png")
                        r.close()
                    r = self.client.post(
                        f"/api/generations/{gid}/render",
                        json={
                            "crop": {"x": 0.2, "y": 0.2, "w": 0.3, "h": 0.3},
                            "rotation": 99,
                            "zoom": 3,
                            "tilt": 40,
                            "tilt_side": -40,
                            "out_w": 10,
                            "out_h": 10,
                            "format": "png",
                        },
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 200)
                    r.close()
                    self.assertEqual(baked, [(64, 48)] * 3)

                    # A different valid legacy hint still resolves to the same master.
                    r = self.client.post(
                        f"/api/generations/{gid}/edits",
                        json={**base, "out_w": 9984, "out_h": 6656},
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 201, r.get_json())
                    r = self.client.post(
                        f"/api/generations/{gid}/finalize",
                        json={**base, "out_w": 9984, "out_h": 6656},
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 200, r.get_json())
                    r = self.client.post(
                        f"/api/generations/{gid}/render",
                        json={"format": "png"},
                        headers=self.headers(),
                    )
                    self.assertEqual(r.status_code, 200)
                    r.close()
                    self.assertEqual(baked[-1], (64, 48))

                    # Held per-user slot -> busy 429 + Retry-After, no bake.
                    rate_limit.render_rate_limiter.reset()
                    held = rate_limit.render_concurrency.try_acquire(f"user:{uid}")
                    self.assertIsNotNone(held)
                    before_busy = len(baked)
                    try:
                        r = self.client.post(
                            f"/api/generations/{gid}/render",
                            json={"format": "png"},
                            headers=self.headers(),
                        )
                        self.assertEqual(r.status_code, 429, r.get_json())
                        self.assertEqual(r.get_json()["code"], "rate_limited")
                        self.assertIn("already rendering", r.get_json()["error"])
                        self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
                    finally:
                        held.release()
                    self.assertEqual(len(baked), before_busy)

                    # One allowed render, then the sliding window returns 429.
                    rate_limit.render_rate_limiter.reset()
                    old_limit = rate_limit.render_rate_limiter.limit
                    rate_limit.render_rate_limiter.limit = 1
                    try:
                        r = self.client.post(
                            f"/api/generations/{gid}/render",
                            json={"format": "png"},
                            headers=self.headers(),
                        )
                        self.assertEqual(r.status_code, 200)
                        r.close()
                        r = self.client.post(
                            f"/api/generations/{gid}/render",
                            json={"format": "png"},
                            headers=self.headers(),
                        )
                        self.assertEqual(r.status_code, 429, r.get_json())
                        self.assertEqual(r.get_json()["code"], "rate_limited")
                        self.assertIn("Too many edit renders", r.get_json()["error"])
                        self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
                    finally:
                        rate_limit.render_rate_limiter.limit = old_limit
                finally:
                    showcase_mod.bake_edit_file = orig_bake
        finally:
            rate_limit.reset_all()
            self.logout()

    def test_edit_pinch_focus_and_pan_limits(self):
        import generation
        import showcase

        size = (400, 300)
        edit = {"crop": {"x": 0, "y": 0, "w": 1, "h": 1}, "out_w": 400, "out_h": 300}
        centered = {**edit, "zoom": 2}
        moved = {**centered, "pan_x": 1, "pan_y": -1}

        def transform(raw):
            return showcase._edit_homography(*size, raw, *size)

        # A two-fold pinch on the lower left keeps that corner under the fingers.
        self.assertEqual(transform(moved), (0.5, 0, 0, 0, 0.5, 150, 0, 0))
        self.assertEqual(transform(centered), transform({**centered, "pan_x": 0, "pan_y": 0}))
        self.assertEqual(transform(edit), transform({**moved, "zoom": 1}))
        parsed = generation._parse_edit_payload({**moved, "zoom": 1})
        self.assertEqual((parsed["pan_x"], parsed["pan_y"]), (0.0, 0.0))
        for axis in ("pan_x", "pan_y"):
            for bad in (-1.01, 1.01, "nan", "inf", "abc", None):
                with self.assertRaises(ValueError, msg=(axis, bad)):
                    generation._parse_edit_payload({**centered, axis: bad})

        # A valid 8192 × 64 banner on a 1200 × 1600 photo must keep its
        # exact crop height all the way from the saved edit to the render.
        banner = {"x": 0.0, "y": 0.36, "w": 1.0, "h": 0.75 * 64 / 8192}
        self.assertEqual(showcase.normalize_edit_recipe({"crop": banner})["crop"], banner)

        # A rotated, perspective-corrected and zoomed frame must always be
        # covered by the source, including all four extreme pan positions.
        for rotation in (-171.5, -90, -7, 0, 12.5, 90, 180):
            for x in (-1, 1):
                for y in (-1, 1):
                    raw = {
                        **centered, "pan_x": x, "pan_y": y,
                        "rotation": rotation, "tilt": y * 30, "tilt_side": x * 30,
                    }
                    a, b, c, d, e, f, g, h = transform(raw)
                    for u, v in ((0, 0), (0, 300), (400, 0), (400, 300)):
                        k = g * u + h * v + 1
                        self.assertTrue(-1e-6 <= (a * u + b * v + c) / k <= 400 + 1e-6)
                        self.assertTrue(-1e-6 <= (d * u + e * v + f) / k <= 300 + 1e-6)

    # ── Phase 2: tilt_side + finalize gate + edited gallery versions ──────
    def test_edit_tilt_side_validation_math_render_and_finalize_gating(self):
        import math

        import showcase as showcase_mod

        # ── Homography math: both axes are real perspective transforms and a
        # combined tilt keeps the whole output inside the source (no corners).
        W, H = 400, 300
        crop = {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
        base_edit = {"crop": crop, "rotation": 0, "zoom": 1, "tilt": 0, "tilt_side": 0}

        def mapped_corners(edit):
            a, b, c, d, e, f, g, h = showcase_mod._edit_homography(W, H, edit, W, H)
            out = {}
            for x in (0.0, float(W)):
                for y in (0.0, float(H)):
                    denom = g * x + h * y + 1.0
                    out[(x, y)] = (
                        (a * x + b * y + c) / denom,
                        (d * x + e * y + f) / denom,
                    )
            return out

        def assert_inside(mapping):
            for (x, y), (sx, sy) in mapping.items():
                self.assertGreaterEqual(sx, -1e-6, (x, y, sx, sy))
                self.assertLessEqual(sx, W + 1e-6, (x, y, sx, sy))
                self.assertGreaterEqual(sy, -1e-6, (x, y, sx, sy))
                self.assertLessEqual(sy, H + 1e-6, (x, y, sx, sy))

        # tilt_side=0 leaves the previous tilt-only homography byte-identical.
        with_side_zero = {
            "crop": crop,
            "rotation": 17,
            "zoom": 1.2,
            "tilt": 17,
            "tilt_side": 0,
        }
        without_key = {"crop": crop, "rotation": 17, "zoom": 1.2, "tilt": 17}
        self.assertEqual(
            showcase_mod._edit_homography(W, H, with_side_zero, W, H),
            showcase_mod._edit_homography(W, H, without_key, W, H),
        )
        # A zero edit maps the output exactly onto itself.
        for corner, (sx, sy) in mapped_corners(base_edit).items():
            self.assertAlmostEqual(sx, corner[0], places=5)
            self.assertAlmostEqual(sy, corner[1], places=5)

        # Positive tilt_side: right edge maps to itself (auto-cover), left edge
        # is compressed inward; the vertical midpoint stays on its own row.
        def map_point(edit, x, y):
            a, b, c, d, e, f, g, h = showcase_mod._edit_homography(W, H, edit, W, H)
            denom = g * x + h * y + 1.0
            return ((a * x + b * y + c) / denom, (d * x + e * y + f) / denom)

        side_edit = {**base_edit, "tilt_side": 20}
        side_corners = mapped_corners(side_edit)
        assert_inside(side_corners)
        right_mid = map_point(side_edit, float(W), H / 2.0)
        left_mid = map_point(side_edit, 0.0, H / 2.0)
        self.assertAlmostEqual(right_mid[0], W, places=4)
        self.assertLess(left_mid[0], W * 0.25)
        self.assertAlmostEqual(left_mid[1], H / 2.0, places=4)
        self.assertLess(side_corners[(0.0, 0.0)][0], side_corners[(float(W), 0.0)][0])

        # Forward/back tilt alone still auto-covers, and both tilts compose as
        # tilt_m @ side_m (forward/back applied after side-to-side).
        tilt_corners = mapped_corners({**base_edit, "tilt": 17})
        assert_inside(tilt_corners)
        combined = mapped_corners({**base_edit, "tilt": 17, "tilt_side": 20})
        assert_inside(combined)
        self.assertNotEqual(
            combined[(0.0, 0.0)], side_corners[(0.0, 0.0)]
        )
        self.assertNotEqual(
            combined[(float(W), 0.0)], tilt_corners[(float(W), 0.0)]
        )

        def tilt_point(u, v, theta, side):
            c = math.cos(theta)
            s = math.sin(theta)
            z = (1.0 + abs(s) / 3.0) / max(0.0001, c)
            denom = z * c - (s / 3.0) * (u if side else v)
            if side:
                return (u / denom, c * v / denom)
            return (c * u / denom, v / denom)

        u0, v0 = tilt_point(-1.0, -1.0, math.radians(20), True)
        u1, v1 = tilt_point(u0, v0, math.radians(17), False)
        got = combined[(0.0, 0.0)]
        self.assertAlmostEqual(got[0], (u1 + 1.0) * W / 2.0, places=4)
        self.assertAlmostEqual(got[1], (v1 + 1.0) * H / 2.0, places=4)

        # Bake: no black/transparent corners under both tilts; tilt_side=0 is
        # still the pixel-identical full fast path; side-only differs from
        # forward/back-only.
        stamp = time.time_ns()
        master = os.path.join(TMP_DATA, f"tilt-master-{stamp}.png")
        out = os.path.join(TMP_DATA, f"tilt-out-{stamp}.png")
        noop = os.path.join(TMP_DATA, f"tilt-noop-{stamp}.png")
        out_side = os.path.join(TMP_DATA, f"tilt-side-{stamp}.png")
        out_fb = os.path.join(TMP_DATA, f"tilt-fb-{stamp}.png")
        grad_master = os.path.join(TMP_DATA, f"tilt-grad-{stamp}.png")
        with open(master, "wb") as fh:
            fh.write(make_png(color=(240, 200, 100), size=(160, 120)))
        with open(grad_master, "wb") as fh:
            fh.write(make_gradient_png(size=(160, 120)))
        try:
            meta = showcase_mod.bake_edit_file(
                master,
                out,
                {
                    "crop": crop,
                    "rotation": 0,
                    "zoom": 1,
                    "tilt": 12,
                    "tilt_side": 18,
                    "out_w": 160,
                    "out_h": 120,
                },
                fmt="png",
            )
            self.assertEqual((meta["width"], meta["height"]), (160, 120))
            self.assertEqual(meta["bytes"], os.path.getsize(out))
            with Image.open(out) as img:
                rgb = img.convert("RGB")
                for xy in ((0, 0), (159, 0), (0, 119), (159, 119), (80, 60)):
                    self.assertGreater(sum(rgb.getpixel(xy)), 300, xy)

            showcase_mod.bake_edit_file(
                master,
                noop,
                {
                    "crop": crop,
                    "rotation": 0,
                    "zoom": 1,
                    "tilt": 0,
                    "tilt_side": 0,
                    "out_w": 160,
                    "out_h": 120,
                },
                fmt="png",
            )
            with Image.open(master) as src_img, Image.open(noop) as noop_img:
                self.assertEqual(
                    src_img.convert("RGB").tobytes(),
                    noop_img.convert("RGB").tobytes(),
                )

            showcase_mod.bake_edit_file(
                grad_master,
                out_side,
                {
                    "crop": crop,
                    "rotation": 0,
                    "zoom": 1,
                    "tilt": 0,
                    "tilt_side": 18,
                    "out_w": 160,
                    "out_h": 120,
                },
                fmt="png",
            )
            showcase_mod.bake_edit_file(
                grad_master,
                out_fb,
                {
                    "crop": crop,
                    "rotation": 0,
                    "zoom": 1,
                    "tilt": 12,
                    "tilt_side": 0,
                    "out_w": 160,
                    "out_h": 120,
                },
                fmt="png",
            )
            with Image.open(out_side) as side_img, Image.open(out_fb) as fb_img:
                self.assertNotEqual(
                    side_img.convert("RGB").tobytes(),
                    fb_img.convert("RGB").tobytes(),
                )
        finally:
            for path in (master, grad_master, out, noop, out_side, out_fb):
                try:
                    os.remove(path)
                except OSError:
                    pass

        # ── API: validation, draft/finalize, render gating ────────────────
        self.logout()
        registered = self.register("tilt-side@example.com")
        uid = registered["user"]["id"]
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 2, "reason": "tilt-side test"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        self.logout()
        self.login("tilt-side@example.com")
        with self.mock_kie(result_bytes=make_png(color=(40, 180, 90), size=(400, 300))):
            r = self.enhance(watermark="off")
            self.assertEqual(r.status_code, 202, r.get_json())
            gen = self.wait_generation(r.get_json()["generation"]["id"])
            self.assertEqual(gen["status"], "success")
            gid = gen["id"]

            edit_payload = {
                "label": "Tilted",
                "preset_id": "custom",
                "crop": {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0},
                "out_w": 360,
                "out_h": 270,
                "export_mode": "custom",
            }
            for bad in (46, -46, 45.5, "nan", "abc", None):
                r = self.client.post(
                    f"/api/generations/{gid}/edits",
                    json={**edit_payload, "tilt_side": bad},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 400, (bad, r.get_json()))
                self.assertEqual(r.get_json()["code"], "invalid_edit")

            # Both range endpoints are accepted and serialized as floats.
            for limit in (45, -45):
                r = self.client.post(
                    f"/api/generations/{gid}/edits",
                    json={**edit_payload, "tilt_side": limit},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                self.assertAlmostEqual(r.get_json()["edit"]["tilt_side"], limit)

            full_payload = {
                **edit_payload,
                "rotation": 5,
                "zoom": 1.1,
                "pan_x": 0.3,
                "pan_y": -0.75,
                "tilt": 10,
                "tilt_side": 20,
                "watermark": {
                    "enabled": True,
                    "text": "Creator mark",
                    "font": "space-grotesk",
                    "weight": 700,
                },
            }
            r = self.client.post(
                f"/api/generations/{gid}/edits",
                json=full_payload,
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            draft = r.get_json()["edit"]
            self.assertAlmostEqual(draft["tilt"], 10)
            self.assertAlmostEqual(draft["tilt_side"], 20)
            self.assertEqual((draft["pan_x"], draft["pan_y"]), (0.3, -0.75))
            self.assertEqual((draft["out_w"], draft["out_h"]), (400, 300))
            self.assertEqual(draft["export_mode"], "max")
            self.assertFalse(draft["finalized"])
            self.assertIsNone(draft["finalized_at"])

            # Draft -> render is 409 edit_not_finalized.
            r = self.client.post(
                f"/api/generations/{gid}/render",
                json={**full_payload, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "edit_not_finalized")
            self.assertIn("Save photo", r.get_json()["error"])

            # Finalize updates the same recipe row and returns 200.
            r = self.client.post(
                f"/api/generations/{gid}/finalize",
                json=full_payload,
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            body = r.get_json()
            self.assertTrue(body["finalized"])
            self.assertTrue(body["edit"]["finalized"])
            self.assertIsNotNone(body["edit"]["finalized_at"])
            self.assertEqual(body["edit"]["id"], draft["id"])
            self.assertAlmostEqual(body["edit"]["tilt_side"], 20)
            self.assertEqual((body["edit"]["pan_x"], body["edit"]["pan_y"]), (0.3, -0.75))

            # Render now works from the finalized saved recipe (keeping the
            # creator's saved branding); a request body with different geometry,
            # out dims or watermark is ignored, and finalized_at is never cleared.
            r = self.client.post(
                f"/api/generations/{gid}/render",
                json={**full_payload, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            branded = r.data
            self.assertEqual(r.mimetype, "image/png")
            with Image.open(io.BytesIO(branded)) as rendered:
                self.assertEqual(rendered.size, (400, 300))
            tampered = self.client.post(
                f"/api/generations/{gid}/render",
                json={
                    "crop": {"x": 0.4, "y": 0.4, "w": 0.1, "h": 0.1},
                    "rotation": 77,
                    "zoom": 3.5,
                    "tilt": -35,
                    "tilt_side": 40,
                    "out_w": 100,
                    "out_h": 100,
                    "watermark": None,
                    "format": "png",
                },
                headers=self.headers(),
            )
            self.assertEqual(tampered.status_code, 200, tampered.get_json())
            self.assertEqual(tampered.data, branded)
            conn = db.connect()
            try:
                row = conn.execute(
                    "SELECT finalized_at, tilt_side FROM generation_edits WHERE generation_id = ?",
                    (gid,),
                ).fetchone()
                self.assertIsNotNone(row["finalized_at"])
                self.assertAlmostEqual(row["tilt_side"], 20.0)
            finally:
                conn.close()

            # Any later draft save clears finalization again; render is locked
            # until a fresh Finalize.
            r = self.client.post(
                f"/api/generations/{gid}/edits",
                json={**full_payload, "tilt_side": 25},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertFalse(r.get_json()["edit"]["finalized"])
            self.assertIsNone(r.get_json()["edit"]["finalized_at"])
            r = self.client.post(
                f"/api/generations/{gid}/render",
                json={**full_payload, "tilt_side": 25, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 409, r.get_json())
            self.assertEqual(r.get_json()["code"], "edit_not_finalized")
            r = self.client.post(
                f"/api/generations/{gid}/finalize",
                json={**full_payload, "tilt_side": 25},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertAlmostEqual(r.get_json()["edit"]["tilt_side"], 25)
            r = self.client.post(
                f"/api/generations/{gid}/render",
                json={**full_payload, "tilt_side": 25, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r.close()

            # The saved recipe's watermark state wins over the request: save +
            # finalize the same geometry without branding, then send a request
            # that still asks for watermarking -> unbranded result.
            no_wm_payload = {
                key: value
                for key, value in full_payload.items()
                if key != "watermark"
            }
            r = self.client.post(
                f"/api/generations/{gid}/edits",
                json=no_wm_payload,
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 201, r.get_json())
            self.assertIsNone(r.get_json()["edit"]["watermark_config"])
            r = self.client.post(
                f"/api/generations/{gid}/finalize",
                json=no_wm_payload,
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            r = self.client.post(
                f"/api/generations/{gid}/render",
                json={**full_payload, "format": "png"},
                headers=self.headers(),
            )
            self.assertEqual(r.status_code, 200, r.get_json())
            unbranded = r.data
            self.assertNotEqual(unbranded, branded)

            # A failure while rendering the final edit must not leave a gallery
            # row or partial showcase files behind.
            showcase_root = os.path.join(config.MEDIA_DIR, "showcase")
            dirs_before = (
                set(os.listdir(showcase_root)) if os.path.isdir(showcase_root) else set()
            )
            orig_render = showcase_mod._render_edited_assets
            showcase_mod._render_edited_assets = lambda *a, **k: (_ for _ in ()).throw(
                RuntimeError("simulated final-edit render failure")
            )
            try:
                r = self.client.post(
                    "/api/showcase/submissions",
                    json={"generation_id": gid, "consent": True},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 500, r.get_json())
            finally:
                showcase_mod._render_edited_assets = orig_render
            dirs_after = (
                set(os.listdir(showcase_root)) if os.path.isdir(showcase_root) else set()
            )
            self.assertEqual(dirs_after, dirs_before)
            conn = db.connect()
            try:
                self.assertIsNone(
                    conn.execute(
                        "SELECT id FROM showcase_entries WHERE generation_id = ?",
                        (gid,),
                    ).fetchone()
                )
            finally:
                conn.close()

    def test_public_gallery_edited_versions_branding_stripped_and_legacy_fallback(self):
        import showcase as showcase_mod

        self.logout()
        user_client = self.app.test_client()
        user_client.environ_base["REMOTE_ADDR"] = "198.51.100.77"
        reg = self.register(
            "edited-version@example.com",
            device_token="e11e" * 8,
            client=user_client,
        )
        uid = reg["user"]["id"]
        self.logout(user_client)
        self.login("edited-version@example.com", client=user_client)
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 2, "reason": "edited-version test"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())

        raw_after = make_gradient_png(size=(400, 300))
        raw_before = make_png(color=(120, 40, 30), size=(320, 240))
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.240"
        entry_id = None
        legacy_id = None
        demo_item_id = None
        detail_item_id = None
        try:
            with self.mock_kie(result_bytes=raw_after):
                r = self.enhance(
                    client=user_client,
                    raw=raw_before,
                    watermark="off",
                    device_token="e11e" * 8,
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(
                    r.get_json()["generation"]["id"], client=user_client
                )
                self.assertEqual(gen["status"], "success")
                gid = gen["id"]

                branding = {
                    "enabled": True,
                    "text": "MY BRAND",
                    "font": "oswald",
                    "weight": 700,
                    "color": "#ff0000",
                    "mark": False,
                    "logo": False,
                    "case": "uppercase",
                    "scale": 0.9,
                    "x": 0.5,
                    "y": 0.5,
                }
                edit_payload = {
                    "label": "Final edit",
                    "preset_id": "custom",
                    "rotation": 8,
                    "zoom": 1.2,
                    "pan_x": 0.65,
                    "pan_y": -0.4,
                    "tilt": 10,
                    "tilt_side": 16,
                    "crop": {"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8},
                    "export_mode": "custom",
                    "out_w": 360,
                    "out_h": 270,
                    "watermark": branding,
                }
                # A draft (unfinalized) edit cannot be submitted to the gallery.
                r = user_client.post(
                    f"/api/generations/{gid}/edits",
                    json=edit_payload,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                draft_edit = r.get_json()["edit"]
                self.assertFalse(draft_edit["finalized"])
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "display_name": "Alice",
                        "caption": "First caption",
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "edit_not_finalized")

                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json=edit_payload,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(r.get_json()["edit"]["id"], draft_edit["id"])
                self.assertTrue(r.get_json()["edit"]["finalized"])
                self.assertEqual((draft_edit["out_w"], draft_edit["out_h"]), (320, 240))
                self.assertEqual(draft_edit["export_mode"], "max")
                saved = r.get_json()["edit"]
                self.assertEqual((saved["out_w"], saved["out_h"]), (320, 240))
                self.assertEqual(saved["export_mode"], "max")

                # Simulate a finalized recipe from a client that resized after
                # cropping. Reading and rendering it must retain the saved
                # crop but report and bake its full native pixel dimensions.
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            """UPDATE generation_edits SET out_w = 160, out_h = 120,
                                   export_mode = 'custom' WHERE id = ?""",
                            (saved["id"],),
                        )
                detail = user_client.get(f"/api/generations/{gid}").get_json()["generation"]
                history = user_client.get("/api/history").get_json()["items"]
                for item in (detail, next(item for item in history if item["id"] == gid)):
                    legacy = item["edits"][0]
                    self.assertEqual(legacy["id"], saved["id"])
                    self.assertEqual(legacy["crop"], edit_payload["crop"])
                    self.assertEqual((legacy["out_w"], legacy["out_h"]), (320, 240))
                    self.assertEqual(legacy["export_mode"], "max")
                    self.assertEqual(legacy["finalized_at"], saved["finalized_at"])

                # Shrink derivative caps so edited display/thumb sizes prove
                # they honour SHOWCASE_DISPLAY_MAX_DIM / THUMB_MAX_DIM.
                old_display_max = config.SHOWCASE_DISPLAY_MAX_DIM
                old_thumb_max = config.SHOWCASE_THUMB_MAX_DIM
                config.SHOWCASE_DISPLAY_MAX_DIM = 300
                config.SHOWCASE_THUMB_MAX_DIM = 160
                try:
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json={
                            "generation_id": gid,
                            "display_name": "Alice",
                            "caption": "First caption",
                            "consent": True,
                        },
                        headers=self.headers(user_client),
                    )
                finally:
                    config.SHOWCASE_DISPLAY_MAX_DIM = old_display_max
                    config.SHOWCASE_THUMB_MAX_DIM = old_thumb_max
                self.assertEqual(r.status_code, 201, r.get_json())
                entry = r.get_json()["entry"]
                entry_id = entry["id"]
                self.assertEqual(entry["status"], "pending")
                self.assertTrue(entry["edited"]["has_edit"])
                self.assertEqual(
                    (entry["edited"]["width"], entry["edited"]["height"]), (320, 240)
                )
                self.assertGreater(entry["edited"]["bytes"], 0)
                # Raw after dims stay the unedited 8K master's.
                self.assertEqual(
                    (entry["after"]["width"], entry["after"]["height"]), (400, 300)
                )

                # The creator's own final download keeps branding enabled.
                r = user_client.post(
                    f"/api/generations/{gid}/render",
                    json={**edit_payload, "format": "png"},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                creator_branded_render = r.data
                with Image.open(io.BytesIO(creator_branded_render)) as private_img:
                    self.assertEqual(private_img.size, (320, 240))

                entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
                conn = db.connect()
                try:
                    row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                recipe = json.loads(row["edit_recipe"])
                self.assertNotIn("watermark", recipe)
                self.assertNotIn("brand", json.dumps(recipe).lower())
                self.assertAlmostEqual(recipe["tilt_side"], 16.0)
                self.assertEqual((recipe["pan_x"], recipe["pan_y"]), (0.65, -0.4))
                self.assertAlmostEqual(recipe["tilt"], 10.0)
                self.assertAlmostEqual(recipe["rotation"], 8.0)
                self.assertEqual((recipe["out_w"], recipe["out_h"]), (320, 240))
                self.assertEqual(recipe["crop"], edit_payload["crop"])
                self.assertEqual(recipe["export_mode"], "max")
                self.assertIsNone(row["watermark_config"])
                edited_files = sorted(
                    name for name in os.listdir(entry_dir) if name.startswith("edited-")
                )
                self.assertEqual(len(edited_files), 3)
                self.assertTrue(
                    any(name.endswith("-display.webp") for name in edited_files)
                )
                self.assertTrue(any(name.endswith("-thumb.webp") for name in edited_files))
                full_names = [name for name in edited_files if name.endswith(".png")]
                self.assertEqual(len(full_names), 1)
                self.assertTrue(full_names[0].startswith("edited-"))

                r = self.client.post(
                    f"/api/admin/showcase/{entry_id}/approve",
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(r.get_json()["entry"]["status"], "published")

                listed = anon.get("/api/showcase?limit=100").get_json()["items"]
                pub_entry = next(item for item in listed if item["id"] == entry_id)
                self.assertEqual(
                    (pub_entry["after"]["width"], pub_entry["after"]["height"]),
                    (400, 300),
                )
                self.assertTrue(pub_entry["edited"]["has_edit"])
                self.assertEqual(
                    (pub_entry["edited"]["width"], pub_entry["edited"]["height"]),
                    (320, 240),
                )
                for key in ("display_url", "thumb_url", "download_url"):
                    self.assertIn(
                        f"/api/showcase/{entry_id}/", pub_entry["edited"][key]
                    )

                # Raw downloads are untouched.
                dl_after = anon.get(pub_entry["after"]["download_url"])
                self.assertEqual(dl_after.status_code, 200)
                self.assertEqual(dl_after.data, raw_after)
                dl_after.close()
                dl_before = anon.get(pub_entry["before"]["download_url"])
                self.assertEqual(dl_before.status_code, 200)
                self.assertEqual(dl_before.data, raw_before)
                dl_before.close()

                # Edited derivatives: 300x225 / 160x120 from the display/thumb caps.
                disp = anon.get(pub_entry["edited"]["display_url"])
                self.assertEqual(disp.status_code, 200)
                self.assertEqual(disp.mimetype, "image/webp")
                self.assertTrue(
                    disp.headers.get("Cache-Control", "").startswith("public")
                )
                self.assertIn("?v=", pub_entry["edited"]["display_url"])
                disp_bytes = disp.data
                with Image.open(io.BytesIO(disp_bytes)) as disp_img:
                    self.assertEqual(disp_img.size, (300, 225))
                disp.close()
                thumb = anon.get(pub_entry["edited"]["thumb_url"])
                self.assertEqual(thumb.status_code, 200)
                self.assertEqual(thumb.mimetype, "image/webp")
                with Image.open(io.BytesIO(thumb.data)) as thumb_img:
                    self.assertEqual(thumb_img.size, (160, 120))
                thumb.close()
                raw_disp = anon.get(pub_entry["after"]["display_url"])
                self.assertEqual(raw_disp.status_code, 200)
                raw_disp_bytes = raw_disp.data
                self.assertNotEqual(raw_disp_bytes, disp_bytes)
                raw_disp.close()
                raw_thumb = anon.get(pub_entry["after"]["thumb_url"])
                self.assertEqual(raw_thumb.status_code, 200)
                raw_thumb_bytes = raw_thumb.data
                raw_thumb.close()

                # Download final edit: attachment named *-final-edit.png.
                dl_edit = anon.get(pub_entry["edited"]["download_url"])
                self.assertEqual(dl_edit.status_code, 200)
                self.assertIn(
                    "attachment", dl_edit.headers.get("Content-Disposition", "")
                )
                self.assertIn(
                    "final-edit", dl_edit.headers.get("Content-Disposition", "")
                )
                self.assertEqual(dl_edit.mimetype, "image/png")
                self.assertTrue(
                    dl_edit.headers.get("Cache-Control", "").startswith("public")
                )
                edited_bytes = dl_edit.data
                dl_edit.close()
                self.assertNotEqual(edited_bytes, creator_branded_render)
                with Image.open(io.BytesIO(edited_bytes)) as edited_img:
                    self.assertEqual(edited_img.size, (320, 240))

                # Independent reference bakes: public edited == unbranded bake,
                # and differs from the same recipe with the edit's enabled
                # watermark (i.e. public files never contain branding).
                master_abs = os.path.join(entry_dir, "after-master.png")
                bake_recipe = {
                    "crop": recipe["crop"],
                    "rotation": recipe["rotation"],
                    "zoom": recipe["zoom"],
                    "pan_x": recipe["pan_x"],
                    "pan_y": recipe["pan_y"],
                    "tilt": recipe["tilt"],
                    "tilt_side": recipe["tilt_side"],
                    "out_w": recipe["out_w"],
                    "out_h": recipe["out_h"],
                    "preset_id": recipe["preset_id"],
                    "export_mode": recipe["export_mode"],
                    "label": recipe["label"],
                }
                stamp = time.time_ns()
                ref_plain = os.path.join(TMP_DATA, f"edited-ref-{stamp}.png")
                ref_branded = os.path.join(
                    TMP_DATA, f"edited-ref-branded-{stamp}.png"
                )
                try:
                    showcase_mod.bake_edit_file(
                        master_abs, ref_plain, bake_recipe, fmt="png"
                    )
                    showcase_mod.bake_edit_file(
                        master_abs,
                        ref_branded,
                        {**bake_recipe, "watermark": branding},
                        fmt="png",
                    )
                    with open(ref_plain, "rb") as fh:
                        plain_ref = fh.read()
                    with open(ref_branded, "rb") as fh:
                        branded_ref = fh.read()
                finally:
                    for path in (ref_plain, ref_branded):
                        try:
                            os.remove(path)
                        except OSError:
                            pass
                self.assertEqual(edited_bytes, plain_ref)
                self.assertNotEqual(edited_bytes, branded_ref)
                self.assertNotEqual(plain_ref, branded_ref)

                # /render follows the saved finalized recipe: save+finalize the
                # same geometry with the watermark disabled, then send a
                # tampered request body -> the download matches the public final
                # edit (request geometry/out dims/watermark ignored).
                r = user_client.post(
                    f"/api/generations/{gid}/edits",
                    json={**edit_payload, "watermark": None},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json={**edit_payload, "watermark": None},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                r = user_client.post(
                    f"/api/generations/{gid}/render",
                    json={
                        "crop": {"x": 0.0, "y": 0.0, "w": 0.2, "h": 0.2},
                        "rotation": 90,
                        "zoom": 3,
                        "tilt": -30,
                        "tilt_side": 40,
                        "out_w": 50,
                        "out_h": 50,
                        "watermark": branding,
                        "format": "png",
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(r.mimetype, "image/png")
                self.assertEqual(r.data, edited_bytes)

                # Dangling edited files fall back to the raw after media at the
                # route level (legacy fallback) instead of 404ing.
                dangling = []
                for rel in (
                    row["edited_full_path"],
                    row["edited_display_path"],
                    row["edited_thumb_path"],
                ):
                    abs_path = os.path.join(config.MEDIA_DIR, rel)
                    backup = abs_path + ".dangling"
                    os.replace(abs_path, backup)
                    dangling.append((abs_path, backup))
                try:
                    fb_disp = anon.get(pub_entry["edited"]["display_url"])
                    self.assertEqual(fb_disp.status_code, 200)
                    self.assertEqual(fb_disp.mimetype, "image/webp")
                    self.assertEqual(fb_disp.data, raw_disp_bytes)
                    fb_disp.close()
                    fb_thumb = anon.get(pub_entry["edited"]["thumb_url"])
                    self.assertEqual(fb_thumb.status_code, 200)
                    self.assertEqual(fb_thumb.mimetype, "image/webp")
                    self.assertEqual(fb_thumb.data, raw_thumb_bytes)
                    fb_thumb.close()
                    fb_dl = anon.get(pub_entry["edited"]["download_url"])
                    self.assertEqual(fb_dl.status_code, 200)
                    self.assertEqual(fb_dl.data, raw_after)
                    self.assertIn(
                        "final-edit", fb_dl.headers.get("Content-Disposition", "")
                    )
                    fb_dl.close()
                finally:
                    for abs_path, backup in dangling:
                        os.replace(backup, abs_path)

                # Landing demo + Detail spotlight "after" surfaces use the edit.
                self.logout()
                self.login_admin()
                r = self.client.post(
                    "/api/admin/landing-demo/from-showcase",
                    json={"showcase_entry_id": entry_id},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                demo_item = next(
                    item
                    for item in r.get_json()["items"]
                    if item.get("showcase_entry_id") == entry_id
                )
                demo_item_id = demo_item["id"]
                self.assertIn(
                    f"/api/showcase/{entry_id}/media/edited/display",
                    demo_item["after"],
                )
                self.assertIn(
                    f"/api/showcase/{entry_id}/media/edited/thumb",
                    demo_item["after_thumb"],
                )
                r = self.client.post(
                    "/api/admin/landing-details",
                    json={
                        "kind": "showcase",
                        "showcase_entry_id": entry_id,
                        "title": "Edited detail",
                        "description": "Final edit detail",
                        "crop": {"x": 0.2, "y": 0.2, "w": 0.4, "h": 0.4},
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                detail_item = next(
                    item
                    for item in r.get_json()["items"]
                    if item.get("showcase_entry_id") == entry_id
                )
                detail_item_id = detail_item["id"]
                self.assertIn(
                    f"/api/showcase/{entry_id}/media/edited/display",
                    detail_item["after"],
                )
                self.assertEqual(
                    (detail_item["after_width"], detail_item["after_height"]),
                    (320, 240),
                )
                pub_demo = anon.get("/api/landing/demo").get_json()["items"]
                demo_pub = next(
                    item for item in pub_demo if item["id"] == demo_item_id
                )
                self.assertIn(
                    f"/api/showcase/{entry_id}/media/edited/display",
                    demo_pub["after"],
                )
                self.assertIn(
                    f"/api/showcase/{entry_id}/media/edited/thumb",
                    demo_pub["after_thumb"],
                )
                demo_media = anon.get(demo_pub["after"])
                self.assertEqual(demo_media.status_code, 200)
                self.assertEqual(demo_media.mimetype, "image/webp")
                with Image.open(io.BytesIO(demo_media.data)) as demo_img:
                    self.assertEqual(demo_img.size, (300, 225))
                demo_media.close()
                pub_details = anon.get("/api/landing/details").get_json()["items"]
                detail_pub = next(
                    item for item in pub_details if item["id"] == detail_item_id
                )
                self.assertIn(
                    f"/api/showcase/{entry_id}/media/edited/display",
                    detail_pub["after"]["src"],
                )
                self.assertEqual(
                    (detail_pub["after"]["width"], detail_pub["after"]["height"]),
                    (320, 240),
                )
                detail_media = anon.get(detail_pub["after"]["src"])
                self.assertEqual(detail_media.status_code, 200)
                self.assertEqual(detail_media.mimetype, "image/webp")
                detail_media.close()

                # Legacy rows (no edited files) fall back to raw after on all
                # the edited routes and report has_edit:false + after metadata.
                legacy_id = f"legacyedited{time.time_ns()}"
                legacy_before = make_png(color=(11, 22, 33), size=(64, 48))
                legacy_after = make_png(color=(99, 88, 77), size=(128, 96))
                legacy_dir = os.path.join(config.MEDIA_DIR, "showcase", legacy_id)
                os.makedirs(legacy_dir, exist_ok=True)
                with open(os.path.join(legacy_dir, "before.png"), "wb") as fh:
                    fh.write(legacy_before)
                with open(os.path.join(legacy_dir, "after.png"), "wb") as fh:
                    fh.write(legacy_after)
                legacy_ts = time.time()
                with db.db_connection() as conn:
                    with db.transaction(conn):
                        conn.execute(
                            """
                            INSERT INTO showcase_entries
                                (id, user_id, generation_id, status, display_name,
                                 caption, featured, sort_order, is_admin,
                                 before_full_path, after_full_path, after_master_path,
                                 before_width, before_height, after_width, after_height,
                                 before_bytes, after_bytes, created_at, created_ts,
                                 published_at, published_ts, updated_at, updated_ts)
                            VALUES (?, NULL, ?, 'published', 'Legacy Entry', '',
                                    0, 0, 0, ?, ?, ?, 64, 48, 128, 96, ?, ?,
                                    ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                legacy_id,
                                f"legacy-gen-{legacy_id}",
                                f"showcase/{legacy_id}/before.png",
                                f"showcase/{legacy_id}/after.png",
                                f"showcase/{legacy_id}/after.png",
                                len(legacy_before),
                                len(legacy_after),
                                db.now_iso(legacy_ts),
                                legacy_ts,
                                db.now_iso(legacy_ts),
                                legacy_ts,
                                db.now_iso(legacy_ts),
                                legacy_ts,
                            ),
                        )
                legacy_listed = anon.get("/api/showcase?limit=100").get_json()["items"]
                legacy_pub = next(
                    item for item in legacy_listed if item["id"] == legacy_id
                )
                self.assertFalse(legacy_pub["edited"]["has_edit"])
                self.assertEqual(
                    (legacy_pub["edited"]["width"], legacy_pub["edited"]["height"]),
                    (128, 96),
                )
                self.assertEqual(legacy_pub["edited"]["bytes"], len(legacy_after))
                for suffix in ("display", "thumb"):
                    resp = anon.get(
                        f"/api/showcase/{legacy_id}/media/edited/{suffix}"
                    )
                    self.assertEqual(resp.status_code, 200)
                    self.assertEqual(resp.data, legacy_after)
                    resp.close()
                legacy_dl = anon.get(legacy_pub["edited"]["download_url"])
                self.assertEqual(legacy_dl.status_code, 200)
                self.assertEqual(legacy_dl.data, legacy_after)
                self.assertIn(
                    "final-edit", legacy_dl.headers.get("Content-Disposition", "")
                )
                legacy_dl.close()

                # Cleanup/storage helpers understand edited_*: missing edited
                # files are reported, legacy rows without them are not.
                conn = db.connect()
                try:
                    new_row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                    legacy_row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (legacy_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(showcase_mod._missing_required_media(new_row), [])
                self.assertEqual(showcase_mod._missing_required_media(legacy_row), [])
                for name in os.listdir(entry_dir):
                    if name.startswith("edited-") and name.endswith("-thumb.webp"):
                        os.remove(os.path.join(entry_dir, name))
                missing = showcase_mod._missing_required_media(new_row)
                self.assertEqual(len(missing), 1)
                self.assertIn("edited-", missing[0])
        finally:
            try:
                self.logout()
                self.login_admin()
                if detail_item_id:
                    try:
                        self.client.delete(
                            f"/api/admin/landing-details/{detail_item_id}",
                            headers=self.headers(),
                        )
                    except Exception:
                        pass
                if demo_item_id:
                    try:
                        self.client.delete(
                            f"/api/admin/landing-demo/{demo_item_id}",
                            headers=self.headers(),
                        )
                    except Exception:
                        pass
                for eid in (entry_id, legacy_id):
                    if eid:
                        try:
                            self.client.delete(
                                f"/api/admin/showcase/{eid}", headers=self.headers()
                            )
                        except Exception:
                            pass
            except Exception:
                pass
            self.logout()

    def test_showcase_update_flow_can_update_pending_admin_and_credit(self):
        import showcase as showcase_mod

        self.logout()
        user_client = self.app.test_client()
        user_client.environ_base["REMOTE_ADDR"] = "198.51.100.88"
        reg = self.register(
            "update-flow@example.com",
            device_token="f00d" * 8,
            client=user_client,
        )
        uid = reg["user"]["id"]
        self.logout(user_client)
        self.login("update-flow@example.com", client=user_client)
        self.logout()
        self.login_admin()
        admin_uid = self.client.get("/api/auth/me").get_json()["user"]["id"]
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 2, "reason": "update-flow test"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())

        raw_after = make_gradient_png(size=(400, 300))
        raw_before = make_png(color=(150, 80, 40), size=(320, 240))
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.241"
        entry_id = None
        admin_entry_id = None
        try:
            with self.mock_kie(result_bytes=raw_after):
                r = self.enhance(
                    client=user_client,
                    raw=raw_before,
                    watermark="off",
                    device_token="f00d" * 8,
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(
                    r.get_json()["generation"]["id"], client=user_client
                )
                gid = gen["id"]
                # Second paid generation (same owner) for entry/generation
                # mismatch checks and "no existing entry" update flow.
                r = self.enhance(
                    client=user_client,
                    raw=raw_before,
                    watermark="off",
                    device_token="f00d" * 8,
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                gen2 = self.wait_generation(
                    r.get_json()["generation"]["id"], client=user_client
                )
                gen2_id = gen2["id"]

                default_edit = {
                    "label": "Original",
                    "preset_id": "original",
                    "rotation": 0,
                    "zoom": 1,
                    "tilt": 0,
                    "tilt_side": 0,
                    "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                    "out_w": 400,
                    "out_h": 300,
                }
                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json=default_edit,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "display_name": "Alice",
                        "caption": "First caption",
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                entry_id = r.get_json()["entry"]["id"]
                self.assertEqual(r.get_json()["entry"]["status"], "pending")

                # can_update + prefilled metadata are exposed to the owner only.
                info = user_client.get(
                    f"/api/generations/{gid}"
                ).get_json()["generation"]["showcase"]
                self.assertFalse(info["eligible"])
                self.assertEqual(info["status"], "pending")
                self.assertEqual(info["entry_id"], entry_id)
                self.assertTrue(info["can_update"])
                self.assertEqual(info["display_name"], "Alice")
                self.assertEqual(info["caption"], "First caption")
                admin_view = self.client.get(
                    f"/api/generations/{gid}"
                ).get_json()["generation"]["showcase"]
                self.assertEqual(admin_view["status"], "pending")
                self.assertFalse(admin_view["can_update"])
                self.assertIsNone(admin_view["display_name"])
                self.assertIsNone(admin_view["caption"])
                self.assertNotIn("submission_estimate_seconds", admin_view)

                entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
                before_path = os.path.join(entry_dir, "before.png")
                master_path = os.path.join(entry_dir, "after-master.png")
                old_edited = sorted(
                    name for name in os.listdir(entry_dir) if name.startswith("edited-")
                )
                self.assertEqual(len(old_edited), 3)
                with open(before_path, "rb") as fh:
                    stored_before = fh.read()
                with open(master_path, "rb") as fh:
                    stored_master = fh.read()
                conn = db.connect()
                try:
                    row_before = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()

                # A new draft edit does NOT unlock an update.
                new_edit = {
                    "label": "Updated",
                    "preset_id": "custom",
                    "rotation": 3,
                    "zoom": 1.05,
                    "tilt": 5,
                    "tilt_side": 9,
                    "crop": {"x": 0.05, "y": 0.05, "w": 0.9, "h": 0.9},
                    "out_w": 350,
                    "out_h": 262,
                    "export_mode": "custom",
                }
                r = user_client.post(
                    f"/api/generations/{gid}/edits",
                    json=new_edit,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                self.assertFalse(r.get_json()["edit"]["finalized"])
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "entry_id": entry_id,
                        "update": True,
                        "display_name": "Alice Updated",
                        "caption": "Second caption",
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "edit_not_finalized")
                # Failed update left the pending entry + its files untouched.
                conn = db.connect()
                try:
                    row_after_reject = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(
                    row_after_reject["edited_full_path"],
                    row_before["edited_full_path"],
                )
                self.assertEqual(
                    sorted(
                        name
                        for name in os.listdir(entry_dir)
                        if name.startswith("edited-")
                    ),
                    old_edited,
                )
                # A plain (non-update) resubmission still reports already_submitted.
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={"generation_id": gid, "consent": True},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "already_submitted")

                # Finalize, then owner errors: mismatch / missing / non-owner.
                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json=new_edit,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                # A render failure during update returns 500 and leaves the
                # existing entry row, metadata and files untouched.
                orig_render_edited = showcase_mod._render_edited_assets

                def boom_render(*args, **kwargs):
                    raise RuntimeError("simulated update render failure")

                showcase_mod._render_edited_assets = boom_render
                try:
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json={
                            "generation_id": gid,
                            "entry_id": entry_id,
                            "update": True,
                            "display_name": "Should Not Apply",
                            "caption": "Should not apply",
                            "consent": True,
                        },
                        headers=self.headers(user_client),
                    )
                    self.assertEqual(r.status_code, 500, r.get_json())
                    self.assertEqual(r.get_json()["code"], "render_failed")
                finally:
                    showcase_mod._render_edited_assets = orig_render_edited
                conn = db.connect()
                try:
                    row_failed = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(
                    row_failed["edited_full_path"], row_before["edited_full_path"]
                )
                self.assertEqual(row_failed["display_name"], "Alice")
                self.assertEqual(row_failed["caption"], "First caption")
                self.assertEqual(row_failed["status"], "pending")
                self.assertEqual(
                    sorted(
                        name
                        for name in os.listdir(entry_dir)
                        if name.startswith("edited-")
                    ),
                    old_edited,
                )
                for payload, expected_status, expected_code in (
                    (
                        {
                            "generation_id": gen2_id,
                            "entry_id": entry_id,
                            "update": True,
                            "consent": True,
                        },
                        409,
                        "entry_mismatch",
                    ),
                    (
                        {
                            "generation_id": gid,
                            "entry_id": "missing-entry",
                            "update": True,
                            "consent": True,
                        },
                        404,
                        "not_found",
                    ),
                    (
                        {
                            "generation_id": gen2_id,
                            "update": True,
                            "consent": True,
                        },
                        404,
                        "not_found",
                    ),
                ):
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json=payload,
                        headers=self.headers(user_client),
                    )
                    self.assertEqual(
                        r.status_code, expected_status, (payload, r.get_json())
                    )
                    self.assertEqual(r.get_json()["code"], expected_code)
                other = self.app.test_client()
                self.register(
                    "update-flow-other@example.com",
                    device_token="0ff0" * 8,
                    client=other,
                )
                r = other.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "entry_id": entry_id,
                        "update": True,
                        "consent": True,
                    },
                    headers=self.headers(other),
                )
                self.assertEqual(r.status_code, 404, r.get_json())
                self.assertEqual(r.get_json()["code"], "not_found")

                # Customer update by entry_id -> pending review, re-rendered
                # edited files, metadata updated, raw media untouched.
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "entry_id": entry_id,
                        "update": True,
                        "display_name": "Alice Updated",
                        "caption": "Second caption",
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                body = r.get_json()
                updated = body["entry"]
                self.assertEqual(updated["status"], "pending")
                self.assertEqual(updated["display_name"], "Alice Updated")
                self.assertEqual(updated["caption"], "Second caption")
                self.assertEqual(
                    (updated["edited"]["width"], updated["edited"]["height"]),
                    (360, 270),
                )
                self.assertIn("review", body["message"].lower())
                self.assertIn("user", body)
                with open(before_path, "rb") as fh:
                    self.assertEqual(fh.read(), stored_before)
                with open(master_path, "rb") as fh:
                    self.assertEqual(fh.read(), stored_master)
                new_edited = sorted(
                    name for name in os.listdir(entry_dir) if name.startswith("edited-")
                )
                self.assertEqual(len(new_edited), 3)
                self.assertTrue(set(new_edited).isdisjoint(set(old_edited)))
                for name in old_edited:
                    self.assertFalse(os.path.exists(os.path.join(entry_dir, name)))
                conn = db.connect()
                try:
                    row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(row["status"], "pending")
                self.assertIsNone(row["published_at"])
                self.assertIsNone(row["published_ts"])
                self.assertIsNone(row["reviewed_at"])
                self.assertIsNone(row["reviewed_ts"])
                self.assertIsNone(row["approved_by_user_id"])
                self.assertEqual(row["credit_awarded"], 0)
                self.assertIn("edited-", row["edited_full_path"])
                self.assertEqual(row["edited_width"], 360)
                self.assertEqual(row["edited_height"], 270)
                recipe = json.loads(row["edit_recipe"])
                self.assertAlmostEqual(recipe["tilt_side"], 9.0)
                self.assertNotIn("watermark", recipe)
                self.assertNotIn(
                    entry_id,
                    [item["id"] for item in anon.get("/api/showcase").get_json()["items"]],
                )
                info = user_client.get(
                    f"/api/generations/{gid}"
                ).get_json()["generation"]["showcase"]
                self.assertTrue(info["can_update"])
                self.assertEqual(info["display_name"], "Alice Updated")
                self.assertEqual(info["caption"], "Second caption")

                # Omitting entry_id (lookup by generation) and display_name/
                # caption (keep stored values) works too.
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={"generation_id": gid, "update": True, "consent": True},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                kept = r.get_json()["entry"]
                self.assertEqual(kept["status"], "pending")
                self.assertEqual(kept["display_name"], "Alice Updated")
                self.assertEqual(kept["caption"], "Second caption")

                # Admin approval publishes the updated final edit + awards once.
                r = self.client.post(
                    f"/api/admin/showcase/{entry_id}/approve",
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                award = r.get_json()["award"]
                self.assertTrue(award["quarter_awarded"])
                self.assertFalse(award["token_awarded"])
                pub_entry = next(
                    item
                    for item in anon.get("/api/showcase?limit=100").get_json()["items"]
                    if item["id"] == entry_id
                )
                self.assertTrue(pub_entry["edited"]["has_edit"])
                self.assertEqual(
                    (pub_entry["edited"]["width"], pub_entry["edited"]["height"]),
                    (360, 270),
                )
                published_url = pub_entry["edited"]["download_url"]
                r = anon.get(published_url)
                self.assertEqual(r.status_code, 200)
                published_bytes = r.data
                r.close()
                conn = db.connect()
                try:
                    row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(row["status"], "published")
                self.assertEqual(row["credit_awarded"], 1)
                self.assertEqual(row["approved_by_user_id"], admin_uid)
                me = user_client.get("/api/auth/me").get_json()["user"]
                self.assertEqual(me["showcase_quarters"], 1)
                self.assertEqual(me["showcase_approved_total"], 1)

                # Featured is an old curation flag: a customer update must
                # clear it so it cannot survive pending/re-approval.
                r = self.client.post(
                    f"/api/admin/showcase/{entry_id}/feature",
                    json={"featured": True},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertTrue(r.get_json()["entry"]["featured"])

                # Editing a live entry again -> pending + hidden; re-approval
                # does not award credit twice.
                third_edit = {
                    **new_edit,
                    "crop": {"x": 0.125, "y": 0.125, "w": 0.75, "h": 0.75},
                    "out_w": 240,
                    "out_h": 180,
                    "tilt_side": 4,
                }
                r = user_client.post(
                    f"/api/generations/{gid}/edits",
                    json=third_edit,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json=third_edit,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                # Updating a private recipe alone must not replace a published file.
                r = anon.get(published_url)
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.data, published_bytes)
                r.close()
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "entry_id": entry_id,
                        "update": True,
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(r.get_json()["entry"]["status"], "pending")
                self.assertFalse(r.get_json()["entry"]["featured"])
                self.assertEqual(
                    (
                        r.get_json()["entry"]["edited"]["width"],
                        r.get_json()["entry"]["edited"]["height"],
                    ),
                    (300, 225),
                )
                self.assertNotIn(
                    entry_id,
                    [item["id"] for item in anon.get("/api/showcase").get_json()["items"]],
                )
                conn = db.connect()
                try:
                    row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(row["featured"], 0)
                r = self.client.post(
                    f"/api/admin/showcase/{entry_id}/approve",
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertFalse(r.get_json()["award"]["quarter_awarded"])
                self.assertFalse(r.get_json()["award"]["token_awarded"])
                self.assertFalse(r.get_json()["entry"]["featured"])
                me = user_client.get("/api/auth/me").get_json()["user"]
                self.assertEqual(me["showcase_quarters"], 1)
                self.assertEqual(me["showcase_approved_total"], 1)
                info = user_client.get(
                    f"/api/generations/{gid}"
                ).get_json()["generation"]["showcase"]
                self.assertTrue(info["can_update"])
                self.assertFalse(info["eligible"])

                # Update/delete race: if the entry disappears while the slow
                # final edit is rendering, the UPDATE affects no row -> 404 and
                # the newly rendered files are cleaned up (old files remain).
                race_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
                race_old = sorted(
                    name for name in os.listdir(race_dir) if name.startswith("edited-")
                )
                orig_render_race = showcase_mod._render_edited_assets

                def render_then_delete_entry(*args, **kwargs):
                    meta = orig_render_race(*args, **kwargs)
                    race_conn = db.connect()
                    try:
                        with db.transaction(race_conn):
                            race_conn.execute(
                                "DELETE FROM showcase_entries WHERE id = ?",
                                (entry_id,),
                            )
                    finally:
                        race_conn.close()
                    return meta

                showcase_mod._render_edited_assets = render_then_delete_entry
                try:
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json={
                            "generation_id": gid,
                            "entry_id": entry_id,
                            "update": True,
                            "consent": True,
                        },
                        headers=self.headers(user_client),
                    )
                finally:
                    showcase_mod._render_edited_assets = orig_render_race
                self.assertEqual(r.status_code, 404, r.get_json())
                self.assertEqual(r.get_json()["code"], "not_found")
                self.assertEqual(
                    sorted(
                        name
                        for name in os.listdir(race_dir)
                        if name.startswith("edited-")
                    ),
                    race_old,
                )
                conn = db.connect()
                try:
                    self.assertIsNone(
                        conn.execute(
                            "SELECT id FROM showcase_entries WHERE id = ?",
                            (entry_id,),
                        ).fetchone()
                    )
                finally:
                    conn.close()
                # The row is gone (simulated race), so clean its directory
                # directly; admin delete would correctly 404.
                shutil.rmtree(race_dir, ignore_errors=True)

                # Admin's own entry: update goes live immediately, no review,
                # no credit award, published_ts bumps.
                r = self.enhance(watermark="off")
                self.assertEqual(r.status_code, 202, r.get_json())
                admin_gen = self.wait_generation(
                    r.get_json()["generation"]["id"]
                )
                self.assertEqual(admin_gen["mode"], "admin")
                admin_edit = {
                    "label": "Admin edit",
                    "preset_id": "custom",
                    "rotation": -5,
                    "zoom": 1.1,
                    "tilt": 6,
                    "tilt_side": -8,
                    "crop": {"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8},
                    "out_w": 300,
                    "out_h": 225,
                    "export_mode": "custom",
                }
                r = self.client.post(
                    f"/api/generations/{admin_gen['id']}/finalize",
                    json=admin_edit,
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                saved = r.get_json()["edit"]
                self.assertEqual((saved["out_w"], saved["out_h"]), (320, 240))
                self.assertEqual(saved["export_mode"], "max")
                r = self.client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": admin_gen["id"],
                        "display_name": "Admin Entry",
                        "caption": "Admin first",
                        "consent": True,
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                admin_entry = r.get_json()["entry"]
                admin_entry_id = admin_entry["id"]
                self.assertEqual(admin_entry["status"], "published")
                self.assertEqual(
                    (admin_entry["edited"]["width"], admin_entry["edited"]["height"]),
                    (320, 240),
                )
                conn = db.connect()
                try:
                    first_row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (admin_entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                first_published_ts = first_row["published_ts"]
                r = self.client.post(
                    f"/api/admin/showcase/{admin_entry_id}/feature",
                    json={"featured": True},
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertTrue(r.get_json()["entry"]["featured"])

                admin_edit2 = {
                    **admin_edit,
                    "rotation": 4,
                    "tilt_side": 3,
                    "crop": {"x": 0.2, "y": 0.1, "w": 0.6, "h": 0.8},
                    "out_w": 280,
                    "out_h": 210,
                }
                r = self.client.post(
                    f"/api/generations/{admin_gen['id']}/edits",
                    json=admin_edit2,
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                r = self.client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": admin_gen["id"],
                        "entry_id": admin_entry_id,
                        "update": True,
                        "display_name": "Admin Updated",
                        "caption": "Admin second",
                        "consent": True,
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "edit_not_finalized")
                r = self.client.post(
                    f"/api/generations/{admin_gen['id']}/finalize",
                    json=admin_edit2,
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                r = self.client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": admin_gen["id"],
                        "entry_id": admin_entry_id,
                        "update": True,
                        "display_name": "Admin Updated",
                        "caption": "Admin second",
                        "consent": True,
                    },
                    headers=self.headers(),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                admin_body = r.get_json()
                admin_updated = admin_body["entry"]
                self.assertEqual(admin_updated["status"], "published")
                self.assertEqual(admin_updated["display_name"], "Admin Updated")
                self.assertEqual(admin_updated["caption"], "Admin second")
                self.assertEqual(
                    (
                        admin_updated["edited"]["width"],
                        admin_updated["edited"]["height"],
                    ),
                    (240, 240),
                )
                self.assertIn("updated", admin_body["message"].lower())
                self.assertNotIn("review", admin_body["message"].lower())
                conn = db.connect()
                try:
                    row = conn.execute(
                        "SELECT * FROM showcase_entries WHERE id = ?", (admin_entry_id,)
                    ).fetchone()
                finally:
                    conn.close()
                self.assertEqual(row["status"], "published")
                self.assertIsNotNone(row["reviewed_at"])
                self.assertIsNotNone(row["reviewed_ts"])
                self.assertEqual(row["approved_by_user_id"], admin_uid)
                self.assertEqual(row["credit_awarded"], 0)
                self.assertGreater(row["published_ts"], first_published_ts)
                self.assertEqual((row["edited_width"], row["edited_height"]), (240, 240))
                recipe = json.loads(row["edit_recipe"])
                self.assertEqual((recipe["out_w"], recipe["out_h"]), (240, 240))
                self.assertEqual(recipe["export_mode"], "max")
                # Admin updates keep the featured flag (only customer updates
                # clear it); the admin branch also has no credit award.
                self.assertEqual(row["featured"], 1)
                self.assertTrue(admin_updated["featured"])
                admin_listed = anon.get("/api/showcase?limit=100").get_json()["items"]
                admin_pub = next(
                    item for item in admin_listed if item["id"] == admin_entry_id
                )
                self.assertEqual(
                    (admin_pub["edited"]["width"], admin_pub["edited"]["height"]),
                    (240, 240),
                )
                r = anon.get(admin_pub["edited"]["download_url"])
                self.assertEqual(r.status_code, 200)
                with Image.open(io.BytesIO(r.data)) as rendered:
                    self.assertEqual(rendered.size, (240, 240))
                r.close()

                # Race #2: the entry vanishes while the render is failing ->
                # still 404 (not 500), old files untouched, no partial new
                # files or recreated directory left behind.
                race_dir2 = os.path.join(config.MEDIA_DIR, "showcase", admin_entry_id)
                race_old2 = sorted(
                    name for name in os.listdir(race_dir2) if name.startswith("edited-")
                )

                def delete_entry_then_fail(*args, **kwargs):
                    race_conn = db.connect()
                    try:
                        with db.transaction(race_conn):
                            race_conn.execute(
                                "DELETE FROM showcase_entries WHERE id = ?",
                                (admin_entry_id,),
                            )
                    finally:
                        race_conn.close()
                    raise RuntimeError("simulated delete during rendering")

                showcase_mod._render_edited_assets = delete_entry_then_fail
                try:
                    r = self.client.post(
                        "/api/showcase/submissions",
                        json={
                            "generation_id": admin_gen["id"],
                            "entry_id": admin_entry_id,
                            "update": True,
                            "consent": True,
                        },
                        headers=self.headers(),
                    )
                finally:
                    showcase_mod._render_edited_assets = orig_render_race
                self.assertEqual(r.status_code, 404, r.get_json())
                self.assertEqual(r.get_json()["code"], "not_found")
                self.assertEqual(
                    sorted(
                        name
                        for name in os.listdir(race_dir2)
                        if name.startswith("edited-")
                    ),
                    race_old2,
                )
                shutil.rmtree(race_dir2, ignore_errors=True)
                admin_entry_id = None
        finally:
            try:
                self.logout()
                self.login_admin()
                for eid in (entry_id, admin_entry_id):
                    if eid:
                        try:
                            self.client.delete(
                                f"/api/admin/showcase/{eid}", headers=self.headers()
                            )
                        except Exception:
                            pass
            except Exception:
                pass
            self.logout()

    def test_showcase_submission_estimates_use_only_recent_successes_by_action(self):
        from collections import deque
        from unittest.mock import patch
        import showcase

        client = self.app.test_client()
        self.login_admin(client=client)
        rate_limit.reset_all()
        self.addCleanup(rate_limit.reset_all)
        durations = {
            action: deque(maxlen=window.maxlen)
            for action, window in showcase._submission_durations.items()
        }
        with patch.object(showcase, "_submission_durations", durations), self.mock_kie():
            response = self.enhance(client=client)
            self.assertEqual(response.status_code, 202, response.get_json())
            gid = response.get_json()["generation"]["id"]
            info = self.wait_generation(gid, client=client)["showcase"]
            self.assertEqual(info["submission_estimate_seconds"], {"create": 30, "update": 30})
            headers = self.headers(client)
            response = client.post(
                f"/api/generations/{gid}/finalize",
                json={"crop": {"x": 0, "y": 0, "w": 1, "h": 1}},
                headers=headers,
            )
            self.assertEqual(response.status_code, 200, response.get_json())

            def submit(**options):
                return client.post(
                    "/api/showcase/submissions",
                    json={"generation_id": gid, "consent": True, **options},
                    headers=headers,
                )

            # Time real create and update requests without sleeping. A rejected
            # submission must not contribute a near-zero sample.
            self.assertEqual(submit(consent=False).status_code, 400)
            with patch.object(showcase, "time", wraps=time) as clock:
                clock.perf_counter.side_effect = [100, 112, 200, 251]
                created = submit()
                self.assertEqual(created.status_code, 201, created.get_json())
                entry_id = created.get_json()["entry"]["id"]
                self.addCleanup(client.delete, f"/api/admin/showcase/{entry_id}", headers=headers)
                updated = submit(update=True, entry_id=entry_id)
                self.assertEqual(updated.status_code, 200, updated.get_json())
            self.assertEqual(submit(update=True, consent=False).status_code, 400)
            self.assertEqual(list(durations["create"]), [12])
            self.assertEqual(list(durations["update"]), [51])
            info = self.wait_generation(gid, client=client)["showcase"]
            self.assertEqual(info["submission_estimate_seconds"], {"create": 24, "update": 37})
            self.assertNotIn("submission_estimate_seconds", client.get("/api/showcase").get_data(as_text=True))

            # Old results roll off. A single unusually long request should
            # not dominate the estimate, even once the window is full.
            window = durations["create"]
            self.assertEqual(window.maxlen, 15)
            window.extend([8] * 14 + [1200])
            self.assertNotIn(12, window)
            self.assertEqual(showcase._submission_estimates_seconds(), {"create": 8, "update": 37})
            window.extend([9, 10, 11, 12, 21])
            self.assertEqual(showcase._submission_estimates_seconds()["create"], 21)

    def test_showcase_submission_uses_render_throttle_and_concurrency_gate(self):
        self.logout()
        user_client = self.app.test_client()
        user_client.environ_base["REMOTE_ADDR"] = "198.51.100.99"
        reg = self.register(
            "submission-throttle@example.com",
            device_token="9a9a" * 8,
            client=user_client,
        )
        uid = reg["user"]["id"]
        self.logout(user_client)
        self.login("submission-throttle@example.com", client=user_client)
        self.logout()
        self.login_admin()
        r = self.client.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 2, "reason": "submission throttle test"},
            headers=self.headers(),
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        rate_limit.reset_all()
        entry_id = None
        try:
            with self.mock_kie(
                result_bytes=make_png(color=(60, 120, 180), size=(400, 300))
            ):
                r = self.enhance(
                    client=user_client,
                    watermark="off",
                    device_token="9a9a" * 8,
                )
                self.assertEqual(r.status_code, 202, r.get_json())
                gen = self.wait_generation(
                    r.get_json()["generation"]["id"], client=user_client
                )
                gid = gen["id"]
                edit_payload = {
                    "label": "Original",
                    "preset_id": "original",
                    "rotation": 0,
                    "zoom": 1,
                    "tilt": 0,
                    "tilt_side": 0,
                    "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                    "out_w": 400,
                    "out_h": 300,
                    "export_mode": "max",
                }
                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json=edit_payload,
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())

                # 1) The shared render window limiter gates submissions before
                #    any work: deny via a monkeypatched allow -> 429 + Retry-After.
                orig_allow = rate_limit.render_rate_limiter.allow
                allow_keys = []

                def deny_allow(key, **kwargs):
                    allow_keys.append(key)
                    return False, 37

                rate_limit.render_rate_limiter.allow = deny_allow
                try:
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json={"generation_id": gid, "consent": True},
                        headers=self.headers(user_client),
                    )
                finally:
                    rate_limit.render_rate_limiter.allow = orig_allow
                self.assertEqual(r.status_code, 429, r.get_json())
                self.assertEqual(r.get_json()["code"], "rate_limited")
                self.assertIn("Too many edit renders", r.get_json()["error"])
                self.assertEqual(r.headers.get("Retry-After"), "37")
                self.assertEqual(allow_keys, [f"user:{uid}"])
                conn = db.connect()
                try:
                    self.assertIsNone(
                        conn.execute(
                            "SELECT id FROM showcase_entries WHERE generation_id = ?",
                            (gid,),
                        ).fetchone()
                    )
                finally:
                    conn.close()

                # 2) The shared per-user concurrency lease gates create.
                held = rate_limit.render_concurrency.try_acquire(f"user:{uid}")
                self.assertIsNotNone(held)
                try:
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json={"generation_id": gid, "consent": True},
                        headers=self.headers(user_client),
                    )
                    self.assertEqual(r.status_code, 429, r.get_json())
                    self.assertEqual(r.get_json()["code"], "rate_limited")
                    self.assertIn("already rendering", r.get_json()["error"])
                    self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
                finally:
                    held.release()
                conn = db.connect()
                try:
                    self.assertIsNone(
                        conn.execute(
                            "SELECT id FROM showcase_entries WHERE generation_id = ?",
                            (gid,),
                        ).fetchone()
                    )
                finally:
                    conn.close()

                # 3) After release, a real create works; the lease is released
                #    in finally even when the request is rejected (409 draft).
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={"generation_id": gid, "consent": True},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                entry_id = r.get_json()["entry"]["id"]
                r = user_client.post(
                    f"/api/generations/{gid}/edits",
                    json={**edit_payload, "tilt_side": 4},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 201, r.get_json())
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "entry_id": entry_id,
                        "update": True,
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 409, r.get_json())
                self.assertEqual(r.get_json()["code"], "edit_not_finalized")
                self.assertEqual(rate_limit.render_concurrency.active, 0)
                probe = rate_limit.render_concurrency.try_acquire(f"user:{uid}")
                self.assertIsNotNone(probe)
                probe.release()

                # 4) Update path shares the same gate.
                r = user_client.post(
                    f"/api/generations/{gid}/finalize",
                    json={**edit_payload, "tilt_side": 4},
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                held = rate_limit.render_concurrency.try_acquire(f"user:{uid}")
                self.assertIsNotNone(held)
                try:
                    r = user_client.post(
                        "/api/showcase/submissions",
                        json={
                            "generation_id": gid,
                            "entry_id": entry_id,
                            "update": True,
                            "consent": True,
                        },
                        headers=self.headers(user_client),
                    )
                    self.assertEqual(r.status_code, 429, r.get_json())
                    self.assertEqual(r.get_json()["code"], "rate_limited")
                    self.assertIn("already rendering", r.get_json()["error"])
                finally:
                    held.release()
                r = user_client.post(
                    "/api/showcase/submissions",
                    json={
                        "generation_id": gid,
                        "entry_id": entry_id,
                        "update": True,
                        "display_name": "Throttle Owner",
                        "consent": True,
                    },
                    headers=self.headers(user_client),
                )
                self.assertEqual(r.status_code, 200, r.get_json())
                self.assertEqual(
                    r.get_json()["entry"]["display_name"], "Throttle Owner"
                )
        finally:
            rate_limit.reset_all()
            try:
                self.logout()
                self.login_admin()
                if entry_id:
                    self.client.delete(
                        f"/api/admin/showcase/{entry_id}", headers=self.headers()
                    )
            except Exception:
                pass
            self.logout()

    def test_marketing_copy_rate_limit_concurrency_and_output_caps(self):
        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.61"
        entry_id = f"ratelimit{time.time_ns()}"
        entry_dir = os.path.join(config.MEDIA_DIR, "showcase", entry_id)
        os.makedirs(entry_dir, exist_ok=True)
        before_rel = f"showcase/{entry_id}/before.png"
        after_rel = f"showcase/{entry_id}/after.png"
        with open(os.path.join(config.MEDIA_DIR, before_rel), "wb") as fh:
            fh.write(make_png(size=(80, 60)))
        with open(os.path.join(config.MEDIA_DIR, after_rel), "wb") as fh:
            fh.write(make_png(color=(20, 100, 160), size=(80, 60)))
        ts = time.time()
        with db.db_connection() as conn:
            with db.transaction(conn):
                conn.execute(
                    """
                    INSERT INTO showcase_entries
                        (id, user_id, generation_id, status, display_name, caption,
                         featured, sort_order, is_admin,
                         before_full_path, after_full_path, after_master_path,
                         before_width, before_height, after_width, after_height,
                         created_at, created_ts, published_at, published_ts,
                         updated_at, updated_ts)
                    VALUES (?, NULL, ?, 'published', 'Rate Limit Entry', '',
                            0, 0, 1, ?, ?, ?, 80, 60, 80, 60, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        entry_id,
                        f"ratelimit-gen-{entry_id}",
                        before_rel,
                        after_rel,
                        after_rel,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                        db.now_iso(ts),
                        ts,
                    ),
                )
        anon_headers = {
            "X-CSRF-Token": anon.get("/api/auth/me").get_json()["csrf_token"]
        }
        crop = {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
        valid = {"config": {"enabled": False}}
        rate_limit.reset_all()
        try:
            # Existing 40/hour/IP window is preserved by the shared limiter.
            self.assertEqual(rate_limit.marketing_rate_limiter.limit, 40)
            self.assertEqual(rate_limit.marketing_rate_limiter.window_seconds, 3600.0)

            for out_w, out_h in ((20000, 100), (16384, 16384), (9984, 9984), (9000, 9000)):
                r = anon.post(
                    f"/api/showcase/{entry_id}/marketing-copy",
                    json={
                        "config": valid["config"],
                        "edit": {"crop": crop, "out_w": out_w, "out_h": out_h},
                    },
                    headers=anon_headers,
                )
                self.assertEqual(r.status_code, 400, r.get_json())
                self.assertEqual(r.get_json()["code"], "invalid_edit")
                self.assertIn("Output dimensions are too large", r.get_json()["error"])

            # Held per-IP slot -> 429 before any bake.
            rate_limit.marketing_rate_limiter.reset()
            rate_key = "ip:203.0.113.61"
            held = rate_limit.marketing_concurrency.try_acquire(rate_key)
            self.assertIsNotNone(held)
            try:
                r = anon.post(
                    f"/api/showcase/{entry_id}/marketing-copy",
                    json=valid,
                    headers=anon_headers,
                )
                self.assertEqual(r.status_code, 429, r.get_json())
                self.assertEqual(r.get_json()["code"], "rate_limited")
                self.assertIn("already running", r.get_json()["error"])
                self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
                r.close()
            finally:
                held.release()

            # One allowed bake, then the per-IP window returns 429.
            old_limit = rate_limit.marketing_rate_limiter.limit
            rate_limit.marketing_rate_limiter.limit = 1
            rate_limit.marketing_rate_limiter.reset()
            try:
                r = anon.post(
                    f"/api/showcase/{entry_id}/marketing-copy",
                    json=valid,
                    headers=anon_headers,
                )
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.mimetype, "image/png")
                r.close()
                r = anon.post(
                    f"/api/showcase/{entry_id}/marketing-copy",
                    json=valid,
                    headers=anon_headers,
                )
                self.assertEqual(r.status_code, 429, r.get_json())
                self.assertEqual(r.get_json()["code"], "rate_limited")
                self.assertIn("Too many marketing copies", r.get_json()["error"])
                self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
            finally:
                rate_limit.marketing_rate_limiter.limit = old_limit
        finally:
            rate_limit.reset_all()
            with db.db_connection() as conn:
                with db.transaction(conn):
                    conn.execute(
                        "DELETE FROM showcase_entries WHERE id = ?", (entry_id,)
                    )
            shutil.rmtree(entry_dir, ignore_errors=True)

    def test_heic_convert_rate_and_concurrency_limits(self):
        self.logout()
        registered = self.register("heic-limits@example.com")
        uid = registered["user"]["id"]
        rate_limit.reset_all()
        try:
            self.assertEqual(rate_limit.heic_rate_limiter.limit, 20)
            # Held per-user slot -> 429/Retry-After before reading/decoding the
            # upload (the concurrency gate now also covers the body read).
            held = rate_limit.heic_concurrency.try_acquire(f"user:{uid}")
            self.assertIsNotNone(held)
            try:
                r = self.client.post(
                    "/api/convert-heic?filename=busy.heic",
                    data=PNG_BYTES,
                    headers={
                        **self.headers(),
                        "Content-Type": "application/octet-stream",
                    },
                )
                self.assertEqual(r.status_code, 429, r.get_json())
                self.assertEqual(r.get_json()["code"], "rate_limited")
                self.assertIn("already converting", r.get_json()["error"])
                self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
            finally:
                held.release()
            # The rate window is checked before the upload is decoded, so a
            # cheap non-HEIC body proves the 429 without needing HEIC support.
            rate_limit.heic_rate_limiter.reset()
            old_limit = rate_limit.heic_rate_limiter.limit
            rate_limit.heic_rate_limiter.limit = 1
            try:
                r = self.client.post(
                    "/api/convert-heic?filename=not-heic.png",
                    data=PNG_BYTES,
                    headers={**self.headers(), "Content-Type": "application/octet-stream"},
                )
                self.assertEqual(r.status_code, 400, r.get_json())
                self.assertEqual(r.get_json()["code"], "not_heic")
                r = self.client.post(
                    "/api/convert-heic?filename=not-heic.png",
                    data=PNG_BYTES,
                    headers={**self.headers(), "Content-Type": "application/octet-stream"},
                )
                self.assertEqual(r.status_code, 429, r.get_json())
                self.assertEqual(r.get_json()["code"], "rate_limited")
                self.assertIn("Too many HEIC conversions", r.get_json()["error"])
                self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
            finally:
                rate_limit.heic_rate_limiter.limit = old_limit
        finally:
            rate_limit.reset_all()
            self.logout()

    def test_font_file_download_limits_and_cache_miss_guards(self):
        import watermark_fonts as wf

        anon = self.app.test_client()
        anon.environ_base["REMOTE_ADDR"] = "203.0.113.62"
        rate_limit.reset_all()
        try:
            # Cached/bundled font downloads share a generous per-IP window.
            old_limit = rate_limit.font_file_rate_limiter.limit
            rate_limit.font_file_rate_limiter.limit = 1
            rate_limit.font_file_rate_limiter.reset()
            try:
                r = anon.get("/api/watermark/fonts/inter/700.ttf")
                self.assertEqual(r.status_code, 200)
                self.assertGreater(len(r.data), 1024)
                r.close()
                r = anon.get("/api/watermark/fonts/inter/700.ttf")
                self.assertEqual(r.status_code, 429, r.get_data(as_text=True)[:200])
                body = r.get_json()
                self.assertEqual(body["code"], "rate_limited")
                self.assertIn("Too many font downloads", body["error"])
                self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
            finally:
                rate_limit.font_file_rate_limiter.limit = old_limit
            rate_limit.reset_all()

            # Deterministic dynamic-font cache misses; no real network calls.
            orig_meta = wf.get_font_meta
            orig_fetch = wf._http_fetch_font_bytes
            orig_cache = config.FONT_CACHE_DIR
            orig_wait = rate_limit.FONT_DOWNLOAD_WAIT_SECONDS
            cache_dir = os.path.join(TMP_DATA, f"font-limit-cache-{time.time_ns()}")
            config.FONT_CACHE_DIR = cache_dir
            wf._META_MEMORY.clear()
            with open(
                os.path.join(config.ASSETS_DIR, "fonts", "Inter-Variable.ttf"), "rb"
            ) as fh:
                ttf_bytes = fh.read()

            def fake_meta(font_id):
                return {
                    "id": font_id,
                    "family": font_id.title(),
                    "category": "sans-serif",
                    "weights": [400],
                    "variable": False,
                    "license": "OFL-1.1",
                    "builtin": False,
                    "variants": {
                        "400": {
                            "normal": {
                                "latin": {
                                    "url": {
                                        "ttf": f"https://example.test/{font_id}.ttf"
                                    }
                                }
                            }
                        }
                    },
                }

            wf.get_font_meta = fake_meta
            wf._http_fetch_font_bytes = lambda url: ttf_bytes
            try:
                # Cache misses consume the tighter budget; a cached hit does not.
                old_miss_limit = rate_limit.font_download_rate_limiter.limit
                rate_limit.font_download_rate_limiter.limit = 1
                rate_limit.font_download_rate_limiter.reset()
                try:
                    r = anon.get("/api/watermark/fonts/font-limit-one/400.ttf")
                    self.assertEqual(r.status_code, 200)
                    r.close()
                    r = anon.get("/api/watermark/fonts/font-limit-one/400.ttf")
                    self.assertEqual(r.status_code, 200)
                    r.close()
                    r = anon.get("/api/watermark/fonts/font-limit-two/400.ttf")
                    self.assertEqual(r.status_code, 429, r.get_data(as_text=True)[:200])
                    body = r.get_json()
                    self.assertEqual(body["code"], "rate_limited")
                    self.assertIn("Too many new font downloads", body["error"])
                    self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
                finally:
                    rate_limit.font_download_rate_limiter.limit = old_miss_limit
                    rate_limit.font_download_rate_limiter.reset()
                    rate_limit.font_file_rate_limiter.reset()

                # Fill every global download slot: the next uncached font is
                # busy (429 + Retry-After), and no fallback URL is attempted.
                rate_limit.FONT_DOWNLOAD_WAIT_SECONDS = 0
                leases = []
                try:
                    for index in range(
                        rate_limit.font_download_concurrency.max_concurrent
                    ):
                        lease = rate_limit.font_download_concurrency.try_acquire(
                            f"holder-{index}:400"
                        )
                        self.assertIsNotNone(lease)
                        leases.append(lease)
                    r = anon.get("/api/watermark/fonts/font-limit-busy/400.ttf")
                    self.assertEqual(r.status_code, 429, r.get_data(as_text=True)[:200])
                    body = r.get_json()
                    self.assertEqual(body["code"], "rate_limited")
                    self.assertIn("busy", body["error"].lower())
                    self.assertGreaterEqual(int(r.headers.get("Retry-After", "0")), 1)
                finally:
                    for lease in leases:
                        lease.release()
                    rate_limit.FONT_DOWNLOAD_WAIT_SECONDS = orig_wait
            finally:
                wf.get_font_meta = orig_meta
                wf._http_fetch_font_bytes = orig_fetch
                config.FONT_CACHE_DIR = orig_cache
                wf._META_MEMORY.clear()
                shutil.rmtree(cache_dir, ignore_errors=True)
        finally:
            rate_limit.reset_all()

    def test_rate_limit_primitives_are_bounded_and_thread_safe(self):
        import threading

        limiter = rate_limit.KeyedRateLimiter(limit=2, window_seconds=10, max_keys=3)
        self.assertTrue(limiter.allow("a", now=100)[0])
        self.assertTrue(limiter.allow("a", now=101)[0])
        allowed, retry = limiter.allow("a", now=102)
        self.assertFalse(allowed)
        self.assertEqual(retry, 8)  # oldest event (100) expires at 110
        self.assertTrue(limiter.allow("a", now=110)[0])

        # The key map is strictly bounded and evicts least-recently-used keys.
        bounded = rate_limit.KeyedRateLimiter(limit=5, window_seconds=60, max_keys=3)
        for index in range(10):
            self.assertTrue(bounded.allow(f"k{index}", now=1000 + index)[0])
        self.assertEqual(bounded.key_count, 3)
        self.assertTrue(bounded.allow("k0", now=1010)[0])

        disabled = rate_limit.KeyedRateLimiter(limit=0, window_seconds=60)
        for _ in range(5):
            self.assertTrue(disabled.allow("x")[0])

        # Concurrent attempts cannot exceed the configured limit.
        shared = rate_limit.KeyedRateLimiter(limit=5, window_seconds=60)
        barrier = threading.Barrier(16)
        outcomes = []
        outcomes_lock = threading.Lock()

        def worker():
            barrier.wait()
            ok, _ = shared.allow("shared")
            with outcomes_lock:
                outcomes.append(ok)

        threads = [threading.Thread(target=worker) for _ in range(16)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=5)
        self.assertEqual(outcomes.count(True), 5)
        self.assertEqual(outcomes.count(False), 11)

        # Per-key + global semaphore; release is idempotent.
        gate = rate_limit.ConcurrencyLimiter(max_concurrent=2, per_key=1)
        first = gate.try_acquire("a")
        self.assertIsNotNone(first)
        self.assertIsNone(gate.try_acquire("a"))
        second = gate.try_acquire("b")
        self.assertIsNotNone(second)
        self.assertIsNone(gate.try_acquire("c"))
        self.assertEqual(gate.active, 2)
        first.release()
        first.release()
        self.assertEqual(gate.active, 1)
        third = gate.try_acquire("c")
        self.assertIsNotNone(third)
        self.assertIsNone(gate.acquire("d", timeout=0))
        second.release()
        third.release()
        self.assertEqual(gate.active, 0)
        self.assertEqual(gate.key_count, 0)

        # A bounded wait succeeds once an active lease releases.
        wait_gate = rate_limit.ConcurrencyLimiter(max_concurrent=1, per_key=1)
        holder = wait_gate.try_acquire("holder")
        self.assertIsNotNone(holder)
        acquired = {}

        def waiter():
            acquired["lease"] = wait_gate.acquire("waiter", timeout=3.0)

        thread = threading.Thread(target=waiter)
        thread.start()
        time.sleep(0.05)
        holder.release()
        thread.join(timeout=5)
        self.assertFalse(thread.is_alive())
        self.assertIsNotNone(acquired.get("lease"))
        acquired["lease"].release()
        self.assertEqual(wait_gate.active, 0)

        self.assertEqual(rate_limit.retry_after_headers(0), {"Retry-After": "1"})
        self.assertEqual(rate_limit.retry_after_headers(2.1), {"Retry-After": "3"})
        self.assertEqual(rate_limit.retry_after_headers(None), {"Retry-After": "1"})

        # Every documented heavy-route env knob is read at import and wired
        # into the limiters (request windows and both concurrency dimensions).
        overrides = {
            "RENDER_RATE_WINDOW_SECONDS": "123.5",
            "RENDER_MAX_CONCURRENT_PER_USER": "3",
            "MARKETING_RATE_WINDOW_SECONDS": "456",
            "MARKETING_MAX_CONCURRENT_PER_IP": "4",
            "HEIC_RATE_WINDOW_SECONDS": "789",
            "HEIC_MAX_CONCURRENT_PER_USER": "5",
            "FONT_FILE_RATE_WINDOW_SECONDS": "87",
            "FONT_DOWNLOAD_RATE_WINDOW_SECONDS": "654",
        }
        probe = (
            "import json, rate_limit as r; "
            "print(json.dumps({"
            "'render_window': r.render_rate_limiter.window_seconds, "
            "'render_per_user': r.render_concurrency.per_key, "
            "'marketing_window': r.marketing_rate_limiter.window_seconds, "
            "'marketing_per_ip': r.marketing_concurrency.per_key, "
            "'heic_window': r.heic_rate_limiter.window_seconds, "
            "'heic_per_user': r.heic_concurrency.per_key, "
            "'font_file_window': r.font_file_rate_limiter.window_seconds, "
            "'font_download_window': r.font_download_rate_limiter.window_seconds"
            "}))"
        )
        env = {**os.environ, **overrides}
        result = subprocess.run(
            [sys.executable, "-c", probe],
            cwd=ROOT,
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stderr[-1000:])
        self.assertEqual(
            json.loads(result.stdout.strip().splitlines()[-1]),
            {
                "render_window": 123.5,
                "render_per_user": 3,
                "marketing_window": 456.0,
                "marketing_per_ip": 4,
                "heic_window": 789.0,
                "heic_per_user": 5,
                "font_file_window": 87.0,
                "font_download_window": 654.0,
            },
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
