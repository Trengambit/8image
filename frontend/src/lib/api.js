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
