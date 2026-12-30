"""Build the README's public-gallery pairs and Detail spotlight previews from production.

Fetches the live curated landing data (read-only) and writes:

* ``assets/readme/showcase-<slug>-{before,after}.webp`` — eight 960x1280 pairs,
  in the site's hero-carousel order: Towers and storm clouds, The hand, Shores
  of Limassol, The domed church, Emerald river valley, Fountain spray, Yellow
  4×4 and Stadium under glass.
* ``assets/readme/detail-<NN>-<slug>.webp`` — all 12 landing **Detail spotlight**
  diptychs (Original | Enhanced), cropped with the same normalized coordinates
  and target aspect as ``DetailCropImage`` on the live landing page.

The before images are the original photos and the after images are the
creators' final edits (or the raw enhanced result where an older entry has no
edit yet); both are permanent and licensed for reuse (see README
acknowledgements). Only display-resolution derivatives are downloaded; the full
8K files stay download-only on the live site. Re-run
``tools/build_readme_assets.py hero`` afterwards to rebuild the animated hero
from the eight pairs.

Usage:
    python tools/build_readme_gallery.py
    python tools/build_readme_gallery.py --base-url http://127.0.0.1:5566 --out-dir /tmp/preview
"""

from __future__ import annotations

import argparse
import json
import os
import re
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "assets" / "readme"
DEFAULT_BASE = "https://image.8thfloorhq.com"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
FONTS = ROOT / "assets" / "fonts"
LOGO = ROOT / "frontend" / "public" / "logo.png"
ORANGE = (249, 115, 22)

# Order matters: it is the README table order, the hero-animation order and the
# exact live landing-carousel order (labels must match production verbatim).
DEMO_LABELS = (
    ("Towers and storm clouds", "towers"),
    ("The hand, sharp down to the palm lines", "hand"),
    ("Shores of Limassol", "shores"),
    ("The domed church, clean in the summer sun", "church"),
    ("Emerald river valley", "emerald"),
    ("Fountain spray, crisp against the shade", "fountain"),
    ("Yellow 4×4, pulled out of the shade", "jeep"),
    ("Stadium under glass, from glare to detail", "stadium"),
)

# Production titles in curated order; used to fail loudly if landing copy or
# ordering changes before the README text is refreshed to match.
DETAIL_TITLES = (
    ("The car, rebuilt in crisp detail", "car"),
    ("Off-road tire, every tread block sharp", "offroad-tire"),
    ("Street signs come into focus", "street-signs"),
    ("A dull tower block, rebuilt in color", "tower-block"),
    ("Tiny wildflowers in the grass", "wildflowers"),
    ("Winter branches in falling snow", "winter-branches"),
    ("Arena banner and crowd, pulled out of the dark", "arena-banner"),
    ("Arena performers, sharp under the lights", "arena-performers"),
    ("The golden Buddha, sharp in the shrine", "buddha"),
    ("On stage, out of the haze and glare", "on-stage"),
    ("The lone hiker, crisp against the clouds", "hiker"),
    ("The rooftop sign, sharp enough to read", "rooftop-sign"),
)
PAIR_SIZE = (960, 1280)
DETAIL_PANE_W = 360


def fetch(url: str, dest: Path | None = None) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as response:
        data = response.read()
    if dest is not None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    return data


def font(size: int, weight: int = 700, family: str = "SpaceGrotesk") -> ImageFont.FreeTypeFont:
    face = ImageFont.truetype(str(FONTS / f"{family}-Variable.ttf"), size)
    try:
        face.set_variation_by_axes([weight])
    except OSError:
        pass
    return face


def cover(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    im = im.convert("RGB")
    tw, th = size
    scale = max(tw / im.width, th / im.height)
    nw, nh = round(im.width * scale), round(im.height * scale)
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    left, top = (nw - tw) // 2, (nh - th) // 2
    return im.crop((left, top, left + tw, top + th))


def clamp_crop(crop: dict) -> dict:
    """Mirror ``clampCrop`` in frontend/src/components/DetailCrop.jsx."""
    x = max(0.0, min(0.999, float(crop.get("x") or 0)))
    y = max(0.0, min(0.999, float(crop.get("y") or 0)))
    w = max(0.01, min(1 - x, float(crop.get("w") or 0.35)))
    h = max(0.01, min(1 - y, float(crop.get("h") or 0.35)))
    return {"x": x, "y": y, "w": w, "h": h}


def trim_crop(crop: dict, api_w: int, api_h: int, target_aspect: float) -> dict:
    """Mirror the central trim in ``DetailCropImage`` so free-mode panes align."""
    c = clamp_crop(crop)
    native = (c["w"] * api_w) / (c["h"] * api_h)
    if abs(target_aspect - native) <= 0.0001:
        return c
    if native > target_aspect:
        nw = min(c["w"], max(0.001, (target_aspect * c["h"] * api_h) / api_w))
        cx = c["x"] + c["w"] / 2
        return {**c, "x": max(0.0, min(1 - nw, cx - nw / 2)), "w": nw}
    nh = min(c["h"], max(0.001, (c["w"] * api_w) / (target_aspect * api_h)))
    cy = c["y"] + c["h"] / 2
    return {**c, "y": max(0.0, min(1 - nh, cy - nh / 2)), "h": nh}


def crop_pane(
    im: Image.Image, api_w: int, api_h: int, crop: dict, target_aspect: float, pane_w: int
) -> Image.Image:
    c = trim_crop(crop, api_w, api_h, target_aspect)
    box = (
        round(c["x"] * im.width),
        round(c["y"] * im.height),
        round((c["x"] + c["w"]) * im.width),
        round((c["y"] + c["h"]) * im.height),
    )
    box = (box[0], box[1], max(box[0] + 1, box[2]), max(box[1] + 1, box[3]))
    pane_h = round(pane_w / target_aspect)
    return im.crop(box).resize((pane_w, pane_h), Image.Resampling.LANCZOS)


def tracked(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, face, fill, tracking=0.0):
    x, y = xy
    for char in text:
        draw.text((x, y), char, font=face, fill=fill)
        x += draw.textlength(char, font=face) + tracking
    return x


def label(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, fg, bg, right: bool = False) -> int:
    face = font(15, 700)
    tracking = 0.7
    width = sum(draw.textlength(ch, font=face) + tracking for ch in text) - tracking
    height = 27
    if right:
        x -= int(width + 20)
    draw.rounded_rectangle((x, y, x + width + 20, y + height), radius=6, fill=bg)
    tracked(draw, (x + 10, y + 6), text, face, fg, tracking)
    return int(width + 20)


def infinity_mark(height: int, color: tuple[int, int, int]) -> Image.Image:
    logo = Image.open(LOGO).convert("RGBA")
    mark = logo.crop(logo.getbbox())
    width = round(mark.width * height / mark.height)
    mark = mark.resize((width, height), Image.Resampling.LANCZOS)
    tinted = Image.new("RGBA", mark.size, color + (255,))
    tinted.putalpha(mark.getchannel("A"))
    return tinted


def build_detail(item: dict, before_im: Image.Image, after_im: Image.Image, out_path: Path) -> tuple[int, int]:
    """Render one Original | Enhanced spotlight diptych at 2x README display width."""
    before_crop = item.get("before_crop") or item["crop"]
    after_crop = item.get("after_crop") or before_crop
    aspect = (after_crop["w"] * item["after"]["width"]) / (
        after_crop["h"] * item["after"]["height"]
    )
    pane_h = round(DETAIL_PANE_W / aspect)
    before = crop_pane(
        before_im, item["before"]["width"], item["before"]["height"], before_crop, aspect, DETAIL_PANE_W
    )
    after = crop_pane(
        after_im, item["after"]["width"], item["after"]["height"], after_crop, aspect, DETAIL_PANE_W
    )
    gap = 2
    card = Image.new("RGBA", (DETAIL_PANE_W * 2 + gap, pane_h), (7, 7, 8, 255))
    card.paste(before, (0, 0))
    card.paste(after, (DETAIL_PANE_W + gap, 0))

    overlay = Image.new("RGBA", card.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    label(draw, 14, 14, "ORIGINAL", (255, 255, 255, 242), (5, 5, 6, 185))
    label(
        draw,
        card.width - 14,
        14,
        "ENHANCED",
        (8, 8, 8, 255),
        (*ORANGE, 255),
        right=True,
    )

    # Center seam handle: orange disc with a dark infinity mark, as on the landing card.
    cx, cy, radius = DETAIL_PANE_W + gap // 2, pane_h // 2, 19
    draw.ellipse(
        (cx - radius, cy - radius, cx + radius, cy + radius),
        fill=(*ORANGE, 255),
        outline=(255, 214, 170, 150),
        width=2,
    )
    mark = infinity_mark(17, (9, 9, 10))
    overlay.alpha_composite(mark, (cx - mark.width // 2, cy - mark.height // 2))
    card = Image.alpha_composite(card, overlay)

    mask = Image.new("L", card.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, card.width - 1, card.height - 1), radius=18, fill=255)
    card.putalpha(mask)
    card.save(out_path, "WEBP", quality=86, method=6)
    return card.size


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default=DEFAULT_BASE, help="production origin (default: %(default)s)")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT, help="asset output directory")
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path(tempfile.gettempdir()) / "8image-readme-gallery",
        help="where downloaded display images are cached (default: %(default)s)",
    )
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    out_dir = args.out_dir if args.out_dir.is_absolute() else ROOT / args.out_dir
    cache = args.cache_dir
    cache.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    demo = json.loads(fetch(f"{base}/api/landing/demo"))
    details = json.loads(fetch(f"{base}/api/landing/details"))

    if len(demo["items"]) != len(DEMO_LABELS):
        raise SystemExit(
            f"expected {len(DEMO_LABELS)} hero-demo items, found {len(demo['items'])}; "
            "refresh DEMO_LABELS and README copy"
        )
    chosen = []
    for label_name, slug in DEMO_LABELS:
        matches = [item for item in demo["items"] if item["label"] == label_name]
        if len(matches) != 1:
            raise SystemExit(
                f"expected exactly one hero-demo item titled {label_name!r}, found {len(matches)}; "
                "refresh DEMO_LABELS and README copy"
            )
        chosen.append((slug, matches[0]))

    if len(details["items"]) != len(DETAIL_TITLES):
        raise SystemExit(
            f"expected {len(DETAIL_TITLES)} detail spotlights, found {len(details['items'])}; "
            "refresh DETAIL_TITLES and README copy"
        )
    for item, (title, _slug) in zip(details["items"], DETAIL_TITLES):
        if item["title"] != title:
            raise SystemExit(
                f"detail spotlight order/copy changed: expected {title!r}, found {item['title']!r}; "
                "refresh DETAIL_TITLES and README copy"
            )

    sources: dict[tuple[str, str], str] = {}
    for _slug, item in chosen:
        for side in ("before", "after"):
            sources[(item["showcase_entry_id"], side)] = f"{base}{item[side]}"
    for item in details["items"]:
        match = re.search(r"/api/showcase/([a-f0-9]+)/", item["before"]["src"])
        if not match:
            raise SystemExit(f"could not find showcase entry id for detail {item['id']!r}")
        entry = match.group(1)
        for side in ("before", "after"):
            sources[(entry, side)] = f"{base}{item[side]['src']}"

    def download(key: tuple[str, str]) -> tuple[tuple[str, str], Path]:
        entry, side = key
        path = cache / f"{entry}-{side}.webp"
        if not path.is_file() or path.stat().st_size == 0:
            fetch(sources[key], path)
        return key, path

    with ThreadPoolExecutor(max_workers=6) as pool:
        paths = dict(pool.map(download, sources))

    print(f"writing {len(chosen)} pairs and {len(details['items'])} detail previews to {out_dir}")
    for slug, item in chosen:
        entry = item["showcase_entry_id"]
        for side in ("before", "after"):
            path = out_dir / f"showcase-{slug}-{side}.webp"
            cover(Image.open(paths[(entry, side)]), PAIR_SIZE).save(path, "WEBP", quality=82, method=6)
            print(f"  {path.name} ({path.stat().st_size:,} bytes)")

    for index, (item, (_title, slug)) in enumerate(zip(details["items"], DETAIL_TITLES), 1):
        match = re.search(r"/api/showcase/([a-f0-9]+)/", item["before"]["src"])
        entry = match.group(1)
        before_im = Image.open(paths[(entry, "before")]).convert("RGB")
        after_im = Image.open(paths[(entry, "after")]).convert("RGB")
        path = out_dir / f"detail-{index:02d}-{slug}.webp"
        size = build_detail(item, before_im, after_im, path)
        print(f"  {path.name} {size[0]}x{size[1]} ({path.stat().st_size:,} bytes)")

    print("done — rebuild the hero animation with: python tools/build_readme_assets.py hero")


if __name__ == "__main__":
    main()
