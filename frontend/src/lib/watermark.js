/**
 * Shared promo-watermark configuration, text, layout and canvas drawing.
 *
 * The same config shape is stored on public gallery entries and saved edits, drawn
 * client-side for admin previews/exports and baked server-side for showcase
 * images. `drawPromoWatermark` is the single source of truth for the frontend:
 * the modal preview and the exported PNG use the exact same renderer so what
 * you build is what you get.
 */

export const WATERMARK_BASE_TEXT = "image.8thfloorhq.com";
export const WATERMARK_ORANGE = "#f97316";
export const WATERMARK_BLACK = "#000000";
export const WATERMARK_WHITE = "#ffffff";

export const WATERMARK_FONTS = [
  {
    value: "space-grotesk",
    label: "Space Grotesk",
    family: "WM Space Grotesk",
    stack: '"WM Space Grotesk", "Space Grotesk", ui-sans-serif, sans-serif',
    minWeight: 300,
    maxWeight: 700,
  },
  {
    value: "inter",
    label: "Inter",
    family: "WM Inter",
    stack: '"WM Inter", Inter, ui-sans-serif, sans-serif',
    minWeight: 100,
    maxWeight: 900,
  },
  {
    value: "oswald",
    label: "Oswald",
    family: "WM Oswald",
    stack: '"WM Oswald", "Arial Narrow", sans-serif',
    minWeight: 200,
    maxWeight: 700,
  },
  {
    value: "playfair",
    label: "Playfair Display",
    family: "WM Playfair Display",
    stack: '"WM Playfair Display", Georgia, serif',
    minWeight: 400,
    maxWeight: 900,
  },
  {
    value: "montserrat",
    label: "Montserrat",
    family: "WM Montserrat",
    stack: '"WM Montserrat", sans-serif',
    minWeight: 100,
    maxWeight: 900,
  },
  {
    value: "caveat",
    label: "Caveat",
    family: "WM Caveat",
    stack: '"WM Caveat", cursive',
    minWeight: 400,
    maxWeight: 700,
  },
  {
    value: "jetbrains-mono",
    label: "JetBrains Mono",
    family: "WM JetBrains Mono",
    stack: '"WM JetBrains Mono", ui-monospace, monospace',
    minWeight: 100,
    maxWeight: 800,
  },
];

export const WATERMARK_FONT_MAP = Object.fromEntries(
  WATERMARK_FONTS.map((font) => [font.value, font])
);

const FONT_ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const dynamicFontOptions = new Map();
const fontMetaPromises = new Map();
const fontFacePromises = new Map();

function normalizeFontId(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return FONT_ID_RE.test(raw) ? raw : "";
}

function dynamicFamily(id) {
  return `WM Font ${id}`;
}

function placeholderDynamicOption(id) {
  const family = dynamicFamily(id);
  const label = id
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return {
    value: id,
    label: label || id,
    family,
    stack: `"${family}", ui-sans-serif, sans-serif`,
    minWeight: 100,
    maxWeight: 900,
    weights: null,
    dynamic: true,
  };
}

function dynamicOptionFromMeta(meta) {
  const id = normalizeFontId(meta?.id);
  if (!id) return null;
  const weights = Array.isArray(meta.weights)
    ? meta.weights
        .map((weight) => Number(weight))
        .filter((weight) => Number.isFinite(weight) && weight > 0)
        .sort((a, b) => a - b)
    : [];
  const family = dynamicFamily(id);
  const usableWeights = weights.length ? weights : [100, 200, 300, 400, 500, 600, 700, 800, 900];
  const option = {
    value: id,
    label: meta.family || placeholderDynamicOption(id).label,
    family,
    stack: `"${family}", ui-sans-serif, sans-serif`,
    minWeight: usableWeights[0],
    maxWeight: usableWeights[usableWeights.length - 1],
    weights: usableWeights,
    dynamic: true,
    category: meta.category || "",
  };
  dynamicFontOptions.set(id, option);
  return option;
}

export function registerWatermarkFontMeta(meta) {
  return dynamicOptionFromMeta(meta);
}

export function isDynamicWatermarkFont(value) {
  const id = normalizeFontId(value);
  return Boolean(id) && !WATERMARK_FONT_MAP[id];
}

export function watermarkFontOption(value) {
  const id = normalizeFontId(value);
  if (WATERMARK_FONT_MAP[id]) return WATERMARK_FONT_MAP[id];
  if (dynamicFontOptions.has(id)) return dynamicFontOptions.get(id);
  return placeholderDynamicOption(id || WATERMARK_DEFAULTS.font);
}

export function nearestWatermarkWeight(fontKey, weight) {
  const option = watermarkFontOption(fontKey);
  const target = Number(weight);
  const safeTarget = Number.isFinite(target)
    ? target
    : Math.min(option.maxWeight, Math.max(option.minWeight, WATERMARK_DEFAULTS.weight));
  if (Array.isArray(option.weights) && option.weights.length) {
    return option.weights.reduce(
      (best, candidate) =>
        Math.abs(candidate - safeTarget) < Math.abs(best - safeTarget) ? candidate : best,
      option.weights[0]
    );
  }
  return Math.round(
    Math.min(option.maxWeight, Math.max(option.minWeight, safeTarget))
  );
}

export const WATERMARK_DEFAULTS = {
  enabled: true,
  text: WATERMARK_BASE_TEXT,
  case: "original",
  mark: false,
  logo: false,
  font: "space-grotesk",
  weight: 700,
  color: WATERMARK_ORANGE,
  background: "none",
  background_opacity: 1,
  outline: false,
  outline_color: WATERMARK_BLACK,
  outline_width: 0.06,
  opacity: 0.92,
  x: 0.5,
  y: 0.86,
  scale: 0.42,
  logo_side: "left",
  letter_spacing: 0,
  line_height: 1.15,
  padding_x: 0.28,
  padding_y: 0.16,
  radius: 0.2,
  align: "center",
  rotation: 0,
};

export const WATERMARK_CASES = [
  { value: "original", label: "As typed" },
  { value: "lower", label: "lower" },
  { value: "upper", label: "Sentence case" },
  { value: "uppercase", label: "UPPERCASE" },
];

export const WATERMARK_CASE_VALUES = WATERMARK_CASES.map((option) => option.value);

export const WATERMARK_ALIGN_OPTIONS = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

export const WATERMARK_COLOR_SWATCHES = [
  { value: "#ffffff", label: "White" },
  { value: "#000000", label: "Black" },
  { value: "#f97316", label: "Orange" },
  { value: "#ef4444", label: "Red" },
  { value: "#f59e0b", label: "Amber" },
  { value: "#eab308", label: "Yellow" },
  { value: "#22c55e", label: "Green" },
  { value: "#14b8a6", label: "Teal" },
  { value: "#3b82f6", label: "Blue" },
  { value: "#8b5cf6", label: "Violet" },
  { value: "#ec4899", label: "Pink" },
];

export const WATERMARK_BACKGROUND_PRESETS = [
  { value: "none", label: "None" },
  { value: "#000000", label: "Black" },
  { value: "#f97316", label: "Orange" },
  { value: "#ffffff", label: "White" },
];

/** Vertical/horizontal alignment magnets shown in the editor preview. */
export const WATERMARK_GUIDES = [1 / 3, 0.5, 2 / 3];

// The built-in infinity mark (used as the default placeholder logo and the
// legacy `mark` option) is drawn as a vector symbol instead of relying on a
// font glyph: font fallbacks (and Pillow's glyph metrics) render U+221E very
// differently across families, which would make the preview, export and
// showcase bake drift apart. All values are multiples of the font size, so
// the mark inherits the text color and scales with the text.
const MARK_WIDTH_EM = 1.35;
const MARK_HEIGHT_EM = 0.58;
const MARK_GAP_EM = 0.34;
const MARK_STROKE_EM = 0.13;
const LOGO_HEIGHT_EM = 0.88;
const LOGO_MAX_WIDTH_EM = 2.4;
const LOGO_SIDES = ["left", "right"];

const LEGACY_COLOR_MAP = {
  black: WATERMARK_BLACK,
  orange: WATERMARK_ORANGE,
  white: WATERMARK_WHITE,
};

const HEX_RE = /^#[0-9a-f]{6}$/i;
const HEX_SHORT_RE = /^#[0-9a-f]{3}$/i;

export function normalizeHexColor(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (LEGACY_COLOR_MAP[raw]) return LEGACY_COLOR_MAP[raw];
  if (HEX_RE.test(raw)) return raw;
  if (HEX_SHORT_RE.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return null;
}

function normalizeColor(value, fallback, { allowNone = false } = {}) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (allowNone && ["none", "transparent", ""].includes(raw)) return "none";
  return normalizeHexColor(value) || fallback;
}

function clampNumber(value, lo, hi, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

export function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function normalizeWatermarkCrop(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const w = Number(raw.w);
  const h = Number(raw.h);
  if (![x, y, w, h].every((value) => Number.isFinite(value))) return null;
  const width = clampNumber(w, 0.01, 1, 1);
  const height = clampNumber(h, 0.01, 1, 1);
  // Preserve the crop until it can be resolved on the full master. Rounding
  // a normalized coordinate to four decimals can lose a pixel at 8K.
  if (width === 1 && height === 1) return null;
  return {
    x: clampNumber(x, 0, Math.max(0, 1 - width), 0),
    y: clampNumber(y, 0, Math.max(0, 1 - height), 0),
    w: width,
    h: height,
  };
}

export function watermarkCropFor(rawConfig) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  return cfg.crop;
}

function normalizeWatermarkText(raw, { allowEmpty = false } = {}) {
  if (typeof raw !== "string") return WATERMARK_DEFAULTS.text;
  const cleaned = raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim()
    .slice(0, 200);
  if (!cleaned) return allowEmpty ? "" : WATERMARK_DEFAULTS.text;
  return cleaned.split("\n").slice(0, 6).join("\n");
}

export function normalizeWatermarkConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const caseValue = String(src.case || "").toLowerCase();
  const fontValue = String(src.font || "").trim().toLowerCase();
  const font = FONT_ID_RE.test(fontValue) ? fontValue : WATERMARK_DEFAULTS.font;
  const fontOpt = watermarkFontOption(font);
  const weightDefault = Math.min(
    fontOpt.maxWeight,
    Math.max(fontOpt.minWeight, WATERMARK_DEFAULTS.weight)
  );
  const rawWeight = clampNumber(
    src.weight,
    fontOpt.minWeight,
    fontOpt.maxWeight,
    weightDefault
  );
  const weight = Array.isArray(fontOpt.weights)
    ? nearestWatermarkWeight(font, rawWeight)
    : Math.round(rawWeight);
  const alignValue = String(src.align || "").toLowerCase();
  const logoSideValue = String(src.logo_side || "").toLowerCase();
  const mark = typeof src.mark === "boolean" ? src.mark : WATERMARK_DEFAULTS.mark;
  const logo = typeof src.logo === "boolean" ? src.logo : WATERMARK_DEFAULTS.logo;
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : WATERMARK_DEFAULTS.enabled,
    // Empty text is valid when a logo/mark is shown: that is a logo-only
    // watermark. Without text and without a logo/mark, keep the seeded
    // default domain so a plain "Add branding" always has visible content.
    text: normalizeWatermarkText(src.text, { allowEmpty: mark || logo }),
    case: WATERMARK_CASE_VALUES.includes(caseValue) ? caseValue : WATERMARK_DEFAULTS.case,
    mark,
    logo,
    font,
    weight,
    color: normalizeColor(src.color, WATERMARK_DEFAULTS.color),
    background: normalizeColor(src.background, WATERMARK_DEFAULTS.background, {
      allowNone: true,
    }),
    background_opacity: round4(
      clampNumber(src.background_opacity, 0, 1, WATERMARK_DEFAULTS.background_opacity)
    ),
    outline: typeof src.outline === "boolean" ? src.outline : WATERMARK_DEFAULTS.outline,
    outline_color: normalizeColor(src.outline_color, WATERMARK_DEFAULTS.outline_color),
    outline_width: round4(
      clampNumber(src.outline_width, 0, 0.35, WATERMARK_DEFAULTS.outline_width)
    ),
    opacity: round4(clampNumber(src.opacity, 0.05, 1, WATERMARK_DEFAULTS.opacity)),
    x: round4(clampNumber(src.x, 0, 1, WATERMARK_DEFAULTS.x)),
    y: round4(clampNumber(src.y, 0, 1, WATERMARK_DEFAULTS.y)),
    scale: round4(clampNumber(src.scale, 0.05, 0.95, WATERMARK_DEFAULTS.scale)),
    logo_side: LOGO_SIDES.includes(logoSideValue)
      ? logoSideValue
      : WATERMARK_DEFAULTS.logo_side,
    letter_spacing: round4(
      clampNumber(src.letter_spacing, -0.08, 0.5, WATERMARK_DEFAULTS.letter_spacing)
    ),
    line_height: round4(
      clampNumber(src.line_height, 0.8, 2.0, WATERMARK_DEFAULTS.line_height)
    ),
    padding_x: round4(clampNumber(src.padding_x, 0, 1.5, WATERMARK_DEFAULTS.padding_x)),
    padding_y: round4(clampNumber(src.padding_y, 0, 1.5, WATERMARK_DEFAULTS.padding_y)),
    radius: round4(clampNumber(src.radius, 0, 1.5, WATERMARK_DEFAULTS.radius)),
    align: ["left", "center", "right"].includes(alignValue)
      ? alignValue
      : WATERMARK_DEFAULTS.align,
    // Keep tenths of a degree: the Branding panel rotation slider steps by
    // 0.1° and the server-side normalizer/bake preserve the same precision.
    rotation: Math.round(clampNumber(src.rotation, -180, 180, WATERMARK_DEFAULTS.rotation) * 10) / 10,
    crop: normalizeWatermarkCrop(src.crop),
  };
}

export function watermarkTextFor(rawConfig) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  const text = watermarkBodyTextFor(cfg);
  return cfg.mark ? `∞  ${text}` : text;
}

export function watermarkBodyTextFor(rawConfig) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  let text = cfg.text;
  if (cfg.case === "uppercase") {
    text = text.toUpperCase();
  } else if (cfg.case === "upper") {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  } else if (cfg.case === "lower") {
    text = text.toLowerCase();
  }
  return text;
}

export function watermarkColorsFor(rawConfig) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  return {
    text: cfg.color,
    background: cfg.background === "none" ? "transparent" : cfg.background,
    outline: cfg.outline_color,
  };
}

/**
 * CSS pixel metrics of the outline/background box around the text. Kept for
 * callers that just need the values without a full canvas layout.
 */
export function watermarkBoxMetrics(fontSize, rawConfig) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  const size = Math.max(0, Number(fontSize) || 0);
  return {
    padX: size * cfg.padding_x,
    padY: size * cfg.padding_y,
    radius: size * cfg.radius,
  };
}

export async function ensureWatermarkFont(fontKey, weight = 700) {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const id = normalizeFontId(fontKey);
  if (!id) return;
  if (WATERMARK_FONT_MAP[id]) {
    const font = WATERMARK_FONT_MAP[id];
    const safeWeight = Math.min(font.maxWeight, Math.max(font.minWeight, Number(weight) || 700));
    try {
      await document.fonts.load(`${safeWeight} 48px "${font.family}"`);
    } catch {
      // Missing font files fall back to the next family in the stack.
    }
    return;
  }
  try {
    const option = await fetchWatermarkFontMeta(id);
    const resolvedWeight = nearestWatermarkWeight(id, weight);
    const cacheKey = `${id}:${resolvedWeight}`;
    if (!fontFacePromises.has(cacheKey)) {
      const promise = (async () => {
        if (typeof FontFace === "undefined") return null;
        const src = `/api/watermark/fonts/${encodeURIComponent(id)}/${resolvedWeight}.ttf`;
        const response = await fetch(src, { headers: { Accept: "font/ttf" } });
        if (!response.ok) throw new Error("Could not load font file.");
        const buffer = await response.arrayBuffer();
        const face = new FontFace(option.family, buffer, {
          weight: String(resolvedWeight),
          style: "normal",
        });
        await face.load();
        document.fonts.add(face);
        return face;
      })();
      fontFacePromises.set(
        cacheKey,
        Promise.resolve(promise).catch((err) => {
          fontFacePromises.delete(cacheKey);
          throw err;
        })
      );
    }
    await fontFacePromises.get(cacheKey);
  } catch {
    // Dynamic fonts fall back to the next family in the stack when offline.
  }
}

export async function fetchWatermarkFontMeta(fontKey) {
  const id = normalizeFontId(fontKey);
  if (!id) throw new Error("Invalid font id.");
  if (dynamicFontOptions.has(id) && dynamicFontOptions.get(id).weights) {
    return dynamicFontOptions.get(id);
  }
  if (!fontMetaPromises.has(id)) {
    const promise = fetch(`/api/watermark/fonts/${encodeURIComponent(id)}`, {
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Font not found.");
        return response.json();
      })
      .then((meta) => dynamicOptionFromMeta(meta))
      .catch((err) => {
        fontMetaPromises.delete(id);
        throw err;
      });
    fontMetaPromises.set(id, promise);
  }
  return fontMetaPromises.get(id);
}

export async function preloadWatermarkFonts() {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  await Promise.all(
    WATERMARK_FONTS.map((font) => ensureWatermarkFont(font.value, font.maxWeight))
  );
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

function measureChars(ctx, line) {
  const chars = Array.from(line || "");
  const widths = [];
  let glyphWidth = 0;
  for (const ch of chars) {
    let w = 0;
    try {
      w = ctx.measureText(ch).width || 0;
    } catch {
      w = 0;
    }
    widths.push(w);
    glyphWidth += w;
  }
  return { chars, widths, glyphWidth };
}

/**
 * Compute the watermark layout at the target canvas/render size. All sizing is
 * relative to the image width/font size so a small preview and an 8K export
 * share the exact same proportions.
 */
export function computeWatermarkLayout(ctx, width, height, rawConfig, options = {}) {
  const cfg = normalizeWatermarkConfig(rawConfig);
  if (!ctx || !(width > 0) || !(height > 0)) return null;
  const fontOpt = watermarkFontOption(cfg.font);
  const effectiveWeight = nearestWatermarkWeight(cfg.font, cfg.weight);
  const text = watermarkTextFor(cfg);
  const rawLines = watermarkBodyTextFor(cfg).split("\n").slice(0, 6);
  // A logo/mark without any text is logo-only branding: it is centred on its
  // own (no gap for missing text) and uses the full overlay width for the logo.
  const hasText = rawLines.some((line) => line.trim().length > 0);
  const useLegacyMark = !!cfg.mark;
  const logoImage = options?.logoImage;

  function logoSizeFor(fontSize) {
    const imgW = Math.max(1, Number(logoImage?.naturalWidth || logoImage?.width) || 1);
    const imgH = Math.max(1, Number(logoImage?.naturalHeight || logoImage?.height) || 1);
    const scale = Math.min(
      (fontSize * LOGO_HEIGHT_EM) / imgH,
      (fontSize * LOGO_MAX_WIDTH_EM) / imgW
    );
    return { width: imgW * scale, height: imgH * scale };
  }
  const useCustomLogo = !!cfg.logo && !!logoImage && !useLegacyMark;
  // "Show logo" without an uploaded SVG uses the built-in infinity mark.
  const useBuiltinMark =
    useLegacyMark || (!!cfg.logo && !logoImage && !useLegacyMark);
  const hasIcon = useBuiltinMark || useCustomLogo;

  ctx.save();
  ctx.font = `${effectiveWeight} 100px ${fontOpt.stack}`;
  const baseLines = rawLines.map((line) => measureChars(ctx, line));
  const iconBaseWidth = useBuiltinMark
    ? MARK_WIDTH_EM * 100 + (hasText ? 0 : MARK_STROKE_EM * 100)
    : useCustomLogo
    ? logoSizeFor(100).width
    : 0;
  const markBaseWidth = hasIcon
    ? iconBaseWidth + (hasText ? MARK_GAP_EM * 100 : 0)
    : 0;
  const baseLineWidths = baseLines.map(
    (line, index) => line.glyphWidth + (index === 0 ? markBaseWidth : 0)
  );
  const maxBaseGlyph = Math.max(1, ...baseLineWidths);
  const targetGlyphWidth = Math.max(4, width * cfg.scale);
  const fontSize = Math.max(1, (targetGlyphWidth / maxBaseGlyph) * 100);
  const letterSpacingPx = fontSize * cfg.letter_spacing;
  const logoSize = useCustomLogo ? logoSizeFor(fontSize) : null;
  const logoSide = cfg.logo_side === "right" ? "right" : "left";
  const mark = hasIcon
    ? useBuiltinMark
      ? {
        kind: "mark",
        width: fontSize * MARK_WIDTH_EM,
        height: fontSize * MARK_HEIGHT_EM,
        gap: fontSize * MARK_GAP_EM,
        strokeWidth: Math.max(0.25, fontSize * MARK_STROKE_EM),
        side: logoSide,
      }
      : {
          kind: "logo",
          width: logoSize.width,
          height: logoSize.height,
          gap: fontSize * MARK_GAP_EM,
          strokeWidth: 0,
          image: logoImage,
          side: logoSide,
        }
    : null;

  ctx.font = `${effectiveWeight} ${fontSize}px ${fontOpt.stack}`;
  let maxLineWidth = 0;
  let maxAscent = 0;
  let maxDescent = 0;
  const lines = rawLines.map((rawLine, index) => {
    const baseLine = baseLines[index];
    const chars = baseLine.chars;
    const widths = chars.map((ch) => {
      try {
        return ctx.measureText(ch).width || 0;
      } catch {
        return 0;
      }
    });
    // Per-character ink extents at the final size. The visible bounds below
    // use these instead of the padded layout box so invisible padding does
    // not stop the branding from reaching the image edge.
    const glyphInk = chars.map((ch, charIndex) => {
      const fallbackWidth = widths[charIndex] || 0;
      const hasInk = ch.trim().length > 0;
      try {
        const metrics = ctx.measureText(ch);
        const hasHorizontalMetrics =
          Number.isFinite(metrics.actualBoundingBoxLeft) &&
          Number.isFinite(metrics.actualBoundingBoxRight);
        const left = hasHorizontalMetrics ? metrics.actualBoundingBoxLeft : 0;
        let right = hasHorizontalMetrics ? metrics.actualBoundingBoxRight : fallbackWidth;
        if (hasInk && !(right > 0) && !(left > 0)) right = fallbackWidth;
        let inkAscent = Number.isFinite(metrics.actualBoundingBoxAscent)
          ? Math.max(0, metrics.actualBoundingBoxAscent)
          : 0;
        let inkDescent = Number.isFinite(metrics.actualBoundingBoxDescent)
          ? Math.max(0, metrics.actualBoundingBoxDescent)
          : 0;
        if (!(inkAscent > 0) && !(inkDescent > 0)) {
          // Metrics unavailable (or a blank glyph): fall back to estimates.
          inkAscent = fontSize * 0.74;
          inkDescent = fontSize * 0.22;
        }
        return { hasInk, left, right, ascent: inkAscent, descent: inkDescent };
      } catch {
        return {
          hasInk,
          left: 0,
          right: fallbackWidth,
          ascent: fontSize * 0.74,
          descent: fontSize * 0.22,
        };
      }
    });
    const glyphWidth = widths.reduce((sum, w) => sum + w, 0);
    const gaps = Math.max(0, chars.length - 1);
    const markExtra = index === 0 && mark ? mark.width + (hasText ? mark.gap : 0) : 0;
    const lineWidth = Math.max(0, glyphWidth + letterSpacingPx * gaps + markExtra);
    let ascent = fontSize * 0.74;
    let descent = fontSize * 0.22;
    if (rawLine.trim()) {
      try {
        const metrics = ctx.measureText(rawLine);
        if (Number.isFinite(metrics.actualBoundingBoxAscent) && metrics.actualBoundingBoxAscent > 0) {
          ascent = metrics.actualBoundingBoxAscent;
        }
        if (
          Number.isFinite(metrics.actualBoundingBoxDescent) &&
          metrics.actualBoundingBoxDescent >= 0
        ) {
          descent = metrics.actualBoundingBoxDescent;
        }
      } catch {
        // Fall back to font-size estimates.
      }
    }
    maxAscent = Math.max(maxAscent, ascent);
    maxDescent = Math.max(maxDescent, descent);
    maxLineWidth = Math.max(maxLineWidth, lineWidth);
    return { chars, widths, glyphInk, rawLine, lineWidth, ascent, descent };
  });
  ctx.restore();

  const padX = Math.max(0, fontSize * cfg.padding_x);
  const padY = Math.max(0, fontSize * cfg.padding_y);
  const radius = Math.max(0, fontSize * cfg.radius);
  const lineStep = fontSize * cfg.line_height;
  const blockHeight = maxAscent + maxDescent + Math.max(0, lines.length - 1) * lineStep;
  const boxW = Math.max(1, maxLineWidth + padX * 2);
  const boxH = Math.max(1, blockHeight + padY * 2);
  const outlineWidthPx = cfg.outline ? Math.max(0, fontSize * cfg.outline_width) : 0;

  // Tight bounds of everything that is actually painted (glyphs, logo/mark,
  // outline, and the background box only when it is visible). Coordinates are
  // relative to the watermark layout centre. This is what placement clamps,
  // the 3x3 quick positions and the editor overlay use: invisible padding
  // must not block edge placement, while a visible background box must stay
  // fully inside the image.
  let inkLeft = Infinity;
  let inkRight = -Infinity;
  let inkTop = Infinity;
  let inkBottom = -Infinity;
  const addInk = (left, right, top, bottom) => {
    if (![left, right, top, bottom].every((value) => Number.isFinite(value))) return;
    if (left < inkLeft) inkLeft = left;
    if (right > inkRight) inkRight = right;
    if (top < inkTop) inkTop = top;
    if (bottom > inkBottom) inkBottom = bottom;
  };
  const innerLeft = -boxW / 2 + padX;
  const innerRight = boxW / 2 - padX;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    let startX = -line.lineWidth / 2;
    if (cfg.align === "left") startX = innerLeft;
    else if (cfg.align === "right") startX = innerRight - line.lineWidth;
    const baselineY = -blockHeight / 2 + maxAscent + i * lineStep;
    const showMark = i === 0 && mark;
    const textWidth =
      line.widths.reduce((sum, w) => sum + w, 0) +
      letterSpacingPx * Math.max(0, line.chars.length - 1);
    let textStartX = startX;
    let markCx = 0;
    if (showMark) {
      if (mark.side === "right") {
        markCx = startX + textWidth + (hasText ? mark.gap : 0) + mark.width / 2;
      } else {
        textStartX = startX + mark.width + (hasText ? mark.gap : 0);
        markCx = startX + mark.width / 2;
      }
    }
    let x = textStartX;
    for (let j = 0; j < line.chars.length; j += 1) {
      const glyph = line.glyphInk[j];
      if (glyph?.hasInk) {
        addInk(
          x - glyph.left - outlineWidthPx,
          x + glyph.right + outlineWidthPx,
          baselineY - glyph.ascent - outlineWidthPx,
          baselineY + glyph.descent + outlineWidthPx
        );
      }
      x += line.widths[j] + letterSpacingPx;
    }
    if (showMark) {
      const markCy = baselineY + (line.descent - line.ascent) / 2;
      // The built-in mark is stroked (and outlined when outline is on); a
      // custom logo image is drawn at exactly mark.width × mark.height.
      const markExtent =
        mark.kind === "mark" ? mark.strokeWidth / 2 + outlineWidthPx : 0;
      addInk(
        markCx - mark.width / 2 - markExtent,
        markCx + mark.width / 2 + markExtent,
        markCy - mark.height / 2 - markExtent,
        markCy + mark.height / 2 + markExtent
      );
    }
  }
  const backgroundVisible = cfg.background !== "none" && cfg.background_opacity > 0;
  if (!Number.isFinite(inkLeft) || !Number.isFinite(inkRight)) {
    inkLeft = -boxW / 2;
    inkRight = boxW / 2;
    inkTop = -boxH / 2;
    inkBottom = boxH / 2;
  }
  const visLeft = backgroundVisible ? Math.min(inkLeft, -boxW / 2) : inkLeft;
  const visRight = backgroundVisible ? Math.max(inkRight, boxW / 2) : inkRight;
  const visTop = backgroundVisible ? Math.min(inkTop, -boxH / 2) : inkTop;
  const visBottom = backgroundVisible ? Math.max(inkBottom, boxH / 2) : inkBottom;
  const rotationRad = ((cfg.rotation || 0) * Math.PI) / 180;
  const rotCos = Math.cos(rotationRad);
  const rotSin = Math.sin(rotationRad);
  const rotatedX = [];
  const rotatedY = [];
  for (const [px, py] of [
    [visLeft, visTop],
    [visRight, visTop],
    [visRight, visBottom],
    [visLeft, visBottom],
  ]) {
    rotatedX.push(px * rotCos - py * rotSin);
    rotatedY.push(px * rotSin + py * rotCos);
  }
  const bounds = {
    left: visLeft,
    right: visRight,
    top: visTop,
    bottom: visBottom,
    minX: Math.min(...rotatedX),
    maxX: Math.max(...rotatedX),
    minY: Math.min(...rotatedY),
    maxY: Math.max(...rotatedY),
    background: backgroundVisible,
    rotation: cfg.rotation || 0,
  };

  return {
    cfg,
    weight: effectiveWeight,
    text,
    fontOpt,
    lines,
    fontSize,
    letterSpacingPx,
    maxAscent,
    maxDescent,
    lineStep,
    blockHeight,
    boxW,
    boxH,
    padX,
    padY,
    radius,
    outlineWidthPx,
    targetGlyphWidth,
    mark,
    hasText,
    bounds,
  };
}

function traceInfinityPath(ctx, cx, cy, width, height) {
  const steps = 72;
  const halfW = width / 2;
  // Lemniscate of Bernoulli: max |sin*cos / (1 + sin^2)| is sqrt(2)/4, so
  // scaling by height * sqrt(2) makes the full drawn height equal `height`.
  const yScale = height * Math.SQRT2;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    const sin = Math.sin(t);
    const cos = Math.cos(t);
    const denom = 1 + sin * sin;
    const x = cx + (halfW * cos) / denom;
    const y = cy + (yScale * sin * cos) / denom;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Inline SVG data URL preview of the built-in infinity logo mark. */
export function infinityLogoDataUrl(color = WATERMARK_ORANGE) {
  const hex = normalizeHexColor(color) || WATERMARK_ORANGE;
  const viewW = 156;
  const viewH = 74;
  const markW = 132;
  const markH = 56;
  const cx = viewW / 2;
  const cy = viewH / 2;
  const halfW = markW / 2;
  const yScale = markH * Math.SQRT2;
  const steps = 96;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * Math.PI * 2;
    const sin = Math.sin(t);
    const cos = Math.cos(t);
    const denom = 1 + sin * sin;
    const x = cx + (halfW * cos) / denom;
    const y = cy + (yScale * sin * cos) / denom;
    points.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}">` +
    `<path d="M ${points.join(" L ")} Z" fill="none" stroke="${hex}" ` +
    `stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Draw the branding on a 2D canvas. Coordinates are relative to the
 * output canvas so the overlay stays centered/correctly placed after crop or
 * rotation, and at any export resolution. Returns the layout (including the
 * background/outline box size) or null when the watermark is disabled.
 */
export function drawPromoWatermark(ctx, width, height, rawConfig, options = {}) {
  const layout = computeWatermarkLayout(ctx, width, height, rawConfig, options);
  if (!layout) return null;
  const { cfg } = layout;
  if (!cfg.enabled) return null;

  const cx = cfg.x * width;
  const cy = cfg.y * height;
  const innerLeft = -layout.boxW / 2 + layout.padX;
  const innerRight = layout.boxW / 2 - layout.padX;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = `${layout.weight} ${layout.fontSize}px ${layout.fontOpt.stack}`;
  ctx.translate(cx, cy);
  if (cfg.rotation) {
    ctx.rotate((cfg.rotation * Math.PI) / 180);
  }

  if (cfg.background !== "none" && cfg.background_opacity > 0) {
    ctx.save();
    ctx.globalAlpha = cfg.opacity * cfg.background_opacity;
    ctx.fillStyle = cfg.background;
    roundedRectPath(
      ctx,
      -layout.boxW / 2,
      -layout.boxH / 2,
      layout.boxW,
      layout.boxH,
      layout.radius
    );
    ctx.fill();
    ctx.restore();
  }

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  for (let i = 0; i < layout.lines.length; i += 1) {
    const line = layout.lines[i];
    let startX = -line.lineWidth / 2;
    if (cfg.align === "left") startX = innerLeft;
    else if (cfg.align === "right") startX = innerRight - line.lineWidth;
    const baselineY = -layout.blockHeight / 2 + layout.maxAscent + i * layout.lineStep;
    const showMark = i === 0 && layout.mark;
    const textWidth =
      line.widths.reduce((sum, w) => sum + w, 0) +
      layout.letterSpacingPx * Math.max(0, line.chars.length - 1);
    let textStartX = startX;
    let markCx = 0;
    if (showMark) {
      if (layout.mark.side === "right") {
        markCx =
          startX +
          textWidth +
          (layout.hasText ? layout.mark.gap : 0) +
          layout.mark.width / 2;
      } else {
        textStartX =
          startX + layout.mark.width + (layout.hasText ? layout.mark.gap : 0);
        markCx = startX + layout.mark.width / 2;
      }
    }
    const markCy = showMark
      ? baselineY + (line.descent - line.ascent) / 2
      : 0;

    if (layout.outlineWidthPx > 0) {
      ctx.save();
      ctx.globalAlpha = cfg.opacity;
      ctx.strokeStyle = cfg.outline_color;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (showMark) {
        if (layout.mark.kind === "mark") {
          traceInfinityPath(ctx, markCx, markCy, layout.mark.width, layout.mark.height);
          ctx.lineWidth = layout.mark.strokeWidth + layout.outlineWidthPx * 2;
          ctx.stroke();
        }
      }
      // Canvas strokes are centered on the glyph edge; double the width so
      // the visible outside outline thickness matches the server bake.
      ctx.lineWidth = layout.outlineWidthPx * 2;
      let x = textStartX;
      for (let j = 0; j < line.chars.length; j += 1) {
        if (line.chars[j].trim()) ctx.strokeText(line.chars[j], x, baselineY);
        x += line.widths[j] + layout.letterSpacingPx;
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = cfg.opacity;
    ctx.fillStyle = cfg.color;
    if (showMark) {
      if (layout.mark.kind === "mark") {
        ctx.strokeStyle = cfg.color;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.lineWidth = layout.mark.strokeWidth;
        traceInfinityPath(ctx, markCx, markCy, layout.mark.width, layout.mark.height);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.globalAlpha = cfg.opacity;
        ctx.drawImage(
          layout.mark.image,
          markCx - layout.mark.width / 2,
          markCy - layout.mark.height / 2,
          layout.mark.width,
          layout.mark.height
        );
        ctx.restore();
      }
    }
    let x = textStartX;
    for (let j = 0; j < line.chars.length; j += 1) {
      if (line.chars[j].trim()) ctx.fillText(line.chars[j], x, baselineY);
      x += line.widths[j] + layout.letterSpacingPx;
    }
    ctx.restore();
  }

  ctx.restore();
  return layout;
}

const WM_POSITION_PRECISION = 10000;

function clampRounded(value, lo, hi) {
  if (!(lo <= hi)) return round4((lo + hi) / 2);
  const rounded = round4(Math.min(hi, Math.max(lo, value)));
  if (rounded < lo) return Math.ceil(lo * WM_POSITION_PRECISION - 1e-7) / WM_POSITION_PRECISION;
  if (rounded > hi) return Math.floor(hi * WM_POSITION_PRECISION + 1e-7) / WM_POSITION_PRECISION;
  return rounded;
}

/**
 * Normalized (0..1 of the output canvas) visible bounds of a watermark layout,
 * relative to the layout centre. `ink*` describe the unrotated visible rect
 * (padding excluded unless a background box is drawn); rotation is applied
 * when the rotated AABB / placement limits are computed.
 */
export function watermarkLayoutPct(layout, width, height) {
  if (!layout?.bounds || !(width > 0) || !(height > 0)) return null;
  const b = layout.bounds;
  const rad = ((b.rotation || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return {
    inkLeft: b.left / width,
    inkRight: b.right / width,
    inkTop: b.top / height,
    inkBottom: b.bottom / height,
    // Width / height of the image; rotation happens in pixel space, so the
    // normalized bounds must compensate for a non-square canvas.
    aspect: width / height,
    rotation: b.rotation || 0,
    background: !!b.background,
    // Legacy padded-box metrics (kept for fallbacks / older callers).
    boxW: layout.boxW / width,
    boxH: layout.boxH / height,
    aabbW: (layout.boxW * cos + layout.boxH * sin) / width,
    aabbH: (layout.boxW * sin + layout.boxH * cos) / height,
    padX: layout.padX / width,
    padY: layout.padY / height,
  };
}

/** Rotated axis-aligned bounds of the visible rect, relative to the centre. */
export function watermarkRotatedAabb(metrics, rotation = metrics?.rotation || 0) {
  if (!metrics) return null;
  const { inkLeft: left, inkRight: right, inkTop: top, inkBottom: bottom } = metrics;
  if (![left, right, top, bottom].every((value) => Number.isFinite(value))) {
    const w = Number(metrics.aabbW ?? metrics.boxW ?? 0);
    const h = Number(metrics.aabbH ?? metrics.boxH ?? 0);
    if (w > 0 && h > 0) {
      return { minX: -w / 2, maxX: w / 2, minY: -h / 2, maxY: h / 2 };
    }
    return null;
  }
  const rad = ((Number(rotation) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Rotate in pixel space (assume width = aspect, height = 1) and normalize
  // back, so a portrait/landscape image gets the correct rotated AABB.
  const aspect = Number.isFinite(Number(metrics.aspect)) && Number(metrics.aspect) > 0
    ? Number(metrics.aspect)
    : 1;
  const xs = [];
  const ys = [];
  for (const [px, py] of [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]) {
    xs.push(px * cos - (py / aspect) * sin);
    ys.push(px * aspect * sin + py * cos);
  }
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/**
 * Allowed x/y range for the layout centre so the rotated *visible* bounds stay
 * inside the image. Limits are rounded inward to 4 decimals so a rounded
 * position can never push visible content past the edge.
 */
export function watermarkPositionLimits(metrics, rotation = metrics?.rotation || 0) {
  const aabb = watermarkRotatedAabb(metrics, rotation);
  if (!aabb) return { minX: 0, maxX: 1, minY: 0, maxY: 1, aabb: null };
  let minX = Math.ceil(-aabb.minX * WM_POSITION_PRECISION - 1e-7) / WM_POSITION_PRECISION;
  let maxX = Math.floor((1 - aabb.maxX) * WM_POSITION_PRECISION + 1e-7) / WM_POSITION_PRECISION;
  let minY = Math.ceil(-aabb.minY * WM_POSITION_PRECISION - 1e-7) / WM_POSITION_PRECISION;
  let maxY = Math.floor((1 - aabb.maxY) * WM_POSITION_PRECISION + 1e-7) / WM_POSITION_PRECISION;
  // A rotated block can be larger than the image; centre it in that case.
  if (!(minX <= maxX)) {
    const mid = round4((minX + maxX) / 2);
    minX = mid;
    maxX = mid;
  }
  if (!(minY <= maxY)) {
    const mid = round4((minY + maxY) / 2);
    minY = mid;
    maxY = mid;
  }
  return { minX, maxX, minY, maxY, aabb };
}

/** Clamp an x/y centre so the visible branding stays fully on-canvas. */
export function clampWatermarkPosition(
  metrics,
  x,
  y,
  rotation = metrics?.rotation || 0
) {
  const limits = watermarkPositionLimits(metrics, rotation);
  const nx = Number.isFinite(Number(x)) ? Number(x) : 0.5;
  const ny = Number.isFinite(Number(y)) ? Number(y) : 0.5;
  return {
    x: clampRounded(nx, limits.minX, limits.maxX),
    y: clampRounded(ny, limits.minY, limits.maxY),
  };
}

/**
 * Clamp then magnet-snap to the 1/3, 1/2, 2/3 guides (only when the snapped
 * position is still within the visible-bounds limits).
 */
export function snapWatermarkPosition(
  metrics,
  x,
  y,
  rotation = metrics?.rotation || 0,
  { snapX = true, snapY = true, threshold = 0.022 } = {}
) {
  const limits = watermarkPositionLimits(metrics, rotation);
  let nx = clampRounded(Number.isFinite(Number(x)) ? Number(x) : 0.5, limits.minX, limits.maxX);
  let ny = clampRounded(Number.isFinite(Number(y)) ? Number(y) : 0.5, limits.minY, limits.maxY);
  if (snapX) {
    const guide = nearestWatermarkGuide(nx, threshold);
    if (guide !== null) {
      const candidate = round4(guide);
      if (candidate >= limits.minX - 1e-9 && candidate <= limits.maxX + 1e-9) nx = candidate;
    }
  }
  if (snapY) {
    const guide = nearestWatermarkGuide(ny, threshold);
    if (guide !== null) {
      const candidate = round4(guide);
      if (candidate >= limits.minY - 1e-9 && candidate <= limits.maxY + 1e-9) ny = candidate;
    }
  }
  return { x: nx, y: ny };
}

/**
 * 3x3 quick-position centres that place the rotated *visible* bounding block
 * `margin` (default 4%) inside the image edges.
 */
export function watermarkQuickPositions(metrics, margin = 0.04, rotation = metrics?.rotation || 0) {
  const limits = watermarkPositionLimits(metrics, rotation);
  let minX;
  let maxX;
  let minY;
  let maxY;
  if (limits.aabb) {
    ({ minX, maxX, minY, maxY } = limits.aabb);
  } else {
    const w = Math.max(0.04, Math.min(0.94, Number(metrics?.boxW) || 0.3));
    const h = Math.max(0.04, Math.min(0.94, Number(metrics?.boxH) || 0.16));
    minX = -w / 2;
    maxX = w / 2;
    minY = -h / 2;
    maxY = h / 2;
  }
  const place = (lo, hi, index) => {
    const size = hi - lo;
    const centre = (lo + hi) / 2;
    if (size >= 1 - margin * 2) return round4(0.5 - centre);
    if (index === 0) return round4(margin - lo);
    if (index === 2) return round4(1 - margin - hi);
    return round4(0.5 - centre);
  };
  const axis = (lo, hi, min, max) =>
    [0, 1, 2].map((index) =>
      clampRounded(place(lo, hi, index), min, max)
    );
  return {
    xs: axis(minX, maxX, limits.minX, limits.maxX),
    ys: axis(minY, maxY, limits.minY, limits.maxY),
  };
}

export function nearestWatermarkGuide(value, threshold = 0.02) {
  let best = null;
  let bestDistance = Infinity;
  for (const guide of WATERMARK_GUIDES) {
    const distance = Math.abs(value - guide);
    if (distance <= threshold && distance < bestDistance) {
      best = guide;
      bestDistance = distance;
    }
  }
  return best;
}
