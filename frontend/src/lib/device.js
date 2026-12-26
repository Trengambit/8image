// Lightweight first-party device fingerprint.
//
// The hash is computed in the browser from stable browser characteristics
// (user agent, screen, timezone, canvas + WebGL rendering) and sent to the
// server on sign-up, OAuth sign-in and free-trial generations. The server
// hashes it again with SECRET_KEY before storing it. It is used only for
// free-trial abuse prevention — no third-party script, cookie or network call.

let cachedToken = null;

function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function canvasSignal() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "no-canvas";
    ctx.textBaseline = "top";
    ctx.font = "14px Arial";
    ctx.fillStyle = "#f97316";
    ctx.fillRect(0, 0, 240, 60);
    ctx.fillStyle = "#0a0a0a";
    ctx.fillText("8image-device-check", 8, 8);
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.arc(60, 40, 20, 0, Math.PI * 2);
    ctx.stroke();
    return canvas.toDataURL().slice(-160);
  } catch {
    return "canvas-error";
  }
}

function webglSignal() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return "no-webgl";
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return [
      gl.getParameter(gl.VENDOR) || "",
      gl.getParameter(gl.RENDERER) || "",
      debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) || "" : "",
      debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) || "" : "",
    ].join("|");
  } catch {
    return "webgl-error";
  }
}

function collectSignals() {
  let timezone = "";
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    timezone = "";
  }
  return {
    ua: navigator.userAgent || "",
    platform: navigator.platform || "",
    languages: (navigator.languages || [navigator.language || ""]).join(","),
    timezone,
    screen: [
      window.screen?.width || 0,
      window.screen?.height || 0,
      window.screen?.availWidth || 0,
      window.screen?.availHeight || 0,
      window.screen?.colorDepth || 0,
      window.devicePixelRatio || 0,
    ].join(","),
    cores: navigator.hardwareConcurrency || 0,
    memory: navigator.deviceMemory || 0,
    touch: navigator.maxTouchPoints || 0,
    canvas: canvasSignal(),
    webgl: webglSignal(),
  };
}

async function computeDeviceToken() {
  const payload = JSON.stringify(collectSignals());
  try {
    if (globalThis.crypto?.subtle && typeof TextEncoder !== "undefined") {
      const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(payload)
      );
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // Fall through to the non-crypto hash below.
  }
  let token = "";
  for (let i = 0; i < 4; i += 1) token += fnv1a(`${i}:${payload}`);
  return token;
}

export function getDeviceToken() {
  if (!cachedToken) {
    cachedToken = computeDeviceToken().catch(() => null);
  }
  return cachedToken;
}
