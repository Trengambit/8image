"""Dynamic watermark font catalog backed by the public Fontsource API.

This module is intentionally free of Flask imports so it can be used both by
the admin/showcase HTTP layer and by server-side PIL watermark baking.

Fontsource resources:
  * Catalog list:  https://api.fontsource.org/v1/fonts
  * Font details:  https://api.fontsource.org/v1/fonts/<id>
  * Static files:  the jsDelivr URLs found in each font's ``variants`` map.
                   Fontsource commonly lists only WOFF2 files; most families
                   also serve a matching TTF, which we try first by deriving
                   its URL from the WOFF2 URL. WOFF2 is the fallback for
                   families that publish no TTF.

Everything fetched from the network is cached under ``font_cache_dir()``
(``config.FONT_CACHE_DIR`` or ``<DATA_DIR>/fonts``):
  * ``catalog.json``             Fontsource catalog list (24h TTL)
  * ``meta-<font_id>.json``      Per-font metadata including variants (24h TTL)
  * ``<font_id>-<weight>.ttf``   Downloaded static font file (TTF, or WOFF2
                                 when Fontsource has no TTF for that family)

Catalog searches degrade gracefully to stale disk cache or a small curated
fallback list when Fontsource is unreachable. Metadata/font downloads raise
``FontError`` when no usable cache exists so HTTP callers can return 404/502.
"""

from __future__ import annotations

import copy
import io
import json
import logging
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

import config
import rate_limit

try:  # Pillow is optional for catalog browsing; used to validate downloaded fonts.
    from PIL import ImageFont
except Exception:  # pragma: no cover - exercised only without Pillow installed
    ImageFont = None

logger = logging.getLogger(__name__)

CATALOG_URL = "https://api.fontsource.org/v1/fonts"
FONT_META_URL = "https://api.fontsource.org/v1/fonts/{font_id}"
USER_AGENT = "8image-font-catalog/1.0 (+https://image.8thfloorhq.com)"

CACHE_TTL_SECONDS = 24 * 60 * 60
HTTP_TIMEOUT_SECONDS = 15
CATALOG_RETRY_BACKOFF_SECONDS = 5 * 60
MIN_FONT_BYTES = 1024
MAX_FONT_BYTES = 25 * 1024 * 1024
MAX_JSON_BYTES = 32 * 1024 * 1024

CATALOG_CACHE_FILENAME = "catalog.json"
META_CACHE_TEMPLATE = "meta-{font_id}.json"

FONT_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}$")

ALLOWED_CATEGORIES = ("sans-serif", "serif", "display", "handwriting", "monospace")
STYLE_CATEGORIES = (
    "bold-headline",
    "condensed",
    "elegant",
    "modern",
    "vintage",
    "tech",
    "minimal",
)
CATEGORY_ORDER = ALLOWED_CATEGORIES + STYLE_CATEGORIES
_STYLE_SETS = {
    "condensed": {
        "bebas-neue",
        "anton",
        "oswald",
        "barlow-condensed",
        "archivo-narrow",
        "saira-condensed",
        "teko",
        "fjalla-one",
        "league-gothic",
        "pathway-gothic-one",
        "six-caps",
        "yatra-one",
    },
    "elegant": {
        "playfair-display",
        "playfair",
        "cinzel",
        "cormorant-garamond",
        "eb-garamond",
        "libre-baskerville",
        "libra-baskerville",
        "bodoni-moda",
        "great-vibes",
        "italianno",
        "allura",
        "parisienne",
        "tangerine",
        "dm-serif-display",
        "abril-fatface",
        "lora",
        "merriweather",
    },
    "modern": {
        "inter",
        "poppins",
        "montserrat",
        "space-grotesk",
        "dm-sans",
        "manrope",
        "outfit",
        "plus-jakarta-sans",
        "sora",
        "lexend",
        "figtree",
        "urbanist",
        "jost",
        "rubik",
        "work-sans",
    },
    "vintage": {
        "bangers",
        "lobster",
        "permanent-marker",
        "righteous",
        "pacifico",
        "shrikhand",
        "alfa-slab-one",
        "vibes",
        "satisfy",
        "cookie",
        "kaushan-script",
        "marck-script",
    },
    "tech": {
        "jetbrains-mono",
        "fira-code",
        "source-code-pro",
        "ibm-plex-mono",
        "space-mono",
        "roboto-mono",
        "orbitron",
        "rajdhani",
        "chakra-petch",
        "audiowide",
        "exo-2",
        "michroma",
        "oxanium",
        "share-tech-mono",
        "press-start-2p",
    },
    "minimal": {
        "inter",
        "roboto",
        "open-sans",
        "lato",
        "raleway",
        "work-sans",
        "ibm-plex-sans",
        "source-sans-3",
        "noto-sans",
        "dm-sans",
        "karla",
        "mulish",
    },
}
_CATEGORY_ALIASES = {
    "sans": "sans-serif",
    "sans serif": "sans-serif",
    "sans-serif": "sans-serif",
    "serif": "serif",
    "display": "display",
    "handwriting": "handwriting",
    "script": "handwriting",
    "cursive": "handwriting",
    "mono": "monospace",
    "monospace": "monospace",
}


class FontError(Exception):
    """Raised for invalid/unknown fonts or failed font metadata/file fetches.

    ``status`` is a hint for HTTP endpoints (400 invalid id, 404 unknown font,
    429 throttled/busy, 502 upstream/download failure). ``retry_after`` is an
    optional number of seconds for the HTTP ``Retry-After`` header.
    """

    def __init__(self, message: str, status: int = 502, retry_after: int | None = None):
        super().__init__(message)
        self.status = int(status)
        self.retry_after = retry_after


# ── Bundled fonts (mirrors showcase.WATERMARK_FONTS) ───────────────────
BUILTIN_FONTS: dict[str, dict] = {
    "space-grotesk": {
        "label": "Space Grotesk",
        "file": "SpaceGrotesk-Variable.ttf",
        "min_weight": 300,
        "max_weight": 700,
        "builtin": True,
    },
    "inter": {
        "label": "Inter",
        "file": "Inter-Variable.ttf",
        "min_weight": 100,
        "max_weight": 900,
        "builtin": True,
    },
    "oswald": {
        "label": "Oswald",
        "file": "Oswald-Variable.ttf",
        "min_weight": 200,
        "max_weight": 700,
        "builtin": True,
    },
    "playfair": {
        "label": "Playfair Display",
        "file": "PlayfairDisplay-Variable.ttf",
        "min_weight": 400,
        "max_weight": 900,
        "builtin": True,
    },
    "montserrat": {
        "label": "Montserrat",
        "file": "Montserrat-Variable.ttf",
        "min_weight": 100,
        "max_weight": 900,
        "builtin": True,
    },
    "caveat": {
        "label": "Caveat",
        "file": "Caveat-Variable.ttf",
        "min_weight": 400,
        "max_weight": 700,
        "builtin": True,
    },
    "jetbrains-mono": {
        "label": "JetBrains Mono",
        "file": "JetBrainsMono-Variable.ttf",
        "min_weight": 100,
        "max_weight": 800,
        "builtin": True,
    },
}

_BUILTIN_CATEGORIES = {
    "space-grotesk": "sans-serif",
    "inter": "sans-serif",
    "oswald": "sans-serif",
    "playfair": "serif",
    "montserrat": "sans-serif",
    "caveat": "handwriting",
    "jetbrains-mono": "monospace",
}
_BUILTIN_LICENSE = "OFL-1.1"

# Curated ordering for query-less catalog browsing; unknown ids sort alphabetically.
POPULAR_FONT_IDS = (
    "roboto",
    "open-sans",
    "lato",
    "montserrat",
    "poppins",
    "inter",
    "oswald",
    "raleway",
    "nunito",
    "ubuntu",
    "bebas-neue",
    "anton",
    "barlow",
    "archivo",
    "lora",
    "merriweather",
    "cinzel",
    "great-vibes",
    "pacifico",
    "lobster",
    "righteous",
    "permanent-marker",
    "bangers",
    "roboto-mono",
    "fira-code",
    "source-code-pro",
    "ibm-plex-mono",
    "space-mono",
    "dm-sans",
    "manrope",
    "outfit",
    "plus-jakarta-sans",
    "sora",
    "lexend",
    "figtree",
    "urbanist",
    "work-sans",
    "rubik",
    "noto-sans",
    "jost",
    "quicksand",
    "karla",
    "mulish",
    "dancing-script",
    "cormorant-garamond",
    "eb-garamond",
    "libre-baskerville",
    "bodoni-moda",
    "dm-serif-display",
    "abril-fatface",
    "barlow-condensed",
    "archivo-narrow",
    "saira-condensed",
    "teko",
    "fjalla-one",
    "league-gothic",
    "orbitron",
    "rajdhani",
    "chakra-petch",
    "audiowide",
    "exo-2",
    "michroma",
    "oxanium",
    "share-tech-mono",
    "alfa-slab-one",
    "shrikhand",
    "satisfy",
    "cookie",
    "kaushan-script",
    "marck-script",
    "italianno",
    "allura",
    "parisienne",
    "tangerine",
    "playfair-display",
    "ibm-plex-sans",
    "source-sans-3",
    "space-grotesk",
    "playfair",
    "caveat",
    "jetbrains-mono",
)
_POPULAR_RANK = {font_id: rank for rank, font_id in enumerate(POPULAR_FONT_IDS)}
_UNRANKED = 10_000


def _weight_range(low: int, high: int) -> list[int]:
    weights = list(range(int(low), int(high) + 1, 100))
    if not weights or weights[-1] != int(high):
        weights.append(int(high))
    return sorted({w for w in weights if int(low) <= w <= int(high)})


# Small offline fallback catalog used when Fontsource cannot be reached and
# there is no cached catalog on disk. Builtins are merged in separately.
_FALLBACK_FONTS: list[dict] = [
    {
        "id": "bebas-neue",
        "family": "Bebas Neue",
        "category": "display",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "anton",
        "family": "Anton",
        "category": "display",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "poppins",
        "family": "Poppins",
        "category": "sans-serif",
        "weights": _weight_range(100, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "raleway",
        "family": "Raleway",
        "category": "sans-serif",
        "weights": _weight_range(100, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "barlow",
        "family": "Barlow",
        "category": "sans-serif",
        "weights": _weight_range(100, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "archivo",
        "family": "Archivo",
        "category": "sans-serif",
        "weights": _weight_range(100, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "roboto",
        "family": "Roboto",
        "category": "sans-serif",
        "weights": _weight_range(100, 900),
        "variable": True,
        "license": "Apache-2.0",
    },
    {
        "id": "open-sans",
        "family": "Open Sans",
        "category": "sans-serif",
        "weights": _weight_range(300, 800),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "lora",
        "family": "Lora",
        "category": "serif",
        "weights": _weight_range(400, 700),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "merriweather",
        "family": "Merriweather",
        "category": "serif",
        "weights": _weight_range(300, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "cinzel",
        "family": "Cinzel",
        "category": "serif",
        "weights": _weight_range(400, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "playfair-display",
        "family": "Playfair Display",
        "category": "serif",
        "weights": _weight_range(400, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "great-vibes",
        "family": "Great Vibes",
        "category": "handwriting",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "pacifico",
        "family": "Pacifico",
        "category": "handwriting",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "lobster",
        "family": "Lobster",
        "category": "handwriting",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "dancing-script",
        "family": "Dancing Script",
        "category": "handwriting",
        "weights": _weight_range(400, 700),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "permanent-marker",
        "family": "Permanent Marker",
        "category": "handwriting",
        "weights": [400],
        "variable": False,
        "license": "Apache-2.0",
    },
    {
        "id": "righteous",
        "family": "Righteous",
        "category": "display",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "bangers",
        "family": "Bangers",
        "category": "display",
        "weights": [400],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "roboto-mono",
        "family": "Roboto Mono",
        "category": "monospace",
        "weights": _weight_range(100, 700),
        "variable": True,
        "license": "Apache-2.0",
    },
    {
        "id": "fira-code",
        "family": "Fira Code",
        "category": "monospace",
        "weights": _weight_range(300, 700),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "ubuntu",
        "family": "Ubuntu",
        "category": "sans-serif",
        "weights": [300, 400, 500, 700],
        "variable": False,
        "license": "UFL-1.0",
    },
    {
        "id": "lato",
        "family": "Lato",
        "category": "sans-serif",
        "weights": [100, 300, 400, 700, 900],
        "variable": False,
        "license": "OFL-1.1",
    },
    {
        "id": "nunito",
        "family": "Nunito",
        "category": "sans-serif",
        "weights": _weight_range(200, 900),
        "variable": True,
        "license": "OFL-1.1",
    },
    {
        "id": "quicksand",
        "family": "Quicksand",
        "category": "sans-serif",
        "weights": _weight_range(300, 700),
        "variable": True,
        "license": "OFL-1.1",
    },
]


# ── Validation / normalization ────────────────────────────────────────
def normalize_font_id(value) -> str | None:
    """Return a lowercase Fontsource-style slug, or None if invalid."""
    if not isinstance(value, str):
        return None
    slug = value.strip().lower()
    if not slug or FONT_ID_RE.fullmatch(slug) is None:
        return None
    return slug


def _normalize_category(value) -> str | None:
    if value is None:
        return None
    raw = str(value).strip().lower()
    mapped = _CATEGORY_ALIASES.get(raw, raw)
    return mapped if mapped in ALLOWED_CATEGORIES else None


def _coerce_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


def _coerce_license(value) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()[:120]
    return str(value)[:120]


def _clean_family(value, fallback_value, font_id: str) -> str:
    for candidate in (value, fallback_value, font_id):
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()[:120]
    return font_id


def _extract_weights(raw: dict) -> list[int]:
    weights: set[int] = set()
    raw_weights = raw.get("weights")
    if isinstance(raw_weights, (list, tuple, set)):
        for item in raw_weights:
            try:
                weight = int(round(float(item)))
            except (TypeError, ValueError):
                continue
            if 1 <= weight <= 1000:
                weights.add(weight)
    variants = raw.get("variants")
    if isinstance(variants, dict):
        for key in variants.keys():
            try:
                weight = int(round(float(str(key))))
            except (TypeError, ValueError):
                continue
            if 1 <= weight <= 1000:
                weights.add(weight)
    if not weights:
        weights.add(400)
    return sorted(weights)


def _catalog_entry_to_item(raw) -> dict | None:
    if not isinstance(raw, dict):
        return None
    font_id = normalize_font_id(raw.get("id"))
    if font_id is None:
        return None
    category = _normalize_category(raw.get("category"))
    if category is None:
        return None
    weights = _extract_weights(raw)
    item = {
        "id": font_id,
        "family": _clean_family(raw.get("family"), raw.get("label"), font_id),
        "category": category,
        "weights": weights,
        "variable": _coerce_bool(raw.get("variable")),
        "license": _coerce_license(raw.get("license")),
        "builtin": False,
    }
    item["categories"] = _item_categories(item)
    return item


def _builtin_weights(font_id: str) -> list[int]:
    cfg = BUILTIN_FONTS[font_id]
    return _weight_range(cfg["min_weight"], cfg["max_weight"])


def _builtin_item(font_id: str) -> dict:
    cfg = BUILTIN_FONTS[font_id]
    item = {
        "id": font_id,
        "family": cfg["label"],
        "category": _BUILTIN_CATEGORIES.get(font_id, "sans-serif"),
        "weights": _builtin_weights(font_id),
        "variable": True,
        "license": _BUILTIN_LICENSE,
        "builtin": True,
    }
    item["categories"] = _item_categories(item)
    return item


def _item_categories(item: dict) -> list[str]:
    """Primary Fontsource category plus curated style tags for browsing."""
    primary = item.get("category") or "sans-serif"
    font_id = item.get("id") or ""
    weights = item.get("weights") or []
    cats = [primary]
    lowered = font_id.lower()
    for style in STYLE_CATEGORIES:
        matched = font_id in _STYLE_SETS.get(style, set())
        if not matched:
            if style == "bold-headline":
                matched = primary == "display" or (
                    primary in ("sans-serif", "display")
                    and any(isinstance(w, (int, float)) and w >= 700 for w in weights)
                )
            elif style == "condensed":
                matched = any(
                    token in lowered
                    for token in ("condensed", "narrow", "compressed")
                )
            elif style == "tech":
                matched = primary == "monospace"
        if matched and style not in cats:
            cats.append(style)
    return cats


def _builtin_meta(font_id: str) -> dict:
    cfg = BUILTIN_FONTS[font_id]
    return {
        "id": font_id,
        "family": cfg["label"],
        "category": _BUILTIN_CATEGORIES.get(font_id, "sans-serif"),
        "weights": _builtin_weights(font_id),
        "variable": True,
        "variants": {},
        "license": _BUILTIN_LICENSE,
        "builtin": True,
        "min_weight": int(cfg["min_weight"]),
        "max_weight": int(cfg["max_weight"]),
    }


# ── Cache directory and disk helpers ──────────────────────────────────
def font_cache_dir() -> str:
    """Return (and create) the local font cache directory."""
    base = getattr(config, "FONT_CACHE_DIR", None)
    if not base:
        data_dir = getattr(config, "DATA_DIR", None) or os.path.join(
            getattr(config, "BASE_DIR", os.path.dirname(os.path.abspath(__file__))),
            "instance",
        )
        base = os.path.join(data_dir, "fonts")
    path = os.path.abspath(os.path.expanduser(str(base)))
    os.makedirs(path, exist_ok=True)
    return path


def _cache_path(filename: str) -> str:
    return os.path.join(font_cache_dir(), filename)


def _write_cache_document(path: str, data) -> None:
    tmp = None
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = f"{path}.{uuid.uuid4().hex}.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(
                {"fetched_at": time.time(), "data": data},
                fh,
                ensure_ascii=False,
                separators=(",", ":"),
            )
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except OSError as exc:
        logger.warning("Could not write font cache %s: %s", path, exc)
        if tmp:
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except OSError:
                pass


def _read_cache_document(path: str):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, ValueError, TypeError):
        return None
    if isinstance(doc, dict) and "data" in doc:
        try:
            fetched_at = float(doc.get("fetched_at"))
        except (TypeError, ValueError):
            try:
                fetched_at = os.path.getmtime(path)
            except OSError:
                fetched_at = 0.0
        return fetched_at, doc.get("data")
    if isinstance(doc, list):
        try:
            fetched_at = os.path.getmtime(path)
        except OSError:
            fetched_at = 0.0
        return fetched_at, doc
    return None


def _read_catalog_disk() -> tuple[float, list] | None:
    doc = _read_cache_document(_cache_path(CATALOG_CACHE_FILENAME))
    if doc and isinstance(doc[1], list) and doc[1]:
        return doc[0], doc[1]
    return None


def _read_meta_disk(font_id: str) -> tuple[float, dict] | None:
    path = _cache_path(META_CACHE_TEMPLATE.format(font_id=font_id))
    doc = _read_cache_document(path)
    if not doc or not isinstance(doc[1], dict):
        return None
    data = doc[1]
    if data.get("id") != font_id:
        return None
    if not isinstance(data.get("variants"), dict):
        return None
    return doc[0], data


# ── Network helpers (stdlib urllib only) ──────────────────────────────
def _valid_http_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
    except Exception:
        return False
    return parsed.scheme in ("https", "http") and bool(parsed.netloc)


def _http_fetch(url: str, accept: str = "*/*") -> bytes:
    if not _valid_http_url(url):
        raise FontError("Invalid font resource URL.", status=502)
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": accept},
    )
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            data = response.read(MAX_JSON_BYTES + 1)
    except urllib.error.HTTPError as exc:
        status = 404 if int(getattr(exc, "code", 0) or 0) == 404 else 502
        raise FontError(
            f"Fontsource returned HTTP {exc.code} for {url}.", status=status
        ) from exc
    except Exception as exc:
        raise FontError(f"Could not fetch {url}: {exc}", status=502) from exc
    if len(data) > MAX_JSON_BYTES:
        raise FontError("Fontsource response was unexpectedly large.", status=502)
    return data


def _http_get_json(url: str):
    raw = _http_fetch(url, accept="application/json")
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise FontError(f"Fontsource returned invalid JSON for {url}.", status=502) from exc


def _http_fetch_font_bytes(url: str) -> bytes:
    if not _valid_http_url(url):
        raise FontError("Invalid font download URL.", status=502)
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "font/ttf,font/woff2,font/woff,application/octet-stream,*/*",
        },
    )
    chunks: list[bytes] = []
    total = 0
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            while True:
                chunk = response.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_FONT_BYTES:
                    raise FontError("Font file download was too large.", status=502)
                chunks.append(chunk)
    except FontError:
        raise
    except urllib.error.HTTPError as exc:
        status = 404 if int(getattr(exc, "code", 0) or 0) == 404 else 502
        raise FontError(
            f"Font download returned HTTP {exc.code} for {url}.", status=status
        ) from exc
    except Exception as exc:
        raise FontError(f"Font download failed for {url}: {exc}", status=502) from exc
    return b"".join(chunks)


# ── Catalog loading / search ──────────────────────────────────────────
_CATALOG_LOCK = threading.Lock()
_CATALOG_MEMORY: dict | None = None
_CATALOG_FAILED_UNTIL = 0.0


def _fallback_catalog_raw() -> list[dict]:
    return [
        {
            **entry,
            "weights": list(entry.get("weights") or [400]),
        }
        for entry in _FALLBACK_FONTS
    ]


def _catalog_list_usable(items) -> bool:
    if not isinstance(items, list):
        return False
    for raw in items:
        if _catalog_entry_to_item(raw) is not None:
            return True
    return False


def _fetch_catalog_from_network() -> list[dict]:
    data = _http_get_json(CATALOG_URL)
    if isinstance(data, dict):
        for key in ("data", "items", "fonts", "results"):
            if isinstance(data.get(key), list):
                data = data[key]
                break
        else:
            raise FontError("Unexpected Fontsource catalog response.", status=502)
    if not isinstance(data, list):
        raise FontError("Unexpected Fontsource catalog response.", status=502)
    usable: list[dict] = []
    seen: set[str] = set()
    for raw in data:
        if not isinstance(raw, dict):
            continue
        font_id = normalize_font_id(raw.get("id"))
        if font_id is None or font_id in seen:
            continue
        if _normalize_category(raw.get("category")) is None:
            continue
        seen.add(font_id)
        usable.append(raw)
    if not usable:
        raise FontError("Fontsource catalog contained no usable text fonts.", status=502)
    return usable


def _get_catalog_raw() -> list:
    """Return the raw catalog list, using memory/disk cache or fallback."""
    global _CATALOG_MEMORY, _CATALOG_FAILED_UNTIL
    now = time.time()
    with _CATALOG_LOCK:
        mem = _CATALOG_MEMORY
        if (
            isinstance(mem, dict)
            and not mem.get("fallback")
            and now - float(mem.get("ts") or 0.0) < CACHE_TTL_SECONDS
            and isinstance(mem.get("items"), list)
            and mem["items"]
        ):
            return mem["items"]

        disk = _read_catalog_disk()
        if (
            disk
            and now - float(disk[0] or 0.0) < CACHE_TTL_SECONDS
            and _catalog_list_usable(disk[1])
        ):
            _CATALOG_MEMORY = {
                "ts": float(disk[0] or 0.0),
                "items": disk[1],
                "fallback": False,
            }
            return disk[1]

        if now < _CATALOG_FAILED_UNTIL:
            if isinstance(mem, dict) and isinstance(mem.get("items"), list) and mem["items"]:
                return mem["items"]
            if disk and _catalog_list_usable(disk[1]):
                _CATALOG_MEMORY = {
                    "ts": float(disk[0] or 0.0),
                    "items": disk[1],
                    "fallback": False,
                }
                return disk[1]
            fallback = _fallback_catalog_raw()
            _CATALOG_MEMORY = {"ts": 0.0, "items": fallback, "fallback": True}
            return fallback

        try:
            raw_items = _fetch_catalog_from_network()
        except FontError as exc:
            logger.warning("Fontsource catalog unavailable, using fallback: %s", exc)
            _CATALOG_FAILED_UNTIL = time.time() + CATALOG_RETRY_BACKOFF_SECONDS
            if disk and _catalog_list_usable(disk[1]):
                _CATALOG_MEMORY = {
                    "ts": float(disk[0] or 0.0),
                    "items": disk[1],
                    "fallback": False,
                }
                return disk[1]
            if isinstance(mem, dict) and isinstance(mem.get("items"), list) and mem["items"]:
                return mem["items"]
            fallback = _fallback_catalog_raw()
            _CATALOG_MEMORY = {"ts": 0.0, "items": fallback, "fallback": True}
            return fallback

        _CATALOG_FAILED_UNTIL = 0.0
        _CATALOG_MEMORY = {
            "ts": time.time(),
            "items": raw_items,
            "fallback": False,
        }
        try:
            _write_cache_document(_cache_path(CATALOG_CACHE_FILENAME), raw_items)
        except OSError as exc:
            logger.warning("Could not persist font catalog cache: %s", exc)
        return raw_items


def _build_catalog_items(raw_items) -> list[dict]:
    items: list[dict] = []
    seen: set[str] = set()
    for font_id in BUILTIN_FONTS:
        items.append(_builtin_item(font_id))
        seen.add(font_id)
    if isinstance(raw_items, list):
        for raw in raw_items:
            item = _catalog_entry_to_item(raw)
            if item is None or item["id"] in seen:
                continue
            seen.add(item["id"])
            items.append(item)
    return items


def search_fonts(
    query: str = "",
    category: str = "",
    limit: int = 60,
    offset: int = 0,
) -> dict:
    """Search usable text fonts from the Fontsource catalog + bundled fonts."""
    try:
        items = _build_catalog_items(_get_catalog_raw())
    except Exception:
        logger.exception("Font catalog load failed unexpectedly; using fallback list")
        items = _build_catalog_items(_fallback_catalog_raw())

    q = str(query or "").strip().lower()[:80] if not isinstance(query, str) else query.strip().lower()[:80]
    cat_raw = category if isinstance(category, str) else str(category or "")
    cat = _CATEGORY_ALIASES.get(cat_raw.strip().lower(), cat_raw.strip().lower())

    present_categories = [
        name
        for name in CATEGORY_ORDER
        if any(name in (item.get("categories") or [item.get("category")]) for item in items)
    ]

    filtered: list[dict] = []
    for item in items:
        item_cats = item.get("categories") or [item.get("category")]
        if cat and cat not in item_cats:
            continue
        if q and q not in item["id"] and q not in item["family"].lower():
            continue
        filtered.append(item)

    if q:
        def _query_key(item: dict):
            fid = item["id"]
            family = item["family"].lower()
            if fid == q or family == q:
                score = 0
            elif fid.startswith(q) or family.startswith(q):
                score = 1
            else:
                score = 2
            return (score, _POPULAR_RANK.get(fid, _UNRANKED), family, fid)

        filtered.sort(key=_query_key)
    else:
        filtered.sort(
            key=lambda item: (
                _POPULAR_RANK.get(item["id"], _UNRANKED),
                item["family"].lower(),
                item["id"],
            )
        )

    try:
        limit_int = int(limit)
    except (TypeError, ValueError):
        limit_int = 60
    limit_int = max(1, min(100, limit_int))
    try:
        offset_int = int(offset)
    except (TypeError, ValueError):
        offset_int = 0
    offset_int = max(0, offset_int)

    total = len(filtered)
    return {
        "items": filtered[offset_int : offset_int + limit_int],
        "total": total,
        "offset": offset_int,
        "limit": limit_int,
        "categories": present_categories,
    }


# ── Font metadata ─────────────────────────────────────────────────────
_META_MEMORY_LOCK = threading.Lock()
_META_MEMORY: dict[str, tuple[float, dict]] = {}

_KEY_LOCKS_LOCK = threading.Lock()
_KEY_LOCKS: dict[str, threading.Lock] = {}


def _key_lock(key: str) -> threading.Lock:
    with _KEY_LOCKS_LOCK:
        lock = _KEY_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _KEY_LOCKS[key] = lock
        return lock


def _find_catalog_raw_with_variants(items, font_id: str) -> dict | None:
    if not isinstance(items, list):
        return None
    for raw in items:
        if not isinstance(raw, dict):
            continue
        if normalize_font_id(raw.get("id")) != font_id:
            continue
        variants = raw.get("variants")
        if isinstance(variants, dict) and variants:
            return raw
    return None


def _catalog_peek_entry(font_id: str) -> dict | None:
    mem = _CATALOG_MEMORY
    if isinstance(mem, dict):
        found = _find_catalog_raw_with_variants(mem.get("items"), font_id)
        if found is not None:
            return found
    disk = _read_catalog_disk()
    if disk:
        return _find_catalog_raw_with_variants(disk[1], font_id)
    return None


def _normalize_font_meta(raw, font_id: str) -> dict:
    if not isinstance(raw, dict):
        raise FontError(f"Invalid metadata returned for font '{font_id}'.", status=502)
    variants = raw.get("variants")
    if not isinstance(variants, dict):
        variants = {}
    category = _normalize_category(raw.get("category")) or "sans-serif"
    return {
        "id": font_id,
        "family": _clean_family(raw.get("family"), font_id, font_id),
        "category": category,
        "weights": _extract_weights(raw),
        "variable": _coerce_bool(raw.get("variable")),
        "variants": variants,
        "license": _coerce_license(raw.get("license")),
        "builtin": False,
    }


def _store_meta(font_id: str, meta: dict, write_disk: bool = True) -> None:
    now = time.time()
    with _META_MEMORY_LOCK:
        _META_MEMORY[font_id] = (now, copy.deepcopy(meta))
    if write_disk:
        _write_cache_document(
            _cache_path(META_CACHE_TEMPLATE.format(font_id=font_id)), meta
        )


def _get_memory_meta(font_id: str):
    now = time.time()
    with _META_MEMORY_LOCK:
        cached = _META_MEMORY.get(font_id)
    if cached and now - float(cached[0] or 0.0) < CACHE_TTL_SECONDS:
        return copy.deepcopy(cached[1])
    return None


def get_font_meta(font_id: str) -> dict:
    """Return metadata for a builtin or dynamic Fontsource font.

    Dynamic metadata always includes ``variants``. Raises FontError for an
    invalid id, an unknown font, or an unreachable Fontsource API when no
    cached metadata exists.
    """
    fid = normalize_font_id(font_id)
    if fid is None:
        raise FontError("Invalid font id.", status=400)
    if fid in BUILTIN_FONTS:
        return _builtin_meta(fid)

    cached = _get_memory_meta(fid)
    if cached is not None:
        return cached

    raw = _catalog_peek_entry(fid)
    if raw is not None:
        meta = _normalize_font_meta(raw, fid)
        if meta.get("variants"):
            _store_meta(fid, meta, write_disk=True)
            return copy.deepcopy(meta)

    now = time.time()
    disk = _read_meta_disk(fid)
    if disk and now - float(disk[0] or 0.0) < CACHE_TTL_SECONDS:
        with _META_MEMORY_LOCK:
            _META_MEMORY[fid] = (float(disk[0] or 0.0), copy.deepcopy(disk[1]))
        return copy.deepcopy(disk[1])

    lock = _key_lock("meta:" + fid)
    with lock:
        cached = _get_memory_meta(fid)
        if cached is not None:
            return cached

        raw = _catalog_peek_entry(fid)
        if raw is not None:
            meta = _normalize_font_meta(raw, fid)
            if meta.get("variants"):
                _store_meta(fid, meta, write_disk=True)
                return copy.deepcopy(meta)

        now = time.time()
        disk = _read_meta_disk(fid)
        if disk and now - float(disk[0] or 0.0) < CACHE_TTL_SECONDS:
            with _META_MEMORY_LOCK:
                _META_MEMORY[fid] = (float(disk[0] or 0.0), copy.deepcopy(disk[1]))
            return copy.deepcopy(disk[1])

        try:
            remote = _http_get_json(FONT_META_URL.format(font_id=fid))
        except FontError as exc:
            if disk and isinstance(disk[1], dict) and disk[1].get("variants"):
                logger.warning(
                    "Using stale font metadata cache for %s: %s", fid, exc
                )
                with _META_MEMORY_LOCK:
                    _META_MEMORY[fid] = (float(disk[0] or 0.0), copy.deepcopy(disk[1]))
                return copy.deepcopy(disk[1])
            status = int(getattr(exc, "status", 502) or 502)
            raise FontError(
                f"Could not load metadata for font '{fid}': {exc}", status=status
            ) from exc

        if not isinstance(remote, dict):
            raise FontError(
                f"Unexpected metadata returned for font '{fid}'.", status=502
            )
        if not any(key in remote for key in ("variants", "weights", "family")):
            raise FontError(f"Unknown font '{fid}'.", status=404)
        meta = _normalize_font_meta(remote, fid)
        if not meta.get("variants"):
            raise FontError(
                f"No downloadable font variants are available for font '{fid}'.",
                status=404,
            )
        _store_meta(fid, meta, write_disk=True)
        return copy.deepcopy(meta)


# ── Weights / local font files ────────────────────────────────────────
def _parse_target_weight(weight) -> int:
    if isinstance(weight, bool):
        return 400
    try:
        value = float(weight)
    except (TypeError, ValueError):
        return 400
    if value != value or value in (float("inf"), float("-inf")):
        return 400
    return int(round(value))


def _resolve_weight_from_meta(meta: dict, weight) -> int:
    target = _parse_target_weight(weight)
    if meta.get("builtin"):
        cfg = BUILTIN_FONTS.get(str(meta.get("id") or ""))
        if cfg:
            low = int(cfg["min_weight"])
            high = int(cfg["max_weight"])
            return max(low, min(high, target))
    clean_weights: list[int] = []
    for item in meta.get("weights") or []:
        try:
            clean_weights.append(int(item))
        except (TypeError, ValueError):
            continue
    if clean_weights:
        return min(clean_weights, key=lambda w: (abs(w - target), w))
    return max(100, min(900, target))


def resolve_weight(font_id: str, weight) -> int:
    """Resolve a requested weight for a builtin (clamped) or dynamic font (snapped)."""
    fid = normalize_font_id(font_id)
    if fid is None:
        raise FontError("Invalid font id.", status=400)
    if fid in BUILTIN_FONTS:
        cfg = BUILTIN_FONTS[fid]
        target = _parse_target_weight(weight)
        return max(int(cfg["min_weight"]), min(int(cfg["max_weight"]), target))
    meta = get_font_meta(fid)
    return _resolve_weight_from_meta(meta, weight)


def _font_url_candidates(entry) -> list[str]:
    """Return ordered candidate download URLs from a Fontsource entry.

    Fontsource metadata may advertise a TTF, only WOFF2/WOFF, or a mix. Prefer
    an advertised TTF; otherwise derive the matching TTF URL from WOFF2 (most
    Fontsource families still publish both) and keep the advertised file as a
    fallback for families that truly have no TTF.
    """
    if not isinstance(entry, dict):
        return []
    advertised: list[str] = []
    url = entry.get("url")
    if isinstance(url, dict):
        for key in ("ttf", "woff2", "woff"):
            value = url.get(key)
            if isinstance(value, str) and value.strip():
                advertised.append(value.strip())
    elif isinstance(url, str) and url.strip():
        advertised.append(url.strip())
    for key in ("ttf", "woff2", "woff"):
        value = entry.get(key)
        if isinstance(value, str) and value.strip():
            advertised.append(value.strip())

    candidates: list[str] = []

    def add(value: str) -> None:
        if value and value not in candidates:
            candidates.append(value)

    # Explicit TTF URLs first, regardless of key order in the provider payload.
    for value in advertised:
        if value.lower().split("?", 1)[0].endswith(".ttf"):
            add(value)
    for value in advertised:
        path = value.lower().split("?", 1)[0]
        if path.endswith((".woff2", ".woff")):
            base = value.rsplit(".", 1)[0]
            add(f"{base}.ttf")
            add(value)
    return candidates


def _pick_font_urls_from_subset_map(subset_map) -> list[str]:
    if not isinstance(subset_map, dict) or not subset_map:
        return []
    direct = _font_url_candidates(subset_map)
    if direct:
        return direct
    for subset in ("latin", "latin-ext"):
        candidates = _font_url_candidates(subset_map.get(subset))
        if candidates:
            return candidates
    for entry in subset_map.values():
        candidates = _font_url_candidates(entry)
        if candidates:
            return candidates
    return []


def _pick_font_urls_from_weight_variants(weight_variants) -> list[str]:
    if not isinstance(weight_variants, dict) or not weight_variants:
        return []
    normal = weight_variants.get("normal")
    if isinstance(normal, dict) and normal:
        candidates = _pick_font_urls_from_subset_map(normal)
        if candidates:
            return candidates
    ordered_styles = []
    for name in sorted(weight_variants.keys()):
        if name == "normal":
            continue
        ordered_styles.append(weight_variants.get(name))
    for style_map in ordered_styles:
        if isinstance(style_map, dict) and style_map:
            candidates = _pick_font_urls_from_subset_map(style_map)
            if candidates:
                return candidates
    return _font_url_candidates(weight_variants)


def _select_variant_source(variants: dict, weight: int):
    """Return ``(weight_used, candidate_urls)`` preferring latin normal TTFs."""
    if not isinstance(variants, dict) or not variants:
        return None, []
    weight_entries: dict[int, dict] = {}
    for key, value in variants.items():
        if not isinstance(value, dict):
            continue
        try:
            parsed_weight = int(round(float(str(key))))
        except (TypeError, ValueError):
            continue
        weight_entries[parsed_weight] = value
    if not weight_entries:
        candidates = _pick_font_urls_from_weight_variants(variants)
        return (int(weight), candidates) if candidates else (None, [])
    exact = weight_entries.get(int(weight))
    if exact is not None:
        candidates = _pick_font_urls_from_weight_variants(exact)
        if candidates:
            return int(weight), candidates
    for candidate_weight in sorted(
        weight_entries, key=lambda w: (abs(w - int(weight)), w)
    ):
        candidates = _pick_font_urls_from_weight_variants(
            weight_entries[candidate_weight]
        )
        if candidates:
            return candidate_weight, candidates
    return None, []


def _cached_font_file_ok(path: str) -> bool:
    try:
        return os.path.isfile(path) and os.path.getsize(path) >= MIN_FONT_BYTES
    except OSError:
        return False


def _validate_and_store_font(data: bytes, dest_path: str, font_id: str, weight: int) -> None:
    if len(data) < MIN_FONT_BYTES:
        raise FontError(
            f"Downloaded font file for '{font_id}' ({weight}) is too small.",
            status=502,
        )
    magic = data[:4]
    if not (
        data.startswith(b"\x00\x01\x00\x00")
        or magic in (b"true", b"OTTO", b"ttcf", b"wOF2", b"wOFF")
    ):
        raise FontError(
            f"Downloaded file for '{font_id}' ({weight}) is not a font.", status=502
        )
    if ImageFont is not None:
        try:
            font = ImageFont.truetype(io.BytesIO(data), 16)
        except Exception as exc:
            raise FontError(
                f"Downloaded font file for '{font_id}' ({weight}) could not be opened.",
                status=502,
            ) from exc
        try:
            close = getattr(font, "close", None)
            if callable(close):
                close()
        except Exception:
            pass
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    tmp = f"{dest_path}.{uuid.uuid4().hex}.tmp"
    try:
        with open(tmp, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, dest_path)
    except OSError as exc:
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except OSError:
            pass
        raise FontError(
            f"Could not store font file for '{font_id}': {exc}", status=502
        ) from exc


def _download_font_file(url: str, dest_path: str, font_id: str, weight: int) -> None:
    # Cap simultaneous upstream downloads (each can be up to MAX_FONT_BYTES).
    # The short wait lets a cold-cache catalog preview burst queue instead of
    # dropping most previews; no slot within the budget means a 429.
    lease = rate_limit.font_download_concurrency.acquire(
        f"{font_id}:{weight}", timeout=rate_limit.FONT_DOWNLOAD_WAIT_SECONDS
    )
    if lease is None:
        raise FontError(
            "The font download service is busy. Please try again in a moment.",
            status=429,
            retry_after=max(1, int(round(rate_limit.FONT_DOWNLOAD_WAIT_SECONDS or 5))),
        )
    try:
        data = _http_fetch_font_bytes(url)
        _validate_and_store_font(data, dest_path, font_id, weight)
    finally:
        lease.release()


def font_file_path(
    font_id: str,
    weight: int = 400,
    *,
    on_cache_miss=None,
) -> tuple[str, int]:
    """Return ``(absolute_font_path, effective_weight)`` for PIL baking.

    Bundled fonts resolve to ``assets/fonts/<file>`` with the weight clamped
    to the variable font's range. Dynamic fonts resolve to a downloaded static
    font file named ``<font_id>-<weight>.ttf`` in the local font cache (TTF
    when available, otherwise the Fontsource WOFF2 fallback).

    ``on_cache_miss`` is an optional callable invoked once (with the resolved
    weight) before a cache-miss upstream download starts; it may raise
    ``FontError`` (the font HTTP layer uses it for per-IP throttling). Cache
    hits never call it and never touch the upstream download limit.
    """
    fid = normalize_font_id(font_id)
    if fid is None:
        raise FontError("Invalid font id.", status=400)

    if fid in BUILTIN_FONTS:
        cfg = BUILTIN_FONTS[fid]
        effective = resolve_weight(fid, weight)
        assets_dir = getattr(config, "ASSETS_DIR", None) or os.path.join(
            getattr(config, "BASE_DIR", os.path.dirname(os.path.abspath(__file__))),
            "assets",
        )
        path = os.path.abspath(
            os.path.join(str(assets_dir), "fonts", str(cfg["file"]))
        )
        if not os.path.isfile(path):
            raise FontError(
                f"Bundled font file for '{fid}' is missing.", status=500
            )
        return path, effective

    meta = get_font_meta(fid)
    effective = _resolve_weight_from_meta(meta, weight)
    variants = meta.get("variants") if isinstance(meta.get("variants"), dict) else {}
    selected_weight, font_urls = _select_variant_source(variants, effective)
    if not font_urls:
        raise FontError(
            f"No downloadable font file is available for font '{fid}'.", status=404
        )
    if selected_weight is not None:
        effective = int(selected_weight)

    dest = os.path.abspath(
        os.path.join(font_cache_dir(), f"{fid}-{effective}.ttf")
    )
    if _cached_font_file_ok(dest):
        return dest, effective

    lock = _key_lock("file:" + dest)
    with lock:
        if _cached_font_file_ok(dest):
            return dest, effective
        if on_cache_miss is not None:
            # Per-IP cache-miss budget (e.g. HTTP layer). Cache hits above and
            # here never consume it, so normal previews stay unaffected.
            on_cache_miss(effective)
        last_error: FontError | None = None
        for index, font_url in enumerate(font_urls):
            if not _valid_http_url(font_url):
                last_error = FontError(
                    f"Invalid font URL for font '{fid}'.", status=502
                )
                continue
            try:
                _download_font_file(font_url, dest, fid, effective)
            except FontError as exc:
                last_error = exc
                if getattr(exc, "status", 0) == 429:
                    # Throttled/busy: don't burn a fallback attempt (or the
                    # caller's retry budget) on another upstream URL.
                    raise
                if index + 1 < len(font_urls):
                    logger.info(
                        "Font candidate unavailable for %s (%s @ %s), trying fallback: %s",
                        fid,
                        effective,
                        font_url,
                        exc,
                    )
                continue
            break
        if last_error is not None and not _cached_font_file_ok(dest):
            raise last_error

    if not _cached_font_file_ok(dest):
        raise FontError(
            f"Font file for '{fid}' was not stored correctly.", status=502
        )
    return dest, effective


def font_public_payload(font_id: str) -> dict:
    """Compact metadata safe to expose in a public/admin JSON endpoint."""
    meta = get_font_meta(font_id)
    return {
        "id": meta["id"],
        "family": meta["family"],
        "category": meta["category"],
        "weights": list(meta.get("weights") or []),
        "variable": bool(meta.get("variable")),
        "builtin": bool(meta.get("builtin")),
    }


if __name__ == "__main__":
    for _font_id in BUILTIN_FONTS:
        _path, _weight = font_file_path(_font_id, 700)
        print(f"{_font_id}: {_path} (weight {_weight})")
