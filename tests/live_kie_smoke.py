"""Opt-in live Kie.ai smoke test (spends one real generation, ~$0.09).

Run only when you explicitly want to spend one Kie Nano Banana 3 generation:

    $env:LIVE_KIE_SMOKE = "1"
    .\\venv\\Scripts\\python.exe tests\\live_kie_smoke.py

The test uses a throwaway DATA_DIR, a temporary admin account, and a fresh
customer. It uploads a real JPEG, waits for the real Kie worker to finish a
paid clean generation, verifies the stored original/result media and the local
download path, checks the signed Kie CDN URL responds, and cleans up.
Secrets are read from the repo's .env by the app config and are never printed.
"""

import io
import os
import shutil
import struct
import sys
import tempfile
import time

from PIL import Image

if os.environ.get("LIVE_KIE_SMOKE") != "1":
    print("Refusing to spend Kie credits without LIVE_KIE_SMOKE=1.", file=sys.stderr)
    sys.exit(2)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

TMP_DATA = tempfile.mkdtemp(prefix="8image-live-smoke-")
os.environ["DATA_DIR"] = TMP_DATA
os.environ["DISABLE_WORKER"] = "1"
os.environ["OPEN_BROWSER"] = "0"
os.environ["PUBLIC_BASE_URL"] = "http://127.0.0.1"
os.environ["POLL_INTERVAL_SECONDS"] = "2.0"
os.environ.pop("SMTP_HOST", None)
os.environ.pop("SMTP_FROM", None)

import requests  # noqa: E402

import app as app_module  # noqa: E402
import config  # noqa: E402
import generation  # noqa: E402

RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), "" if cond else str(detail)))
    print(("PASS " if cond else "FAIL ") + name + (f" :: {detail}" if detail and not cond else ""), flush=True)
    if not cond:
        raise AssertionError(f"{name} :: {detail}")


def csrf(client):
    return client.get("/api/auth/me").get_json()["csrf_token"]


def login(client, email, password):
    r = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"X-CSRF-Token": csrf(client)},
    )
    if r.status_code != 200:
        raise RuntimeError(f"login failed for {email}: {r.status_code} {r.get_json()}")
    return r


def make_test_jpeg():
    sample = os.path.join(ROOT, "frontend", "public", "samples", "street-before.webp")
    with Image.open(sample) as im:
        im = im.convert("RGB")
        im.thumbnail((900, 900), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=88)
        return buf.getvalue()


def png_dimensions(header_bytes):
    if not header_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return None
    if len(header_bytes) < 24:
        return None
    width, height = struct.unpack(">II", header_bytes[16:24])
    return width, height


def main():
    if not config.KIE_API_KEY:
        raise RuntimeError("KIE_API_KEY is not configured in .env")
    app = app_module.app
    app.config["TESTING"] = True
    generation.worker.start()
    started = time.time()
    try:
        customer = app.test_client()
        customer.environ_base["REMOTE_ADDR"] = "127.0.0.1"
        email = f"live-smoke-{int(started)}@example.com"
        r = customer.post(
            "/api/auth/register",
            json={
                "email": email,
                "password": "LiveSmokePass1!",
                "name": "Live Smoke",
                "device_token": "b" * 32,
            },
            headers={"X-CSRF-Token": csrf(customer)},
        )
        check("live smoke customer registered", r.status_code == 201, r.get_json())

        admin = app.test_client()
        admin.environ_base["REMOTE_ADDR"] = "127.0.0.1"
        admin_email, admin_password = config.admin_credentials()
        login(admin, admin_email, admin_password)
        uid = r.get_json()["user"]["id"]
        r = admin.post(
            f"/api/admin/users/{uid}/tokens",
            json={"delta": 1, "reason": "live Kie smoke test"},
            headers={"X-CSRF-Token": csrf(admin)},
        )
        check("live smoke customer got one paid token", r.status_code == 200, r.get_json())

        jpeg = make_test_jpeg()
        r = customer.post(
            "/api/enhance",
            data={
                "image": (io.BytesIO(jpeg), "live-smoke.jpg"),
                "watermark": "off",
                "device_token": "b" * 32,
                "idempotency_key": f"live-smoke-{started}",
            },
            headers={"X-CSRF-Token": csrf(customer)},
            content_type="multipart/form-data",
        )
        check("real Kie generation accepted", r.status_code == 202, r.get_json())
        gen_id = r.get_json()["generation"]["id"]
        check("paid token reserved before Kie call", r.get_json()["user"]["token_balance"] == 0)
        print(f"LIVE_SMOKE generation={gen_id} waiting for real Kie (this can take 1-5 minutes)...", flush=True)

        detail = None
        deadline = time.time() + 600
        last_state = None
        while time.time() < deadline:
            detail = customer.get(f"/api/generations/{gen_id}").get_json()["generation"]
            state = (detail.get("status"), detail.get("error"))
            if state != last_state:
                print(f"LIVE_SMOKE elapsed={time.time()-started:.0f}s status={state}", flush=True)
                last_state = state
            if detail.get("status") in ("success", "failed"):
                break
            time.sleep(4)
        check("real Kie generation completed", detail is not None and detail.get("status") == "success", detail)
        check("real Kie result is paid mode", detail["mode"] == "paid", detail)
        check("real Kie result is unwatermarked", detail["watermark"] is False, detail)
        check("real Kie result is available", detail["file_available"] is True, detail)
        duration = time.time() - started
        print(f"LIVE_SMOKE completed in {duration:.1f}s", flush=True)

        import db

        conn = db.connect()
        try:
            row = conn.execute("SELECT * FROM generations WHERE id = ?", (gen_id,)).fetchone()
        finally:
            conn.close()
        check("paid original path persisted", bool(row["original_media_path"]), row["original_media_path"])
        check("paid result path persisted", bool(row["result_media_path"]), row["result_media_path"])
        original_abs = os.path.join(config.MEDIA_DIR, row["original_media_path"])
        result_abs = os.path.join(config.MEDIA_DIR, row["result_media_path"])
        check("stored original exists on disk", os.path.isfile(original_abs), original_abs)
        check("stored result exists on disk", os.path.isfile(result_abs), result_abs)
        result_size = os.path.getsize(result_abs)
        check("stored result is a full-size 8K PNG (>10 MB)", result_size > 10 * 1024 * 1024, result_size)
        with open(result_abs, "rb") as fh:
            stored_header = fh.read(64)
        stored_dims = png_dimensions(stored_header)
        check(
            "stored result has 8K PNG dimensions",
            stored_dims is not None and stored_dims[0] >= 7000 and stored_dims[1] >= 6000,
            stored_dims,
        )
        print(f"LIVE_SMOKE stored result dimensions={stored_dims} size={result_size}", flush=True)
        check(
            "full-res media expires after 14 days",
            float(row["media_expires_ts"] or 0) > time.time() + 13 * 86400,
            row["media_expires_ts"],
        )

        # Local /file serving returns the stored PNG without hitting Kie again.
        file_resp = customer.get(f"/api/generations/{gen_id}/file", buffered=False)
        check("local /file returns 200", file_resp.status_code == 200, file_resp.status_code)
        check("local /file is PNG", file_resp.mimetype == "image/png", file_resp.mimetype)
        check(
            "local /file Content-Length matches stored result",
            int(file_resp.headers.get("Content-Length") or 0) == result_size,
            (file_resp.headers.get("Content-Length"), result_size),
        )
        chunks = file_resp.response
        first = next(iter(chunks), b"")
        file_resp.close()
        dims = png_dimensions(first[:64])
        check("local /file streams a valid PNG header", dims is not None, first[:24])
        check(
            "local /file PNG dimensions are 8K",
            dims is not None and dims[0] >= 7000 and dims[1] >= 6000,
            dims,
        )

        # Clean result still exposes a signed Kie CDN URL for direct fallback/download.
        source = customer.get(f"/api/generations/{gen_id}/source")
        check("source URL endpoint returns 200", source.status_code == 200, source.get_json())
        url = source.get_json().get("url", "")
        check("source URL is a signed Kie/https URL", url.startswith("http"), url[:40])
        cd = requests.get(url, stream=True, timeout=45)
        try:
            check(
                "signed Kie CDN URL responds as image/png",
                cd.status_code == 200 and cd.headers.get("Content-Type", "").startswith("image/png"),
                (cd.status_code, cd.headers.get("Content-Type")),
            )
            cd_chunk = next(cd.iter_content(4096), b"")
            check("signed Kie CDN starts with PNG bytes", cd_chunk.startswith(b"\x89PNG\r\n\x1a\n"), cd_chunk[:8])
        finally:
            cd.close()

        hist = customer.get("/api/history").get_json()
        check("history exposes the live generation", any(i["id"] == gen_id for i in hist.get("items", [])), hist.get("total"))
        check("data root has no loose image files", not any(
            name.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".heic"))
            for name in os.listdir(TMP_DATA)
        ), os.listdir(TMP_DATA))
    finally:
        generation.worker.stop()
        shutil.rmtree(TMP_DATA, ignore_errors=True)

    print(f"LIVE_KIE_SMOKE passed={len(RESULTS)} failed=0", flush=True)


if __name__ == "__main__":
    main()
