"""Run the real-photo prompt A/B: 6 photos x 3 prompts = 18 Kie generations.

Usage: .\\venv\\Scripts\\python.exe tools\\ab_prompts\\run_ab.py
Resumable: progress is stored in results/state.json.
"""
import io
import json
import os
import sys
import time

import requests
from PIL import Image, ImageDraw, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

import config  # noqa: E402
import kie_service  # noqa: E402

BASE = os.path.dirname(os.path.abspath(__file__))
INPUT_DIR = os.path.join(BASE, "inputs")
RESULT_DIR = os.path.join(BASE, "results")
STATE_PATH = os.path.join(RESULT_DIR, "state.json")
os.makedirs(RESULT_DIR, exist_ok=True)

PHOTOS = ["portrait", "night-street", "mountain", "car", "food", "architecture"]

CURRENT = kie_service.PROMPT

CANDIDATE_1 = """Act as a professional photo retoucher and colorist. Enhance the provided input image so it looks like it was captured with a high-end full-frame DSLR camera, without altering any of the original content.

Enhancements:
- Lighting & Shadows: Rebalance dynamic range and recover detail in shadows and highlights for a natural, balanced exposure. Add subtle, realistic depth without an HDR or over-processed look.
- Color & Tone: Apply a natural, film-like color grade. Correct dullness and color casts subtly, keeping skin tones and all colors true to life. Preserve the original time of day and mood — a night scene must stay a night scene, a sunset must stay a sunset.
- Clarity & Texture: Increase micro-contrast and fine texture (asphalt, foliage, fabric, skin) as if shot with a high-quality prime lens. Reduce digital noise and softness without oversharpening.

Camera Aesthetic:
The result should look like a photo shot on a 35mm or 50mm lens at f/5.6–f/8 with sharp focus across the frame and natural, realistic depth of field. Photorealistic and authentic.

Strict Constraints (CRITICAL):
- Do NOT add, remove, move, resize, or change any objects, people, vehicles, text, signs, logos, reflections, or background elements.
- Composition, crop, framing, rotation, perspective, geometry and depth of field must remain identical to the original image.
- Preserve people exactly: no beautification, no slimming, no skin smoothing, no reshaping, no age or expression changes. Keep facial identity, skin texture and natural imperfections.
- Preserve all existing text, signage, logos and reflections exactly as they appear.
- If the input is already well exposed and sharp, make only minimal changes; do not invent detail that is not present.
- Do NOT generate AI artifacts, plastic or painted textures, oversharpening, HDR halos, or exaggerated colors. Only use detail present in the original image.
- Only apply the global enhancements described above."""

CANDIDATE_2 = """You are a master photographer and retoucher. Make this photo look like the straight-out-of-camera result of a high-end full-frame DSLR with a prime lens, while keeping the scene completely unchanged.

Do:
- Gently expand dynamic range, lifting shadows and recovering highlights with a natural roll-off — never HDR.
- Use a subtle, true-to-life film color grade; fix dullness or color casts while keeping white balance, time of day, weather and mood faithful (night stays night).
- Add crisp but natural micro-contrast and texture, reduce noise and softness, and render details that already exist cleanly.

Do not:
- Do not crop, reframe, rotate, shift perspective, change lens compression or alter depth of field. Keep pixel geometry and framing identical.
- Do not add, remove, move, reshape or replace anything: people, faces, expressions, skin texture, bodies, objects, vehicles, text, signs, logos, reflections or background.
- Do not beautify or slim anyone and do not smooth skin.
- Do not invent detail, oversharpen, apply HDR tone mapping, or create plastic/painted/cartoonish textures.

If the image is already good, be restrained: leave it essentially the same with only subtle refinements. The output must be an indistinguishable-from-real photograph, not a digital manipulation."""

PROMPTS = {
    "current": CURRENT,
    "candidate1": CANDIDATE_1,
    "candidate2": CANDIDATE_2,
}


def load_state():
    if os.path.exists(STATE_PATH):
        with open(STATE_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)
    return {"tasks": {}}


def save_state(state):
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=2)
    os.replace(tmp, STATE_PATH)


def task_key(photo, prompt_name):
    return f"{photo}__{prompt_name}"


def create_task(image_url, prompt):
    payload = {
        "model": config.KIE_MODEL,
        "input": {
            "prompt": prompt,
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
        raise kie_service.KieError(f"createTask failed: {data.get('msg')} (code {data.get('code')})", data.get("code"))
    task_id = (data.get("data") or {}).get("taskId")
    if not task_id:
        raise kie_service.KieError("createTask missing taskId")
    return task_id


def make_display(raw, path, max_dim=1600):
    with Image.open(io.BytesIO(raw)) as src:
        img = ImageOps.exif_transpose(src)
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        if img.mode != "RGB":
            img = img.convert("RGB")
        img.save(path, "JPEG", quality=88, optimize=True)


def main():
    state = load_state()
    tasks = state["tasks"]

    # 1. Upload inputs once (per photo) and create missing tasks.
    uploaded = state.setdefault("uploads", {})
    for photo in PHOTOS:
        if photo not in uploaded:
            raw = open(os.path.join(INPUT_DIR, f"{photo}.jpg"), "rb").read()
            uploaded[photo] = kie_service.upload_image(raw, "image/jpeg", "jpg")
            save_state(state)
            print(f"uploaded {photo}", flush=True)
            time.sleep(1)

    for photo in PHOTOS:
        for prompt_name in PROMPTS:
            key = task_key(photo, prompt_name)
            entry = tasks.get(key)
            if entry and entry.get("task_id"):
                continue
            try:
                task_id = create_task(uploaded[photo], PROMPTS[prompt_name])
                tasks[key] = {
                    "photo": photo,
                    "prompt": prompt_name,
                    "task_id": task_id,
                    "state": "queued",
                    "created_at": time.time(),
                }
                save_state(state)
                print(f"created {key} -> {task_id}", flush=True)
            except Exception as exc:
                tasks[key] = {
                    "photo": photo,
                    "prompt": prompt_name,
                    "state": "error",
                    "error": str(exc),
                }
                save_state(state)
                print(f"ERROR create {key}: {exc}", flush=True)
            time.sleep(0.8)

    # 2. Poll until every task completes/fails.
    pending = [
        (key, entry)
        for key, entry in tasks.items()
        if entry.get("task_id") and entry.get("state") not in ("success", "failed", "downloaded")
    ]
    deadline = time.time() + 30 * 60
    while pending and time.time() < deadline:
        still = []
        for key, entry in pending:
            try:
                task = kie_service.get_task(entry["task_id"])
            except Exception as exc:
                print(f"poll {key} error: {exc}", flush=True)
                still.append((key, entry))
                continue
            st = str(task.get("state") or "").lower()
            if st == "success":
                url = kie_service.extract_result_url(task)
                if not url:
                    entry["state"] = "failed"
                    entry["error"] = "missing result url"
                    print(f"FAILED {key}: missing url", flush=True)
                else:
                    entry["state"] = "success"
                    entry["result_url"] = url
                    entry["credits"] = task.get("creditsConsumed")
                    print(f"SUCCESS {key}", flush=True)
                save_state(state)
            elif st == "fail":
                entry["state"] = "failed"
                entry["error"] = str(task.get("failMsg") or task.get("failCode") or "fail")
                print(f"FAILED {key}: {entry['error']}", flush=True)
                save_state(state)
            else:
                still.append((key, entry))
        pending = still
        if pending:
            time.sleep(5)

    # 3. Download raw results and build web display copies.
    for key, entry in tasks.items():
        if entry.get("state") != "success":
            continue
        raw_path = os.path.join(RESULT_DIR, f"{key}.png")
        display_path = os.path.join(RESULT_DIR, f"{key}.jpg")
        if not os.path.exists(raw_path):
            try:
                raw = kie_service.download_result(entry["result_url"])
                with open(raw_path, "wb") as fh:
                    fh.write(raw)
                entry["bytes"] = len(raw)
                with Image.open(io.BytesIO(raw)) as im:
                    entry["dimensions"] = list(im.size)
                make_display(raw, display_path)
                save_state(state)
                print(f"downloaded {key} ({len(raw)} bytes)", flush=True)
            except Exception as exc:
                print(f"download {key} error: {exc}", flush=True)
                continue
        elif not os.path.exists(display_path):
            raw = open(raw_path, "rb").read()
            make_display(raw, display_path)

    print("ALL DONE", flush=True)


if __name__ == "__main__":
    main()
