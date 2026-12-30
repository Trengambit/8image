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
SAMPLE = FRONTEND / "public" / "samples" / "street-before.webp"
PW_EMAIL = "pwuser@example.com"
PW_PASSWORD = "TestPass1!"
DEFAULT_PORT = 5573
DEFAULT_BASE = f"http://127.0.0.1:{DEFAULT_PORT}"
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
        "poster_at": 15.5,
    },
    "editor-desktop": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 16.0,
    },
    "branding-logo-edge": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 19.6,
    },
    "download-history": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 12.7,
    },
    "gallery-desktop": {
        "platform": "desktop",
        "signed_in": False,
        "needs_result": False,
        "poster_at": 9.0,
    },
    "mobile-editor": {
        "platform": "phone",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 10.6,
    },
    "submit-gallery": {
        "platform": "desktop",
        "signed_in": True,
        "needs_result": True,
        "poster_at": 9.0,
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
        page.get_by_role("button", name="Enhance to 8K", exact=True).click()
        page.locator('img[alt="Enhanced"]').first.wait_for(timeout=45000)
        page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=15000)
        page.wait_for_timeout(1900)  # let thumbnail PATCH + history row settle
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


def touch_state(page, selector: str) -> str:
    return page.evaluate(
        """(sel) => {
            const el = document.querySelector(sel);
            return el ? el.closest('.touch-slider')?.dataset.touchState || '' : '';
        }""",
        selector,
    )


def double_tap_slider(page, selector: str) -> None:
    """Two quick taps on a locked slider: arms it without changing the value."""
    loc = page.locator(selector)
    loc.scroll_into_view_if_needed()
    pause(page, 260)
    box = loc.bounding_box()
    if not box:
        raise RuntimeError(f"slider {selector} has no bounding box")
    cx = box["x"] + box["width"] * 0.5
    cy = box["y"] + box["height"] / 2
    pause(page, 620)  # > DOUBLE_TAP_MS after any previous tap
    page.touchscreen.tap(cx, cy)
    pause(page, 95)
    page.touchscreen.tap(cx, cy)
    pause(page, 320)


# ───────────────────────────── demo scenes ─────────────────────────────
# Each scene only uses real UI controls; waits are chosen so a person can
# follow the clip. Captions are emitted with rec.beat() at the right moments.


def rec_enhance_desktop(page, base: str, rec: Recorder) -> None:
    page.goto(base + "/", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Enhance a photo").wait_for(timeout=20000)
    rec.beat("Enhance a photo — upload a phone photo and get a DSLR-quality 8K PNG.")
    pause(page, 1000)
    page.locator('input[type="file"]').set_input_files(str(SAMPLE))
    page.get_by_text("Photo ready ✓").wait_for(timeout=20000)
    rec.beat("Choose a photo: JPEG, PNG, WebP or HEIC, up to 50 MB. The city-street sample is ready.")
    pause(page, 1800)
    page.get_by_role("button", name="Enhance to 8K", exact=True).click()
    rec.beat("Click Enhance to 8K. One token is reserved for a paid account; a failed render restores it.")
    page.locator('img[alt="Enhanced"]').first.wait_for(timeout=40000)
    page.get_by_text("Enhanced at 8K", exact=False).first.wait_for(timeout=15000)
    page.get_by_test_id("result-actions").wait_for(state="visible", timeout=10000)
    pause(page, 700)
    rec.beat("The render finishes and the before/after result appears with its actions.")
    page.get_by_test_id("result-actions").scroll_into_view_if_needed()
    pause(page, 2100)
    rec.beat("Submit to public gallery, Download 8K unedited, Editing mode and Compare.")
    pause(page, 700)
    page.get_by_test_id("compare-button").click()
    compare = page.get_by_role("dialog", name="Compare original and enhanced images")
    compare.wait_for(state="visible", timeout=6000)
    rec.beat("Compare opens the original and enhanced photo side by side. Esc closes it.")
    pause(page, 1900)
    page.keyboard.press("Escape")
    compare.wait_for(state="detached", timeout=5000)
    pause(page, 1200)


def _open_history_editor(page, base: str) -> object:
    page.goto(base + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Your history", exact=True).wait_for(timeout=20000)
    edit_btn = page.get_by_test_id("history-editing-mode").first
    edit_btn.wait_for(state="visible", timeout=20000)
    edit_btn.scroll_into_view_if_needed()
    pause(page, 700)
    return edit_btn


def rec_editor_desktop(page, base: str, rec: Recorder) -> None:
    edit_btn = _open_history_editor(page, base)
    rec.beat("Open History and choose Editing mode on a paid result.")
    pause(page, 1000)
    edit_btn.click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=20000)
    pause(page, 1500)
    rec.beat("The editor opens on Export size: Max quality, Platform upload or Custom size.")
    pause(page, 1600)

    dialog.get_by_test_id("editor-tab-crop").click()
    rec.beat("Crop & ratio: pick Instagram Post 1:1 and the orange frame fits the square.")
    pause(page, 700)
    dialog.get_by_test_id("editor-preset").select_option("instagram-post")
    pause(page, 1700)

    dialog.get_by_test_id("editor-tab-size").click()
    pause(page, 600)
    dialog.get_by_test_id("editor-export-platform").click()
    rec.beat("Back on Export size, Platform upload targets 1080 × 1080.")
    pause(page, 1700)

    dialog.get_by_test_id("editor-tab-adjust").click()
    rec.beat("Adjust: rotate, zoom and lean. The crop from the previous tab stays locked.")
    pause(page, 900)
    drag_range(page, "#editor-rotation", -180, 180, 12)
    pause(page, 500)
    drag_range(page, "#editor-zoom", 1, 3, 1.45)
    pause(page, 500)
    drag_range(page, "#editor-tilt", -30, 30, 8)
    pause(page, 1500)

    dialog.get_by_test_id("editor-tab-branding").click()
    rec.beat("Branding: Add branding, then turn on Show logo and place the block bottom-left.")
    pause(page, 700)
    dialog.get_by_test_id("branding-add").click()
    pause(page, 1000)
    dialog.get_by_test_id("branding-logo-section").locator("button").first.click()
    pause(page, 600)
    toggle = dialog.get_by_role("switch", name="Show logo with branding")
    toggle.scroll_into_view_if_needed()
    pause(page, 350)
    toggle.click()
    pause(page, 1200)
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    pause(page, 650)
    quick = dialog.get_by_test_id("quick-position-2-0")
    quick.scroll_into_view_if_needed()
    pause(page, 350)
    quick.click()
    pause(page, 1400)

    rec.beat("Save closes the editor and stores the recipe in History. The clean 8K stays untouched.")
    pause(page, 800)
    dialog.get_by_test_id("editor-save").click()
    dialog.wait_for(state="detached", timeout=12000)
    # This clip edits from History, so the confirmation is History's notice
    # ("Saved your edit (…)") rather than the Generator's "Edit saved to History".
    page.get_by_text("Saved your edit", exact=False).first.wait_for(timeout=12000)
    pause(page, 1700)


def rec_branding_logo_edge(page, base: str, rec: Recorder) -> None:
    edit_btn = _open_history_editor(page, base)
    edit_btn.click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=20000)
    pause(page, 700)
    dialog.get_by_test_id("editor-tab-branding").click()
    pause(page, 700)
    rec.beat("In Editing mode, open the Branding tab and click Add branding.")
    dialog.get_by_test_id("branding-add").click()
    pause(page, 1400)

    rec.beat("Logo → Show logo adds the built-in infinity mark beside the text.")
    dialog.get_by_test_id("branding-logo-section").locator("button").first.click()
    pause(page, 600)
    toggle = dialog.get_by_role("switch", name="Show logo with branding")
    toggle.scroll_into_view_if_needed()
    pause(page, 300)
    toggle.click()
    pause(page, 1300)

    rec.beat("Clear the text and the mark becomes logo-only — no fallback domain.")
    dialog.get_by_test_id("branding-content-section").locator("button").first.click()
    pause(page, 600)
    textarea = dialog.get_by_test_id("watermark-text")
    textarea.scroll_into_view_if_needed()
    pause(page, 250)
    textarea.click()
    page.keyboard.press("Control+A")
    page.keyboard.press("Backspace")
    page.keyboard.press("Tab")
    pause(page, 1600)
    logo_only_note = dialog.get_by_test_id("branding-logo-only-note").count()
    print(f"    logo-only note present: {logo_only_note}, text value: {textarea.input_value()!r}", flush=True)

    rec.beat("Scale it down with Size (overlay width) so the mark sits neatly in the corner.")
    dialog.get_by_test_id("branding-position-section").locator("button").first.click()
    pause(page, 600)
    drag_range(page, "#watermark-scale", 0.05, 0.95, 0.24)
    pause(page, 1000)

    rec.beat("Quick position bottom-left aligns the block about 4% inside the corner.")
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
    rec.beat("Drag it further: the visible ink reaches the exact image edge, never beyond.")
    page.mouse.move(ob["x"] + ob["width"] / 2, ob["y"] + ob["height"] / 2)
    page.mouse.down()
    page.mouse.move(sb["x"] + 8, sb["y"] + sb["height"] - 8, steps=20)
    page.mouse.up()
    pause(page, 1600)

    rec.beat("Add a Background box. Now the box is the visible block and stays fully inside.")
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

    rec.beat("Logo and text scale together. Save or download to include the branding.")
    pause(page, 1700)


def rec_download_history(page, base: str, rec: Recorder) -> None:
    page.goto(base + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Your history", exact=True).wait_for(timeout=20000)
    page.get_by_test_id("history-download-8k").first.wait_for(state="visible", timeout=20000)
    pause(page, 1000)
    rec.beat("History holds every paid result, its expiry date and any saved edit label.")
    pause(page, 1100)

    dl_8k = page.get_by_test_id("history-download-8k").first
    dl_8k.scroll_into_view_if_needed()
    pause(page, 350)
    with page.expect_download(timeout=90000) as info:
        dl_8k.click()
    info.value  # accepted
    page.get_by_test_id("download-success").wait_for(state="visible", timeout=45000)
    rec.beat("Download 8K saves the 8K PNG — with your saved edit recipe, or clean if you have no edit.")
    pause(page, 1700)
    rec.beat("Download complete confirms the file name, dimensions and size. Done closes it.")
    pause(page, 1000)
    page.get_by_role("button", name="Done", exact=True).click()
    pause(page, 800)

    dl_orig = page.get_by_test_id("history-download-original").first
    with page.expect_download(timeout=60000) as info:
        dl_orig.click()
    info.value
    page.get_by_test_id("download-success").wait_for(state="visible", timeout=30000)
    rec.beat("Download original returns your full-resolution source — EXIF/GPS metadata stripped.")
    pause(page, 1700)
    page.get_by_role("button", name="Done", exact=True).click()
    pause(page, 800)

    rec.beat("Editing mode reopens the saved recipe; Download edited PNG renders it from the 8K master.")
    edit_btn = page.get_by_test_id("history-editing-mode").first
    edit_btn.click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=25000)
    pause(page, 1200)
    with page.expect_download(timeout=90000) as info:
        dialog.get_by_test_id("editor-download").click()
    info.value
    dialog.get_by_test_id("editor-success").wait_for(state="visible", timeout=45000)
    pause(page, 2000)
    rec.beat("Done closes the editor. The original and clean 8K were never modified.")
    pause(page, 800)
    page.get_by_role("button", name="Done", exact=True).click()
    dialog.wait_for(state="detached", timeout=10000)
    pause(page, 1300)


def rec_gallery_desktop(page, base: str, rec: Recorder) -> None:
    page.goto(base + "/showcase", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Public gallery — real before & after results").wait_for(timeout=20000)
    card = page.locator('button[aria-label^="Open fullscreen before and after viewer"]').first
    card.wait_for(state="visible", timeout=25000)
    pause(page, 1200)
    rec.beat("The public gallery shows approved before/after results — signed out, no login needed.")
    card.scroll_into_view_if_needed()
    pause(page, 400)
    card.hover()
    pause(page, 1500)
    rec.beat("Hover a card and the original Before photo peeks through.")
    pause(page, 900)

    card.click()
    viewer = page.locator('[role="dialog"][aria-modal="true"]').last
    viewer.wait_for(state="visible", timeout=10000)
    pause(page, 1300)
    rec.beat("Click to open the viewer, then drag the orange handle to reveal Before and After.")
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

    rec.beat("Switch Before, After and Both — then choose Side by side.")
    viewer.get_by_role("tab", name="Before", exact=True).click()
    pause(page, 800)
    viewer.get_by_role("tab", name="After", exact=True).click()
    pause(page, 800)
    viewer.get_by_role("tab", name="Both", exact=True).click()
    pause(page, 700)
    viewer.get_by_role("button", name="Side by side", exact=True).click()
    pause(page, 1300)

    rec.beat("The arrows browse other results. Esc or the close button returns to the grid.")
    viewer.get_by_role("button", name="Next result").click()
    pause(page, 1600)
    page.keyboard.press("Escape")
    viewer.wait_for(state="detached", timeout=6000)
    pause(page, 800)

    rec.beat("Editing mode opens a fresh editor for a copy — it never changes the gallery entry.")
    edit_btn = page.get_by_role("button", name="Editing mode").first
    edit_btn.scroll_into_view_if_needed()
    pause(page, 350)
    edit_btn.click()
    dialog = page.get_by_role("dialog", name="Edit and crop image")
    dialog.wait_for(state="visible", timeout=30000)
    pause(page, 1800)
    dialog.get_by_role("button", name="Close editor").click()
    dialog.wait_for(state="detached", timeout=8000)
    pause(page, 1200)


def rec_mobile_editor(page, base: str, rec: Recorder) -> None:
    edit_btn = _open_history_editor(page, base)
    rec.beat("On a phone, open History and tap Editing mode.")
    pause(page, 900)
    edit_btn.tap()
    editor = page.get_by_role("dialog", name="Edit and crop image")
    editor.wait_for(state="visible", timeout=20000)
    pause(page, 1200)
    rec.beat("The tabs move to the bottom: Size, Crop, Adjust, Brand — with a collapsible controls sheet above.")

    editor.get_by_test_id("editor-tab-crop").tap()
    pause(page, 600)
    rec.beat("Crop: choose a ratio and drag the crop frame.")
    editor.get_by_test_id("editor-preset").select_option("instagram-post")
    pause(page, 800)
    crop = editor.get_by_test_id("editor-crop")
    cb = crop.bounding_box()
    touch_drag(page, cb["x"] + cb["width"] / 2, cb["y"] + cb["height"] / 2, cb["x"] + cb["width"] / 2 - 20, cb["y"] + cb["height"] / 2 - 14)
    pause(page, 700)

    editor.get_by_test_id("editor-sheet-toggle").tap()
    pause(page, 650)
    rec.beat("Tap the sheet handle to hide the controls; tapping a tab opens the sheet again.")
    pause(page, 350)
    editor.get_by_test_id("editor-tab-adjust").tap()
    pause(page, 800)
    rec.beat("Adjust: sliders are locked. A single swipe leaves the value alone.")

    zoom = page.locator("#editor-zoom")
    zoom.scroll_into_view_if_needed()
    pause(page, 250)
    zb = zoom.bounding_box()
    zoom_before = float(zoom.input_value())
    touch_drag(page, zb["x"] + zb["width"] * 0.3, zb["y"] + zb["height"] / 2, zb["x"] + zb["width"] * 0.8, zb["y"] + zb["height"] / 2)
    pause(page, 500)
    zoom_after_single = float(zoom.input_value())
    print(f"    locked single swipe on zoom: {zoom_before:g} -> {zoom_after_single:g}", flush=True)

    rec.beat("Double-tap to unlock — “Drag to adjust now” — then drag. Let go and it re-locks.")
    rot = page.locator("#editor-rotation")
    rot.scroll_into_view_if_needed()
    pause(page, 300)
    double_tap_slider(page, "#editor-rotation")
    armed = touch_state(page, "#editor-rotation")
    print(f"    rotation after double-tap: state={armed!r}", flush=True)
    pause(page, 550)
    rb = rot.bounding_box()
    ry = rb["y"] + rb["height"] / 2
    touch_drag(page, rb["x"] + rb["width"] * 0.5, ry, rb["x"] + rb["width"] * 0.545, ry)
    pause(page, 600)
    locked = touch_state(page, "#editor-rotation")
    print(f"    rotation after drag: {float(rot.input_value()):g}°, state={locked!r}", flush=True)
    pause(page, 350)

    double_tap_slider(page, "#editor-zoom")
    pause(page, 500)
    zb = zoom.bounding_box()
    touch_drag(page, zb["x"] + zb["width"] * 0.3, zb["y"] + zb["height"] / 2, zb["x"] + zb["width"] * 0.56, zb["y"] + zb["height"] / 2)
    pause(page, 600)

    rec.beat("Tap the preview for fullscreen; tap again (or the exit button) to return.")
    stage = editor.get_by_test_id("editor-stage")
    sb = stage.bounding_box()
    page.touchscreen.tap(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2)
    pause(page, 1100)
    editor.get_by_test_id("editor-fullscreen-exit").wait_for(state="visible", timeout=6000)
    pause(page, 650)
    sb = stage.bounding_box()
    page.touchscreen.tap(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2)
    pause(page, 800)

    rec.beat("Branding: add text and a logo, then drag the block with a finger to the edge.")
    editor.get_by_test_id("editor-tab-branding").tap()
    pause(page, 650)
    editor.get_by_test_id("branding-add").tap()
    pause(page, 900)
    editor.get_by_test_id("branding-logo-section").locator("button").first.tap()
    pause(page, 400)
    editor.get_by_role("switch", name="Show logo with branding").tap()
    pause(page, 900)
    editor.get_by_test_id("branding-position-section").locator("button").first.tap()
    pause(page, 500)
    editor.get_by_test_id("quick-position-2-0").tap()
    pause(page, 650)
    overlay = editor.get_by_test_id("branding-overlay")
    overlay.wait_for(state="visible", timeout=8000)
    sb = stage.bounding_box()
    ob = overlay.bounding_box()
    touch_drag(page, ob["x"] + ob["width"] / 2, ob["y"] + ob["height"] / 2, sb["x"] + 14, sb["y"] + sb["height"] - 14)
    pause(page, 1200)

    rec.beat("Save or Download from the top bar — nothing destructive happens to the original.")
    pause(page, 600)
    editor.get_by_test_id("editor-save-mobile").tap()
    editor.wait_for(state="detached", timeout=12000)
    page.get_by_text("Saved your edit", exact=False).first.wait_for(timeout=12000)
    pause(page, 1100)


def rec_submit_gallery(page, base: str, rec: Recorder) -> None:
    page.goto(base + "/history", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Your history", exact=True).wait_for(timeout=20000)
    submit = page.get_by_test_id("history-submit-gallery").first
    submit.wait_for(state="visible", timeout=20000)
    submit.scroll_into_view_if_needed()
    pause(page, 1100)
    rec.beat("From History, choose Submit to public gallery on an eligible paid result.")
    pause(page, 800)
    submit.click()
    modal = page.get_by_role("dialog").filter(has_text="Submit to the public gallery").last
    modal.wait_for(state="visible", timeout=10000)
    pause(page, 1500)
    rec.beat("Read the consent note: submitting makes the original and clean 8K permanently public.")
    pause(page, 1900)

    consent = modal.locator("#showcase-consent")
    consent.scroll_into_view_if_needed()
    pause(page, 300)
    consent.click()
    pause(page, 700)
    modal.locator('input[placeholder="e.g. Alex R."]').fill("Alex R.")
    pause(page, 350)
    modal.locator('textarea[placeholder^="Tell viewers"]').fill("City walk — golden hour, cleaned up.")
    pause(page, 350)
    rec.beat("Tick the consent box, then add an optional display name and caption.")
    pause(page, 1300)

    rec.beat("Submit to public gallery. An admin reviews it before it appears publicly.")
    modal.get_by_role("button", name="Submit to public gallery").click()
    page.get_by_text("An admin will review it", exact=False).first.wait_for(timeout=12000)
    pause(page, 1900)
    rec.beat("Approved customer entries earn a 0.25 showcase credit — four credits add one token.")
    pause(page, 1700)
    # The modal auto-closes after the success state; wait for the card pill.
    try:
        page.get_by_text("pending review", exact=False).first.wait_for(timeout=8000)
    except Exception:
        pass
    pause(page, 1500)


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

    base = (args.base_url or DEFAULT_BASE).rstrip("/")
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
    shared_prepared = False
    SHARED_RESULT_CLIPS = {
        "branding-logo-edge",
        "download-history",
        "mobile-editor",
        "submit-gallery",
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
                        # Paid token budget: the seeded user has 4 usable tokens per fresh
                        # server. The editor clip gets its own fresh result; the four
                        # History-based clips share one more clean result (the editor clip
                        # saves a recipe; these clips don't need separate generations).
                        if demo_id == "editor-desktop":
                            prepare_result(browser, base, state)
                        elif demo_id in SHARED_RESULT_CLIPS and not shared_prepared:
                            prepare_result(browser, base, state)
                            shared_prepared = True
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
        "Real recordings of the 8image UI against the seeded, mocked local E2E backend "
        "(pwuser@example.com, sample photos). Desktop clips are 1440x900; the phone clip is "
        "390x844 with touch. All clips are muted single-frame video with no audio track; "
        "captions + transcript are the text alternative."
    )
    manifest["demos"] = {key: manifest["demos"][key] for key in DEMO_ORDER if key in manifest["demos"]}
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
