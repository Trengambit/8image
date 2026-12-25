"""Generate 8image logo candidates with Kie.ai Nano Banana 3.

Usage: python tools/generate_logo.py
Outputs PNGs into assets/logo-candidates/ and a manifest JSON with task IDs.
"""

import json
import os
import sys
import time

import requests

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(BASE_DIR, "assets", "logo-candidates")
API_BASE = "https://api.kie.ai/api/v1"
CREATE_URL = f"{API_BASE}/jobs/createTask"
RECORD_URL = f"{API_BASE}/jobs/recordInfo"

PROMPTS = {
    "candidate-1": (
        "Premium minimalist app icon logo for a photography brand, solid pure black background. "
        "A bold, luminous orange (#f97316) infinity symbol drawn as a single thick, smooth, "
        "confident ribbon. The infinity loops double as a camera: the central crossing forms a "
        "camera lens with a clean aperture shutter ring, and inside the right loop sits a tiny "
        "minimal photo frame with mountain peaks and a sun. Flat vector style, crisp geometric "
        "edges, subtle warm orange glow, high contrast, perfectly centered, generous margins, "
        "square composition. No text, no letters, no words, no watermark, no extra objects."
    ),
    "candidate-2": (
        "Modern geometric logo mark for an AI photo enhancement app, orange on black. Solid black "
        "background. A thick continuous orange (#f97316) infinity loop integrated with a sleek "
        "camera body silhouette at the center, a circular glass lens with shutter blades, and a "
        "small rounded picture-frame icon showing mountains and a sun nested in one loop. Clean "
        "flat vector, balanced negative space, bold stroke weight, iconic and instantly readable "
        "at small sizes, centered with generous black margins. No text, no letters, no numbers, "
        "no watermark, no gradients other than subtle orange glow."
    ),
    "candidate-3": (
        "Iconic tech startup logo, orange on pure black. A symmetrical infinity symbol made of two "
        "interlocking camera aperture rings: the left ring resembles a camera lens with shutter "
        "blades, the right ring frames a minimal landscape photo with mountain peaks and a sun. "
        "Bold orange (#f97316) strokes with a subtle warm gradient, flat vector illustration, sharp "
        "clean curves, strong silhouette, centered square app icon, lots of black space around the "
        "mark. No text, no letters, no words, no watermark, no photorealism."
    ),
    "candidate-4": (
        "Bold, simple brand logo for '8image' photography app: a thick orange (#f97316) infinity "
        "loop on solid black background. The loop has a camera lens aperture at its center and a "
        "minimal photo-picture symbol (sun and mountain) inside its right lobe. Slightly rounded "
        "stroke ends, flat vector, premium, elegant, modern, iconic, high contrast, centered, "
        "square, generous padding. Absolutely no text, no typography, no watermark, no background "
        "texture or extra decoration."
    ),
}


def get_api_key():
    env_path = os.path.join(BASE_DIR, ".env")
    if os.path.exists(env_path):
        for line in open(env_path, encoding="utf-8"):
            line = line.strip()
            if line.startswith("KIE_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return os.environ.get("KIE_API_KEY", "")


def submit(api_key, prompt):
    payload = {
        "model": "nano-banana-3",
        "input": {
            "prompt": prompt,
            "aspect_ratio": "1:1",
            "resolution": "2K",
            "output_format": "png",
            "background": "opaque",
        },
    }
    resp = requests.post(
        CREATE_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=60,
    )
    data = resp.json()
    if data.get("code") != 200:
        raise RuntimeError(f"createTask failed: {data}")
    return data["data"]["taskId"]


def poll(api_key, task_id, timeout=420):
    started = time.time()
    headers = {"Authorization": f"Bearer {api_key}"}
    while time.time() - started < timeout:
        time.sleep(4)
        resp = requests.get(RECORD_URL, headers=headers, params={"taskId": task_id}, timeout=40)
        data = resp.json()
        if data.get("code") != 200:
            raise RuntimeError(f"recordInfo failed: {data}")
        task = data.get("data") or {}
        state = (task.get("state") or "").lower()
        print(f"  {task_id[:8]} {state} ({time.time() - started:.0f}s)", flush=True)
        if state == "success":
            raw = task.get("resultJson") or "{}"
            urls = json.loads(raw).get("resultUrls") or task.get("resultUrls") or []
            if not urls:
                raise RuntimeError(f"No result URLs in {data}")
            return urls[0]
        if state == "fail":
            raise RuntimeError(f"Task failed: {task.get('failMsg') or task}")
    raise TimeoutError(f"Task {task_id} timed out")


def main():
    api_key = get_api_key()
    if not api_key:
        sys.exit("KIE_API_KEY not found")
    os.makedirs(OUT_DIR, exist_ok=True)

    selected = sys.argv[1:] or list(PROMPTS)
    tasks = {}
    for name in selected:
        task_id = submit(api_key, PROMPTS[name])
        tasks[name] = {"taskId": task_id, "prompt": PROMPTS[name]}
        print(f"submitted {name}: {task_id}", flush=True)

    manifest = {}
    for name, info in tasks.items():
        print(f"polling {name}...", flush=True)
        try:
            url = poll(api_key, info["taskId"])
            img = requests.get(url, timeout=180)
            img.raise_for_status()
            path = os.path.join(OUT_DIR, f"{name}.png")
            with open(path, "wb") as f:
                f.write(img.content)
            manifest[name] = {**info, "url": url, "file": path, "ok": True}
            print(f"saved {path} ({len(img.content)} bytes)", flush=True)
        except Exception as e:
            manifest[name] = {**info, "ok": False, "error": str(e)}
            print(f"FAILED {name}: {e}", flush=True)

    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)


if __name__ == "__main__":
    main()
