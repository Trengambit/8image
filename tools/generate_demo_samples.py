"""Generate the 9 curated landing demo pairs with the locked prompt + full pipeline.

- Existing 3 pairs (street, mountain, coffee): regenerate the after with the
  locked prompt from their existing before images.
- New owner photos (buddha, valley, garden, storm): real phone photos.
- Stock portrait (already generated in the A/B run with the locked prompt) and
  car (real Unsplash photo) fill the people/car categories.
- Outputs optimized ~2000px WebP into frontend/public/samples/.
Raw 8K PNG masters are written to tools/demo_results/ (not committed).
"""
import io
import json
import os
import sys
import time

import requests
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import config  # noqa: E402
import kie_service  # noqa: E402

BASE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(BASE, "demo_results")
OUT = os.path.join(ROOT, "frontend", "public", "samples")
os.makedirs(RESULTS, exist_ok=True)
os.makedirs(OUT, exist_ok=True)
STATE_PATH = os.path.join(RESULTS, "state.json")

OWNER = r"C:\Users\h\Desktop"
ITEMS = {
    "street": os.path.join(OUT, "street-before.jpg"),
    "mountain": os.path.join(OUT, "mountain-before.jpg"),
    "coffee": os.path.join(OUT, "coffee-before.jpg"),
    "buddha": os.path.join(OWNER, r"pics\good_pics\20260403_075751.jpg"),
    "valley": os.path.join(OWNER, r"pics\good_pics\20260522_165410.jpg"),
    "garden": os.path.join(OWNER, r"pics\good_pics\20260422_090510.jpg"),
}
# Outputs from the A/B run's candidate1 (the locked prompt) reused for the
# stock portrait / car / architecture demo pairs.
PRESET_PAIRS = {
    "portrait": (
        os.path.join(BASE, "ab_prompts", "inputs", "portrait.jpg"),
        os.path.join(BASE, "ab_prompts", "results", "portrait__candidate1.png"),
    ),
    "car": (
        os.path.join(BASE, "ab_prompts", "inputs", "car.jpg"),
        os.path.join(BASE, "ab_prompts", "results", "car__candidate1.png"),
    ),
    "architecture": (
        os.path.join(BASE, "ab_prompts", "inputs", "architecture.jpg"),
        os.path.join(BASE, "ab_prompts", "results", "architecture__candidate1.png"),
    ),
}


def load_state():
    if os.path.exists(STATE_PATH):
        return json.load(open(STATE_PATH, encoding="utf-8"))
    return {"tasks": {}, "uploads": {}}


def save_state(state):
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=2)
    os.replace(tmp, STATE_PATH)


def create_task(image_url):
    payload = {
        "model": config.KIE_MODEL,
        "input": {
            "prompt": kie_service.PROMPT,
            "image_input": [image_url],
            "resolution": config.KIE_RESOLUTION,
            "output_format": config.KIE_OUTPUT_FORMAT,
            "background": config.KIE_BACKGROUND,
            "aspect_ratio": config.KIE_ASPECT_RATIO,
        },
    }
    resp = requests.post(
        kie_service.CREATE_TASK_URL,
        headers=kie_service._headers(config.KIE_API_KEY),
        json=payload,
        timeout=40,
    )
    data = resp.json()
    if data.get("code") != 200:
        raise RuntimeError(f"createTask failed: {data}")
    return data["data"]["taskId"]


def to_webp(src_path, dest_path, max_dim=2000, quality=86):
    with Image.open(src_path) as src:
        src.load()
        img = ImageOps.exif_transpose(src)
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            rgba = img.convert("RGBA")
            bg = Image.new("RGB", rgba.size, (5, 5, 5))
            bg.paste(rgba, mask=rgba.split()[-1])
            img = bg
        elif img.mode != "RGB":
            img = img.convert("RGB")
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        img.save(dest_path, "WEBP", quality=quality, method=5)
        return img.size


def main():
    state = load_state()
    tasks = state.setdefault("tasks", {})
    uploads = state.setdefault("uploads", {})

    # Create before WebPs (preserving existing jpg files) + upload missing sources.
    for name, src in ITEMS.items():
        if not os.path.isfile(src):
            raise RuntimeError(f"Missing input {name}: {src}")
        before_out = os.path.join(OUT, f"{name}-before.webp")
        if not os.path.exists(before_out):
            size = to_webp(src, before_out)
            print(f"before {name}: {size}", flush=True)
        if name not in uploads:
            raw = open(src, "rb").read()
            mime = "image/png" if raw.startswith(b"\x89PNG") else "image/jpeg"
            ext = "png" if mime == "image/png" else "jpg"
            uploads[name] = kie_service.upload_image(raw, mime, ext)
            save_state(state)
            print(f"uploaded {name}", flush=True)
            time.sleep(1)
        if not tasks.get(name, {}).get("task_id"):
            try:
                task_id = create_task(uploads[name])
                tasks[name] = {"task_id": task_id, "state": "queued", "created": time.time()}
                save_state(state)
                print(f"created {name} -> {task_id}", flush=True)
            except Exception as exc:
                print(f"create failed for {name} (will retry on next run): {exc}", flush=True)
            time.sleep(0.8)

    # Stock demo pairs from the A/B candidate1 (locked prompt) outputs.
    for name, (before_src, after_src) in PRESET_PAIRS.items():
        before_out = os.path.join(OUT, f"{name}-before.webp")
        after_out = os.path.join(OUT, f"{name}-after.webp")
        if not os.path.exists(before_out):
            to_webp(before_src, before_out)
        if not os.path.exists(after_out):
            to_webp(after_src, after_out)
        print(f"preset pair {name} ready", flush=True)

    # Poll tasks.
    pending = {
        k: v
        for k, v in tasks.items()
        if v.get("task_id") and v.get("state") not in ("success", "failed")
    }
    deadline = time.time() + 30 * 60
    while pending and time.time() < deadline:
        still = {}
        for name, entry in pending.items():
            try:
                task = kie_service.get_task(entry["task_id"])
            except Exception as exc:
                print(f"poll {name} error: {exc}", flush=True)
                still[name] = entry
                continue
            st = str(task.get("state") or "").lower()
            if st == "success":
                entry["state"] = "success"
                entry["result_url"] = kie_service.extract_result_url(task)
                print(f"SUCCESS {name}", flush=True)
                save_state(state)
            elif st == "fail":
                entry["state"] = "failed"
                entry["error"] = str(task.get("failMsg") or task.get("failCode"))
                print(f"FAILED {name}: {entry['error']}", flush=True)
                save_state(state)
            else:
                still[name] = entry
        pending = still
        if pending:
            time.sleep(5)

    # Download raw 8K PNGs and write after WebPs.
    for name, entry in tasks.items():
        if entry.get("state") != "success":
            continue
        raw_path = os.path.join(RESULTS, f"{name}-after.png")
        if not os.path.exists(raw_path):
            for attempt in range(4):
                try:
                    tmp = raw_path + ".tmp"
                    with requests.get(
                        entry["result_url"], stream=True, timeout=(30, 300)
                    ) as resp:
                        resp.raise_for_status()
                        with open(tmp, "wb") as fh:
                            for chunk in resp.iter_content(1024 * 1024):
                                if chunk:
                                    fh.write(chunk)
                    os.replace(tmp, raw_path)
                    print(
                        f"downloaded {name}: {os.path.getsize(raw_path)} bytes",
                        flush=True,
                    )
                    break
                except Exception as exc:
                    print(
                        f"download {name} attempt {attempt + 1} failed: {exc}",
                        flush=True,
                    )
                    time.sleep(4 * (attempt + 1))
            else:
                print(f"GIVING UP download {name}", flush=True)
                continue
        after_out = os.path.join(OUT, f"{name}-after.webp")
        if not os.path.exists(after_out):
            to_webp(raw_path, after_out)
            print(f"after webp {name}", flush=True)
    print("DEMO SAMPLES DONE", flush=True)


if __name__ == "__main__":
    main()
