"""Thin client for Kie.ai's Nano Banana 3 API (upload, createTask, recordInfo)."""

import json
import logging
import time
import uuid

import requests

import config

logger = logging.getLogger(__name__)

CREATE_TASK_URL = f"{config.KIE_API_BASE}/jobs/createTask"
RECORD_INFO_URL = f"{config.KIE_API_BASE}/jobs/recordInfo"
CREDIT_URL = f"{config.KIE_API_BASE}/chat/credit"
UPLOAD_FILE_URL = f"{config.KIE_UPLOAD_BASE}/api/file-stream-upload"

# Locked after a 6-photo x 3-prompt A/B (18 real 8K generations, Dec 2026).
# Candidate 1 was the most faithful overall: it preserved geometry, text,
# portrait identity/skin texture and night mood better than the old prompt and
# avoided the subtle reframing seen with candidate 2 on the car photo.
PROMPT = """Act as a professional photo retoucher and colorist. Enhance the provided input image so it looks like it was captured with a high-end full-frame DSLR camera, without altering any of the original content.

Enhancements:
- Lighting & Shadows: Rebalance dynamic range and recover detail in shadows and highlights for a natural, balanced exposure. Add subtle, realistic depth without an HDR or over-processed look.
- Color & Tone: Apply a natural, film-like color grade. Correct dullness and color casts subtly, keeping skin tones and all colors true to life. Preserve the original time of day and mood — a night scene must stay a night scene, a sunset must stay a sunset.
- Clarity & Texture: Increase micro-contrast and fine texture (asphalt, foliage, fabric, skin) as if shot with a high-quality prime lens. Reduce digital noise and softness without oversharpening.

Camera Aesthetic:
The result should look like a photo shot on a 35mm or 50mm lens at f/5.6–f/8 with sharp focus across the frame and natural, realistic depth of field. Photorealistic and authentic.

Strict Constraints (CRITICAL):
- Do NOT add, remove, move, resize, or change any objects, people, vehicles, text, signs, logos, reflections, or background elements.
- Composition, crop, framing, rotation, perspective, geometry and depth of field must remain identical to the original image.
- Preserve people exactly: no beautification, no slimming, no skin smoothing, no reshaping, no age or expression changes. Keep facial identity, skin texture and natural imperfections.
- Preserve all existing text, signage, logos and reflections exactly as they appear.
- If the input is already well exposed and sharp, make only minimal changes; do not invent detail that is not present.
- Do NOT generate AI artifacts, plastic or painted textures, oversharpening, HDR halos, or exaggerated colors. Only use detail present in the original image.
- Only apply the global enhancements described above."""


class KieError(RuntimeError):
    def __init__(self, message: str, code=None):
        super().__init__(message)
        self.code = code


def log_safe_url(url: str) -> str:
    """Clip signed URLs for logs."""
    if not url:
        return ""
    return url if len(url) <= 120 else url[:117] + "..."


def _headers(api_key: str) -> dict:
    return {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}


def upload_image(raw: bytes, mime: str, ext: str, api_key: str | None = None) -> str:
    """Upload image bytes to Kie.ai and return the hosted file URL."""
    api_key = api_key or config.KIE_API_KEY
    if not api_key:
        raise KieError("KIE_API_KEY is not configured.", code=500)
    filename = f"{uuid.uuid4().hex}.{ext}"
    try:
        resp = requests.post(
            UPLOAD_FILE_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            files={"file": (filename, raw, mime)},
            data={"uploadPath": config.KIE_UPLOAD_PATH, "fileName": filename},
            timeout=120,
        )
    except requests.RequestException as exc:
        logger.exception("Kie.ai file upload request failed")
        raise KieError(f"Upload failed: {exc}", code=502) from exc

    try:
        upload_data = resp.json()
    except ValueError as exc:
        logger.error("Kie.ai upload returned invalid JSON (HTTP %s)", resp.status_code)
        raise KieError("Upload service returned invalid JSON.", code=502) from exc

    code = upload_data.get("code")
    if not upload_data.get("success") or code != 200:
        msg = upload_data.get("msg", "Unknown upload error")
        logger.error("Kie.ai file upload error: code=%s msg=%s", code, msg)
        raise KieError(f"Upload error (code {code}): {msg}", code=code or 502)

    url = (upload_data.get("data") or {}).get("downloadUrl")
    if not url:
        logger.error("Kie.ai upload missing downloadUrl: %s", str(upload_data)[:400])
        raise KieError("Upload response missing file URL.", code=502)
    return url


def create_task(image_url: str, api_key: str | None = None) -> str:
    """Create a Nano Banana 3 task and return its taskId."""
    api_key = api_key or config.KIE_API_KEY
    if not api_key:
        raise KieError("KIE_API_KEY is not configured.", code=500)
    payload = {
        "model": config.KIE_MODEL,
        "input": {
            "prompt": PROMPT,
            "image_input": [image_url],
            "resolution": config.KIE_RESOLUTION,
            "output_format": config.KIE_OUTPUT_FORMAT,
            "background": config.KIE_BACKGROUND,
            "aspect_ratio": config.KIE_ASPECT_RATIO,
        },
    }
    try:
        resp = requests.post(
            CREATE_TASK_URL,
            headers=_headers(api_key),
            json=payload,
            timeout=40,
        )
    except requests.RequestException as exc:
        logger.exception("Kie.ai createTask request failed")
        raise KieError(f"API request failed: {exc}", code=502) from exc

    try:
        resp_data = resp.json()
    except ValueError as exc:
        logger.error("Kie.ai createTask returned invalid JSON (HTTP %s)", resp.status_code)
        raise KieError("Kie.ai returned invalid JSON.", code=502) from exc

    code = resp_data.get("code")
    if code != 200:
        msg = resp_data.get("msg", "Unknown API error")
        logger.warning("Kie.ai createTask error: code=%s msg=%s", code, msg)
        raise KieError(f"Kie.ai error (code {code}): {msg}", code=code)

    task_id = (resp_data.get("data") or {}).get("taskId")
    if not task_id:
        logger.error("Kie.ai createTask missing taskId: %s", str(resp_data)[:400])
        raise KieError("Kie.ai response missing taskId.", code=502)
    return task_id


def get_task(task_id: str, api_key: str | None = None) -> dict:
    """Fetch task details from Kie.ai. Returns the `data` object."""
    api_key = api_key or config.KIE_API_KEY
    headers = {"Authorization": f"Bearer {api_key}"}
    try:
        resp = requests.get(
            RECORD_INFO_URL,
            headers=headers,
            params={"taskId": task_id},
            timeout=30,
        )
        poll_data = resp.json()
    except requests.RequestException as exc:
        raise KieError(f"Polling request failed: {exc}", code=502) from exc
    except ValueError as exc:
        raise KieError("Polling returned invalid JSON.", code=502) from exc

    code = poll_data.get("code")
    if code != 200:
        raise KieError(
            f"Kie.ai recordInfo error (code {code}): {poll_data.get('msg', 'Unknown error')}",
            code=code,
        )
    return poll_data.get("data") or {}


def extract_result_url(task: dict) -> str | None:
    result_json = task.get("resultJson")
    if result_json:
        try:
            parsed = json.loads(result_json) if isinstance(result_json, str) else result_json
            urls = parsed.get("resultUrls") or []
            if urls:
                return urls[0]
        except (ValueError, TypeError, AttributeError):
            logger.warning("Could not parse resultJson: %s", str(result_json)[:300])
    result_urls = task.get("resultUrls")
    if isinstance(result_urls, list) and result_urls:
        return result_urls[0]
    return None


def download_result(url: str) -> bytes:
    try:
        resp = requests.get(url, timeout=180)
        resp.raise_for_status()
    except requests.RequestException as exc:
        raise KieError(f"Could not download generated image: {exc}", code=502) from exc
    return resp.content


def stream_result(url: str):
    """Open a streaming GET for a result file. Caller must close the response."""
    try:
        resp = requests.get(url, stream=True, timeout=(20, 240))
        if resp.status_code >= 400:
            code = resp.status_code if resp.status_code in (403, 404, 410) else 502
            resp.close()
            raise KieError(
                f"Could not download generated image from Kie.ai (HTTP {resp.status_code}).",
                code=code,
            )
    except requests.RequestException as exc:
        raise KieError(f"Could not download generated image from Kie.ai: {exc}", code=502) from exc
    return resp


def get_account_credits(api_key: str | None = None) -> float | None:
    """Best-effort live Kie credit balance for the admin panel."""
    api_key = api_key or config.KIE_API_KEY
    if not api_key:
        return None
    try:
        resp = requests.get(
            CREDIT_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=10,
        )
        data = resp.json()
        if data.get("code") == 200:
            return float(data.get("data"))
    except (requests.RequestException, ValueError, TypeError):
        logger.warning("Could not fetch Kie.ai credit balance")
    return None


def utc_stamp() -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())
