"""Bounded in-process rate limits and concurrency gates for heavy routes.

8image runs as a single Waitress process with a thread pool, so per-process
counters are enough to throttle abusive callers and cap simultaneous heavy
renders. State is deliberately memory-bounded:

* ``KeyedRateLimiter`` keeps one rolling-window bucket per recently seen key
  (IP or user id), capped at ``max_keys``; full maps evict the least recently
  used keys instead of growing forever.
* ``ConcurrencyLimiter`` only tracks leases that are currently active, so its
  key map can never exceed its global concurrency limit.

All environment knobs are read once at import (``config.env_int`` /
``config.env_float``) and mirrored as module attributes so tests can override
the limits. A rate limit of ``0`` disables that sliding-window check.
"""

from __future__ import annotations

import math
import threading
import time
from collections import OrderedDict, deque

import config

# ── Edit / render output caps ──────────────────────────────────────────
# Native 8K masters are 9984x6656 (~66.4 MP) and the editor's custom maximum
# is 8192x8192 (67,108,864 px). One shared pair of caps keeps saved recipes,
# the signed-in render route and every public-gallery bake path consistent,
# and prevents 16384x16384 (~1 GiB RGBA before transform/encode) work.
EDIT_MAX_OUTPUT_DIMENSION = max(1, config.env_int("EDIT_MAX_OUTPUT_DIMENSION", 9984))
EDIT_MAX_OUTPUT_PIXELS = max(
    1, config.env_int("EDIT_MAX_OUTPUT_PIXELS", 8192 * 8192)
)


def edit_output_limit_message() -> str:
    return (
        f"Output dimensions are too large. Maximum {EDIT_MAX_OUTPUT_DIMENSION:,} px per side "
        f"and {EDIT_MAX_OUTPUT_PIXELS:,} total pixels."
    )


def validate_edit_output_dimensions(out_w: int, out_h: int) -> None:
    """Reject edit output beyond the shared per-side / total-pixel caps.

    Callers translate the raised ``ValueError`` into their own API error shape.
    The check runs before the master image is decoded or transformed.
    """
    if out_w < 1 or out_h < 1:
        raise ValueError("Output dimensions must be at least 1 px.")
    if (
        out_w > EDIT_MAX_OUTPUT_DIMENSION
        or out_h > EDIT_MAX_OUTPUT_DIMENSION
        or out_w * out_h > EDIT_MAX_OUTPUT_PIXELS
    ):
        raise ValueError(edit_output_limit_message())


def retry_after_headers(retry_after) -> dict[str, str]:
    """Return a ``Retry-After`` header mapping (integer seconds, at least 1)."""
    try:
        seconds = int(math.ceil(float(retry_after)))
    except (TypeError, ValueError, OverflowError):
        seconds = 1
    return {"Retry-After": str(max(1, seconds))}


# ── Reusable primitives ────────────────────────────────────────────────
class KeyedRateLimiter:
    """Thread-safe rolling-window limiter keyed by IP/user with bounded memory.

    ``allow(key)`` returns ``(allowed, retry_after_seconds)``. Denied attempts
    are not recorded. Timestamps use ``time.monotonic``; tests may pass an
    explicit ``now`` to exercise window expiry without sleeping.
    """

    def __init__(
        self,
        limit: int,
        window_seconds: float,
        *,
        max_keys: int = 4096,
        name: str = "rate",
    ):
        self.limit = int(limit)
        self.window_seconds = max(0.001, float(window_seconds))
        self.max_keys = max(1, int(max_keys))
        self.name = name
        self._buckets: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = threading.Lock()

    def allow(self, key, *, now: float | None = None) -> tuple[bool, int]:
        if self.limit <= 0:
            return True, 0
        current = time.monotonic() if now is None else float(now)
        cutoff = current - self.window_seconds
        bucket_key = str(key or "unknown")[:128]
        with self._lock:
            bucket = self._buckets.get(bucket_key)
            if bucket is None:
                if len(self._buckets) >= self.max_keys:
                    self._evict_locked(cutoff)
                bucket = deque()
                self._buckets[bucket_key] = bucket
            else:
                self._buckets.move_to_end(bucket_key)
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.limit:
                retry = math.ceil(bucket[0] + self.window_seconds - current)
                return False, max(1, int(retry))
            bucket.append(current)
            return True, 0

    def _evict_locked(self, cutoff: float) -> None:
        """Drop expired buckets, then oldest-active ones, to stay bounded."""
        for bucket_key in list(self._buckets.keys()):
            bucket = self._buckets[bucket_key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if not bucket:
                self._buckets.pop(bucket_key, None)
        while len(self._buckets) >= self.max_keys:
            self._buckets.popitem(last=False)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    @property
    def key_count(self) -> int:
        with self._lock:
            return len(self._buckets)


class _Lease:
    """A held concurrency slot; ``release`` is idempotent and context-safe."""

    __slots__ = ("_gate", "_key", "_released")

    def __init__(self, gate: "ConcurrencyLimiter", key: str):
        self._gate = gate
        self._key = key
        self._released = False

    def release(self) -> None:
        self._gate._release(self)

    def __enter__(self) -> "_Lease":
        return self

    def __exit__(self, exc_type, exc, tb) -> bool:
        self.release()
        return False


class ConcurrencyLimiter:
    """Thread-safe per-key + global semaphore for expensive operations.

    ``try_acquire(key)`` never blocks and returns a :class:`_Lease` or ``None``.
    ``acquire(key, timeout=...)`` waits up to ``timeout`` seconds for a slot
    (``timeout=None`` waits indefinitely). Only active leases are tracked, so
    memory is bounded by the global concurrency limit.
    """

    def __init__(
        self,
        max_concurrent: int,
        per_key: int = 1,
        *,
        max_keys: int | None = None,
        name: str = "concurrency",
    ):
        self.max_concurrent = max(1, int(max_concurrent))
        self.per_key = max(1, int(per_key))
        self.max_keys = max(1, int(max_keys or self.max_concurrent))
        self.name = name
        self._condition = threading.Condition()
        self._active = 0
        self._counts: dict[str, int] = {}

    def _acquire(self, key, *, wait: bool, timeout) -> _Lease | None:
        bucket_key = str(key or "unknown")[:128]
        deadline = None
        if wait and timeout is not None:
            deadline = time.monotonic() + max(0.0, float(timeout))
        with self._condition:
            while True:
                count = self._counts.get(bucket_key, 0)
                if self._active < self.max_concurrent and count < self.per_key:
                    if count == 0 and len(self._counts) >= self.max_keys:
                        return None
                    self._active += 1
                    self._counts[bucket_key] = count + 1
                    return _Lease(self, bucket_key)
                if not wait:
                    return None
                if deadline is None:
                    self._condition.wait()
                else:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        return None
                    self._condition.wait(remaining)

    def try_acquire(self, key) -> _Lease | None:
        return self._acquire(key, wait=False, timeout=0)

    def acquire(self, key, timeout: float | None = None) -> _Lease | None:
        return self._acquire(key, wait=True, timeout=timeout)

    def _release(self, lease: _Lease) -> None:
        with self._condition:
            if lease._released:
                return
            lease._released = True
            self._active = max(0, self._active - 1)
            count = self._counts.get(lease._key, 0) - 1
            if count > 0:
                self._counts[lease._key] = count
            else:
                self._counts.pop(lease._key, None)
            self._condition.notify_all()

    def reset(self) -> None:
        """Clear active leases (test helper; never call while work is running)."""
        with self._condition:
            self._active = 0
            self._counts.clear()
            self._condition.notify_all()

    @property
    def active(self) -> int:
        with self._condition:
            return self._active

    @property
    def key_count(self) -> int:
        with self._condition:
            return len(self._counts)


# ── Configured limits for heavy routes ─────────────────────────────────
# Signed-in server-side edit render: 20 renders / 10 min / user. Per-user
# concurrency (1) stops one account from launching parallel 8K transforms;
# the global cap bounds peak memory.
RENDER_RATE_LIMIT = config.env_int("RENDER_RATE_LIMIT", 20)
RENDER_RATE_WINDOW_SECONDS = config.env_float(
    "RENDER_RATE_WINDOW_SECONDS", 600.0
)
RENDER_MAX_CONCURRENT = config.env_int("RENDER_MAX_CONCURRENT", 2)
RENDER_MAX_CONCURRENT_PER_USER = config.env_int(
    "RENDER_MAX_CONCURRENT_PER_USER", 1
)

# Anonymous public-gallery marketing-copy bakes. The existing 40/hour/IP
# sliding window is preserved; per-IP concurrency protection is added.
MARKETING_RATE_LIMIT = config.env_int("MARKETING_RATE_LIMIT", 40)
MARKETING_RATE_WINDOW_SECONDS = config.env_float(
    "MARKETING_RATE_WINDOW_SECONDS", 3600.0
)
MARKETING_MAX_CONCURRENT = config.env_int("MARKETING_MAX_CONCURRENT", 2)
MARKETING_MAX_CONCURRENT_PER_IP = config.env_int(
    "MARKETING_MAX_CONCURRENT_PER_IP", 1
)

# Signed-in HEIC/HEIF server-side decode + JPEG re-encode (up to 80 MP input):
# 20 conversions / 10 min / user.
HEIC_RATE_LIMIT = config.env_int("HEIC_RATE_LIMIT", 20)
HEIC_RATE_WINDOW_SECONDS = config.env_float("HEIC_RATE_WINDOW_SECONDS", 600.0)
HEIC_MAX_CONCURRENT = config.env_int("HEIC_MAX_CONCURRENT", 2)
HEIC_MAX_CONCURRENT_PER_USER = config.env_int(
    "HEIC_MAX_CONCURRENT_PER_USER", 1
)

# Public font files. Cached files are cheap (send_file + immutable browser
# cache), so the 300/min/IP request window is generous enough for the 24-item
# catalog preview page. Upstream cache misses get a separate budget of 90 per
# 5 min per IP and a small global download slot (3) with a short wait so a
# cold-cache burst queues instead of failing the preview.
FONT_FILE_RATE_LIMIT = config.env_int("FONT_FILE_RATE_LIMIT", 300)
FONT_FILE_RATE_WINDOW_SECONDS = config.env_float(
    "FONT_FILE_RATE_WINDOW_SECONDS", 60.0
)
FONT_DOWNLOAD_RATE_LIMIT = config.env_int("FONT_DOWNLOAD_RATE_LIMIT", 90)
FONT_DOWNLOAD_RATE_WINDOW_SECONDS = config.env_float(
    "FONT_DOWNLOAD_RATE_WINDOW_SECONDS", 300.0
)
FONT_DOWNLOAD_MAX_CONCURRENT = config.env_int("FONT_DOWNLOAD_MAX_CONCURRENT", 3)
FONT_DOWNLOAD_WAIT_SECONDS = config.env_float("FONT_DOWNLOAD_WAIT_SECONDS", 8.0)

render_rate_limiter = KeyedRateLimiter(
    RENDER_RATE_LIMIT, RENDER_RATE_WINDOW_SECONDS, max_keys=4096, name="render"
)
render_concurrency = ConcurrencyLimiter(
    RENDER_MAX_CONCURRENT,
    RENDER_MAX_CONCURRENT_PER_USER,
    name="render",
)
marketing_rate_limiter = KeyedRateLimiter(
    MARKETING_RATE_LIMIT, MARKETING_RATE_WINDOW_SECONDS, max_keys=4096, name="marketing"
)
marketing_concurrency = ConcurrencyLimiter(
    MARKETING_MAX_CONCURRENT,
    MARKETING_MAX_CONCURRENT_PER_IP,
    name="marketing",
)
heic_rate_limiter = KeyedRateLimiter(
    HEIC_RATE_LIMIT, HEIC_RATE_WINDOW_SECONDS, max_keys=4096, name="heic"
)
heic_concurrency = ConcurrencyLimiter(
    HEIC_MAX_CONCURRENT,
    HEIC_MAX_CONCURRENT_PER_USER,
    name="heic",
)
font_file_rate_limiter = KeyedRateLimiter(
    FONT_FILE_RATE_LIMIT, FONT_FILE_RATE_WINDOW_SECONDS, max_keys=4096, name="font-file"
)
font_download_rate_limiter = KeyedRateLimiter(
    FONT_DOWNLOAD_RATE_LIMIT,
    FONT_DOWNLOAD_RATE_WINDOW_SECONDS,
    max_keys=4096,
    name="font-download",
)
font_download_concurrency = ConcurrencyLimiter(
    FONT_DOWNLOAD_MAX_CONCURRENT,
    per_key=1,
    max_keys=max(1, FONT_DOWNLOAD_MAX_CONCURRENT),
    name="font-download",
)


def reset_all() -> None:
    """Reset every limiter (test helper; only call when no heavy work runs)."""
    for limiter in (
        render_rate_limiter,
        render_concurrency,
        marketing_rate_limiter,
        marketing_concurrency,
        heic_rate_limiter,
        heic_concurrency,
        font_file_rate_limiter,
        font_download_rate_limiter,
        font_download_concurrency,
    ):
        limiter.reset()
