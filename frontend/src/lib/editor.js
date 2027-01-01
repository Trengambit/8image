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
// Only legacy edits may have an arbitrary aspect. No preset sets pixel dimensions.
export const SAVED_CROP = "saved-crop";

function shape(id, label, w, h) {
  return { id, label, ratio: `${w}:${h}`, aspect: w / h };
}

export const CROP_GROUPS = [
  {
    label: "Social",
    presets: [
      shape("instagram-post", "Instagram Post", 1, 1),
      shape("instagram-portrait", "Instagram Portrait", 4, 5),
      shape("instagram-landscape", "Instagram Landscape", 1.91, 1),
      shape("instagram-story", "Instagram Story / Reels", 9, 16),
      shape("facebook-post", "Facebook Post", 1.91, 1),
      shape("facebook-cover", "Facebook Cover", 2.7, 1),
      shape("x-post", "X (Twitter) Post", 16, 9),
      shape("x-header", "X (Twitter) Header", 3, 1),
      shape("linkedin-post", "LinkedIn Post", 1.91, 1),
      shape("linkedin-banner", "LinkedIn Banner", 4, 1),
      shape("pinterest-pin", "Pinterest Pin", 2, 3),
    ],
  },
  {
    label: "Video",
    presets: [
      shape("youtube-thumbnail", "YouTube Thumbnail", 16, 9),
      shape("youtube-banner", "YouTube Banner", 16, 9),
      shape("youtube-shorts", "YouTube Shorts", 9, 16),
      shape("tiktok", "TikTok", 9, 16),
    ],
  },
  {
    label: "Screens & Wallpapers",
    presets: [
      shape("4k-wallpaper", "Desktop Wallpaper", 16, 9),
      shape("phone-wallpaper", "Phone Wallpaper", 9, 19.5),
    ],
  },
];

export const CROP_PRESETS = CROP_GROUPS.flatMap((group) => group.presets);

export function presetById(id) {
  const key = id === "hd-wallpaper" ? "4k-wallpaper" : id;
  return CROP_PRESETS.find((preset) => preset.id === key) || null;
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
export function resizeCrop(startCrop, handle, dx, dy, normAspect, stageAspect = 1) {
  const west = handle.includes("w");
  const north = handle.includes("n");
  const anchorX = west ? startCrop.x + startCrop.w : startCrop.x;
  const anchorY = north ? startCrop.y + startCrop.h : startCrop.y;
  // Project the pointer movement onto the diagonal in screen coordinates.
  // Either axis can shrink or enlarge the frame, even on a narrow portrait.
  const aspect = normAspect * stageAspect;
  const delta = ((west ? -dx : dx) * stageAspect * aspect + (north ? -dy : dy)) /
    (aspect * aspect + 1);
  const maxW = west ? anchorX : 1 - anchorX;
  const maxH = north ? anchorY : 1 - anchorY;
  const maxHeight = Math.min(maxH, maxW / normAspect);
  const minHeight = Math.min(maxHeight, Math.max(0.04, 0.04 / normAspect));
  const h = clamp(startCrop.h + delta, minHeight, maxHeight);
  const w = h * normAspect;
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
    panX: 0,
    panY: 0,
    tilt: 0,
    tiltSide: 0,
    crop: { ...FULL_CROP },
    presetId: ORIGINAL_PRESET,
    outW: width,
    outH: height,
    exportMode: "max",
    label: "Original",
    finalized: false,
  };
}

/** Pixel dimensions of the frame on the enhanced master. Matches showcase.native_crop_dimensions. */
export function cropDimensions(width, height, crop) {
  return {
    outW: Math.max(1, Math.round(width * crop.w)),
    outH: Math.max(1, Math.round(height * crop.h)),
  };
}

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

// Keep these in sync with showcase._edit_homography. Pan is a fraction
// of the spare margin on each side so no movement can expose a blank edge.
function photoCenter(edit, zoom) {
  return {
    cx: (1 + (zoom - 1) * Number(edit?.panX ?? edit?.pan_x ?? 0)) / 2,
    cy: (1 + (zoom - 1) * Number(edit?.panY ?? edit?.pan_y ?? 0)) / 2,
  };
}

function perspectiveMatrix(edit) {
  const v = (Number(edit?.tilt || 0) * Math.PI) / 180;
  const h = (Number(edit?.tiltSide ?? edit?.tilt_side ?? 0) * Math.PI) / 180;
  const sv = Math.sin(v) / 3;
  const sh = Math.sin(h) / 3;
  return matMul(
    [[Math.cos(v), 0, 0], [0, 1, 0], [0, -sv, 1 + Math.abs(sv)]],
    [[1, 0, 0], [0, Math.cos(h), 0], [-sh, 0, 1 + Math.abs(sh)]]
  );
}

function inverse([[a, b, c], [d, e, f], [g, h, i]]) {
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [e * i - f * h, c * h - b * i, b * f - c * e],
    [f * g - d * i, a * i - c * g, c * d - a * f],
    [d * h - e * g, b * g - a * h, a * e - b * d],
  ].map((row) => row.map((n) => n / det));
}

/**
 * Move the photo so the source point at "from" stays under the fingers at
 * "to". Both points are fractions of the uncropped stage. Work in the plane
 * before perspective, then consume any remaining movement in the crop.
 */
export function reframe(edit, from, to, zoom) {
  const tilt = perspectiveMatrix(edit);
  const start = applyH(tilt, 2 * from.x - 1, 2 * from.y - 1);
  const end = applyH(tilt, 2 * to.x - 1, 2 * to.y - 1);
  const relative = zoom / edit.zoom;
  const wantedX = (start.x - (edit.panX || 0) * (edit.zoom - 1)) * relative;
  const wantedY = (start.y - (edit.panY || 0) * (edit.zoom - 1)) * relative;
  const panX = zoom > 1 ? clamp((end.x - wantedX) / (zoom - 1), -1, 1) : 0;
  const panY = zoom > 1 ? clamp((end.y - wantedY) / (zoom - 1), -1, 1) : 0;
  const actual = applyH(inverse(tilt), wantedX + panX * (zoom - 1), wantedY + panY * (zoom - 1));
  const { x, y, w, h } = edit.crop;
  return {
    zoom, panX, panY,
    crop: {
      x: clamp(x + (actual.x + 1) / 2 - to.x, 0, 1 - w),
      y: clamp(y + (actual.y + 1) / 2 - to.y, 0, 1 - h),
      w, h,
    },
  };
}

/** GPU-composited version of the exact output transform for live gestures.
 * The source canvas fills the stage before CSS transforms are applied. */
export function previewTransform(source, edit, width, height) {
  const { W, H } = imagePixelSize(source);
  const map = editHomography(W, H, edit, width, height);
  const [[a, b, c], [d, e, f], [g, h, i]] = inverse(matMul(
    [[width / W, 0, 0], [0, height / H, 0], [0, 0, 1]], map
  ));
  return "matrix3d(" + [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].join(",") + ")";
}

function editHomography(W, H, edit, outW, outH) {
  const crop = edit?.crop || FULL_CROP;
  const cw = Math.max(0.0001, crop.w);
  const ch = Math.max(0.0001, crop.h);
  const rotation = Number(edit?.rotation || 0);
  const zoom = Math.max(1, Number(edit?.zoom || 1));
  const { cx, cy } = photoCenter(edit, zoom);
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
  const tiltCombined = perspectiveMatrix(edit);
  const unnorm = [
    [W / 2, 0, W / 2],
    [0, H / 2, H / 2],
    [0, 0, 1],
  ];
  const invRot = [
    [
      k * cosR,
      k * sinR,
      W / 2 - k * cosR * W * cx - k * sinR * H * cy,
    ],
    [
      -k * sinR,
      k * cosR,
      H / 2 + k * sinR * W * cx - k * cosR * H * cy,
    ],
    [0, 0, 1],
  ];
  const preTilt = matMul(unnorm, matMul(tiltCombined, matMul(norm, hCrop)));
  const total = matMul(invRot, preTilt);
  const denom = Math.abs(total[2][2]) < 1e-12 ? 1 : total[2][2];
  const normalized = total.map((row) => row.map((v) => v / denom));
  return normalized;
}

const EXACT_TILT_MAX_PIXELS = 1100000;
const EXACT_TILT_SOURCE_EDGE = 2000;

// Render the settled preview with the same projective transform as the
// server. Keeping this off the gesture path avoids per-frame pixel reads.
function renderExactTiltCanvas(image, edit, outW, outH) {
  const { W, H } = imagePixelSize(image);
  const area = outW * outH;
  let rw = outW;
  let rh = outH;
  if (area > EXACT_TILT_MAX_PIXELS) {
    const scale = Math.sqrt(EXACT_TILT_MAX_PIXELS / area);
    rw = Math.max(1, Math.round(outW * scale));
    rh = Math.max(1, Math.round(outH * scale));
  }
  const srcScale = Math.min(1, EXACT_TILT_SOURCE_EDGE / Math.max(W, H));
  const sw = Math.max(2, Math.round(W * srcScale));
  const sh = Math.max(2, Math.round(H * srcScale));
  const src = document.createElement("canvas");
  src.width = sw;
  src.height = sh;
  const sctx = src.getContext("2d", { willReadFrequently: true });
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(image, 0, 0, sw, sh);
  const srcData = sctx.getImageData(0, 0, sw, sh).data;

  // Same crop/rotation/zoom/tilt/tiltSide homography as the backend, evaluated
  // in the downscaled source's pixel space.
  const m = editHomography(sw, sh, edit, rw, rh);
  const out = document.createElement("canvas");
  out.width = rw;
  out.height = rh;
  const octx = out.getContext("2d");
  const outImg = octx.createImageData(rw, rh);
  const dst = outImg.data;
  const stride = sw * 4;
  const m00 = m[0][0];
  const m01 = m[0][1];
  const m02 = m[0][2];
  const m10 = m[1][0];
  const m11 = m[1][1];
  const m12 = m[1][2];
  const m20 = m[2][0];
  const m21 = m[2][1];
  const m22 = m[2][2] || 1;
  const maxX = sw - 1.0001;
  const maxY = sh - 1.0001;
  for (let oy = 0; oy < rh; oy++) {
    const cy = oy + 0.5;
    const rowX = m01 * cy + m02;
    const rowY = m11 * cy + m12;
    const rowW = m21 * cy + m22;
    let di = oy * rw * 4;
    for (let ox = 0; ox < rw; ox++, di += 4) {
      const cx = ox + 0.5;
      const wgt = rowW + m20 * cx;
      let u = (m00 * cx + rowX) / wgt;
      let v = (m10 * cx + rowY) / wgt;
      // Canvas pixel centres sit at +0.5; clamp at the source edge so a crop
      // that touches the frame never samples outside the image.
      let x = u - 0.5;
      let y = v - 0.5;
      if (x < 0) x = 0;
      else if (x > maxX) x = maxX;
      if (y < 0) y = 0;
      else if (y > maxY) y = maxY;
      const x0 = x | 0;
      const y0 = y | 0;
      const fx = x - x0;
      const fy = y - y0;
      const i00 = y0 * stride + x0 * 4;
      const i10 = i00 + 4;
      const i01 = i00 + stride;
      const i11 = i01 + 4;
      let w00 = (1 - fx) * (1 - fy);
      let w10 = fx * (1 - fy);
      let w01 = (1 - fx) * fy;
      let w11 = fx * fy;
      // Preserve source transparency and interpolate premultiplied colours
      // at cutout edges. Opaque photos take the fast path.
      let alpha = 255;
      if ((srcData[i00+3] & srcData[i10+3] & srcData[i01+3] & srcData[i11+3]) !== 255) {
        w00 *= srcData[i00 + 3];
        w10 *= srcData[i10 + 3];
        w01 *= srcData[i01 + 3];
        w11 *= srcData[i11 + 3];
        alpha = w00 + w10 + w01 + w11;
        if (!alpha) continue;
        w00 /= alpha;
        w10 /= alpha;
        w01 /= alpha;
        w11 /= alpha;
      }
      dst[di] =
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      dst[di + 1] =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      dst[di + 2] =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;
      dst[di + 3] = alpha;
    }
  }
  octx.putImageData(outImg, 0, 0);
  src.width = 0;
  src.height = 0;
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
  const tiltSide = Number(edit?.tiltSide ?? edit?.tilt_side ?? 0);
  if (Math.abs(tilt) > 1e-6 || Math.abs(tiltSide) > 1e-6) {
    const tilted = renderExactTiltCanvas(image, edit, outW, outH);
    if (watermark && watermark.enabled) {
      try {
        drawPromoWatermark(tilted.getContext("2d"), tilted.width, tilted.height, watermark, {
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

  // Source (u,v) -> output (ox,oy), the affine inverse of editHomography.
  const { cx, cy } = photoCenter(edit, zoom);
  const kx = outW / (cw * W);
  const ky = outH / (ch * H);
  const a = kx * scaleCover * cos;
  const b = ky * scaleCover * sin;
  const c = -kx * scaleCover * sin;
  const d = ky * scaleCover * cos;
  const e =
    ((cx - crop.x) * outW) / cw -
    kx * scaleCover * cos * (W / 2) +
    kx * scaleCover * sin * (H / 2);
  const f =
    ((cy - crop.y) * outH) / ch -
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
