/**
 * Image editor math shared by the editor modal and the generator preview.
 *
 * Coordinate model: the "stage" is a W×H rectangle matching the generated
 * image's aspect ratio. A crop is stored normalized to the stage: {x,y,w,h}
 * with 0..1 values. Rotation is always accompanied by coverScale() auto-zoom,
 * so the rotated image completely fills the stage — there are never black
 * corners/edges to hide.
 */

import { drawPromoWatermark } from "@/lib/watermark";

export const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };
export const ORIGINAL_PRESET = "original";
export const CUSTOM_PRESET = "custom";
export const MIN_CUSTOM_DIM = 64;
export const MAX_CUSTOM_DIM = 8192;

export const CROP_GROUPS = [
  {
    label: "Social",
    presets: [
      { id: "instagram-post", label: "Instagram Post", ratio: "1:1", w: 1080, h: 1080 },
      { id: "instagram-portrait", label: "Instagram Portrait", ratio: "4:5", w: 1080, h: 1350 },
      { id: "instagram-landscape", label: "Instagram Landscape", ratio: "1.91:1", w: 1080, h: 566 },
      { id: "instagram-story", label: "Instagram Story / Reels", ratio: "9:16", w: 1080, h: 1920 },
      { id: "facebook-post", label: "Facebook Post", ratio: "1.91:1", w: 1200, h: 630 },
      { id: "facebook-cover", label: "Facebook Cover", ratio: "2.7:1", w: 851, h: 315 },
      { id: "x-post", label: "X (Twitter) Post", ratio: "16:9", w: 1600, h: 900 },
      { id: "x-header", label: "X (Twitter) Header", ratio: "3:1", w: 1500, h: 500 },
      { id: "linkedin-post", label: "LinkedIn Post", ratio: "1.91:1", w: 1200, h: 627 },
      { id: "linkedin-banner", label: "LinkedIn Banner", ratio: "4:1", w: 1584, h: 396 },
      { id: "pinterest-pin", label: "Pinterest Pin", ratio: "2:3", w: 1000, h: 1500 },
    ],
  },
  {
    label: "Video",
    presets: [
      { id: "youtube-thumbnail", label: "YouTube Thumbnail", ratio: "16:9", w: 1280, h: 720 },
      { id: "youtube-banner", label: "YouTube Banner", ratio: "16:9", w: 2560, h: 1440 },
      { id: "youtube-shorts", label: "YouTube Shorts", ratio: "9:16", w: 1080, h: 1920 },
      { id: "tiktok", label: "TikTok", ratio: "9:16", w: 1080, h: 1920 },
    ],
  },
  {
    label: "Screens & Wallpapers",
    presets: [
      { id: "hd-wallpaper", label: "HD Wallpaper", ratio: "16:9", w: 1920, h: 1080 },
      { id: "4k-wallpaper", label: "4K Wallpaper", ratio: "16:9", w: 3840, h: 2160 },
      { id: "phone-wallpaper", label: "Phone Wallpaper", ratio: "9:19.5", w: 1170, h: 2532 },
    ],
  },
];

export const CROP_PRESETS = CROP_GROUPS.flatMap((group) => group.presets);

export function presetById(id) {
  return CROP_PRESETS.find((preset) => preset.id === id) || null;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizeAngle(deg) {
  let angle = ((Number(deg) || 0) % 360 + 360) % 360;
  if (angle > 180) angle -= 360;
  return angle === 0 ? 0 : angle;
}

/**
 * Minimum scale for a W×H image rotated by `deg` to cover a W×H stage.
 * Derived from the axis-aligned bounding box of the rotated stage.
 */
export function coverScale(deg, width, height) {
  const rad = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return Math.max(
    (width * c + height * s) / width,
    (width * s + height * c) / height
  );
}

/** Largest centered crop with the given aspect ratio, in normalized stage space. */
export function fitCropToAspect(width, height, aspect) {
  const stageAspect = width / height;
  const safeAspect = Math.max(0.0001, aspect || stageAspect);
  if (safeAspect >= stageAspect) {
    const h = stageAspect / safeAspect;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = safeAspect / stageAspect;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/** Normalized crop aspect (crop width/height in stage units) for a target aspect. */
export function normalizedCropAspect(width, height, aspect) {
  const stageAspect = width / height;
  return Math.max(0.0001, aspect) / stageAspect;
}

/** Resize a crop from a corner handle while preserving the target aspect ratio. */
export function resizeCrop(startCrop, handle, dx, dy, normAspect, minSize = 0.04) {
  const west = handle.includes("w");
  const north = handle.includes("n");
  const anchorX = west ? startCrop.x + startCrop.w : startCrop.x;
  const anchorY = north ? startCrop.y + startCrop.h : startCrop.y;
  const movingX = west ? startCrop.x : startCrop.x + startCrop.w;
  const movingY = north ? startCrop.y : startCrop.y + startCrop.h;
  const px = clamp(movingX + dx, 0, 1);
  const py = clamp(movingY + dy, 0, 1);

  let w = Math.max(minSize, west ? anchorX - px : px - anchorX);
  let h = Math.max(minSize, north ? anchorY - py : py - anchorY);
  if (w / h > normAspect) {
    h = w / normAspect;
  } else {
    w = h * normAspect;
  }
  if (w < minSize) {
    w = minSize;
    h = w / normAspect;
  }
  if (h < minSize) {
    h = minSize;
    w = h * normAspect;
  }

  const maxW = west ? anchorX : 1 - anchorX;
  const maxH = north ? anchorY : 1 - anchorY;
  if (w > maxW) {
    w = maxW;
    h = w / normAspect;
  }
  if (h > maxH) {
    h = maxH;
    w = h * normAspect;
  }
  w = Math.max(w, 0.0001);
  h = Math.max(h, 0.0001);
  return {
    x: clamp(west ? anchorX - w : anchorX, 0, Math.max(0, 1 - w)),
    y: clamp(north ? anchorY - h : anchorY, 0, Math.max(0, 1 - h)),
    w,
    h,
  };
}

/** Default edit for a freshly generated image. */
export function defaultEdit(width, height) {
  return {
    rotation: 0,
    zoom: 1,
    tilt: 0,
    crop: { ...FULL_CROP },
    presetId: ORIGINAL_PRESET,
    outW: width,
    outH: height,
    customW: String(width),
    customH: String(height),
    label: "Original",
  };
}

/** Clamp custom dimensions to the supported range while preserving aspect ratio. */
export function capCustomDimensions(width, height) {
  const maxSide = Math.max(width, height);
  const scale = maxSide > MAX_CUSTOM_DIM ? MAX_CUSTOM_DIM / maxSide : 1;
  return {
    w: Math.max(MIN_CUSTOM_DIM, Math.round(width * scale)),
    h: Math.max(MIN_CUSTOM_DIM, Math.round(height * scale)),
  };
}

/**
 * Render the edited image to a canvas using an exact affine transform for the
 * rotation + auto-zoom + crop. Never introduces letterboxing.
 *
 * `edit`: { rotation, crop, outW, outH }
 * `maxDimension`: optional preview cap; export passes null for full resolution.
 */
function matMul(a, b) {
  return a.map((row) =>
    [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j])
  );
}

function applyH(h, x, y) {
  const w = h[2][0] * x + h[2][1] * y + h[2][2] || 1;
  return {
    x: (h[0][0] * x + h[0][1] * y + h[0][2]) / w,
    y: (h[1][0] * x + h[1][1] * y + h[1][2]) / w,
  };
}

/** Pixel dimensions for either an <img> or a downscaled preview <canvas>. */
function imagePixelSize(image) {
  const width = Number(image?.naturalWidth || image?.width || 0);
  const height = Number(image?.naturalHeight || image?.height || 0);
  return {
    W: Number.isFinite(width) && width > 0 ? width : 1,
    H: Number.isFinite(height) && height > 0 ? height : 1,
  };
}

function editHomography(W, H, edit, outW, outH) {
  const crop = edit?.crop || FULL_CROP;
  const cw = Math.max(0.0001, crop.w);
  const ch = Math.max(0.0001, crop.h);
  const rotation = Number(edit?.rotation || 0);
  const zoom = Math.max(1, Number(edit?.zoom || 1));
  const tilt = Number(edit?.tilt || 0);
  const rad = (rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const cover = coverScale(rotation, W, H) * zoom;
  const k = 1 / Math.max(0.0001, cover);
  const hCrop = [
    [(W * cw) / outW, 0, W * crop.x],
    [0, (H * ch) / outH, H * crop.y],
    [0, 0, 1],
  ];
  const norm = [
    [2 / W, 0, -1],
    [0, 2 / H, -1],
    [0, 0, 1],
  ];
  const theta = (tilt * Math.PI) / 180;
  let tiltM;
  if (Math.abs(tilt) > 1e-6) {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const d = 3;
    const z = (1 + Math.abs(s) / d) / Math.max(0.0001, c);
    tiltM = [
      [c, 0, 0],
      [0, 1, 0],
      [0, -s / d, z * c],
    ];
  } else {
    tiltM = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  }
  const unnorm = [
    [W / 2, 0, W / 2],
    [0, H / 2, H / 2],
    [0, 0, 1],
  ];
  const invRot = [
    [
      k * cosR,
      k * sinR,
      W / 2 - k * cosR * (W / 2) - k * sinR * (H / 2),
    ],
    [
      -k * sinR,
      k * cosR,
      H / 2 + k * sinR * (W / 2) - k * cosR * (H / 2),
    ],
    [0, 0, 1],
  ];
  const preTilt = matMul(unnorm, matMul(tiltM, matMul(norm, hCrop)));
  const total = matMul(invRot, preTilt);
  const denom = Math.abs(total[2][2]) < 1e-12 ? 1 : total[2][2];
  const normalized = total.map((row) => row.map((v) => v / denom));
  return { total: normalized, preTilt };
}

function renderTiltedCanvas(image, edit, outW, outH, W, H) {
  const zoom = Math.max(1, Number(edit?.zoom || 1));
  const rotation = Number(edit?.rotation || 0);
  const rad = (rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const z = coverScale(rotation, W, H) * zoom;
  const { preTilt } = editHomography(W, H, edit, outW, outH);

  // Bounding box of the output rectangle in pre-tilt stage pixels.
  const corners = [
    applyH(preTilt, 0, 0),
    applyH(preTilt, outW, 0),
    applyH(preTilt, 0, outH),
    applyH(preTilt, outW, outH),
  ];
  let minX = Math.min(...corners.map((c) => c.x));
  let maxX = Math.max(...corners.map((c) => c.x));
  let minY = Math.min(...corners.map((c) => c.y));
  let maxY = Math.max(...corners.map((c) => c.y));
  const pad = Math.max(1, Math.max(maxX - minX, maxY - minY) * 0.004);
  minX = Math.max(-2, minX - pad);
  maxX = Math.min(W + 2, maxX + pad);
  minY = Math.max(-2, minY - pad);
  maxY = Math.min(H + 2, maxY + pad);
  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);
  // Intermediate stage image resolution: enough to cover the preview output,
  // never larger than the source's own detail for the selected region.
  const targetMax = Math.max(outW, outH);
  const density = Math.min(1, Math.max(0.05, (targetMax * 1.05) / Math.max(bboxW, bboxH)));
  const midW = Math.max(2, Math.ceil(bboxW * density));
  const midH = Math.max(2, Math.ceil(bboxH * density));
  const mid = document.createElement("canvas");
  mid.width = midW;
  mid.height = midH;
  const mctx = mid.getContext("2d");
  mctx.imageSmoothingEnabled = true;
  mctx.imageSmoothingQuality = "high";
  const a = density * z * cosR;
  const c = -density * z * sinR;
  const e =
    density * (W / 2 - minX - z * cosR * (W / 2) + z * sinR * (H / 2));
  const b = density * z * sinR;
  const d = density * z * cosR;
  const f =
    density * (H / 2 - minY - z * sinR * (W / 2) - z * cosR * (H / 2));
  mctx.setTransform(a, b, c, d, e, f);
  mctx.drawImage(image, 0, 0);
  mctx.setTransform(1, 0, 0, 1, 0, 0);

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const stripH = Math.max(1, Math.round(outH / 520));
  const toMid = (p) => ({ x: (p.x - minX) * density, y: (p.y - minY) * density });
  for (let y = 0; y < outH; y += stripH) {
    const yNext = Math.min(outH, y + stripH);
    const ym = (y + yNext) / 2;
    const left = toMid(applyH(preTilt, 0, ym));
    const right = toMid(applyH(preTilt, outW, ym));
    const top = toMid(applyH(preTilt, outW / 2, y));
    const bottom = toMid(applyH(preTilt, outW / 2, yNext));
    const sx0 = Math.max(0, Math.min(midW - 1, left.x));
    const sx1 = Math.max(sx0 + 0.01, Math.min(midW, right.x));
    const sy0 = Math.max(0, Math.min(midH - 1, top.y));
    const sy1 = Math.max(sy0 + 0.01, Math.min(midH, bottom.y));
    // drawImage accepts fractional source rects in modern browsers; fall back
    // safely if the strip is degenerate.
    if (!(sx1 > sx0) || !(sy1 > sy0)) continue;
    ctx.drawImage(mid, sx0, sy0, sx1 - sx0, sy1 - sy0, 0, y, outW, yNext - y);
  }
  return out;
}

export function renderEditedCanvas(
  image,
  edit,
  maxDimension = null,
  watermark = null,
  options = {}
) {
  // Previews use a downscaled <canvas> (which has no naturalWidth/naturalHeight)
  // for large 8K sources, so read either dimension pair.
  const { W, H } = imagePixelSize(image);
  const targetW = Math.max(1, Math.round(edit?.outW || W));
  const targetH = Math.max(1, Math.round(edit?.outH || H));
  const scale = maxDimension ? Math.min(1, maxDimension / Math.max(targetW, targetH)) : 1;
  const outW = Math.max(1, Math.round(targetW * scale));
  const outH = Math.max(1, Math.round(targetH * scale));

  const tilt = Number(edit?.tilt || 0);
  if (Math.abs(tilt) > 1e-6) {
    const tilted = renderTiltedCanvas(image, edit, outW, outH, W, H);
    if (watermark && watermark.enabled) {
      try {
        drawPromoWatermark(tilted.getContext("2d"), outW, outH, watermark, {
          logoImage: options?.logoImage || null,
        });
      } catch {
        // A watermark drawing failure must not lose the edited image preview.
      }
    }
    return tilted;
  }

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const crop = edit?.crop || FULL_CROP;
  const cw = Math.max(0.0001, crop.w);
  const ch = Math.max(0.0001, crop.h);
  const rotation = Number(edit?.rotation || 0);
  const zoom = Math.max(1, Number(edit?.zoom || 1));
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const scaleCover = coverScale(rotation, W, H) * zoom;

  // Source (u,v) -> output (ox,oy), derived in editor.js header comments.
  const kx = outW / (cw * W);
  const ky = outH / (ch * H);
  const a = kx * scaleCover * cos;
  const b = ky * scaleCover * sin;
  const c = -kx * scaleCover * sin;
  const d = ky * scaleCover * cos;
  const e =
    ((0.5 - crop.x) * outW) / cw -
    kx * scaleCover * cos * (W / 2) +
    kx * scaleCover * sin * (H / 2);
  const f =
    ((0.5 - crop.y) * outH) / ch -
    ky * scaleCover * sin * (W / 2) -
    ky * scaleCover * cos * (H / 2);

  ctx.setTransform(a, b, c, d, e, f);
  ctx.drawImage(image, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (watermark) {
    try {
      drawPromoWatermark(ctx, outW, outH, watermark, {
        logoImage: options?.logoImage || null,
      });
    } catch {
      // A watermark drawing failure must not lose the edited image export.
    }
  }
  return canvas;
}

/** Pretty-print a per-image price with sensible precision ($0.25, $0.167). */
export function formatUnitPrice(usd) {
  const value = Number(usd);
  if (!Number.isFinite(value)) return "—";
  let text = value.toFixed(3).replace(/0+$/, "");
  if (text.endsWith(".")) text += "00";
  const decimals = text.split(".")[1] || "";
  if (decimals.length < 2) text = `${text}0`;
  return `$${text}`;
}
