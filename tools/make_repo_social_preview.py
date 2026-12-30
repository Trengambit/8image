"""Build the 1280x640 GitHub repository social preview card.

Sources: ``assets/github/social-preview-{before,after}.webp`` — downscaled
snapshots of the "Street sedan, rebuilt" pair used as the current landing-page
hero demo (an approved public-gallery entry; see README acknowledgements).
Output: ``.github/social-preview.png`` (~0.6 MB, under GitHub's 1 MB limit).

Rendered at 2x and downsampled for crisp type and rounded edges. GitHub does
not expose a REST or GraphQL API for repository social preview images: upload
the PNG once at Settings → Social preview → Edit → Upload an image. Re-run
this script after changing the copy, fonts, logo or pair.

Usage:
    python tools/make_repo_social_preview.py
    python tools/make_repo_social_preview.py --before path/to/before.webp --after path/to/after.webp
"""

import argparse
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, "assets", "fonts")
PUBLIC = os.path.join(ROOT, "frontend", "public")
DEFAULT_BEFORE = os.path.join(ROOT, "assets", "github", "social-preview-before.webp")
DEFAULT_AFTER = os.path.join(ROOT, "assets", "github", "social-preview-after.webp")
DEFAULT_OUT = os.path.join(ROOT, ".github", "social-preview.png")

S = 2  # supersampling factor
W, H = 1280, 640
ORANGE = (249, 115, 22)
WHITE = (250, 250, 250)
MUTED = (165, 165, 172)
DIM = (125, 125, 132)
BG = (5, 5, 5)


def px(v):
    return round(v * S)


def font(size, weight=700, family="SpaceGrotesk"):
    path = os.path.join(FONTS, f"{family}-Variable.ttf")
    f = ImageFont.truetype(path, px(size))
    if weight:
        try:
            f.set_variation_by_axes([weight])
        except OSError:
            pass
    return f


def cover(path, size):
    """Center-crop an image to fill ``size`` without distortion."""
    im = Image.open(path).convert("RGB")
    tw, th = size
    scale = max(tw / im.width, th / im.height)
    nw, nh = round(im.width * scale), round(im.height * scale)
    im = im.resize((nw, nh), Image.LANCZOS)
    left = (nw - tw) // 2
    top = (nh - th) // 2
    return im.crop((left, top, left + tw, top + th))


def rounded_mask(size, radius):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def tracked_text(draw, xy, text, f, fill, tracking=0.0):
    """Draw text with extra letter spacing; ``tracking`` is in final-pixel units."""
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=f, fill=fill)
        x += draw.textlength(ch, font=f) + tracking * S
    return x


def logo_mark(height, color=None):
    """Return the infinity mark cropped to its alpha bounds, optionally recolored."""
    logo = Image.open(os.path.join(PUBLIC, "logo.png")).convert("RGBA")
    mark = logo.crop(logo.getbbox())
    width = round(mark.width * height / mark.height)
    mark = mark.resize((width, height), Image.LANCZOS)
    if color is not None:
        tinted = Image.new("RGBA", mark.size, color + (255,))
        tinted.putalpha(mark.getchannel("A"))
        mark = tinted
    return mark


def build(before_path, after_path, out_path):
    canvas = Image.new("RGB", (px(W), px(H)), BG)

    # Warm orange glow, matching the landing/OG palette.
    glow = Image.new("RGB", (px(W), px(H)), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((px(-280), px(-360), px(680), px(470)), fill=(72, 30, 7))
    gd.ellipse((px(780), px(350), px(1540), px(1030)), fill=(33, 14, 3))
    glow = glow.filter(ImageFilter.GaussianBlur(px(125)))
    canvas = Image.blend(canvas, Image.blend(canvas, glow, 0.62), 0.8)
    draw = ImageDraw.Draw(canvas)

    # Fine editorial grid.
    for x in range(0, px(W), px(64)):
        draw.line([(x, 0), (x, px(H))], fill=(16, 16, 17), width=px(1))
    for y in range(0, px(H), px(64)):
        draw.line([(0, y), (px(W), y)], fill=(16, 16, 17), width=px(1))

    # ---- Header: logo mark, wordmark, tagline, license badge -----------
    mark = logo_mark(px(44))
    canvas.paste(mark, (px(66), px(60)), mark)

    word_x = px(66) + mark.width + px(16)
    word_f = font(38, 700)
    draw.text((word_x, px(48)), "8", font=word_f, fill=WHITE)
    draw.text((word_x + draw.textlength("8", font=word_f), px(48)), "image", font=word_f, fill=ORANGE)
    tracked_text(
        draw,
        (word_x + px(2), px(96)),
        "INFINITE CAMERA QUALITY",
        font(10.5, 600, "JetBrainsMono"),
        MUTED,
        tracking=1.35,
    )

    badge_text = "AGPL-3.0"
    badge_f = font(13, 600, "JetBrainsMono")
    badge_x2, badge_y1, badge_y2 = px(642), px(56), px(94)
    badge_x1 = badge_x2 - draw.textlength(badge_text, font=badge_f) - px(42)
    draw.rounded_rectangle(
        (badge_x1, badge_y1, badge_x2, badge_y2), radius=px(19), outline=(110, 64, 28), width=px(2)
    )
    dot_y = (badge_y1 + badge_y2) // 2
    draw.ellipse((badge_x1 + px(16), dot_y - px(3), badge_x1 + px(22), dot_y + px(3)), fill=ORANGE)
    draw.text((badge_x1 + px(29), badge_y1 + px(12)), badge_text, font=badge_f, fill=WHITE)

    # ---- Eyebrow, headline, subcopy ------------------------------------
    ex, ey = px(66), px(168)
    draw.ellipse((ex, ey + px(7), ex + px(8), ey + px(15)), fill=ORANGE)
    tracked_text(
        draw,
        (ex + px(18), ey),
        "OPEN-SOURCE PHOTO ENHANCEMENT SAAS",
        font(14, 600, "JetBrainsMono"),
        (245, 150, 80),
        tracking=0.6,
    )

    head_f = font(82, 700)
    draw.text((px(64), px(198)), "Phone photos,", font=head_f, fill=WHITE)
    line2_y = px(198) + px(86)
    draw.text((px(64), line2_y), "rebuilt at ", font=head_f, fill=WHITE)
    draw.text((px(64) + draw.textlength("rebuilt at ", font=head_f), line2_y), "8K.", font=head_f, fill=ORANGE)

    sub_f = font(21.5, 400)
    draw.text((px(68), px(404)), "A complete, self-hostable photo-enhancement SaaS.", font=sub_f, fill=(208, 208, 213))
    draw.text((px(68), px(438)), "Flask + React · SQLite · Stripe billing · Kie.ai.", font=sub_f, fill=(208, 208, 213))

    # ---- Repo URL pill + contribution note ------------------------------
    pill_x1, pill_y1, pill_x2, pill_y2 = px(66), px(508), px(490), px(566)
    draw.rounded_rectangle((pill_x1, pill_y1, pill_x2, pill_y2), radius=px(29), fill=ORANGE)
    url_f = font(16, 700, "JetBrainsMono")
    url = "github.com/Trengambit/8image"
    draw.text((pill_x1 + px(26), pill_y1 + px(15)), url, font=url_f, fill=(8, 8, 8))
    arrow_x = pill_x1 + px(26) + draw.textlength(url, font=url_f) + px(22)
    arrow_y = pill_y1 + px(29)
    draw.line([(arrow_x, arrow_y), (arrow_x + px(18), arrow_y)], fill=(8, 8, 8), width=px(3))
    draw.line(
        [(arrow_x + px(11), arrow_y - px(8)), (arrow_x + px(19), arrow_y), (arrow_x + px(11), arrow_y + px(8))],
        fill=(8, 8, 8),
        width=px(3),
    )
    tracked_text(draw, (px(68), px(588)), "ISSUES & PRs WELCOME", font(11, 500, "JetBrainsMono"), DIM, tracking=0.8)

    # ---- Before/after compare card --------------------------------------
    cx, cy, cw, ch = 700, 74, 516, 500
    x1, y1, x2, y2 = px(cx), px(cy), px(cx + cw), px(cy + ch)

    halo = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(halo).rounded_rectangle(
        (x1 - px(10), y1 - px(10), x2 + px(10), y2 + px(10)), radius=px(34), fill=(249, 115, 22, 64)
    )
    halo = halo.filter(ImageFilter.GaussianBlur(px(14)))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), halo).convert("RGB")
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle(
        (x1 - px(5), y1 - px(5), x2 + px(5), y2 + px(5)), radius=px(31), outline=(80, 46, 22), width=px(2)
    )

    card = cover(after_path, (px(cw), px(ch))).convert("RGBA")
    before = cover(before_path, (px(cw), px(ch)))
    split = px(cw) // 2
    card.paste(before.crop((0, 0, split, px(ch))), (0, 0))

    card_layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    card_layer.paste(card, (x1, y1), rounded_mask((px(cw), px(ch)), px(26)))
    cl = ImageDraw.Draw(card_layer)

    sx = x1 + split
    cl.line([(sx, y1 + px(16)), (sx, y2 - px(16))], fill=(250, 250, 250, 235), width=px(3))
    handle_y = y1 + px(ch) // 2
    r = px(29)
    cl.ellipse(
        (sx - r, handle_y - r, sx + r, handle_y + r),
        fill=(249, 115, 22, 255),
        outline=(255, 255, 255, 110),
        width=px(2),
    )
    white_mark = logo_mark(px(27), color=(255, 255, 255))
    card_layer.alpha_composite(white_mark, (sx - white_mark.width // 2, handle_y - white_mark.height // 2))

    def chip(x, y, text, fg, bg, right=False):
        f = font(12, 700, "JetBrainsMono")
        pad_x, chip_h = px(14), px(34)
        w = cl.textlength(text, font=f) + pad_x * 2
        if right:
            x -= w
        cl.rounded_rectangle((x, y, x + w, y + chip_h), radius=chip_h // 2, fill=bg)
        cl.text((x + pad_x, y + px(9)), text, font=f, fill=fg)

    chip(x1 + px(18), y1 + px(18), "BEFORE", WHITE, (5, 5, 5, 220))
    chip(x2 - px(18), y1 + px(18), "AFTER · 8K", (8, 8, 8, 255), (249, 115, 22, 255), right=True)

    canvas = Image.alpha_composite(canvas.convert("RGBA"), card_layer).convert("RGB")
    draw = ImageDraw.Draw(canvas)

    # Caption beneath the compare card.
    cap_y = px(588)
    draw.rectangle((px(704), cap_y + px(7), px(712), cap_y + px(15)), fill=ORANGE)
    draw.text((px(724), cap_y), "Street sedan, rebuilt", font=font(17, 600), fill=WHITE)
    caption_right = "REAL PUBLIC-GALLERY RESULT"
    caption_f = font(11, 500, "JetBrainsMono")
    draw.text(
        (px(1216) - draw.textlength(caption_right, font=caption_f), cap_y + px(4)),
        caption_right,
        font=caption_f,
        fill=DIM,
    )

    out = canvas.resize((W, H), Image.LANCZOS)
    out.save(out_path, "PNG", optimize=True)
    print(f"wrote {out_path} ({out.size[0]}x{out.size[1]}, {os.path.getsize(out_path):,} bytes)")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--before", default=DEFAULT_BEFORE, help="before image (default: assets/github/social-preview-before.webp)")
    parser.add_argument("--after", default=DEFAULT_AFTER, help="after image (default: assets/github/social-preview-after.webp)")
    parser.add_argument("--out", default=DEFAULT_OUT, help="output PNG (default: .github/social-preview.png)")
    args = parser.parse_args()
    build(args.before, args.after, args.out)


if __name__ == "__main__":
    main()
