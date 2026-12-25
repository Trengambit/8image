"""Content-moderation hooks.

Kie.ai / Nano Banana have their own safety filters. This module adds an
optional pre-upload image check (OpenAI omni-moderation) and classifies Kie
failure messages that indicate a content-policy rejection so those rejections
are surfaced clearly, tracked for admins, and never charge the user.
"""

import base64
import io
import logging

import requests
from PIL import Image, ImageOps

import config

logger = logging.getLogger(__name__)

PRE_UPLOAD_REJECTION_MESSAGE = (
    "This image can't be processed because it may violate our content policy. "
    "Please try a different photo."
)
GENERATION_REJECTION_MESSAGE = (
    "This image couldn't be processed because it may violate our content policy. "
    "Your credit was restored."
)

# Only categories that are unambiguously unsafe for a photo-enhancement tool
# are blocked automatically, with conservative score thresholds. Everything
# else is left to Kie.ai's own safety filter (which refunds on failure).
BLOCK_CATEGORIES = {
    "sexual/minors": 0.05,
    "sexual": 0.75,
    "illicit/violent": 0.85,
    "hate/threatening": 0.7,
    "harassment/threatening": 0.7,
    "self-harm/intent": 0.7,
}

_KIE_POLICY_KEYWORDS = (
    "safety",
    "content policy",
    "content_policy",
    "prohibited",
    "nsfw",
    "explicit",
    "sexual",
    "minor",
    "inappropriate",
    "violat",
    "moderation",
    "policy",
    "harmful",
    "sensitive content",
    "blocked content",
)


def provider_enabled() -> bool:
    return config.MODERATION_PROVIDER == "openai" and bool(config.OPENAI_API_KEY)


def _image_data_url(raw: bytes, mime: str) -> str:
    """Downscale the upload for moderation to keep the request small."""
    with Image.open(io.BytesIO(raw)) as src:
        src.load()
        img = ImageOps.exif_transpose(src)
        if img.mode not in ("RGB", "L"):
            if img.mode in ("RGBA", "LA", "P"):
                background = Image.new("RGB", img.size, (255, 255, 255))
                rgba = img.convert("RGBA")
                background.paste(rgba, mask=rgba.split()[-1])
                img = background
            else:
                img = img.convert("RGB")
        elif img.mode == "L":
            img = img.convert("RGB")
        img.thumbnail((1024, 1024))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=80)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{encoded}"


def moderate_image(raw: bytes, mime: str) -> dict:
    """Run optional pre-upload moderation.

    Returns {"allowed": bool, "provider": str, "categories": [str], "reason": str|None}.
    If the external provider is unreachable, generation is allowed to continue
    because Kie.ai applies its own safety filter and failed generations are
    refunded.
    """
    if not provider_enabled():
        return {"allowed": True, "provider": "none", "categories": [], "reason": None}
    try:
        data_url = _image_data_url(raw, mime)
        resp = requests.post(
            config.OPENAI_MODERATION_URL,
            headers={
                "Authorization": f"Bearer {config.OPENAI_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": config.OPENAI_MODERATION_MODEL,
                "input": [{"type": "image_url", "image_url": {"url": data_url}}],
            },
            timeout=20,
        )
        if resp.status_code >= 400:
            logger.warning("Moderation provider returned HTTP %s; relying on Kie filters", resp.status_code)
            return {"allowed": True, "provider": "openai", "categories": [], "reason": None}
        payload = resp.json()
        result = (payload.get("results") or [{}])[0] or {}
        categories = result.get("categories") or {}
        scores = result.get("category_scores") or {}
        triggered = []
        for name, threshold in BLOCK_CATEGORIES.items():
            if categories.get(name) and float(scores.get(name) or 0) >= threshold:
                triggered.append(name)
        if triggered:
            logger.warning("Pre-upload moderation rejected an image: %s", ",".join(triggered))
            return {
                "allowed": False,
                "provider": "openai",
                "categories": triggered,
                "reason": PRE_UPLOAD_REJECTION_MESSAGE,
            }
        return {"allowed": True, "provider": "openai", "categories": [], "reason": None}
    except (requests.RequestException, ValueError, OSError, TypeError) as exc:
        logger.warning("Moderation provider check failed (%s); relying on Kie filters", type(exc).__name__)
        return {"allowed": True, "provider": "openai", "categories": [], "reason": None}


def classify_failure(message: str | None) -> str | None:
    """Return GENERATION_REJECTION_MESSAGE if a Kie error looks policy-related."""
    text = str(message or "").lower()
    if any(keyword in text for keyword in _KIE_POLICY_KEYWORDS):
        return GENERATION_REJECTION_MESSAGE
    return None
