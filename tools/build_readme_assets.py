"""Build README demo assets (animated GIF / WebP) for 8image.

Usage:
    python tools/build_readme_assets.py hero
    python tools/build_readme_assets.py workflow <frames_dir> [--out assets/readme/workflow.gif]

`hero` builds a looping before/after wipe animation from the eight chosen
public-gallery preview pairs in assets/readme/ (showcase-towers, showcase-hand,
showcase-shores, showcase-church, showcase-emerald, showcase-fountain,
showcase-jeep, showcase-stadium) and writes two files:

    assets/readme/hero-before-after.webp  (420x560 animated WebP)
    assets/readme/hero-before-after.gif   (420x560 animated GIF fallback)

`workflow` stitches numbered PNG frames (001.png, 002.png, ...) captured from
the running app into a palette-optimized GIF and an animated WebP fallback. If
a `durations.txt` file sits next to the frames (one duration in milliseconds
per line), those timings are used; otherwise every frame gets 160 ms.

Only Pillow is required (already a runtime dependency of 8image).
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
README_ASSETS = ROOT / "assets" / "readme"
SHOWCASE_ASSETS = README_ASSETS
FONT_PATH = ROOT / "assets" / "fonts" / "SpaceGrotesk-Variable.ttf"

# Hero wipe GIF layout and timing (eight pairs, in the landing-carousel order).
# Short, brisk beats keep the loop near ten seconds and the GIF fallback ~4-5 MB.
WEBP_SIZE = (420, 560)
GIF_SIZE = (420, 560)
FPS = 8
PAIRS = ("towers", "hand", "shores", "church", "emerald", "fountain", "jeep", "stadium")
TIMING = {"hold_before": 0.25, "wipe": 0.625, "hold_after": 0.25, "fade": 0.125}
ORANGE = (249, 115, 22)
INK = (12, 12, 14)


def load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    font = ImageFont.truetype(str(FONT_PATH), size)
    if bold:
        try:
            font.set_variation_by_name("Bold")
        except Exception:  # variable-font API is not available on every Pillow build
            pass
    return font


def cover(image: Image.Image, width: int, height: int) -> Image.Image:
    image = image.convert("RGB")
    scale = max(width / image.width, height / image.height)
    new_w, new_h = round(image.width * scale), round(image.height * scale)
    image = image.resize((new_w, new_h), Image.Resampling.LANCZOS)
    left = (new_w - width) // 2
    top = (new_h - height) // 2
    return image.crop((left, top, left + width, top + height))


def ease_in_out(t: float) -> float:
    return 4 * t * t * t if t < 0.5 else 1 - pow(-2 * t + 2, 3) / 2


def pill(text: str, font: ImageFont.FreeTypeFont, bg: tuple, fg: tuple, alpha: int) -> Image.Image:
    pad_x, height, radius = 14, 32, 10
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    bbox = probe.textbbox((0, 0), text, font=font)
    text_w, text_h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    width = int(text_w + pad_x * 2)
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.rounded_rectangle(
        (0, 0, width - 1, height - 1),
        radius=radius,
        fill=(bg[0], bg[1], bg[2], int(alpha * 0.92)),
    )
    draw.text(
        (pad_x - bbox[0], (height - text_h) / 2 - bbox[1]),
        text,
        font=font,
        fill=(fg[0], fg[1], fg[2], alpha),
    )
    return layer


def pill_width(text: str, font: ImageFont.FreeTypeFont) -> int:
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    bbox = probe.textbbox((0, 0), text, font=font)
    return int(bbox[2] - bbox[0] + 28)


def compose_frame(
    before: Image.Image,
    after: Image.Image,
    split: int,
    after_alpha: int,
    before_alpha: int,
    label_font: ImageFont.FreeTypeFont,
    size: tuple[int, int],
) -> Image.Image:
    """Left of `split` shows the enhanced result, right shows the original."""
    width, height = size
    frame = before.copy()
    if split > 0:
        frame.paste(after.crop((0, 0, split, height)), (0, 0))
    frame = frame.convert("RGBA")
    overlay = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    if 0 < split < width:
        draw.line([(split, 0), (split, height)], fill=(*ORANGE, 235), width=3)
        cx, cy, r = split, height // 2, 20
        draw.ellipse(
            (cx - r, cy - r, cx + r, cy + r),
            fill=(*INK, 220),
            outline=(*ORANGE, 255),
            width=3,
        )
        draw.line([(cx - 8, cy - 6), (cx - 2, cy), (cx - 8, cy + 6)], fill=(255, 255, 255, 245), width=2)
        draw.line([(cx + 8, cy - 6), (cx + 2, cy), (cx + 8, cy + 6)], fill=(255, 255, 255, 245), width=2)

    if after_alpha > 0:
        overlay.alpha_composite(pill("AFTER", label_font, ORANGE, (14, 9, 4), after_alpha), (24, 24))
    if before_alpha > 0:
        x = width - 24 - pill_width("BEFORE", label_font)
        overlay.alpha_composite(
            pill("BEFORE", label_font, (18, 18, 20), (255, 255, 255), before_alpha), (x, 24)
        )
    return Image.alpha_composite(frame, overlay).convert("RGB")


def save_webp(
    frames: list[Image.Image],
    out_path: Path,
    fps: int = FPS,
    durations: list[int] | None = None,
) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    duration = durations if durations else int(1000 / fps)
    frames[0].save(
        out_path,
        save_all=True,
        append_images=frames[1:],
        duration=duration,
        loop=0,
        quality=72,
        method=4,
    )


def save_shared_palette_gif(frames: list[Image.Image], out_path: Path, fps: int = FPS) -> None:
    """GIF with one shared 256-color palette and delta frames (much smaller)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sample_idx = list(range(0, len(frames), max(1, len(frames) // 12)))
    width, height = frames[0].size
    strip = Image.new("RGB", (width, height * len(sample_idx)))
    for row, idx in enumerate(sample_idx):
        strip.paste(frames[idx], (0, row * height))
    palette_img = strip.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    paletted = [
        frame.quantize(palette=palette_img, dither=Image.Dither.FLOYDSTEINBERG) for frame in frames
    ]
    paletted[0].save(
        out_path,
        save_all=True,
        append_images=paletted[1:],
        duration=int(1000 / fps),
        loop=0,
        optimize=True,
        disposal=1,
    )


def build_hero(out_dir: Path = README_ASSETS, size: tuple[int, int] | None = None) -> None:
    width, height = size or WEBP_SIZE
    label_font = load_font(17 if width >= 900 else 14)
    dt = 1.0 / FPS
    frames: list[Image.Image] = []

    n_hold_before = round(TIMING["hold_before"] / dt)
    n_wipe = round(TIMING["wipe"] / dt)
    n_hold_after = round(TIMING["hold_after"] / dt)
    n_fade = round(TIMING["fade"] / dt)

    for index, name in enumerate(PAIRS):
        before = cover(
            Image.open(SHOWCASE_ASSETS / f"showcase-{name}-before.webp"), width, height
        )
        after = cover(
            Image.open(SHOWCASE_ASSETS / f"showcase-{name}-after.webp"), width, height
        )

        for _ in range(n_hold_before):
            frames.append(compose_frame(before, after, 0, 0, 255, label_font, (width, height)))
        for step in range(1, n_wipe + 1):
            split = round(ease_in_out(step / n_wipe) * width)
            after_alpha = 255 if split > 40 else int(255 * split / 40)
            before_alpha = 255 if split < width - 40 else int(255 * (width - split) / 40)
            frames.append(
                compose_frame(before, after, split, after_alpha, before_alpha, label_font, (width, height))
            )
        for _ in range(n_hold_after):
            frames.append(compose_frame(before, after, width, 255, 0, label_font, (width, height)))

        # Crossfade to the next pair's untouched "before" frame.
        next_name = PAIRS[(index + 1) % len(PAIRS)]
        next_before = cover(
            Image.open(SHOWCASE_ASSETS / f"showcase-{next_name}-before.webp"),
            width,
            height,
        )
        start = frames[-1]
        for step in range(1, n_fade + 1):
            frames.append(Image.blend(start, next_before, step / (n_fade + 1)))

    webp_path = out_dir / "hero-before-after.webp"
    save_webp(frames, webp_path)

    gif_size = GIF_SIZE if size is None else size
    gif_frames = [frame.resize(gif_size, Image.Resampling.LANCZOS) for frame in frames]
    gif_path = out_dir / "hero-before-after.gif"
    save_shared_palette_gif(gif_frames, gif_path)

    for path in (webp_path, gif_path):
        try:
            shown = path.relative_to(ROOT)
        except ValueError:
            shown = path
        print(f"wrote {shown} ({len(frames)} frames, {path.stat().st_size / 1048576:.2f} MB)")


def build_workflow(frames_dir: Path, out_path: Path) -> None:
    paths = sorted(p for p in frames_dir.iterdir() if p.suffix.lower() == ".png")
    if not paths:
        raise SystemExit(f"no PNG frames found in {frames_dir}")
    frames = [Image.open(path).convert("RGB") for path in paths]
    duration_file = frames_dir / "durations.txt"
    if duration_file.exists():
        durations = [int(line.strip()) for line in duration_file.read_text().splitlines() if line.strip()]
        if len(durations) != len(frames):
            raise SystemExit("durations.txt must contain one duration per frame")
    else:
        durations = [160] * len(frames)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sample_idx = list(range(0, len(frames), max(1, len(frames) // 12)))
    width, height = frames[0].size
    strip = Image.new("RGB", (width, height * len(sample_idx)))
    for row, idx in enumerate(sample_idx):
        strip.paste(frames[idx], (0, row * height))
    palette_img = strip.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    paletted = [
        frame.quantize(palette=palette_img, dither=Image.Dither.FLOYDSTEINBERG) for frame in frames
    ]
    paletted[0].save(
        out_path,
        save_all=True,
        append_images=paletted[1:],
        duration=durations,
        loop=0,
        optimize=True,
        disposal=1,
    )
    webp_path = out_path.with_suffix(".webp")
    save_webp(frames, webp_path, durations=durations)
    for path in (out_path, webp_path):
        print(
            f"wrote {path.relative_to(ROOT)} "
            f"({len(frames)} frames, {path.stat().st_size / 1048576:.2f} MB)"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    hero = sub.add_parser("hero", help="build the before/after wipe GIF + WebP from README gallery pairs")
    hero.add_argument("--out-dir", type=Path, default=README_ASSETS)

    workflow = sub.add_parser("workflow", help="stitch numbered UI frames into a GIF")
    workflow.add_argument("frames_dir", type=Path)
    workflow.add_argument("--out", type=Path, default=README_ASSETS / "workflow.gif")

    args = parser.parse_args()
    if args.command == "hero":
        out_dir = args.out_dir if args.out_dir.is_absolute() else ROOT / args.out_dir
        build_hero(out_dir)
    elif args.command == "workflow":
        frames_dir = args.frames_dir if args.frames_dir.is_absolute() else ROOT / args.frames_dir
        out_path = args.out if args.out.is_absolute() else ROOT / args.out
        build_workflow(frames_dir, out_path)


if __name__ == "__main__":
    main()
