"""One-off helper: enhance public landing sample photos through Kie.ai.

Reads candidate JPEGs from a temp folder, runs the same Nano Banana 3 prompt
used by the app, and writes web-sized before/after images to
frontend/public/samples/. Not part of the runtime app.
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests
from PIL import Image

import kie_service

SOURCE_DIR = os.path.join(os.environ.get("TEMP", "/tmp"), "8image-samples")
OUT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "public", "samples"
)
NAMES = ["street", "mountain", "coffee"]
MAX_DIM = 1600
os.makedirs(OUT_DIR, exist_ok=True)


def optimize(src_path, out_path, max_dim=MAX_DIM, quality=82):
    im = Image.open(src_path).convert("RGB")
    im.thumbnail((max_dim, max_dim), Image.LANCZOS)
    im.save(out_path, "JPEG", quality=quality, optimize=True, progressive=True)


def main():
    tasks = {}
    for name in NAMES:
        src = os.path.join(SOURCE_DIR, f"{name}.jpg")
        if not os.path.exists(src):
            print(f"missing source {src}", flush=True)
            continue
        optimize(src, os.path.join(OUT_DIR, f"{name}-before.jpg"))
        with open(src, "rb") as fh:
            url = kie_service.upload_image(fh.read(), "image/jpeg", "jpg")
        task_id = kie_service.create_task(url)
        tasks[name] = task_id
        print(f"started {name}: {task_id}", flush=True)

    deadline = time.time() + 900
    pending = dict(tasks)
    while pending and time.time() < deadline:
        time.sleep(6)
        for name, task_id in list(pending.items()):
            try:
                task = kie_service.get_task(task_id)
            except Exception as exc:  # noqa: BLE001
                print(f"{name}: poll error {exc}", flush=True)
                continue
            state = str(task.get("state", "")).lower()
            if state == "success":
                result_url = kie_service.extract_result_url(task)
                print(f"{name}: success -> {result_url}", flush=True)
                raw_path = os.path.join(SOURCE_DIR, f"{name}-after-raw.png")
                with open(raw_path, "wb") as fh:
                    fh.write(kie_service.download_result(result_url))
                optimize(raw_path, os.path.join(OUT_DIR, f"{name}-after.jpg"))
                print(f"{name}: saved optimized after ({os.path.getsize(os.path.join(OUT_DIR, f'{name}-after.jpg'))} bytes)", flush=True)
                del pending[name]
            elif state in ("fail", "failed", "error"):
                print(f"{name}: FAILED {task}", flush=True)
                del pending[name]
            else:
                print(f"{name}: {state or 'pending'}", flush=True)
    if pending:
        print(f"timed out with pending: {pending}", flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
