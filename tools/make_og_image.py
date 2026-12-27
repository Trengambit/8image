"""Build the 1200x630 Open Graph / social share image from the real samples."""

import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, "frontend", "public")
SAMPLES = os.path.join(PUBLIC, "samples")
FONT_PATH = os.path.join(ROOT, "assets", "fonts", "SpaceGrotesk-Variable.ttf")
W, H = 1200, 630
ORANGE = (249, 115, 22)
WHITE = (250, 250, 250)
MUTED = (170, 170, 176)


def font(size, weight=None):
    f = ImageFont.truetype(FONT_PATH, size)
    if weight:
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
    return f


def rounded_mask(size, radius):
    mask = Image.new("L", size, 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def cover(path, size):
    im = Image.open(path).convert("RGB")
    tw, th = size
    scale = max(tw / im.width, th / im.height)
    nw, nh = round(im.width * scale), round(im.height * scale)
    im = im.resize((nw, nh), Image.LANCZOS)
    left = (nw - tw) // 2
    top = (nh - th) // 2
    return im.crop((left, top, left + tw, top + th))


canvas = Image.new("RGB", (W, H), (5, 5, 5))
# Subtle orange glow top-left + vignette feel
glow = Image.new("RGB", (W, H), (0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse((-260, -320, 620, 430), fill=(70, 28, 5))
gd.ellipse((820, 380, 1500, 1000), fill=(28, 12, 2))
glow = glow.filter(ImageFilter.GaussianBlur(120))
canvas = Image.blend(canvas, Image.blend(canvas, glow, 0.6), 0.75)
draw = ImageDraw.Draw(canvas)

# Fine grid lines
for x in range(0, W, 72):
    draw.line([(x, 0), (x, H)], fill=(15, 15, 16), width=1)
for y in range(0, H, 72):
    draw.line([(0, y), (W, y)], fill=(15, 15, 16), width=1)

# Brand lockup — clean transparent flat mark, no tile/glow/ring.
logo = Image.open(os.path.join(PUBLIC, "logo.png")).convert("RGBA").resize((68, 68), Image.LANCZOS)
canvas.paste(logo, (70, 58), logo)
draw.text((154, 69), "8", font=font(38, 700), fill=WHITE)
b_w = draw.textlength("8", font=font(38, 700))
draw.text((154 + b_w, 69), "image", font=font(38, 700), fill=ORANGE)
draw.text((156, 112), "INFINITE CAMERA QUALITY", font=font(12, 600), fill=MUTED)

# Headline
headline_font = font(62, 700)
draw.text((68, 190), "Your phone photos,", font=headline_font, fill=WHITE)
draw.text((68, 266), "rebuilt at ", font=headline_font, fill=WHITE)
w1 = draw.textlength("rebuilt at ", font=headline_font)
draw.text((68 + w1, 266), "8K.", font=headline_font, fill=ORANGE)

# Subcopy
draw.text(
    (72, 380),
    "DSLR-quality 8K PNGs from everyday shots.",
    font=font(23, 400),
    fill=(205, 205, 210),
)
draw.text(
    (72, 414),
    "Faces and composition stay exactly the same.",
    font=font(23, 400),
    fill=(205, 205, 210),
)

# CTA pill
pill = (72, 480, 448, 544)
draw.rounded_rectangle(pill, radius=32, fill=ORANGE)
draw.text((100, 499), "Try 2 free enhancements", font=font(23, 700), fill=(5, 5, 5))
arrow_x = 404
draw.line([(arrow_x, 512), (arrow_x + 18, 512)], fill=(5, 5, 5), width=3)
draw.line([(arrow_x + 11, 504), (arrow_x + 19, 512), (arrow_x + 11, 520)], fill=(5, 5, 5), width=3)
draw.text((474, 503), "No card required", font=font(17, 500), fill=MUTED)

# Trust line
draw.text(
    (72, 582),
    "1 token per 8K image  ·  packs from $1  ·  no subscription",
    font=font(15, 500),
    fill=(135, 135, 142),
)

# Before/after split card on the right
card_x, card_y, card_w, card_h = 664, 88, 470, 454
after = cover(os.path.join(SAMPLES, "street-after.webp"), (card_w, card_h))
before = cover(os.path.join(SAMPLES, "street-before.webp"), (card_w, card_h))
mask = rounded_mask((card_w, card_h), 26)
# Drop shadow / glow border
draw.rounded_rectangle(
    (card_x - 7, card_y - 7, card_x + card_w + 7, card_y + card_h + 7),
    radius=32,
    outline=(70, 42, 20),
    width=2,
)
card = after.copy()
split = card_w // 2
card.paste(before.crop((0, 0, split, card_h)), (0, 0))
canvas.paste(card, (card_x, card_y), mask)

# Split line + handle
lx = card_x + split
draw.line([(lx, card_y + 14), (lx, card_y + card_h - 14)], fill=WHITE, width=3)
cx, cy, r = lx, card_y + card_h // 2, 22
draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=WHITE)
draw.line([(cx - 9, cy), (cx + 9, cy)], fill=(10, 10, 10), width=2)
draw.line([(cx - 6, cy - 5), (cx - 11, cy)], fill=(10, 10, 10), width=2)
draw.line([(cx - 6, cy + 5), (cx - 11, cy)], fill=(10, 10, 10), width=2)
draw.line([(cx + 6, cy - 5), (cx + 11, cy)], fill=(10, 10, 10), width=2)
draw.line([(cx + 6, cy + 5), (cx + 11, cy)], fill=(10, 10, 10), width=2)

# Labels
def chip(x, y, text, fg, bg):
    f = font(14, 700)
    tw = draw.textlength(text, font=f)
    draw.rounded_rectangle((x, y, x + tw + 26, y + 32), radius=16, fill=bg)
    draw.text((x + 13, y + 7), text, font=f, fill=fg)


chip(card_x + 18, card_y + 18, "BEFORE", WHITE, (5, 5, 5))
chip(card_x + card_w - 18 - (draw.textlength("AFTER 8K", font=font(14, 700)) + 26), card_y + 18, "AFTER 8K", (5, 5, 5), ORANGE)

out = os.path.join(PUBLIC, "og-image.png")
canvas.save(out, "PNG", optimize=True)
print("wrote", out, os.path.getsize(out), "bytes")
