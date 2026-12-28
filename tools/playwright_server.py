"""Local UI verification server: real Flask app, temp DB, fake Kie responses.

Runs on 127.0.0.1:5555 so Playwright can exercise the production frontend build
without spending Kie credits. Seeds admin showcase entries (published) plus a
paid test user with a pending showcase submission.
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

DATA_DIR = os.path.join(ROOT, "tools", ".pw-data")
shutil.rmtree(DATA_DIR, ignore_errors=True)
os.makedirs(DATA_DIR, exist_ok=True)
os.environ["DATA_DIR"] = DATA_DIR
os.environ["DISABLE_WORKER"] = "1"
os.environ["OPEN_BROWSER"] = "0"
os.environ["POLL_INTERVAL_SECONDS"] = "0.15"

import app as app_module  # noqa: E402
import config  # noqa: E402
import db  # noqa: E402
import generation  # noqa: E402
import kie_service  # noqa: E402

SAMPLES = os.path.join(ROOT, "frontend", "public", "samples")
STATE = {"results": {}, "counter": 0}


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


def png_from_webp(name, max_dim=1600):
    path = os.path.join(SAMPLES, f"{name}-after.webp")
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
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
    generation.worker.start()
    admin_email, admin_password = config.admin_credentials()
    admin_client = app_module.app.test_client()
    admin_client.environ_base["REMOTE_ADDR"] = "127.0.0.1"
    login(admin_client, admin_email, admin_password)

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

    # Test user with paid purchase + tokens and one pending showcase submission.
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
    r = admin_client.post(
        f"/api/admin/users/{uid}/tokens",
        json={"delta": 5, "reason": "UI test tokens"},
        headers={"X-CSRF-Token": csrf(admin_client)},
    )
    if r.status_code != 200:
        raise RuntimeError("token grant failed")
    gen = make_generation(user_client, "street", "street")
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
    print("SEEDED showcase + pending user", flush=True)


def main():
    seed()
    from waitress import serve

    print("PLAYWRIGHT_SERVER_READY http://127.0.0.1:5555", flush=True)
    serve(app_module.app, host="127.0.0.1", port=5555, threads=16)


if __name__ == "__main__":
    main()
