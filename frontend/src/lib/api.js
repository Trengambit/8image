let csrfToken = "";

export function setCsrfToken(token) {
  csrfToken = token || "";
}

export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// Bound both the connection and the response body. An active 8K transfer
// renews its idle timer, while an abandoned tab can cancel every fetch.
export async function withRequestTimeout(signal, idleMs, run) {
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let idleTimer;
  const onProgress = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(cancel, idleMs);
  };
  signal?.addEventListener("abort", cancel, { once: true });
  const deadline = setTimeout(cancel, 10 * 60 * 1000);
  onProgress();
  try {
    return await run(controller.signal, onProgress);
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (controller.signal.aborted) {
      throw new Error("Loading your photo timed out. Check your connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(deadline);
    signal?.removeEventListener("abort", cancel);
  }
}

/**
 * Fetch wrapper: same-origin cookies, JSON encoding for plain objects,
 * automatic X-CSRF-Token header on state-changing calls, and normalized errors.
 */
export async function api(url, options = {}) {
  const { method = "GET", body, headers: extraHeaders = {}, ...rest } = options;
  const upper = method.toUpperCase();
  const headers = { ...extraHeaders };
  let payload = body;

  const isRawBody =
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    body instanceof URLSearchParams;
  if (body !== undefined && body !== null && !isRawBody) {
    if (typeof body !== "string") {
      headers["Content-Type"] = headers["Content-Type"] || "application/json";
      payload = JSON.stringify(body);
    }
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(upper) && csrfToken) {
    headers["X-CSRF-Token"] = csrfToken;
  }

  let res;
  try {
    res = await fetch(url, {
      method: upper,
      credentials: "same-origin",
      headers,
      body: upper === "GET" || upper === "HEAD" ? undefined : payload,
      ...rest,
    });
  } catch (err) {
    throw new ApiError("Network error — check your connection and try again.", 0, "network_error", null);
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && data?.code === "auth_required" && typeof window !== "undefined") {
      window.dispatchEvent(new Event("8image:unauthorized"));
    }
    const message =
      (data && (data.error || data.message)) ||
      (res.status === 413
        ? "That file is too large."
        : `Request failed (HTTP ${res.status}). Please try again.`);
    throw new ApiError(message, res.status, data?.code || null, data);
  }
  return data;
}

function filenameFromDisposition(header) {
  if (!header) return "";
  const utf8 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ""));
    } catch {
      // Fall through to the plain filename parameter.
    }
  }
  const plain = /filename\s*=\s*"?([^";\r\n]+)"?/i.exec(header);
  return plain ? plain[1].trim() : "";
}

/**
 * Fetch a binary response with the same CSRF/error handling as `api()`.
 * Returns `{ blob, filename }` (filename parsed from Content-Disposition).
 */
export async function apiBlob(url, options = {}) {
  const { method = "POST", body, headers: extraHeaders = {}, onProgress, ...rest } = options;
  const upper = method.toUpperCase();
  const headers = { ...extraHeaders };
  let payload = body;
  const isRawBody =
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    body instanceof URLSearchParams;
  if (body !== undefined && body !== null && !isRawBody) {
    if (typeof body !== "string") {
      headers["Content-Type"] = headers["Content-Type"] || "application/json";
      payload = JSON.stringify(body);
    }
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(upper) && csrfToken) {
    headers["X-CSRF-Token"] = csrfToken;
  }

  let res;
  try {
    res = await fetch(url, {
      method: upper,
      credentials: "same-origin",
      headers,
      body: upper === "GET" || upper === "HEAD" ? undefined : payload,
      ...rest,
    });
  } catch {
    throw new ApiError("Network error — check your connection and try again.", 0, "network_error", null);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (res.status === 401 && data?.code === "auth_required" && typeof window !== "undefined") {
      window.dispatchEvent(new Event("8image:unauthorized"));
    }
    const message =
      (data && (data.error || data.message)) ||
      (res.status === 413
        ? "That file is too large."
        : `Request failed (HTTP ${res.status}). Please try again.`);
    throw new ApiError(message, res.status, data?.code || null, data);
  }
  const filename = filenameFromDisposition(res.headers.get("Content-Disposition") || "");
  if (typeof onProgress !== "function") {
    return { blob: await res.blob(), filename };
  }

  const total = Number(res.headers.get("Content-Length")) || 0;
  if (!res.body || typeof res.body.getReader !== "function") {
    return { blob: await res.blob(), filename };
  }

  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  let lastEmit = 0;
  onProgress({ loaded: 0, total });
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - lastEmit >= 80) {
      lastEmit = now;
      onProgress({ loaded, total });
    }
  }
  onProgress({ loaded, total });
  return {
    blob: new Blob(chunks, {
      type: res.headers.get("Content-Type") || "application/octet-stream",
    }),
    filename,
  };
}

export function navigate(path, { replace = false } = {}) {
  if (!path) return;
  const current = window.location.pathname + window.location.search;
  if (current === path) return;
  if (replace) window.history.replaceState({}, "", path);
  else window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  if (!replace) window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return "—";
  const s = Number(seconds);
  if (!Number.isFinite(s)) return "—";
  if (s < 60) return `${s.toFixed(0)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

export function formatBytes(bytes) {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = Number(bytes);
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatUsd(cents) {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

export function initials(name, email) {
  const source = (name || "").trim() || (email || "").split("@")[0] || "U";
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
