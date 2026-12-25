"""Build desktop/app icons from the AI-generated master logo (assets/logo.png)."""

from PIL import Image

SOURCE = "assets/logo.png"
logo = Image.open(SOURCE).convert("RGB")

# Desktop icon (.ico) with common Windows sizes
logo.resize((256, 256), Image.LANCZOS).save(
    "8image.ico",
    format="ICO",
    sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
# Square PNG mark
logo.resize((512, 512), Image.LANCZOS).save("8image.png")

# Browser / PWA assets served from frontend/public
logo.resize((512, 512), Image.LANCZOS).save("frontend/public/logo.png")
logo.resize((192, 192), Image.LANCZOS).save("frontend/public/logo-192.png")
logo.resize((64, 64), Image.LANCZOS).save("frontend/public/favicon-64.png")
logo.resize((32, 32), Image.LANCZOS).save("frontend/public/favicon-32.png")
logo.resize((48, 48), Image.LANCZOS).save(
    "frontend/public/favicon.ico",
    format="ICO",
    sizes=[(16, 16), (32, 32), (48, 48)],
)
print("Created 8image.ico, 8image.png and frontend/public favicon/logo assets")
