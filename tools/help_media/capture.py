#!/usr/bin/env python
"""Record the real-UI demo clips for the public /help tutorial hub.

What it does
------------
1. Builds the frontend (unless --skip-build / --base-url), starts an isolated
   mocked E2E backend (tests/e2e_server.py on :5573, throwaway DATA_DIR) so no
   production or real provider is ever touched.
2. Opens Chromium with Playwright video recording:
     - desktop clips: 1440x900, signed-in pwuser where the flow needs it;
     - phone clip:    390x844, is_mobile + has_touch (real touch events).
   Every clip is a genuine interaction with the running 8image UI.
3. Post-processes each raw WebM with Playwright's bundled ffmpeg (VP9) + Pillow:
     - frontend/public/help/<id>.webm        (VP9, muted, no audio track)
     - frontend/public/help/<id>.gif         (looping fallback)
     - frontend/public/help/<id>-poster.jpg  (static poster)
     - frontend/public/help/media-manifest.json (durations, bytes, captions)
4. Writes a capture_report.json next to this script.

Re-running
----------
    .\\venv\\Scripts\\python.exe tools\\help_media\\capture.py                # all 7 clips, fresh server
    .\\venv\\Scripts\\python.exe tools\\help_media\\capture.py --only mobile-editor,editor-desktop
    .\\venv\\Scripts\\python.exe tools\\help_media\\capture.py --list          # list clip ids

`--only` re-records just the chosen clips against an existing server for the
duration of the run (a fresh mocked server is started unless --base-url is
given, so the seeded data is always clean). Other clips in
media-manifest.json are preserved. To regenerate the written guide instead:
`node tools/help_media/export_guide.mjs`.

The per-clip chapter/timing metadata shown on the page lives in
frontend/src/pages/help/helpMedia.js; the manifest adds real durations, file
sizes and the short live-caption lines produced while recording.
Use --sync-transcripts to copy the recorded captions and times for the
completed scenes into helpMedia.js, preserving all other steps and clips.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import requests
from PIL import Image
from playwright.sync_api import sync_playwright

# Windows consoles default to cp1252; captions contain →, × and curly quotes.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"
OUT_DIR = FRONTEND / "public" / "help"
MANIFEST = OUT_DIR / "media-manifest.json"
REPORT = Path(__file__).resolve().parent / "capture_report.json"
SAMPLE = FRONTEND / "public" / "samples" / "valley-before.webp"
PW_EMAIL = "pwuser@example.com"
PW_PASSWORD = "TestPass1!"
DEFAULT_PORT = 5573
DESKTOP = {"width": 1440, "height": 900}
PHONE = {"width": 390, "height": 844}

# Order = the playlist order on the page (see DEMOS in helpMedia.js).
DEMO_ORDER = [
    "enhance-desktop",
    "editor-desktop",
    "branding-logo-edge",
    "download-history",
    "gallery-desktop",
    "mobile-editor",
    "submit-gallery",
]

# Which caption/beat lines each recording emits is defined in the rec_* functions
# below (rec.beat(...)). The same wording is mirrored in helpMedia.js's
# transcript; the manifest supplies the real timings for the live captions.
DEMO_SPECS = {
    "enhance-desktop": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": False,
        "poster_at": 12.4,
    },
    "editor-desktop": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 15.0,
    },
    "branding-logo-edge": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 24.6,
    },
    "download-history": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 14.2,
    },
    "gallery-desktop": {
        "platform": "desktop",
        "signed_in": False,
        "needs_result": False,
        "poster_at": 19.2,
    },
    "mobile-editor": {
        "platform": "phone",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 14.0,
    },
    "submit-gallery": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 12.4,
    },
}


# ───────────────────────────── ffmpeg / media ─────────────────────────────


def find_ffmpeg() -> str:
    """Playwright's bundled ffmpeg with libvpx-vp9 (1013 or newer)."""
    env = os.environ.get("HELP_FFMPEG")
    candidates = []
    if env:
        candidates.append(Path(env))
    for root in (
        os.environ.get("LOCALAPPDATA"),
        os.environ.get("HOME"),
        os.path.expanduser("~"),
    ):
        if not root:
            continue
        for base in (Path(root) / "ms-playwright", Path(root) / ".cache" / "ms-playwright"):
            candidates.extend(sorted(base.glob("ffmpeg-*/ffmpeg-win64.exe"), reverse=True))
            candidates.extend(sorted(base.glob("ffmpeg-*/ffmpeg"), reverse=True))
    for candidate in candidates:
        if not candidate.is_file():
            continue
        try:
            out = subprocess.run(
                [str(candidate), "-hide_banner", "-encoders"],
                capture_output=True,
                text=True,
                timeout=20,
            ).stdout
        except Exception:
            continue
        if "libvpx-vp9" in out:
            return str(candidate)
    raise SystemExit(
        "No Playwright ffmpeg with libvpx-vp9 found. Set HELP_FFMPEG to ffmpeg-win64.exe "
        "(see C:\\Users\\<you>\\AppData\\Local\\ms-playwright\\ffmpeg-1013\\ffmpeg-win64.exe)."
    )


def ffmpeg_run(ffmpeg: str, args: list[str]) -> None:
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", *args],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {' '.join(args[:8])}...\n{proc.stderr[-2000:]}")


def probe_media(ffmpeg: str, path: Path) -> dict:
    """Duration + dimensions from ffmpeg's banner (bundled build has no ffprobe)."""
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
    )
    text = proc.stderr or ""
    dur = 0.0
    match = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", text)
    if match:
        dur = int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3))
    dims = re.search(r"Video:.*?(\d{2,5})x(\d{2,5})", text)
    width = int(dims.group(1)) if dims else 0
    height = int(dims.group(2)) if dims else 0
    return {"duration": dur, "width": width, "height": height}


def encode_webm(ffmpeg: str, raw: Path, out: Path, platform: str) -> None:
    args = ["-i", str(raw)]
    if platform != "phone":
        args += ["-vf", "scale=1280:-2"]
    base = [
        *args,
        "-c:v",
        "libvpx-vp9",
        "-b:v",
        "0",
        "-crf",
        "35",
        "-cpu-used",
        "3",
        "-row-mt",
        "1",
        "-r",
        "24",
        "-an",
        str(out),
    ]
    try:
        ffmpeg_run(ffmpeg, base)
    except RuntimeError:
        # Older libvpx builds may lack row-mt; fall back to the minimal flags.
        ffmpeg_run(
            ffmpeg,
            [*args, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "34", "-cpu-used", "4", "-an", str(out)],
        )


def make_poster(ffmpeg: str, source: Path, out: Path, platform: str, at: float) -> None:
    tmp = out.with_suffix(".png")
    args = ["-ss", f"{max(0.0, at):.2f}", "-i", str(source)]
    if platform != "phone":
        args += ["-vf", "scale=960:-2"]
    args += ["-frames:v", "1", str(tmp)]
    ffmpeg_run(ffmpeg, args)
    if not tmp.exists() or tmp.stat().st_size == 0:
        raise RuntimeError(f"poster frame not produced at {at:.2f}s ({source.name})")
    with Image.open(tmp) as im:
        im.convert("RGB").save(out, "JPEG", quality=82, optimize=True, progressive=True)
    tmp.unlink(missing_ok=True)


def make_gif(ffmpeg: str, source: Path, out: Path, platform: str, raw_dir: Path) -> dict:
    # Deliberately small looping fallbacks: the VP9 WebM is the primary clip.
    fps = 5 if platform == "phone" else 6
    width = 220 if platform == "phone" else 420
    colors = 40 if platform == "phone" else 48
    frames_dir = raw_dir / f"{out.stem}-frames"
    shutil.rmtree(frames_dir, ignore_errors=True)
    frames_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg_run(
        ffmpeg,
        ["-i", str(source), "-vf", f"scale={width}:-2", "-r", str(fps), str(frames_dir / "f_%04d.png")],
    )
    frames = sorted(frames_dir.glob("f_*.png"))
    if not frames:
        raise RuntimeError(f"no GIF frames extracted from {source.name}")
    quantized = []
    size = (0, 0)
    for frame in frames:
        with Image.open(frame) as im:
            rgb = im.convert("RGB")
            size = rgb.size
            quantized.append(
                rgb.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
            )
    quantized[0].save(
        out,
        save_all=True,
        append_images=quantized[1:],
        duration=int(round(1000 / fps)),
        loop=0,
        optimize=True,
        disposal=2,
    )
    shutil.rmtree(frames_dir, ignore_errors=True)
    return {"width": size[0], "height": size[1], "fps": fps, "colors": colors, "frames": len(frames)}


# ───────────────────────────── server / build ─────────────────────────────


def ensure_build() -> None:
    npm = "npm.cmd" if os.name == "nt" else "npm"
    print("[capture] building frontend (npm run build)…", flush=True)
    proc = subprocess.run(
        [npm, "run", "build"],
        cwd=str(FRONTEND),
        capture_output=True,
        text=True,
        shell=(os.name == "nt"),
    )
    tail = "\n".join((proc.stdout or "").strip().splitlines()[-4:])
    if proc.returncode != 0:
        print(proc.stdout[-3000:])
        print(proc.stderr[-3000:])
        raise SystemExit("frontend build failed — fix the build before recording.")
    print(f"[capture] {tail}", flush=True)


class E2EServer:
    def __init__(self, port: int, data_dir: Path, log_path: Path):
        self.base = f"http://127.0.0.1:{port}"
        self.data_dir = data_dir
        self.log_path = log_path
        self.proc = None
        self.log = None

    def start(self):
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log = open(self.log_path, "w", encoding="utf-8")
        env = os.environ.copy()
        env["E2E_PORT"] = str(urlparse(self.base).port)
        env["E2E_DATA_DIR"] = str(self.data_dir)
        env["E2E_FULL_RES_RESULT"] = "1"
        env.pop("E2E_BASE", None)
        env["PYTHONUNBUFFERED"] = "1"
        self.proc = subprocess.Popen(
            [sys.executable, str(ROOT / "tests" / "e2e_server.py")],
            cwd=str(ROOT),
            env=env,
            stdout=self.log,
            stderr=subprocess.STDOUT,
        )
        deadline = time.time() + 150
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(
                    f"e2e server exited early (code {self.proc.returncode}). Log:\n"
                    + self.log_path.read_text(encoding="utf-8", errors="replace")[-3000:]
                )
            try:
                res = requests.get(self.base + "/api/health", timeout=2)
                if res.status_code == 200:
                    print(f"[capture] isolated E2E server ready at {self.base} (DATA_DIR {self.data_dir})", flush=True)
                    return
            except Exception:
                pass
            time.sleep(0.7)
        raise RuntimeError("timed out waiting for the isolated E2E server to seed; see " + str(self.log_path))

    def stop(self):
        proc = self.proc
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=10)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        if self.log is not None:
            try:
                self.log.close()
            except Exception:
                pass
        self.proc = None


# ───────────────────────────── browser helpers ─────────────────────────────


class Recorder:
    """Timestamps the caption beats relative to the start of the recording."""

    def __init__(self, page):
        self.page = page
        self.t0 = time.monotonic()
        self.beats: list[tuple[float, str]] = []
        self.wall_elapsed = 0.0

    def beat(self, text: str) -> None:
        offset = time.monotonic() - self.t0
        self.beats.append((offset, text))
        print(f"  +{offset:5.1f}s  {text[:78]}", flush=True)

    def finish(self) -> None:
        self.wall_elapsed = time.monotonic() - self.t0


def login_state(browser, base: str) -> dict:
    ctx = browser.new_context(viewport=DESKTOP, locale="en-US")
    page = ctx.new_page()
    page.goto(base + "/login", wait_until="domcontentloaded")
    page.locator("#auth-email").fill(PW_EMAIL)
    page.locator("#auth-password").fill(PW_PASSWORD)
    page.locator("form").get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_function("() => window.location.pathname === '/'", timeout=20000)
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=15000)
    state = ctx.storage_state()
    ctx.close()
    print("[capture] signed in seeded paid user pwuser@example.com", flush=True)
    return state


def reset_branding(ctx, base: str) -> None:
    """Clear the persisted branding profile so the next editor clip starts clean."""
    me = ctx.request.get(base + "/api/auth/me")
    if me.status != 200:
        raise RuntimeError(f"auth/me failed in setup: {me.status}")
    csrf = me.json().get("csrf_token") or ""
    res = ctx.request.put(
        base + "/api/branding",
        data=json.dumps({"config": {"enabled": False}}),
        headers={"X-CSRF-Token": csrf, "Content-Type": "application/json"},
    )
    if res.status != 200:
        raise RuntimeError(f"could not reset branding profile: {res.status} {res.text()[:200]}")


def _enhance_into_history(page):
    """Wait for the actual upload's card, never a pre-existing result."""
    with page.expect_response(
        lambda r: r.request.method == "POST" and urlparse(r.url).path == "/api/enhance",
        timeout=45000,
    ) as upload:
        page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    response = upload.value
    if not response.ok:
        raise RuntimeError(f"Enhancement request failed (HTTP {response.status})")
    generation_id = response.json()["generation"]["id"]
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=20000)
    card = page.locator(f'[data-testid="history-card"][data-generation-id="{generation_id}"]')
    card.wait_for(state="visible", timeout=20000)
    return card


def _wait_for_ready(card):
    card.get_by_test_id("history-editing-mode").wait_for(state="visible", timeout=60000)
    card.page.wait_for_function(
        """id => {
            const img = document.querySelector('[data-generation-id="' + id + '"] img');
            return img?.complete && img.naturalWidth > 0;
        }""",
        arg=card.get_attribute("data-generation-id"),
        timeout=20000,
    )


def prepare_result(browser, base: str, state: dict) -> None:
    """Create a fresh paid result through the real UI (not recorded), so the
    History clip that follows starts on a clean, newest card with a thumbnail."""
    ctx = browser.new_context(storage_state=state, viewport=DESKTOP, locale="en-US", accept_downloads=True)
    try:
        reset_branding(ctx, base)
        page = ctx.new_page()
        page.goto(base + "/", wait_until="domcontentloaded")
        page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=20000)
        page.locator('input[type="file"]').set_input_files(str(SAMPLE))
        page.get_by_text("Photo ready ✓").wait_for(timeout=15000)
        _wait_for_ready(_enhance_into_history(page))
    finally:
        ctx.close()
    print("[capture] prepared a fresh paid result for the History clip", flush=True)


def pause(page, ms: int) -> None:
    page.wait_for_timeout(ms)


def drag_range(page, selector: str, lo: float, hi: float, target: float) -> None:
    """Drag a desktop range input's thumb with the mouse (immediate on fine pointers)."""
    loc = page.locator(selector)
    loc.scroll_into_view_if_needed()
    pause(page, 180)
    box = loc.bounding_box()
    if not box:
        raise RuntimeError(f"range {selector} has no bounding box")
    current = float(loc.input_value())
    pad = 9.0

    def x_for(value: float) -> float:
        frac = (min(max(value, lo), hi) - lo) / max(1e-9, hi - lo)
        return box["x"] + pad + frac * (box["width"] - 2 * pad)

    y = box["y"] + box["height"] / 2
    page.mouse.move(x_for(current), y)
    page.mouse.down()
    page.mouse.move(x_for(target), y, steps=14)
    page.mouse.up()
    pause(page, 220)
    print(f"    range {selector}: {current:g} -> {float(loc.input_value()):g}", flush=True)


def touch_drag(page, x1: float, y1: float, x2: float, y2: float, steps: int = 12, delay: int = 18) -> None:
    """A real horizontal/vertical touch drag via CDP (touch pointer type)."""
    cdp = page.context.new_cdp_session(page)
    try:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x1, "y": y1, "id": 1}]})
        for step in range(1, steps + 1):
            cdp.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touchMove",
                    "touchPoints": [
                        {
                            "x": x1 + (x2 - x1) * step / steps,
                            "y": y1 + (y2 - y1) * step / steps,
                            "id": 1,
                        }
                    ],
                },
            )
            page.wait_for_timeout(delay)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    finally:
        cdp.detach()
    pause(page, 260)


def pinch_out(page, target) -> None:
    """Spread two real touch points inside the crop, then lift them together."""
    box = target.bounding_box()
    cx = box["x"] + box["width"] / 2
    cy = box["y"] + box["height"] / 2
    radius = min(box["width"], box["height"]) * 0.16
    cdp = page.context.new_cdp_session(page)
    try:
        for step in range(17):
            distance = radius * (1 + 0.35 * step / 16)
            cdp.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touchMove" if step else "touchStart",
                    "touchPoints": [
                        {"id": 1, "x": cx - distance, "y": cy},
                        {"id": 2, "x": cx + distance, "y": cy},
                    ],
                },
            )
            pause(page, 25)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    finally:
        cdp.detach()
    pause(page, 450)


def drag_ruler(page, selector: str, distance: int, *, touch: bool = False) -> None:
    """Move the active Adjust ruler by a relative number of CSS pixels."""
    loc = page.locator(selector)
    loc.scroll_into_view_if_needed()
    pause(page, 250)
    box = loc.bounding_box()
    if not box:
        raise RuntimeError(f"ruler {selector} has no bounding box")
    before = float(loc.input_value())
    cx = box["x"] + box["width"] / 2
    cy = box["y"] + box["height"] / 2
    if touch:
        touch_drag(page, cx, cy, cx + distance, cy, steps=16, delay=25)
    else:
        page.mouse.move(cx, cy)
        page.mouse.down()
        page.mouse.move(cx + distance, cy, steps=20)
        page.mouse.up()
    pause(page, 400)
    after = float(loc.input_value())
    if before == after:
        raise RuntimeError(f"Drag left {selector} unchanged at {before:g}")
    print(f"    ruler {selector}: {before:g} -> {after:g}", flush=True)


# ───────────────────────────── demo scenes ─────────────────────────────
# Each scene only uses real UI controls; waits are chosen so a person can
# follow the clip. Captions are emitted with rec.beat() at the right moments.


def _newest_history_card(page, base: str):
    page.goto(base + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="My photos", exact=True).wait_for(timeout=20000)
    card = page.get_by_test_id("history-card").first
    _wait_for_ready(card)
    return card


def _open_history_editor(page, base: str) -> object:
    edit_btn = _newest_history_card(page, base).get_by_test_id("history-editing-mode")
    edit_btn.scroll_into_view_if_needed()
    pause(page, 700)
    return edit_btn


def _save_photo_and_wait(page, dialog, timeout: int = 20000) -> None:
    """Confirm the edit in Finish and wait for the saved photo actions."""
    dialog.get_by_test_id("editor-finalize").click()
    dialog.get_by_test_id("editor-final-actions").wait_for(state="visible", timeout=timeout)
    pause(page, 650)


def _show_download_options(page, panel, rec: Recorder, prefix: str) -> None:
    """Demonstrate the question mark and both options without downloading them."""
    help_button = panel.get_by_role("button", name="Help for Download", exact=True)
    help_button.hover()
    page.get_by_role("tooltip").first.wait_for(state="visible", timeout=5000)
    rec.beat("Hover over or tap the ? beside Download for help.")
    pause(page, 2400)
    toggle = panel.get_by_test_id(f"{prefix}-versions-toggle")
    toggle.click()
    enhanced = panel.get_by_test_id(f"{prefix}-download-raw")
    enhanced.wait_for(state="visible", timeout=5000)
    enhanced.scroll_into_view_if_needed()
    rec.beat("Open Other versions for Original photo or Enhanced 8K.")
    pause(page, 2400)
    toggle.click()
    pause(page, 450)


def rec_enhance_desktop(page, base: str, rec: Recorder) -> None:
    page.goto(base + "/", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=20000)
    rec.beat("Open New photo to get started.")
    pause(page, 900)
    page.locator('input[type="file"]').set_input_files(str(SAMPLE))
    page.get_by_text("Photo ready ✓").wait_for(timeout=20000)
    rec.beat("Choose a photo and check the thumbnail. Change photo lets you pick a different file.")
    pause(page, 3600)
    rec.beat("Choose Enhance to 8K and wait for the upload to finish.")
    card = _enhance_into_history(page)
    pause(page, 1150)
    rec.beat("My photos opens automatically. Your photo updates when it’s ready.")
    _wait_for_ready(card)
    card.get_by_test_id("history-actions").scroll_into_view_if_needed()
    pause(page, 2000)
    rec.beat("Choose Edit, Download or Share with Community directly on the photo.")
    pause(page, 2450)
    card.get_by_role("button", name="Maximize image", exact=True).click()
    preview = page.get_by_role("dialog", name="Image preview", exact=True)
    preview.wait_for(state="visible", timeout=6000)
    rec.beat("Open the photo and choose Compare to check the enhancement.")
    pause(page, 1900)
    preview.get_by_role("button", name="Compare", exact=True).click()
    compare = page.get_by_role("dialog", name=re.compile("before and after viewer$"))
    compare.wait_for(state="visible", timeout=6000)
    pause(page, 1300)
    compare.get_by_role("button", name="Side by side", exact=True).click()
    rec.beat("Side by side shows the original and the enhancement together. Press Esc to return.")
    pause(page, 2700)
    page.keyboard.press("Escape")
    compare.wait_for(state="detached", timeout=5000)
    pause(page, 1000)


def choose_square(editor, *, touch: bool = False) -> None:
    """Check that the demo keeps the full short edge of the freshly opened photo."""
    readout = editor.get_by_test_id("editor-crop-target-dims")

    def dimensions() -> tuple[int, int]:
        # Some browsers group thousands with commas, periods or narrow spaces.
        text = readout.inner_text()
        match = re.search(r"(\d+)[×x](\d+)", re.sub(r"[,\.\s]", "", text))
        if not match:
            raise RuntimeError(f"Could not read the crop dimensions from {text!r}")
        return int(match[1]), int(match[2])

    original = dimensions()
    square = editor.get_by_test_id("editor-preset-instagram-post")
    if touch:
        square.tap()
    else:
        square.click()
    result = dimensions()
    side = min(original)
    if result != (side, side):
        raise RuntimeError(f"Expected a full-resolution square from {original}, got {result}")
    print(f"    full-resolution crop: {original} -> {result}", flush=True)


def rec_editor_desktop(page, base: str, rec: Recorder) -> None:
    edit_btn = _open_history_editor(page, base)
    rec.beat("Open My photos and choose Edit.")
    pause(page, 1000)
    edit_btn.click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=20000)
    pause(page, 1400)
    rec.beat("In Crop, choose an aspect ratio.")
    pause(page, 1700)

    choose_square(dialog)
    rec.beat("Choose Square for a 1:1 crop at full resolution.")
    pause(page, 2200)
    rec.beat("Drag the photo under the frame. Use the grid to line up your shot.")
    pause(page, 700)
    crop = dialog.get_by_test_id("editor-crop")
    cb = crop.bounding_box()
    page.mouse.move(cb["x"] + cb["width"] / 2, cb["y"] + cb["height"] / 2)
    page.mouse.down()
    page.mouse.move(cb["x"] + cb["width"] / 2 - 26, cb["y"] + cb["height"] / 2 - 16, steps=14)
    page.mouse.up()
    pause(page, 1500)

    dialog.get_by_test_id("editor-tab-adjust").click()
    pause(page, 800)
    rec.beat("In Adjust, choose Rotate and drag the ruler to straighten the photo.")
    dialog.get_by_test_id("editor-tool-rotation").click()
    pause(page, 650)
    drag_ruler(page, "#editor-rotation", 22)
    pause(page, 600)
    rec.beat("Try Vertical and Horizontal. Use the angle buttons to fine-tune.")
    for tool in ("tilt", "tilt-side"):
        dialog.get_by_test_id(f"editor-tool-{tool}").click()
        pause(page, 650)
        dialog.get_by_test_id(f"editor-{tool}-plus1").click()
        pause(page, 500)
        dialog.get_by_test_id(f"editor-{tool}-plus01").click()
        pause(page, 650)
    rec.beat("Choose Zoom and drag the ruler for a closer view.")
    dialog.get_by_test_id("editor-tool-zoom").click()
    pause(page, 650)
    drag_ruler(page, "#editor-zoom", 25)
    pause(page, 1000)

    dialog.get_by_test_id("editor-tab-branding").click()
    pause(page, 700)
    rec.beat("In Brand, add your logo. Open Layout to place it at the bottom left.")
    pause(page, 600)
    dialog.get_by_test_id("branding-add").click()
    pause(page, 950)
    dialog.get_by_test_id("branding-logo-section").locator("button").first.click()
    pause(page, 500)
    toggle = dialog.get_by_role("switch", name="Show logo with branding")
    toggle.scroll_into_view_if_needed()
    pause(page, 250)
    toggle.click()
    pause(page, 950)
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    pause(page, 500)
    quick = dialog.get_by_test_id("quick-position-2-0")
    quick.scroll_into_view_if_needed()
    pause(page, 250)
    quick.click()
    pause(page, 1300)

    dialog.get_by_test_id("editor-tab-finalize").click()
    pause(page, 850)
    rec.beat("Check the preview in Finish.")
    pause(page, 2000)
    rec.beat("Choose Save photo to confirm your edits.")
    pause(page, 550)
    _save_photo_and_wait(page, dialog)
    pause(page, 800)
    rec.beat("Choose Download. Sharing is optional.")
    pause(page, 2100)


def rec_branding_logo_edge(page, base: str, rec: Recorder) -> None:
    edit_btn = _open_history_editor(page, base)
    rec.beat("From My photos, choose Edit.")
    pause(page, 850)
    edit_btn.click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=20000)
    pause(page, 750)
    dialog.get_by_test_id("editor-tab-branding").click()
    pause(page, 650)
    rec.beat("Open Brand and click Add branding.")
    dialog.get_by_test_id("branding-add").click()
    pause(page, 1350)

    rec.beat("In Logo, turn on Show logo for the infinity mark.")
    dialog.get_by_test_id("branding-logo-section").locator("button").first.click()
    pause(page, 600)
    toggle = dialog.get_by_role("switch", name="Show logo with branding")
    toggle.scroll_into_view_if_needed()
    pause(page, 300)
    toggle.click()
    pause(page, 1250)

    rec.beat("Open Text and clear the wording to keep just the logo.")
    dialog.get_by_test_id("branding-content-section").locator("button").first.click()
    pause(page, 550)
    textarea = dialog.get_by_test_id("watermark-text")
    textarea.scroll_into_view_if_needed()
    pause(page, 250)
    textarea.click()
    page.keyboard.press("Control+A")
    page.keyboard.press("Backspace")
    page.keyboard.press("Tab")
    pause(page, 1500)
    logo_only_note = dialog.get_by_test_id("branding-logo-only-note").count()
    print(f"    logo-only note present: {logo_only_note}, text value: {textarea.input_value()!r}", flush=True)

    rec.beat("Open Layout and reduce Size to make the logo smaller.")
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    pause(page, 600)
    drag_range(page, "#watermark-scale", 0.05, 0.95, 0.24)
    pause(page, 1000)

    rec.beat("Choose the bottom left.")
    quick = dialog.get_by_test_id("quick-position-2-0")
    quick.scroll_into_view_if_needed()
    pause(page, 250)
    quick.click()
    pause(page, 900)

    overlay = dialog.get_by_test_id("branding-overlay")
    overlay.wait_for(state="visible", timeout=8000)
    stage = dialog.get_by_test_id("editor-stage")
    sb = stage.bounding_box()
    ob = overlay.bounding_box()
    rec.beat("Drag the logo until its edge touches the corner of the photo.")
    page.mouse.move(ob["x"] + ob["width"] / 2, ob["y"] + ob["height"] / 2)
    page.mouse.down()
    page.mouse.move(sb["x"] + 8, sb["y"] + sb["height"] - 8, steps=20)
    page.mouse.up()
    pause(page, 1600)

    rec.beat("Try a Background box. The whole box stays inside the photo.")
    dialog.get_by_test_id("branding-style-section").locator("button").first.click()
    pause(page, 600)
    background = dialog.get_by_test_id("watermark-background")
    background.scroll_into_view_if_needed()
    pause(page, 250)
    background.get_by_role("button", name="Black", exact=True).click()
    pause(page, 1100)
    ob = overlay.bounding_box()
    page.mouse.move(ob["x"] + ob["width"] / 2, ob["y"] + ob["height"] / 2)
    page.mouse.down()
    page.mouse.move(sb["x"] + 6, sb["y"] + sb["height"] - 6, steps=20)
    page.mouse.up()
    pause(page, 1600)

    rec.beat("Open Finish to preview the logo and choose Save photo.")
    pause(page, 700)
    dialog.get_by_test_id("editor-tab-finalize").click()
    pause(page, 900)
    _save_photo_and_wait(page, dialog)
    pause(page, 900)
    rec.beat("Only your Download includes branding.")
    pause(page, 2000)


def rec_download_history(page, base: str, rec: Recorder) -> None:
    card = _newest_history_card(page, base)
    download = card.get_by_test_id("history-download-final")
    download.scroll_into_view_if_needed()
    download.hover()
    rec.beat("Choose Download in My photos for the enhanced 8K PNG.")
    pause(page, 2200)
    with page.expect_download(timeout=90000) as info:
        download.click()
    info.value
    confirmation = page.get_by_test_id("download-success")
    confirmation.wait_for(state="visible", timeout=30000)
    rec.beat("Choose Done to return to your photo.")
    pause(page, 1900)
    confirmation.get_by_role("button", name="Done", exact=True).click()
    pause(page, 900)
    rec.beat("For the original or another version, choose Edit.")
    pause(page, 1700)
    card.get_by_test_id("history-editing-mode").click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=25000)
    pause(page, 1000)
    dialog.get_by_test_id("editor-tab-finalize").click()
    pause(page, 900)
    rec.beat("Open Finish and choose Save photo.")
    pause(page, 1500)
    _save_photo_and_wait(page, dialog)
    pause(page, 700)
    _show_download_options(page, dialog, rec, "editor")
    rec.beat("Choose Download for your saved photo, including any edits and branding.")
    pause(page, 1400)
    with page.expect_download(timeout=90000) as info:
        dialog.get_by_test_id("editor-download").click()
    info.value
    dialog.get_by_test_id("editor-success").wait_for(state="visible", timeout=45000)
    pause(page, 1100)
    rec.beat("Check the file details. Choose Keep editing to return.")
    pause(page, 2100)
    dialog.get_by_test_id("editor-success-keep-editing").click()
    pause(page, 1000)
    rec.beat("Use a tab to edit or × to close.")
    pause(page, 1700)
    dialog.get_by_role("button", name="Close editor", exact=True).click()
    dialog.wait_for(state="detached", timeout=10000)
    saved_download = card.get_by_test_id("history-download-final")
    saved_download.wait_for(state="visible", timeout=10000)
    saved_download.hover()
    rec.beat("Choose Download for another copy of your saved photo.")
    pause(page, 2600)


def rec_gallery_desktop(page, base: str, rec: Recorder) -> None:
    page.goto(base + "/showcase", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Community — real before & after results").wait_for(timeout=20000)
    card = page.locator('button[aria-label^="Open fullscreen before and after viewer"]').first
    card.wait_for(state="visible", timeout=25000)
    pause(page, 1200)
    rec.beat("Community shows the newest posts first. Look for Photo by and Copy credit on the card.")
    pause(page, 2500)
    card.scroll_into_view_if_needed()
    pause(page, 400)
    card.hover()
    pause(page, 1400)
    rec.beat("Hover to see the original photo.")
    pause(page, 900)

    card.click()
    viewer = page.locator('[role="dialog"][aria-modal="true"]').last
    viewer.wait_for(state="visible", timeout=10000)
    pause(page, 1300)
    rec.beat("Drag the handle to compare the original photo with the creator’s edit.")
    pause(page, 1500)
    slider_input = viewer.locator('input[aria-label="Reveal before and after"]')
    frame = slider_input.locator("xpath=..")
    fb = frame.bounding_box()
    y = fb["y"] + fb["height"] / 2
    page.mouse.move(fb["x"] + fb["width"] * 0.5, y)
    page.mouse.down()
    page.mouse.move(fb["x"] + fb["width"] * 0.24, y, steps=16)
    page.mouse.up()
    pause(page, 900)
    page.mouse.move(fb["x"] + fb["width"] * 0.24, y)
    page.mouse.down()
    page.mouse.move(fb["x"] + fb["width"] * 0.68, y, steps=16)
    page.mouse.up()
    pause(page, 1100)

    rec.beat("Try Before, After and Both, then choose Side by side.")
    viewer.get_by_role("tab", name="Before", exact=True).click()
    pause(page, 800)
    viewer.get_by_role("tab", name="After", exact=True).click()
    pause(page, 800)
    viewer.get_by_role("tab", name="Both", exact=True).click()
    pause(page, 700)
    viewer.get_by_role("button", name="Side by side", exact=True).click()
    pause(page, 1400)

    _show_download_options(page, viewer, rec, "showcase")
    rec.beat("Download saves the creator’s edit without branding.")
    pause(page, 1800)

    # A public download fires first, then optionally opens the "Using this photo?"
    # use-note prompt (z-[110]) above the viewer. Pick a type + note and send it.
    download_btn = viewer.get_by_test_id("showcase-download-edited")
    download_btn.scroll_into_view_if_needed()
    pause(page, 300)
    with page.expect_download(timeout=90000) as info:
        download_btn.click()
    info.value
    prompt = page.get_by_role("dialog", name="Using this photo?")
    prompt.wait_for(state="visible", timeout=10000)
    pause(page, 1100)
    rec.beat("In “Using this photo?”, send a note or skip with No thanks.")
    pause(page, 1700)
    prompt.get_by_test_id("community-use-type-personal").click()
    pause(page, 550)
    prompt.get_by_test_id("community-use-note").fill("Using it as my phone wallpaper — love the light.")
    pause(page, 500)
    prompt.get_by_test_id("community-use-submit").scroll_into_view_if_needed()
    pause(page, 350)
    prompt.get_by_test_id("community-use-submit").click()
    prompt.get_by_test_id("community-use-success").wait_for(state="visible", timeout=12000)
    pause(page, 1900)
    prompt.get_by_test_id("community-use-close").click()
    prompt.wait_for(state="detached", timeout=8000)
    pause(page, 700)

    rec.beat("Use the arrows to browse. Press Esc to return to the grid.")
    viewer.get_by_role("button", name="Next result").click()
    pause(page, 1700)
    page.keyboard.press("Escape")
    viewer.wait_for(state="detached", timeout=6000)
    pause(page, 1300)


def rec_mobile_editor(page, base: str, rec: Recorder) -> None:
    edit_btn = _open_history_editor(page, base)
    rec.beat("On a phone, open My photos and tap Edit.")
    pause(page, 900)
    edit_btn.tap()
    editor = page.get_by_role("dialog", name="Edit and crop image")
    editor.wait_for(state="visible", timeout=20000)
    pause(page, 1200)
    rec.beat("In Crop, tap Square for a full-resolution 1:1 crop.")
    pause(page, 1100)

    choose_square(editor, touch=True)
    pause(page, 1400)
    crop = editor.get_by_test_id("editor-crop")
    rec.beat("Pinch to zoom. Spread two fingers to get closer, then drag the photo under the frame.")
    pause(page, 500)
    pinch_out(page, crop)
    cb = crop.bounding_box()
    touch_drag(
        page,
        cb["x"] + cb["width"] / 2,
        cb["y"] + cb["height"] / 2,
        cb["x"] + cb["width"] / 2 - 27,
        cb["y"] + cb["height"] / 2 - 24,
        steps=16,
        delay=25,
    )
    pause(page, 700)

    rec.beat("Tap the chevron, then tap Adjust.")
    editor.get_by_test_id("editor-sheet-toggle").tap()
    pause(page, 1300)
    editor.get_by_test_id("editor-tab-adjust").tap()
    pause(page, 850)

    rec.beat("Choose Rotate and drag the ruler. Tap −0.1° to fine-tune.")
    editor.get_by_test_id("editor-tool-rotation").tap()
    pause(page, 550)
    drag_ruler(page, "#editor-rotation", 23, touch=True)
    editor.get_by_test_id("editor-rotation-minus01").tap()
    pause(page, 850)

    rec.beat("Choose Horizontal and swipe across the photo.")
    editor.get_by_test_id("editor-tool-tilt-side").tap()
    pause(page, 700)
    stage = editor.get_by_test_id("editor-stage")
    sb = stage.bounding_box()
    x, y = sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2
    touch_drag(page, x, y, x - 30, y, steps=16, delay=25)
    if float(page.locator("#editor-tilt-side").input_value()) == 0:
        raise RuntimeError("Swiping the preview did not change Horizontal")
    pause(page, 800)
    rec.beat("Choose Zoom and drag the photo to reframe it.")
    editor.get_by_test_id("editor-tool-zoom").tap()
    pause(page, 800)
    if float(page.locator("#editor-zoom").input_value()) <= 1:
        raise RuntimeError("The two-finger gesture did not zoom into the photo")
    sb = stage.bounding_box()
    x, y = sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2
    touch_drag(page, x, y, x + 24, y + 20, steps=16, delay=25)
    pause(page, 750)

    rec.beat("Tap the preview for fullscreen. Tap again to return.")
    sb = stage.bounding_box()
    page.touchscreen.tap(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2)
    pause(page, 1100)
    editor.get_by_test_id("editor-fullscreen-exit").wait_for(state="visible", timeout=6000)
    pause(page, 650)
    sb = stage.bounding_box()
    page.touchscreen.tap(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2)
    pause(page, 800)

    rec.beat("In Brand, turn on Show logo. Pick a corner in Layout, then drag the mark to the edge.")
    editor.get_by_test_id("editor-tab-branding").tap()
    pause(page, 700)
    editor.get_by_test_id("branding-add").tap()
    pause(page, 900)
    editor.get_by_test_id("branding-logo-section").locator("button").first.tap()
    pause(page, 450)
    editor.get_by_role("switch", name="Show logo with branding").tap()
    pause(page, 900)
    editor.get_by_test_id("branding-position-section").locator("button").first.tap()
    pause(page, 500)
    editor.get_by_test_id("quick-position-2-0").tap()
    pause(page, 700)
    overlay = editor.get_by_test_id("branding-overlay")
    overlay.wait_for(state="visible", timeout=8000)
    sb = stage.bounding_box()
    ob = overlay.bounding_box()
    touch_drag(page, ob["x"] + ob["width"] / 2, ob["y"] + ob["height"] / 2, sb["x"] + 14, sb["y"] + sb["height"] - 14)
    pause(page, 1200)

    rec.beat("Open Finish, review the preview and tap Save photo.")
    editor.get_by_test_id("editor-tab-finalize").tap()
    pause(page, 900)
    pause(page, 1300)
    editor.get_by_test_id("editor-finalize").tap()
    editor.get_by_test_id("editor-final-actions").wait_for(state="visible", timeout=15000)
    pause(page, 900)
    rec.beat("Tap Download for the saved photo with your edits and branding.")
    pause(page, 1700)
    with page.expect_download(timeout=90000) as info:
        editor.get_by_test_id("editor-download").tap()
    info.value
    editor.get_by_test_id("editor-success").wait_for(state="visible", timeout=45000)
    pause(page, 1200)
    rec.beat("Tap Done to close.")
    pause(page, 1900)


def _submit_and_wait(page, modal, rec: Recorder):
    with page.expect_response(
        lambda r: r.request.method == "POST" and urlparse(r.url).path == "/api/showcase/submissions",
        timeout=180000,
    ) as post:
        modal.get_by_test_id("showcase-submit").click()
        modal.wait_for(state="hidden", timeout=8000)
        progress = page.get_by_test_id("community-submission").get_by_role("progressbar")
        progress.wait_for(state="visible", timeout=8000)
        progress.scroll_into_view_if_needed()
        rec.beat("Keep this tab open. You can use the rest of 8image while your post is prepared.")
    response = post.value
    if not response.ok or response.json()["entry"]["status"] != "pending":
        raise RuntimeError(f"Expected a post pending review (HTTP {response.status})")
    page.get_by_test_id("community-submission").locator(
        '[role="progressbar"][aria-valuenow="100"]'
    ).wait_for(state="visible", timeout=10000)


def rec_submit_gallery(page, base: str, rec: Recorder) -> None:
    card = _newest_history_card(page, base)
    share = card.get_by_test_id("history-share")
    share.scroll_into_view_if_needed()
    share.hover()
    rec.beat("Open My photos and choose Share with Community on the photo.")
    pause(page, 2200)
    share.click()
    modal = page.get_by_role("dialog", name="Share with Community")
    modal.wait_for(state="visible", timeout=10000)
    pause(page, 1400)
    rec.beat("On approval, the original, enhanced 8K and unbranded edit become public.")
    pause(page, 2000)

    consent = modal.locator("#showcase-consent")
    consent.scroll_into_view_if_needed()
    pause(page, 300)
    consent.click()
    pause(page, 650)
    modal.locator('input[placeholder="e.g. Alex R."]').fill("Alex R.")
    pause(page, 350)
    modal.locator('textarea[placeholder^="Tell viewers"]').fill("Valley walk — softer haze, cleaner greens.")
    pause(page, 350)
    rec.beat("Confirm consent and submit.")
    pause(page, 1300)

    _submit_and_wait(page, modal, rec)
    card.get_by_text("Community: pending review", exact=True).wait_for(timeout=10000)
    rec.beat("An admin reviews each customer post. Four approved posts earn one token.")
    pause(page, 3100)
    update_btn = card.get_by_test_id("history-share")
    update_btn.scroll_into_view_if_needed()
    update_btn.hover()
    rec.beat("Choose Update Community post on the same photo.")
    pause(page, 2200)
    update_btn.click()
    modal2 = page.get_by_role("dialog", name="Update Community post")
    modal2.wait_for(state="visible", timeout=10000)
    pause(page, 1500)
    rec.beat("Change your caption, confirm the terms and send the update for review.")
    pause(page, 1600)
    caption = modal2.locator('textarea[placeholder^="Tell viewers"]')
    caption.click()
    page.keyboard.press("Control+A")
    caption.fill("Valley walk — softer haze, cleaner greens. Updated edit.")
    pause(page, 500)
    consent2 = modal2.locator("#showcase-consent")
    consent2.scroll_into_view_if_needed()
    pause(page, 250)
    consent2.click()
    pause(page, 550)
    _submit_and_wait(page, modal2, rec)
    card.get_by_text("Community: pending review", exact=True).wait_for(timeout=10000)
    rec.beat("Updates stay hidden during review and earn no extra credit.")
    pause(page, 2900)


SCENES = {
    "enhance-desktop": rec_enhance_desktop,
    "editor-desktop": rec_editor_desktop,
    "branding-logo-edge": rec_branding_logo_edge,
    "download-history": rec_download_history,
    "gallery-desktop": rec_gallery_desktop,
    "mobile-editor": rec_mobile_editor,
    "submit-gallery": rec_submit_gallery,
}


# ───────────────────────────── recording / post ─────────────────────────────


def record_demo(browser, base: str, state: dict | None, demo_id: str, raw_dir: Path) -> tuple[Path, Recorder]:
    spec = DEMO_SPECS[demo_id]
    platform = spec["platform"]
    viewport = PHONE if platform == "phone" else DESKTOP
    mobile = platform == "phone"
    video_dir = raw_dir / f"{demo_id}-video"
    shutil.rmtree(video_dir, ignore_errors=True)
    video_dir.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(
        viewport=viewport,
        is_mobile=mobile,
        has_touch=mobile,
        device_scale_factor=1,
        locale="en-US",
        accept_downloads=True,
        storage_state=state if spec["signed_in"] and state else None,
        record_video_dir=str(video_dir),
        record_video_size=viewport,
    )
    page = ctx.new_page()
    rec = Recorder(page)
    print(f"\n[capture] recording {demo_id} ({platform}, {viewport['width']}x{viewport['height']})…", flush=True)
    try:
        SCENES[demo_id](page, base, rec)
    finally:
        rec.finish()
        video = page.video
        try:
            ctx.close()
        finally:
            raw_path = Path(video.path())
            target = raw_dir / f"{demo_id}-raw.webm"
            shutil.copy2(raw_path, target)
    print(f"[capture] raw {target.name}: {target.stat().st_size / 1024 / 1024:.1f} MB, wall {rec.wall_elapsed:.1f}s", flush=True)
    return target, rec


def build_captions(beats: list[tuple[float, str]], wall_elapsed: float, raw_duration: float) -> list[dict]:
    """Align wall-clock beats to the video timeline using the measured drift."""
    shift = raw_duration - wall_elapsed
    parsed = []
    for offset, text in beats:
        start = max(0.0, offset + shift)
        parsed.append([start, text])
    if parsed:
        parsed[0][0] = 0.0
    clean: list[dict] = []
    for start, text in parsed:
        start = min(max(start, 0.0), max(0.0, raw_duration - 0.25))
        start = round(start, 2)
        if clean and start <= clean[-1]["start"]:
            start = round(clean[-1]["start"] + 0.15, 2)
        if start < raw_duration - 0.12:
            clean.append({"start": start, "text": text})
    for index, item in enumerate(clean):
        item["end"] = round(clean[index + 1]["start"] if index + 1 < len(clean) else raw_duration, 2)
    return clean


def load_manifest() -> dict:
    if MANIFEST.exists():
        try:
            return json.loads(MANIFEST.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"generatedAt": None, "demos": {}}


def sync_transcripts(manifest: dict, completed: list[str]) -> None:
    """Update only the selected recordings' duration and transcript fields."""
    def clock(value: float) -> str:
        mins, secs = divmod(int(value + 0.5), 60)  # Match JS Math.round.
        return f"{mins}:{secs:02}"

    source = FRONTEND / "src" / "pages" / "help" / "helpMedia.js"
    raw = source.read_bytes()
    text = raw.decode("utf-8").replace("\r\n", "\n")
    for demo_id in completed:
        clip = manifest["demos"][demo_id]
        marker = f'    id: "{demo_id}",\n'
        if text.count(marker) != 1 or not clip["captions"]:
            raise ValueError(f"Missing unique demo or recording for {demo_id}")
        start = text.index(marker)
        end = text.index("\n  },", start)
        part = text[start:end]
        duration = clock(clip["durationSec"])
        part, count = re.subn(r'(?m)^    duration: "[0-9]+:[0-9]+",$', f'    duration: "{duration}",', part)
        if count != 1 or part.count("    transcript: [\n") != 1:
            raise ValueError(f"Check the metadata format for {demo_id}")
        lines = [
            f'      {{ at: "{clock(cue["start"])}", text: {json.dumps(cue["text"], ensure_ascii=False)} }},'
            for cue in clip["captions"]
        ]
        first = part.index("    transcript: [\n") + len("    transcript: [\n")
        last = part.index("\n    ],", first)
        part = part[:first] + "\n".join(lines) + part[last:]
        text = text[:start] + part + text[end:]
    if b"\r\n" in raw:
        text = text.replace("\n", "\r\n")
    source.write_bytes(text.encode("utf-8"))


def postprocess(demo_id: str, raw_path: Path, rec: Recorder, raw_dir: Path, out_dir: Path, ffmpeg: str, want_gif: bool) -> dict:
    spec = DEMO_SPECS[demo_id]
    platform = spec["platform"]
    raw_info = probe_media(ffmpeg, raw_path)
    if raw_info["duration"] <= 0:
        raise RuntimeError(f"could not read raw duration for {demo_id}")
    captions = build_captions(rec.beats, rec.wall_elapsed, raw_info["duration"])
    print(
        f"  raw {raw_info['duration']:.1f}s / wall {rec.wall_elapsed:.1f}s (drift {raw_info['duration'] - rec.wall_elapsed:+.2f}s), {len(captions)} captions",
        flush=True,
    )

    webm_path = out_dir / f"{demo_id}.webm"
    encode_webm(ffmpeg, raw_path, webm_path, platform)
    info = probe_media(ffmpeg, webm_path)
    if info["duration"] <= 0:
        raise RuntimeError(f"could not read encoded duration for {demo_id}")

    poster_at = min(spec["poster_at"], max(0.1, info["duration"] - 0.4))
    poster_path = out_dir / f"{demo_id}-poster.jpg"
    make_poster(ffmpeg, webm_path, poster_path, platform, poster_at)

    gif_path = out_dir / f"{demo_id}.gif"
    gif_info = {"width": 0, "height": 0}
    if want_gif:
        gif_info = make_gif(ffmpeg, webm_path, gif_path, platform, raw_dir)
    elif gif_path.exists():
        gif_path.unlink()

    entry = {
        "title": demo_id,
        "platform": platform,
        "durationSec": round(info["duration"], 2),
        "width": info["width"],
        "height": info["height"],
        "webm": webm_path.name,
        "webmBytes": webm_path.stat().st_size,
        "poster": poster_path.name,
        "posterBytes": poster_path.stat().st_size,
        "posterAtSec": round(poster_at, 2),
        "gif": gif_path.name if want_gif else None,
        "gifBytes": gif_path.stat().st_size if want_gif and gif_path.exists() else 0,
        "gifWidth": gif_info.get("width", 0),
        "gifHeight": gif_info.get("height", 0),
        "gifFps": gif_info.get("fps"),
        "gifColors": gif_info.get("colors"),
        "capturedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "captions": captions,
        "rawDurationSec": round(raw_info["duration"], 2),
    }
    print(
        f"  wrote {webm_path.name} {entry['webmBytes']/1024/1024:.2f} MB · "
        f"gif {entry['gifBytes']/1024/1024:.2f} MB · poster {entry['posterBytes']/1024:.0f} KB · "
        f"duration {entry['durationSec']:.1f}s",
        flush=True,
    )
    return entry


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", default="", help="comma-separated demo ids (default: all)")
    parser.add_argument("--list", action="store_true", help="list clip ids and exit")
    parser.add_argument("--base-url", default="", help="use an already-running server instead of starting one")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--data-dir", default="", help="isolated DATA_DIR for the E2E server (default: %%TEMP%%/8image-help-capture/data)")
    parser.add_argument("--raw-dir", default="", help="where raw recordings/frames go (default: %%TEMP%%/8image-help-capture/raw)")
    parser.add_argument("--skip-build", action="store_true", help="do not run npm run build before recording")
    parser.add_argument("--no-gif", action="store_true", help="skip GIF fallbacks (WebM + poster only)")
    parser.add_argument("--sync-transcripts", action="store_true", help="sync successful clips’ durations and captions to helpMedia.js")
    parser.add_argument("--keep-server", action="store_true", help="leave a self-started E2E server running (debug only)")
    args = parser.parse_args()

    if args.list:
        print("\n".join(DEMO_ORDER))
        return

    only = [item.strip() for item in args.only.split(",") if item.strip()]
    unknown = [item for item in only if item not in DEMO_ORDER]
    if unknown:
        raise SystemExit(f"unknown clip id(s): {', '.join(unknown)} — choose from {', '.join(DEMO_ORDER)}")
    selected = only or list(DEMO_ORDER)

    base = (args.base_url or f"http://127.0.0.1:{args.port}").rstrip("/")
    host = (urlparse(base).hostname or "").lower()
    if host not in {"127.0.0.1", "localhost", "::1"}:
        raise SystemExit("Refusing to record against a non-loopback base URL. Use the isolated E2E server.")

    ffmpeg = find_ffmpeg()
    print(f"[capture] ffmpeg: {ffmpeg}", flush=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_root = Path(tempfile.gettempdir()) / "8image-help-capture"
    raw_dir = Path(args.raw_dir) if args.raw_dir else tmp_root / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    raw_dir = raw_dir.resolve()

    server = None
    if not args.base_url:
        if not args.skip_build:
            ensure_build()
        data_dir = Path(args.data_dir) if args.data_dir else tmp_root / "data"
        server = E2EServer(args.port, data_dir.resolve(), raw_dir / "e2e-server.log")

    started_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    manifest = load_manifest()
    manifest.setdefault("demos", {})
    completed: list[str] = []
    failed: list[dict] = []
    # A fresh E2E seed gives pwuser 4 usable paid renders (5 test tokens minus
    # the seeded pending generation). Budget:
    #   enhance-desktop  → creates result A (also used by editor-desktop)
    #   editor-desktop   → edits + saves A
    #   branding-logo-edge → fresh result B
    #   download-history → fresh result C
    #   mobile-editor    → fresh result D
    #   submit-gallery   → reuses D (saved) for Community share / update
    #   gallery-desktop  → signed out, no render
    # Only these three get a fresh prepared result right before recording.
    PREPARE_BEFORE = {
        "branding-logo-edge",
        "download-history",
        "mobile-editor",
    }
    try:
        if server is not None:
            server.start()
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                state = login_state(browser, base)
                for demo_id in selected:
                    try:
                        if demo_id in PREPARE_BEFORE:
                            prepare_result(browser, base, state)
                        raw_path, rec = record_demo(browser, base, state, demo_id, raw_dir)
                        entry = postprocess(demo_id, raw_path, rec, raw_dir, OUT_DIR, ffmpeg, not args.no_gif)
                        manifest["demos"][demo_id] = entry
                        completed.append(demo_id)
                        # Persist after every clip so a later failure never loses finished media.
                        write_manifest(manifest, base, started_at, selected, failed)
                    except Exception as exc:  # keep going: one broken scene shouldn't sink the rest
                        import traceback

                        traceback.print_exc()
                        failed.append({"id": demo_id, "error": f"{type(exc).__name__}: {exc}"})
                        print(f"[capture] FAILED {demo_id}: {type(exc).__name__}: {exc}", flush=True)
            finally:
                browser.close()
    finally:
        if server is not None and not args.keep_server:
            server.stop()

    write_manifest(manifest, base, started_at, selected, failed)
    report = {
        "generatedAt": manifest["generatedAt"],
        "base": base,
        "demos": {
            demo_id: {
                key: entry.get(key)
                for key in (
                    "durationSec",
                    "width",
                    "height",
                    "webmBytes",
                    "gifBytes",
                    "posterBytes",
                    "capturedAt",
                )
            }
            for demo_id, entry in manifest["demos"].items()
        },
        "totals": {
            "clips": len(manifest["demos"]),
            "webmBytes": sum(e.get("webmBytes", 0) for e in manifest["demos"].values()),
            "gifBytes": sum(e.get("gifBytes", 0) for e in manifest["demos"].values()),
            "posterBytes": sum(e.get("posterBytes", 0) for e in manifest["demos"].values()),
        },
        "thisRun": {"selected": selected, "completed": completed, "failed": failed},
    }
    report["totals"]["totalBytes"] = (
        report["totals"]["webmBytes"] + report["totals"]["gifBytes"] + report["totals"]["posterBytes"]
    )
    REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    if args.sync_transcripts and completed:
        sync_transcripts(manifest, completed)
        print(f"[capture] synced {len(completed)} transcript(s) to helpMedia.js", flush=True)

    print("\n[capture] summary", flush=True)
    for demo_id in DEMO_ORDER:
        entry = manifest["demos"].get(demo_id)
        if not entry:
            print(f"  {demo_id:22s} (missing)")
            continue
        print(
            f"  {demo_id:22s} {entry['durationSec']:5.1f}s  webm {entry['webmBytes']/1024/1024:4.2f} MB  "
            f"gif {entry['gifBytes']/1024/1024:4.2f} MB  poster {entry['posterBytes']/1024:5.0f} KB",
            flush=True,
        )
    total = report["totals"]["totalBytes"]
    print(f"  total media: {total/1024/1024:.1f} MB · manifest {MANIFEST} · report {REPORT}", flush=True)
    if failed:
        print(f"[capture] {len(failed)} clip(s) failed: {', '.join(item['id'] for item in failed)}", flush=True)
        raise SystemExit(1)


def write_manifest(manifest: dict, base: str, started_at: str, selected: list[str], failed: list[dict]) -> None:
    manifest["generatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    manifest["generatedBy"] = "tools/help_media/capture.py"
    manifest["backend"] = f"isolated tests/e2e_server.py (mocked Kie/Stripe/email) at {base}"
    manifest["note"] = (
        "Recorded in the 8image interface with sample photos and simulated results. "
        "Desktop recordings use a 1440×900 viewport and 1280×800 video. The phone recording "
        "uses a 390×844 touch viewport. Videos have no audio track. The Help page displays "
        "captions during playback and includes a transcript for each clip."
    )
    manifest["demos"] = {key: manifest["demos"][key] for key in DEMO_ORDER if key in manifest["demos"]}
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
