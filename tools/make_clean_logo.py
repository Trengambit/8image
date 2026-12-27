"""Create clean flat transparent orange 8image marks and icons.

Reads the original orange mark from assets/logo.png, removes the baked glow and
black tile, recolors to flat brand orange (#f97316), and writes:
  assets/logo.png (clean transparent source)
  frontend/public/logo.png
  frontend/public/logo-email.png
  frontend/public/favicon-32.png / favicon-64.png / favicon.ico / logo-192.png
"""
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "logo.png")
BACKUP = os.path.join(ROOT, "assets", "logo-original-glow.png")
PUBLIC = os.path.join(ROOT, "frontend", "public")
ORANGE = (249, 115, 22, 255)


def extract_mark():
    im = Image.open(SRC).convert("RGB")
    w, h = im.size
    px = im.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            # Orange hue with enough luminance to exclude the dim baked glow.
            if r < 165 or r - g < 55 or g - b < 12 or b > 130:
                continue
            alpha = max(0, min(255, int((r - 150) * 255 / 99)))
            if alpha <= 0:
                continue
            op[x, y] = (ORANGE[0], ORANGE[1], ORANGE[2], alpha)
    bbox = out.getchannel("A").getbbox()
    if not bbox:
        raise RuntimeError("Could not find the orange mark in assets/logo.png")
    return out.crop(bbox)


def square_canvas(mark, size, *, fill_ratio=0.86, background=None):
    canvas = Image.new("RGBA", (size, size), background or (0, 0, 0, 0))
    mw, mh = mark.size
    target_w = int(size * fill_ratio)
    target_h = max(1, round(mh * target_w / mw))
    if target_h > size * fill_ratio:
        target_h = int(size * fill_ratio)
        target_w = max(1, round(mw * target_h / mh))
    resized = mark.resize((target_w, target_h), Image.Resampling.LANCZOS)
    canvas.alpha_composite(resized, ((size - target_w) // 2, (size - target_h) // 2))
    return canvas


def main():
    os.makedirs(PUBLIC, exist_ok=True)
    if not os.path.exists(BACKUP):
        Image.open(SRC).save(BACKUP)
    mark = extract_mark()
    print("mark crop:", mark.size)

    clean_1024 = square_canvas(mark, 1024)
    clean_1024.save(SRC)
    clean_512 = square_canvas(mark, 512)
    clean_512.save(os.path.join(PUBLIC, "logo.png"))
    square_canvas(mark, 160, fill_ratio=0.9).save(
        os.path.join(PUBLIC, "logo-email.png")
    )

    fav32 = square_canvas(mark, 32, fill_ratio=0.92)
    fav64 = square_canvas(mark, 64, fill_ratio=0.92)
    fav32.save(os.path.join(PUBLIC, "favicon-32.png"))
    fav64.save(os.path.join(PUBLIC, "favicon-64.png"))
    square_canvas(mark, 48, fill_ratio=0.92).save(
        os.path.join(PUBLIC, "favicon.ico"),
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )
    # Apple touch icon needs an opaque background; use the brand black without
    # a rounded tile or glow.
    apple = square_canvas(
        mark, 192, fill_ratio=0.8, background=(5, 5, 5, 255)
    ).convert("RGB")
    apple.save(os.path.join(PUBLIC, "logo-192.png"))

    # Also keep a transparent 512 copy in assets for the README/OG tooling.
    clean_512.save(os.path.join(ROOT, "assets", "logo-clean.png"))
    print("done")


if __name__ == "__main__":
    main()
