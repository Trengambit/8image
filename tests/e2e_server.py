"""Isolated UI E2E server with mocked Kie, email, and Stripe handoffs.

Runs on 127.0.0.1:5566 with a throwaway DATA_DIR. It is intentionally separate
from ``tools/playwright_server.py`` so the quick UI smoke checks keep their
existing seed and defaults.

It deletes ``tools/.e2e-data`` on startup, so start one fresh instance before
each full or targeted UI E2E run (and stop it before starting another). Set
``E2E_PORT`` and ``E2E_DATA_DIR`` (a disposable workspace directory) to run
isolated parallel instances; the defaults stay 5566 and ``tools/.e2e-data``.

Outgoing email is captured in ``tools/.e2e-data/outbox.json`` instead of being
sent. Stripe Checkout / Customer Portal calls return local fake URLs
(``/fake-checkout`` / ``/fake-portal``) so the UI redirect can be verified
without contacting Stripe or charging anyone.
"""

import io
import json
import os
import shutil
import sys
import tempfile
import time

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

PORT = int(os.environ.get("E2E_PORT", "5566"))
# Optional override lets parallel local runs (for example, one per frontend
# workstream) keep their throwaway servers isolated. The default is unchanged:
# the suite still wipes tools/.e2e-data on startup.
DATA_DIR = os.path.abspath(
    os.environ.get("E2E_DATA_DIR") or os.path.join(ROOT, "tools", ".e2e-data")
)
if DATA_DIR == ROOT or os.path.commonpath([DATA_DIR, ROOT]) == DATA_DIR:
    raise SystemExit("E2E_DATA_DIR must be a disposable directory inside the workspace.")
OUTBOX = os.path.join(DATA_DIR, "outbox.json")
shutil.rmtree(DATA_DIR, ignore_errors=True)
os.makedirs(DATA_DIR, exist_ok=True)
os.environ["DATA_DIR"] = DATA_DIR
os.environ["DISABLE_WORKER"] = "1"
os.environ["OPEN_BROWSER"] = "0"
os.environ["POLL_INTERVAL_SECONDS"] = "0.08"
os.environ["EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL"] = "1"
for _provider_env in (
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "X_CLIENT_ID",
    "X_CLIENT_SECRET",
    "TIKTOK_CLIENT_KEY",
    "TIKTOK_CLIENT_SECRET",
    "FACEBOOK_CLIENT_ID",
    "FACEBOOK_CLIENT_SECRET",
    "INSTAGRAM_CLIENT_ID",
    "INSTAGRAM_CLIENT_SECRET",
):
    os.environ.setdefault(_provider_env, f"e2e-{_provider_env.lower()}")

import app as app_module  # noqa: E402
import auth  # noqa: E402
import billing  # noqa: E402
import config  # noqa: E402
import db  # noqa: E402
import email_service  # noqa: E402
import generation  # noqa: E402
import kie_service  # noqa: E402
import rate_limit  # noqa: E402

SAMPLES = os.path.join(ROOT, "frontend", "public", "samples")
STATE = {"results": {}, "counter": 0, "reset_emails": 0}


class FakeStripeObj(dict):
    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError as exc:  # pragma: no cover - defensive
            raise AttributeError(name) from exc


class FakeStream:
    def __init__(self, data):
        self._data = data
        self.headers = {"Content-Length": str(len(data))}

    @property
    def content(self):
        return self._data

    def iter_content(self, chunk_size=256 * 1024):
        for i in range(0, len(self._data), chunk_size):
            yield self._data[i : i + chunk_size]

    def close(self):
        pass


def png_from_webp(name, max_dim=1600, *, full_size=False):
    path = os.path.join(SAMPLES, f"{name}-after.webp")
    with Image.open(path) as im:
        im = im.convert("RGB")
        if full_size:
            # Exercise the real pixel count in the walkthroughs. The sample
            # stands in for a provider result, without an external request.
            factor = 8192 / max(im.size)
            im = im.resize((round(im.width * factor), round(im.height * factor)), Image.Resampling.BICUBIC)
        else:
            im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="PNG", compress_level=1 if full_size else 6)
        return buf.getvalue()


def install_fake_kie():
    def fake_upload(raw, mime, ext, api_key=None):
        STATE["counter"] += 1
        return f"https://kie.test/upload-{STATE['counter']}.png"

    def fake_create(image_url, api_key=None):
        STATE["counter"] += 1
        task_id = f"fake-task-{STATE['counter']}"
        STATE["results"][task_id] = STATE["next_result"]
        return task_id

    def fake_get(task_id, api_key=None):
        return {
            "state": "success",
            "resultJson": json.dumps(
                {"resultUrls": [f"https://kie.test/results/{task_id}.png"]}
            ),
            "creditsConsumed": 18,
        }

    def fake_stream(url):
        task_id = url.rsplit("/", 1)[-1].replace(".png", "")
        return FakeStream(STATE["results"][task_id])

    def fake_download(url):
        task_id = url.rsplit("/", 1)[-1].replace(".png", "")
        return STATE["results"][task_id]

    kie_service.upload_image = fake_upload
    kie_service.create_task = fake_create
    kie_service.get_task = fake_get
    kie_service.stream_result = fake_stream
    kie_service.download_result = fake_download


def _append_outbox(entry):
    try:
        with open(OUTBOX, "r", encoding="utf-8") as fh:
            items = json.load(fh)
    except (OSError, ValueError):
        items = []
    items.append(entry)
    tmp = OUTBOX + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(items, fh, indent=2)
    os.replace(tmp, OUTBOX)


def install_fake_email():
    config.EMAIL_ENABLED = True
    config.EMAIL_VERIFICATION_REQUIRED_FOR_FREE_TRIAL = True

    def fake_verification(to_email, verify_url, expires_hours, *, include_trial=True):
        _append_outbox(
            {
                "kind": "verification",
                "to": to_email,
                "url": verify_url,
                "expires_hours": expires_hours,
                "include_trial": include_trial,
            }
        )
        return True

    def fake_reset(to_email, reset_url, expires_minutes):
        _append_outbox(
            {
                "kind": "password_reset",
                "to": to_email,
                "url": reset_url,
                "expires_minutes": expires_minutes,
            }
        )
        return True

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
        _append_outbox(
            {
                "kind": "receipt",
                "to": to_email,
                "name": name,
                "tokens": tokens,
                "amount_usd": amount_usd,
                "pack_label": pack_label,
                "purchase_id": purchase_id,
                "tax_usd": tax_usd,
                "currency": currency,
            }
        )
        return True

    def fake_generation_ready(
        to_email,
        name="",
        generation_id="",
        *,
        mode="",
        watermarked=False,
        retention_days=None,
    ):
        _append_outbox(
            {
                "kind": "generation_ready",
                "to": to_email,
                "name": name,
                "generation_id": generation_id,
                "mode": mode,
                "watermarked": watermarked,
                "retention_days": retention_days,
            }
        )
        return True

    def fake_expiry_reminder(
        to_email,
        name="",
        generation_id="",
        *,
        hours_left=48,
        retention_days=None,
    ):
        _append_outbox(
            {
                "kind": "expiry_reminder",
                "to": to_email,
                "name": name,
                "generation_id": generation_id,
                "hours_left": hours_left,
                "retention_days": retention_days,
            }
        )
        return True

    def fake_send_email(to_email, subject, text_body, html_body=None):
        _append_outbox(
            {
                "kind": "contact" if "[8image contact]" in subject else "email",
                "to": to_email,
                "subject": subject,
                "text": text_body,
                "html": html_body,
            }
        )
        return True

    def fake_send_async(fn, *args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception:
            return None

    email_service.send_verification_email = fake_verification
    email_service.send_password_reset = fake_reset
    email_service.send_purchase_receipt = fake_receipt
    email_service.send_generation_ready_email = fake_generation_ready
    email_service.send_expiry_reminder_email = fake_expiry_reminder
    email_service.send_email = fake_send_email
    email_service.send_async = fake_send_async


def install_fake_stripe():
    config.STRIPE_ENABLED = True
    config.STRIPE_SECRET_KEY = "sk_test_e2e_placeholder"
    config.STRIPE_TAX_ENABLED = False
    billing.stripe.Customer.create = lambda **kwargs: FakeStripeObj(id="cus_e2e")
    billing.stripe.checkout.Session.create = lambda **kwargs: FakeStripeObj(
        id=f"cs_e2e_{int(time.time() * 1000)}",
        url="/fake-checkout",
    )
    billing.stripe.billing_portal.Session.create = lambda **kwargs: FakeStripeObj(
        url="/fake-portal"
    )


def loosen_test_limits():
    auth.SIGNUP_LIMIT = 1000
    auth.LOGIN_FAILURE_LIMIT = 1000
    auth.LOGIN_IP_FAILURE_LIMIT = 1000
    auth.RESET_REQUEST_IP_LIMIT = 1000
    auth.RESET_REQUEST_EMAIL_LIMIT = 1000
    config.SIGNUPS_PER_IP_LIMIT = 10000
    config.SIGNUPS_PER_DEVICE_LIMIT = 10000
    config.SIGNUPS_PER_SUBNET_DAILY_LIMIT = 10000
    config.FREE_TRIAL_IP_LIMIT = 10000
    config.FREE_TRIAL_DEVICE_LIMIT = 10000
    config.FREE_TRIAL_PER_SUBNET_DAILY_LIMIT = 10000
    # The UI suite exercises many Finalize/download/submit flows with the same
    # seeded users. Submissions share the real heavy-render budget in
    # production; raise it only for this mocked, disposable test server so
    # test ordering cannot consume the 20-per-10-minute production allowance.
    rate_limit.render_rate_limiter = rate_limit.KeyedRateLimiter(
        10000, 600.0, max_keys=4096, name="render-e2e"
    )
    rate_limit.render_concurrency = rate_limit.ConcurrencyLimiter(
        64, 16, name="render-e2e"
    )
    config.DEVICE_TRIAL_BLOCK_SIGNUP = False


def csrf(client):
    return client.get("/api/auth/me").get_json()["csrf_token"]


def login(client, email, password):
    r = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"X-CSRF-Token": csrf(client)},
    )
    if r.status_code != 200:
        raise RuntimeError(f"login failed {email}: {r.status_code} {r.get_json()}")
    return r.get_json()


def make_generation(client, before_name, result_name, *, device_token="abcd" * 8):
    before_path = os.path.join(SAMPLES, f"{before_name}-before.webp")
    raw = open(before_path, "rb").read()
    STATE["next_result"] = png_from_webp(result_name)
    r = client.post(
        "/api/enhance",
        data={
            "image": (io.BytesIO(raw), f"{before_name}-before.webp"),
            "watermark": "off",
            "device_token": device_token,
            "idempotency_key": f"seed-{before_name}-{time.time_ns()}",
        },
        headers={"X-CSRF-Token": csrf(client)},
        content_type="multipart/form-data",
    )
    if r.status_code != 202:
        raise RuntimeError(f"enhance failed: {r.status_code} {r.get_json()}")
    gid = r.get_json()["generation"]["id"]
    for _ in range(150):
        g = client.get(f"/api/generations/{gid}").get_json()["generation"]
        if g["status"] == "success":
            return g
        if g["status"] == "failed":
            raise RuntimeError(f"generation failed: {g.get('error')}")
        time.sleep(0.1)
    raise RuntimeError("generation timed out")


def seed():
    install_fake_kie()
    install_fake_email()
    install_fake_stripe()
    loosen_test_limits()
    generation.worker.start()
    admin_email, admin_password = config.admin_credentials()
    admin_client = app_module.app.test_client()
    admin_client.environ_base["REMOTE_ADDR"] = "127.0.0.1"
    login(admin_client, admin_email, admin_password)

    def finalize_generation(client, gen):
        """Finalize the seeded full-frame edit before submitting to the gallery."""
        width = int(gen.get("result_width") or 1)
        height = int(gen.get("result_height") or 1)
        r = client.post(
            f"/api/generations/{gen['id']}/finalize",
            json={
                "label": "Edited",
                "preset_id": "original",
                "rotation": 0,
                "zoom": 1,
                "tilt": 0,
                "tilt_side": 0,
                "crop": {"x": 0, "y": 0, "w": 1, "h": 1},
                "export_mode": "max",
                "out_w": width,
                "out_h": height,
            },
            headers={"X-CSRF-Token": csrf(client)},
        )
        if r.status_code != 200:
            raise RuntimeError(
                f"generation finalize failed: {r.status_code} {r.get_json()}"
            )

    showcase_specs = [
        ("buddha", "Golden Buddha", "A hazy phone snap turned into a crisp travel photo.", True),
        ("valley", "Misty valley", "Flat grey haze replaced by natural depth and clean foliage.", True),
        ("garden", "Garden overlook", "Harsh midday light balanced; every leaf stays in place.", True),
        ("portrait", "Portrait", "Natural skin texture and lighting without smoothing faces.", False),
        ("car", "Sport sedan", "Richer paint, clean reflections and sharper detail.", False),
        ("architecture", "Museum facade", "Crisp geometry and cleaner light, every tile unchanged.", False),
    ]
    for before_name, display_name, caption, featured in showcase_specs:
        gen = make_generation(admin_client, before_name, before_name)
        finalize_generation(admin_client, gen)
        r = admin_client.post(
            "/api/showcase/submissions",
            json={
                "generation_id": gen["id"],
                "display_name": display_name,
                "caption": caption,
                "consent": True,
            },
            headers={"X-CSRF-Token": csrf(admin_client)},
        )
        if r.status_code != 201:
            raise RuntimeError(f"admin showcase submit failed: {r.status_code} {r.get_json()}")
        entry = r.get_json()["entry"]
        if featured:
            r = admin_client.post(
                f"/api/admin/showcase/{entry['id']}/feature",
                json={"featured": True},
                headers={"X-CSRF-Token": csrf(admin_client)},
            )
            if r.status_code != 200:
                raise RuntimeError("feature failed")

    # Paid test user with a purchase, tokens, and one pending showcase submission.
    user_client = app_module.app.test_client()
    user_client.environ_base["REMOTE_ADDR"] = "127.0.0.1"
    r = user_client.post(
        "/api/auth/register",
        json={
            "email": "pwuser@example.com",
            "password": "TestPass1!",
            "name": "Test User",
            "device_token": "abcd" * 8,
        },
        headers={"X-CSRF-Token": csrf(user_client)},
    )
    if r.status_code != 201:
        raise RuntimeError(f"register failed: {r.status_code} {r.get_json()}")
    uid = r.get_json()["user"]["id"]
    ts = time.time()
    with db.db_connection() as conn:
        conn.execute(
            """
            INSERT INTO purchases
                (user_id, stripe_session_id, pack_id, amount_cents, tokens,
                 currency, status, created_at, created_ts, paid_at, paid_ts)
            VALUES (?, 'cs_pw_seed', 'pack_10', 1000, 40, 'usd', 'paid', ?, ?, ?, ?)
            """,
            (uid, db.now_iso(ts), ts, db.now_iso(ts), ts),
        )
        conn.execute(
            "UPDATE users SET email_verified = 1, email_verified_at = ? WHERE id = ?",
            (db.now_iso(ts), uid),
        )
    r = admin_client.post(
        f"/api/admin/users/{uid}/tokens",
        json={"delta": 5, "reason": "UI test tokens"},
        headers={"X-CSRF-Token": csrf(admin_client)},
    )
    if r.status_code != 200:
        raise RuntimeError("token grant failed")
    gen = make_generation(user_client, "street", "street")
    finalize_generation(user_client, gen)
    r = user_client.post(
        "/api/showcase/submissions",
        json={
            "generation_id": gen["id"],
            "display_name": "Jamie",
            "caption": "City walk — pending review for admin UI test",
            "consent": True,
        },
        headers={"X-CSRF-Token": csrf(user_client)},
    )
    if r.status_code != 201:
        raise RuntimeError(f"pending submit failed: {r.status_code} {r.get_json()}")
    # Results generated through the UI after seeding use the orange-free
    # "valley" sample (1200x1600) so the editor's branding pixel assertions
    # (orange == branding) are unambiguous. Seeded showcase entries above keep
    # their own per-scene result images.
    STATE["next_result"] = png_from_webp(
        "valley", full_size=os.environ.get("E2E_FULL_RES_RESULT") == "1"
    )
    print("E2E_SEEDED showcase + users", flush=True)


def main():
    seed()
    from waitress import serve

    print(f"E2E_SERVER_READY http://127.0.0.1:{PORT}", flush=True)
    serve(app_module.app, host="127.0.0.1", port=PORT, threads=16)


if __name__ == "__main__":
    main()
