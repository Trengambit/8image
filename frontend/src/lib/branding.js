import { api } from "@/lib/api";
import {
  WATERMARK_DEFAULTS,
  normalizeWatermarkConfig,
} from "@/lib/watermark";

export function defaultBrandingConfig(overrides = {}) {
  return normalizeWatermarkConfig({
    ...WATERMARK_DEFAULTS,
    enabled: false,
    case: "original",
    mark: false,
    logo: false,
    ...overrides,
  });
}

/** Editor prefill from the signed-in user's saved branding profile. */
export function brandingPrefillFromUser(user, { enabled = false } = {}) {
  const saved = user?.branding?.config;
  const base =
    saved && typeof saved === "object"
      ? normalizeWatermarkConfig({ ...WATERMARK_DEFAULTS, ...saved })
      : defaultBrandingConfig();
  return normalizeWatermarkConfig({
    ...base,
    case: "original",
    mark: false,
    enabled,
  });
}

export function profileLogoUrl(user) {
  if (!user?.branding?.has_logo) return "";
  const v = user.branding.logo_version || 0;
  return `/api/branding/logo?v=${v}`;
}

export function loadImageFromUrl(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the logo image."));
    img.src = url;
  });
}

export async function loadImageFromSvgText(svg) {
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageFromUrl(url);
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function rasterizeSvgToPng(img, maxEdge = 1600) {
  const naturalW = img.naturalWidth || img.width || 512;
  const naturalH = img.naturalHeight || img.height || 512;
  const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalW * scale));
  canvas.height = Math.max(1, Math.round(naturalH * scale));
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

/**
 * Validate an uploaded SVG file, rasterize it for preview/server baking, and
 * return the SVG text + PNG data URL.
 */
export async function prepareLogoSvgFile(file) {
  if (!file) throw new Error("Choose an SVG logo file.");
  const name = String(file.name || "").toLowerCase();
  const type = String(file.type || "").toLowerCase();
  if (!name.endsWith(".svg") && type !== "image/svg+xml") {
    throw new Error("Logo must be uploaded as an SVG file (.svg).");
  }
  if (file.size > 512 * 1024) {
    throw new Error("That SVG logo is too large (max 512 KB).");
  }
  const svg = await file.text();
  if (!/<svg[\s>]/i.test(svg) || !/<\/svg>/i.test(svg)) {
    throw new Error("That file is not a valid SVG logo.");
  }
  const img = await loadImageFromSvgText(svg);
  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error("That SVG has no visible dimensions. Add a viewBox or width/height.");
  }
  const dataUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const pngBase64 = rasterizeSvgToPng(img);
  return {
    svg,
    dataUrl,
    pngBase64,
    width: img.naturalWidth,
    height: img.naturalHeight,
  };
}

export async function uploadBrandingLogo(file) {
  const prepared = await prepareLogoSvgFile(file);
  const data = await api("/api/branding/logo", {
    method: "POST",
    body: { svg: prepared.svg, png_base64: prepared.pngBase64 },
  });
  return { ...prepared, data, user: data?.user || null };
}

export async function saveBrandingProfile(config) {
  const data = await api("/api/branding", {
    method: "PUT",
    body: { config },
  });
  return data;
}
