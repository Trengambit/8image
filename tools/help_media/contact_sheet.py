#!/usr/bin/env python
"""Build a contact sheet for one (or all) recorded /help clips.

Handy after re-recording to confirm every beat actually shows what the
transcript says. Uses the Playwright bundled ffmpeg + Pillow, same as capture.

    .\\venv\\Scripts\\python.exe tools\\help_media\\contact_sheet.py --id mobile-editor
    .\\venv\\Scripts\\python.exe tools\\help_media\\contact_sheet.py          # all clips

Output: %TEMP%/8image-help-contact/<id>.jpg (also printed).
"""

from __future__ import annotations

import argparse
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT_DIR = ROOT / "frontend" / "public" / "help"
DEMOS = [
    "enhance-desktop",
    "editor-desktop",
    "branding-logo-edge",
    "download-history",
    "gallery-desktop",
    "mobile-editor",
    "submit-gallery",
]


def find_ffmpeg() -> str:
    env = os.environ.get("HELP_FFMPEG")
    candidates = []
    if env:
        candidates.append(Path(env))
    for key in ("LOCALAPPDATA", "HOME"):
        root = os.environ.get(key)
        if not root:
            continue
        for base in (Path(root) / "ms-playwright", Path(root) / ".cache" / "ms-playwright"):
            candidates.extend(sorted(base.glob("ffmpeg-*/ffmpeg-win64.exe"), reverse=True))
            candidates.extend(sorted(base.glob("ffmpeg-*/ffmpeg"), reverse=True))
    for cand in candidates:
        if cand.is_file():
            try:
                out = subprocess.run([str(cand), "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=15).stdout
            except Exception:
                continue
            if "libvpx-vp9" in out:
                return str(cand)
    raise SystemExit("No Playwright ffmpeg found; set HELP_FFMPEG.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Contact sheet for recorded help clips")
    parser.add_argument("--id", default="", help="clip id (default: all)")
    parser.add_argument("--out", default="", help="output dir (default: %%TEMP%%/8image-help-contact)")
    args = parser.parse_args()
    ffmpeg = find_ffmpeg()
    out = Path(args.out) if args.out else Path(tempfile.gettempdir()) / "8image-help-contact"
    out.mkdir(parents=True, exist_ok=True)
    ids = [args.id] if args.id else DEMOS
    work = out / "_frames"
    for demo_id in ids:
        webm = OUT_DIR / f"{demo_id}.webm"
        if not webm.exists():
            print(f"skip {demo_id}: {webm.name} missing")
            continue
        frame_dir = work / demo_id
        shutil.rmtree(frame_dir, ignore_errors=True)
        frame_dir.mkdir(parents=True)
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(webm), "-r", "1", str(frame_dir / "f_%03d.png")],
            check=True,
        )
        frames = sorted(frame_dir.glob("f_*.png"))
        if not frames:
            continue
        with Image.open(frames[0]) as first:
            portrait = first.height > first.width
        count = 12
        step = max(1, math.ceil(len(frames) / count))
        chosen = frames[::step][:count]
        thumb_w = 150 if portrait else 270
        cols = 6 if not portrait else 6
        rows = math.ceil(len(chosen) / cols)
        first_img = Image.open(chosen[0])
        thumb_h = round(thumb_w * first_img.height / first_img.width)
        gap = 10
        label_h = 22
        sheet = Image.new("RGB", (cols * thumb_w + (cols + 1) * gap, rows * (thumb_h + label_h + gap) + gap), (10, 10, 12))
        draw = ImageDraw.Draw(sheet)
        for index, frame in enumerate(chosen):
            with Image.open(frame) as im:
                thumb = im.convert("RGB").resize((thumb_w, thumb_h), Image.Resampling.LANCZOS)
            x = gap + (index % cols) * (thumb_w + gap)
            y = gap + (index // cols) * (thumb_h + label_h + gap)
            sheet.paste(thumb, (x, y))
            sec = index * step
            draw.text((x + 3, y + thumb_h + 4), f"{sec}s", fill=(249, 115, 22))
        target = out / f"{demo_id}.jpg"
        sheet.save(target, "JPEG", quality=84)
        print(f"{demo_id}: {len(frames)} frames -> {target}")
    shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
