/**
 * Shared promo-watermark configuration, text and canvas drawing.
 *
 * The same config shape is stored on showcase entries and saved edits, and is
 * drawn client-side for admin exports and server-side for showcase images.
 */

export const WATERMARK_BASE_TEXT = "powered by image.8thfloorhq.com";
export const WATERMARK_ORANGE = "#f97316";
export const WATERMARK_BLACK = "#000000";

export const WATERMARK_DEFAULTS = {
  enabled: true,
  case: "lower",
  mark: true,
  color: "orange",
  background: "none",
  x: 0.5,
  y: 0.86,
  scale: 0.42,
};

export const WATERMARK_CASES = [
  { value: "lower", label: "lower" },
  { value: "upper", label: "Upper" },
  { value: "uppercase", label: "UPPERCASE" },
];

export const WATERMARK_COLOR_OPTIONS = [
  { value: "black", label: "Black", dotClass: "bg-black", hex: WATERMARK_BLACK },
  { value: "orange", label: "Orange", dotClass: "bg-orange-500", hex: WATERMARK_ORANGE },
];

export const WATERMARK_BACKGROUND_OPTIONS = [
  { value: "none", label: "None", dotClass: "bg-transparent" },
  { value: "black", label: "Black", dotClass: "bg-black" },
  { value: "orange", label: "Orange", dotClass: "bg-orange-500" },
];

export const WATERMARK_BACKGROUNDS = ["none", "black", "orange"];

export function watermarkTextFor(cfg) {
  let text = WATERMARK_BASE_TEXT;
  const caseValue = String(cfg?.case || "lower").toLowerCase();
  if (caseValue === "uppercase") {
    text = WATERMARK_BASE_TEXT.toUpperCase();
  } else if (caseValue === "upper") {
    text = WATERMARK_BASE_TEXT[0].toUpperCase() + WATERMARK_BASE_TEXT.slice(1);
  }
  return cfg?.mark ? `∞  ${text}` : text;
}

function clampNumber(value, lo, hi, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

export function normalizeWatermarkConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const caseValue = String(src.case || "").toLowerCase();
  const colorValue = String(src.color || "").toLowerCase();
  const backgroundValue = String(src.background || "").toLowerCase();
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : WATERMARK_DEFAULTS.enabled,
    case: ["lower", "upper", "uppercase"].includes(caseValue)
      ? caseValue
      : WATERMARK_DEFAULTS.case,
    mark: typeof src.mark === "boolean" ? src.mark : WATERMARK_DEFAULTS.mark,
    color: colorValue === "black" || colorValue === "orange" ? colorValue : WATERMARK_DEFAULTS.color,
    background: WATERMARK_BACKGROUNDS.includes(backgroundValue)
      ? backgroundValue
      : WATERMARK_DEFAULTS.background,
    x: clampNumber(src.x, 0, 1, WATERMARK_DEFAULTS.x),
    y: clampNumber(src.y, 0, 1, WATERMARK_DEFAULTS.y),
    scale: clampNumber(src.scale, 0.05, 0.95, WATERMARK_DEFAULTS.scale),
  };
}

export function round4(value) {
  return Math.round(value * 10000) / 10000;
}

/**
 * Padding/radius around the text glyphs as a fraction of font size. Keep these
 * in sync with showcase.bake_watermark_file so preview, export and showcase
 * bake look the same.
 */
export function watermarkBoxMetrics(fontSize) {
  const size = Math.max(1, Number(fontSize) || 0);
  return {
    padX: Math.max(2, Math.round(size * 0.28)),
    padY: Math.max(2, Math.round(size * 0.16)),
    radius: Math.max(4, Math.round(size * 0.2)),
  };
}

export function watermarkColorsFor(cfg) {
  const normalized = normalizeWatermarkConfig(cfg);
  return {
    text: normalized.color === "orange" ? WATERMARK_ORANGE : WATERMARK_BLACK,
    background:
      normalized.background === "orange"
        ? WATERMARK_ORANGE
        : normalized.background === "black"
        ? WATERMARK_BLACK
        : "transparent",
  };
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draw the promo watermark on a 2D canvas. Coordinates are relative to the
 * output canvas so the overlay stays centered/correctly placed after crop or
 * rotation, and at any export resolution.
 */
export function drawPromoWatermark(ctx, width, height, rawConfig) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  if (!cfg.enabled || !ctx || width <= 0 || height <= 0) return;
  const text = watermarkTextFor(cfg);
  const targetWidth = Math.max(8, width * cfg.scale);
  const base = 100;
  ctx.save();
  ctx.font = `700 ${base}px "Space Grotesk", Inter, ui-sans-serif, sans-serif`;
  let measured = 0;
  try {
    measured = ctx.measureText(text).width;
  } catch {
    measured = 0;
  }
  if (!(measured > 0)) measured = Math.max(1, text.length * base * 0.52);
  const fontSize = Math.max(12, (targetWidth / measured) * base);
  ctx.font = `700 ${fontSize}px "Space Grotesk", Inter, ui-sans-serif, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let metrics = null;
  try {
    metrics = ctx.measureText(text);
  } catch {
    metrics = null;
  }
  const textWidth = metrics?.width || targetWidth;
  const ascent = metrics?.actualBoundingBoxAscent || fontSize * 0.74;
  const descent = metrics?.actualBoundingBoxDescent || fontSize * 0.22;
  const glyphHeight = Math.max(1, ascent + descent);
  const cx = cfg.x * width;
  const cy = cfg.y * height;
  const top = cy - glyphHeight / 2;
  const baselineY = top + ascent;

  ctx.globalAlpha = 235 / 255;
  if (cfg.background !== "none") {
    const { padX, padY, radius } = watermarkBoxMetrics(fontSize);
    const colors = watermarkColorsFor(cfg);
    const rx = cx - textWidth / 2 - padX;
    const ry = top - padY;
    const rw = textWidth + padX * 2;
    const rh = glyphHeight + padY * 2;
    ctx.fillStyle = colors.background;
    roundedRectPath(ctx, rx, ry, rw, rh, radius);
    ctx.fill();
  }
  ctx.fillStyle = watermarkColorsFor(cfg).text;
  ctx.fillText(text, cx, baselineY);
  ctx.restore();
}
