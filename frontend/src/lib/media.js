import { api } from "@/lib/api";
import { CUSTOM_PRESET, ORIGINAL_PRESET, presetById } from "@/lib/editor";

/**
 * Read the picked File immediately and return a new in-memory File that owns
 * its bytes.
 *
 * Android Chrome/Brave file pickers can return a File backed by a content URI
 * whose temporary read permission expires when the tab is backgrounded or the
 * picker activity is reclaimed. Reading dimensions/preview once works, then
 * later uploads fail with instant NetworkError / base64 encode failures.
 * Materialising the bytes up front means preview, HEIC conversion,
 * optimisation and every upload transport only touch an owned in-memory File.
 */
export async function materializeUploadFile(file) {
  if (!file) {
    const err = new Error("No photo was selected.");
    err.code = "file_missing";
    throw err;
  }
  let buffer;
  try {
    let lastError = null;
    if (typeof file.arrayBuffer === "function") {
      try {
        buffer = await file.arrayBuffer();
      } catch (err) {
        lastError = err;
      }
    }
    if (!buffer && typeof Response === "function") {
      try {
        buffer = await new Response(file).arrayBuffer();
      } catch (err) {
        lastError = err;
      }
    }
    if (!buffer && typeof FileReader !== "undefined") {
      try {
        buffer = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error || new Error("Could not read file."));
          reader.onabort = () => reject(new Error("File read was interrupted."));
          reader.readAsArrayBuffer(file);
        });
      } catch (err) {
        lastError = err;
      }
    }
    if (!buffer) {
      throw lastError || new Error("Could not read file.");
    }
  } catch (cause) {
    const err = new Error("Could not read that photo — please pick it again.");
    err.name = "FileReadError";
    err.code = "file_read_failed";
    err.cause = cause;
    throw err;
  }
  if (!buffer || !buffer.byteLength) {
    const err = new Error("That photo appears to be empty — please pick another one.");
    err.name = "FileReadError";
    err.code = "file_read_failed";
    throw err;
  }
  const name = file.name || "photo";
  const type = file.type || "";
  const lastModified = Number.isFinite(file.lastModified) ? file.lastModified : Date.now();
  try {
    const owned = new File([buffer], name, { type, lastModified });
    buffer = null;
    return owned;
  } catch (cause) {
    const err = new Error("Could not prepare that photo — please pick it again.");
    err.name = "FileReadError";
    err.code = "file_read_failed";
    err.cause = cause;
    throw err;
  }
}

/** Download a Blob with a filename without leaving the page. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Fetch the full-resolution result bytes. Clean (unwatermarked) results are
 * fetched directly from Kie's Cloudflare CDN using the short-lived URL from
 * /source; watermarked results and fallbacks go through 8image's /file proxy.
 */
export async function fetchGenerationBytes(gen) {
  if (!gen) throw new Error("Generation is missing.");
  if (gen.direct_available) {
    try {
      const data = await api(`/api/generations/${gen.id}/source`);
      if (data?.url) {
        const direct = await fetch(data.url, { mode: "cors" });
        if (direct.ok) return await direct.blob();
      }
    } catch {
      // Fall through to the authenticated 8image proxy.
    }
  }
  const res = await fetch(gen.file_url, { credentials: "same-origin" });
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json())?.error || "";
    } catch {
      // non-JSON error body
    }
    if (res.status === 401) {
      window.dispatchEvent(new Event("8image:unauthorized"));
    }
    throw new Error(detail || "Could not download this image from Kie.ai.");
  }
  return await res.blob();
}

/** Fetch the compact preview for interactive editing, falling back to full bytes. */
export async function fetchGenerationPreviewBytes(gen) {
  if (gen?.thumb_url) {
    try {
      const res = await fetch(gen.thumb_url, { credentials: "same-origin" });
      if (res.ok) return await res.blob();
    } catch {
      // Fall through to the full-resolution result.
    }
  }
  return fetchGenerationBytes(gen);
}

/** Load an image blob into an HTMLImageElement for canvas rendering. */
export function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not open the image for editing."));
    };
    img.src = url;
  });
}

/** Map an API saved-edit recipe to the frontend editor's edit shape. */
export function editorEditFromSaved(edit) {
  const presetId = edit?.preset_id || "custom";
  const outW = Number(edit?.out_w || 1);
  const outH = Number(edit?.out_h || 1);
  const rawTiltSide = Number(edit?.tilt_side ?? edit?.tiltSide ?? 0);
  const tiltSide = Number.isFinite(rawTiltSide)
    ? Math.max(-45, Math.min(45, rawTiltSide))
    : 0;
  const explicitMode = edit?.export_mode || edit?.exportMode;
  let exportMode;
  if (explicitMode === "max" || explicitMode === "platform" || explicitMode === "custom") {
    exportMode = explicitMode;
  } else if (presetId === CUSTOM_PRESET) {
    exportMode = "custom";
  } else if (presetId !== ORIGINAL_PRESET) {
    // Older saved recipes did not persist export_mode. If their dimensions
    // match the platform preset, restoring "platform" preserves the output
    // size; otherwise keep "max" so the native crop resolution is retained.
    const preset = presetById(presetId);
    exportMode = preset && outW === preset.w && outH === preset.h ? "platform" : "max";
  } else {
    exportMode = "max";
  }
  return {
    rotation: Number(edit?.rotation || 0),
    zoom: Math.max(1, Number(edit?.zoom || 1)),
    tilt: Number(edit?.tilt || 0),
    tiltSide,
    crop: {
      x: Number(edit?.crop?.x ?? 0),
      y: Number(edit?.crop?.y ?? 0),
      w: Number(edit?.crop?.w ?? 1),
      h: Number(edit?.crop?.h ?? 1),
    },
    presetId,
    outW,
    outH,
    exportMode,
    customW: String(edit?.out_w || ""),
    customH: String(edit?.out_h || ""),
    label: edit?.label || "Edited",
    watermark: edit?.watermark_config || null,
    finalized: !!edit?.finalized,
    finalizedAt: edit?.finalized_at || edit?.finalizedAt || null,
  };
}

/**
 * POST a binary HEIC/HEIF photo to the server converter and return a JPEG
 * Blob. Server-side conversion via pillow-heif works identically in Firefox,
 * Chrome, Safari and mobile browsers without relying on a WASM worker.
 */
export function convertHeicOnServer(file, { headers = {}, timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `/api/convert-heic?filename=${encodeURIComponent(file?.name || "photo.heic")}`,
      true
    );
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;
    xhr.responseType = "blob";
    Object.entries(headers).forEach(([key, value]) => {
      if (value) xhr.setRequestHeader(key, value);
    });
    xhr.setRequestHeader("Content-Type", file?.type || "application/octet-stream");
    xhr.onload = async () => {
      const type = (xhr.getResponseHeader("Content-Type") || "").toLowerCase();
      if (xhr.status >= 200 && xhr.status < 300 && type.includes("image/")) {
        const blob = xhr.response;
        resolve(
          new File([blob], `${(file?.name || "photo").replace(/\.(heic|heif)$/i, "")}.jpg`, {
            type: "image/jpeg",
            lastModified: Date.now(),
          })
        );
        return;
      }
      let message = `Could not convert that HEIC photo (HTTP ${xhr.status}).`;
      let code = "heic_failed";
      try {
        const text = await xhr.response?.text?.();
        const data = text ? JSON.parse(text) : null;
        if (data?.error) message = data.error;
        if (data?.code) code = data.code;
      } catch {
        // Keep the generic message.
      }
      if (xhr.status === 401 && typeof window !== "undefined") {
        window.dispatchEvent(new Event("8image:unauthorized"));
      }
      const err = new Error(message);
      err.code = code;
      err.status = xhr.status;
      reject(err);
    };
    xhr.onerror = () => {
      const err = new Error("Network error while converting the HEIC photo. Please try again.");
      err.code = "network_error";
      err.status = 0;
      reject(err);
    };
    xhr.ontimeout = () => {
      const err = new Error("The HEIC conversion timed out. Please try again.");
      err.code = "timeout";
      err.status = 0;
      reject(err);
    };
    try {
      xhr.send(file);
    } catch (cause) {
      reject(cause);
    }
  });
}

export function canvasToBlob(canvas, type = "image/png", quality = undefined) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not build the image."))),
      type,
      quality
    );
  });
}

// ── Huge-photo handling ────────────────────────────────────────────────
// Only genuinely huge photos are re-encoded before upload. Normal phone
// photos (3–7 MB, <= 4096 px) are uploaded untouched.
export const HUGE_IMAGE_MAX_EDGE = 4096;
export const HUGE_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const HUGE_IMAGE_QUALITIES = [0.92, 0.84, 0.76, 0.7];

/** Decode an image file just far enough to read its pixel dimensions. */
async function decodeImageSource(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => {
          try {
            bitmap.close?.();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall through to <img> decoding.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode the image."));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      close: () => {},
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Downscale/recompress a photo only when its longest edge exceeds maxEdge or
 * its byte size exceeds maxBytes. Preserves aspect ratio and outputs JPEG.
 * Never throws for decoding/canvas failures — falls back to the original file.
 */
export async function optimizeImageForUpload(
  file,
  {
    maxEdge = HUGE_IMAGE_MAX_EDGE,
    maxBytes = HUGE_IMAGE_MAX_BYTES,
    quality = HUGE_IMAGE_QUALITIES[0],
    onOptimizing,
  } = {}
) {
  const original = {
    file,
    optimized: false,
    width: null,
    height: null,
    originalWidth: null,
    originalHeight: null,
    originalBytes: file?.size ?? 0,
  };
  if (!file) return original;

  let decoded = null;
  try {
    decoded = await decodeImageSource(file);
    const { width, height } = decoded;
    if (!width || !height) return original;

    const result = {
      ...original,
      width,
      height,
      originalWidth: width,
      originalHeight: height,
    };
    const longestEdge = Math.max(width, height);
    const needsResize = longestEdge > maxEdge;
    const needsRecompress = file.size > maxBytes;
    if (!needsResize && !needsRecompress) return result;

    // Let the caller surface "Optimizing large photo…" only when it's needed.
    try {
      onOptimizing?.({ width, height, originalBytes: file.size, needsResize, needsRecompress });
    } catch {
      // ignore callback errors
    }

    const scale = needsResize ? Math.min(1, maxEdge / longestEdge) : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return result;
    // Transparent PNGs become white in JPEG rather than black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

    const qualities = [quality, ...HUGE_IMAGE_QUALITIES.filter((q) => q < quality)];
    let blob = null;
    try {
      for (const q of qualities) {
        const candidate = await canvasToBlob(canvas, "image/jpeg", q);
        if (!blob || candidate.size < blob.size) blob = candidate;
        if (blob.size <= maxBytes) break;
      }
    } finally {
      // Release the backing store promptly (important on mobile).
      canvas.width = 0;
      canvas.height = 0;
    }
    if (!blob) return result;

    // If we didn't need to shrink dimensions and recompression made the file
    // larger, keep the original bytes.
    if (!needsResize && blob.size >= file.size) {
      return { ...result, optimized: false };
    }

    const baseName = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
    const optimizedFile = new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
    return {
      file: optimizedFile,
      optimized: true,
      width: targetW,
      height: targetH,
      originalWidth: width,
      originalHeight: height,
      originalBytes: file.size,
    };
  } catch {
    // Decoding/canvas failed (e.g. unsupported codec or memory limit):
    // fall back to uploading the original file untouched.
    return original;
  } finally {
    decoded?.close?.();
  }
}

/**
 * Upload a multipart FormData with XMLHttpRequest so the UI can show real
 * upload progress. Sends same-origin cookies and rejects with an Error that
 * carries `status`, `code`, `data` and `isNetworkError`.
 */
export function xhrUpload(
  url,
  formData,
  { headers = {}, timeoutMs = 180000, onProgress } = {}
) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    const networkError = (name, message, code) => {
      const err = new Error(message);
      err.name = name;
      err.status = 0;
      err.code = code;
      err.isNetworkError = true;
      return err;
    };

    xhr.open("POST", url, true);
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;
    xhr.responseType = "text";
    Object.entries(headers).forEach(([key, value]) => {
      if (value) xhr.setRequestHeader(key, value);
    });

    xhr.upload.onprogress = (event) => {
      if (!onProgress) return;
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      let data = null;
      if (xhr.responseText) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        finish(resolve, { status: xhr.status, data });
        return;
      }
      if (
        xhr.status === 401 &&
        data?.code === "auth_required" &&
        typeof window !== "undefined"
      ) {
        window.dispatchEvent(new Event("8image:unauthorized"));
      }
      const message =
        (data && (data.error || data.message)) ||
        (xhr.status === 413
          ? "That file is too large."
          : `Request failed (HTTP ${xhr.status}). Please try again.`);
      const err = new Error(message);
      err.name = "ApiError";
      err.status = xhr.status;
      err.code = data?.code || null;
      err.data = data;
      err.isNetworkError = false;
      finish(reject, err);
    };

    xhr.onerror = () =>
      finish(
        reject,
        networkError("NetworkError", "Network error — check your connection and try again.", "network_error")
      );
    xhr.ontimeout = () =>
      finish(
        reject,
        networkError("TimeoutError", "The upload timed out — check your connection and try again.", "timeout")
      );
    xhr.onabort = () => {
      const err = new Error("Upload cancelled.");
      err.name = "AbortError";
      err.status = 0;
      err.code = "aborted";
      err.isNetworkError = false;
      finish(reject, err);
    };

    try {
      xhr.send(formData);
    } catch (err) {
      finish(reject, err);
    }
  });
}

/**
 * POST a JSON body with fetch(). Used as a text-only upload fallback for
 * browsers (notably Brave on Android with Shields) that cancel binary XHR
 * uploads before they leave the device. Mirrors xhrUpload's result/error shape.
 */
export async function fetchJsonUpload(
  url,
  body,
  { headers = {}, timeoutMs = 180000, onProgress } = {}
) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers,
      body,
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (response.ok) {
      if (onProgress) onProgress(100);
      return { status: response.status, data };
    }
    if (
      response.status === 401 &&
      data?.code === "auth_required" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new Event("8image:unauthorized"));
    }
    const message =
      (data && (data.error || data.message)) ||
      (response.status === 413
        ? "That file is too large."
        : `Request failed (HTTP ${response.status}). Please try again.`);
    const err = new Error(message);
    err.name = "ApiError";
    err.status = response.status;
    err.code = data?.code || null;
    err.data = data;
    err.isNetworkError = false;
    throw err;
  } catch (err) {
    if (err && typeof err.status === "number") throw err;
    const wrapped = new Error(
      timedOut
        ? "The upload timed out — check your connection and try again."
        : "Network error — check your connection and try again."
    );
    wrapped.name = timedOut ? "TimeoutError" : "NetworkError";
    wrapped.status = 0;
    wrapped.code = timedOut ? "timeout" : "network_error";
    wrapped.isNetworkError = true;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
}
