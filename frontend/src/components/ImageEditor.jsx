import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Crop,
  Info,
  Loader2,
  Move,
  RotateCcw,
  RotateCw,
  Stamp,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PromoWatermarkModal } from "@/components/PromoWatermarkModal";
import { formatBytes } from "@/lib/api";
import {
  CROP_GROUPS,
  CUSTOM_PRESET,
  FULL_CROP,
  MAX_CUSTOM_DIM,
  MIN_CUSTOM_DIM,
  ORIGINAL_PRESET,
  capCustomDimensions,
  clamp,
  fitCropToAspect,
  normalizeAngle,
  normalizedCropAspect,
  presetById,
  renderEditedCanvas,
  resizeCrop,
} from "@/lib/editor";
import { normalizeWatermarkConfig } from "@/lib/watermark";
import { cn } from "@/lib/utils";

const NUMBER_INPUT =
  "w-full rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white outline-none transition-colors focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20";

function isWholeNumber(text) {
  return /^\d+$/.test(String(text).trim());
}

function draftLabel(presetId, customValid, customW, customH, cropOnly = false) {
  if (presetId === ORIGINAL_PRESET) return cropOnly ? "Full image" : "Original";
  if (presetId === CUSTOM_PRESET) {
    return customValid ? `Custom ${customW} × ${customH}` : "Custom";
  }
  return presetById(presetId)?.label || "Crop";
}

function formatDims(w, h) {
  return `${Math.round(w).toLocaleString()} × ${Math.round(h).toLocaleString()} px`;
}

export function ImageEditor({
  open,
  image,
  value,
  onApply,
  onCancel,
  applying = false,
  sourceWidth,
  sourceHeight,
  isAdmin = false,
  cropOnly = false,
  allowWatermark = isAdmin,
  promoConfig = null,
  title,
  subtitle,
  applyLabel,
  applyingLabel = "Saving…",
  applyingProgress = null,
  applyingProgressLabel = "Preparing PNG",
  cropHint = "",
  watermarkTitle = isAdmin ? "Promo watermark" : "Marketing watermark",
  errorMessage = "",
}) {
  const [rotation, setRotation] = useState(0);
  const [presetId, setPresetId] = useState(ORIGINAL_PRESET);
  // "max" keeps the full cropped resolution, "platform" downscales to the
  // selected preset's upload size, and "custom" uses the W × H inputs.
  const [exportMode, setExportMode] = useState("max");
  const [customW, setCustomW] = useState("1080");
  const [customH, setCustomH] = useState("1080");
  const [outW, setOutW] = useState(1080);
  const [outH, setOutH] = useState(1080);
  const [crop, setCrop] = useState({ ...FULL_CROP });
  const [previewUrl, setPreviewUrl] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [watermarkCfg, setWatermarkCfg] = useState(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoPreviewSrc, setPromoPreviewSrc] = useState("");
  const [progressNow, setProgressNow] = useState(() => Date.now());
  const stageRef = useRef(null);
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const dragCleanupRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  const progressActive = !!(applying && applyingProgress);
  useEffect(() => {
    if (!progressActive) return undefined;
    setProgressNow(Date.now());
    const id = window.setInterval(() => setProgressNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [progressActive]);

  // Load the applied edit (or defaults) whenever the modal opens.
  useEffect(() => {
    if (!open || !image) return;
    const W = sourceWidth || image.naturalWidth;
    const H = sourceHeight || image.naturalHeight;
    const current = value || {};
    const initialPreset = current.presetId || ORIGINAL_PRESET;
    const safePreset =
      initialPreset === ORIGINAL_PRESET ||
      initialPreset === CUSTOM_PRESET ||
      presetById(initialPreset)
        ? initialPreset
        : ORIGINAL_PRESET;
    setRotation(cropOnly ? 0 : Number(current.rotation || 0));
    setPresetId(safePreset);
    // Older saved edits had no exportMode; keep a platform preset at its
    // platform size only when its stored output dimensions match, otherwise
    // preserve the full native crop resolution.
    let initialMode = "max";
    if (cropOnly) {
      initialMode = "max";
    } else if (safePreset === CUSTOM_PRESET || current.exportMode === "custom") {
      initialMode = "custom";
    } else if (
      current.exportMode === "platform" &&
      safePreset !== ORIGINAL_PRESET &&
      presetById(safePreset)
    ) {
      initialMode = "platform";
    }
    setExportMode(initialMode);
    setOutW(current.outW || W);
    setOutH(current.outH || H);
    setCrop(current.crop ? { ...current.crop } : { ...FULL_CROP });
    setCustomW(String(current.customW || Math.min(W, MAX_CUSTOM_DIM)));
    setCustomH(String(current.customH || Math.min(H, MAX_CUSTOM_DIM)));
    const initialWatermark = current.watermark || promoConfig || null;
    setWatermarkCfg(
      initialWatermark && typeof initialWatermark === "object"
        ? normalizeWatermarkConfig(initialWatermark)
        : null
    );
    setPromoOpen(false);
    setPromoPreviewSrc("");
    setDragging(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, image, value, sourceWidth, sourceHeight, cropOnly]);

  // Full-stage preview, with rotation auto-zoomed to fill the stage.
  useEffect(() => {
    if (!open || !image) return;
    const canvas = renderEditedCanvas(
      image,
      {
        rotation: cropOnly ? 0 : rotation,
        crop: FULL_CROP,
        outW: image.naturalWidth,
        outH: image.naturalHeight,
      },
      1400
    );
    setPreviewUrl(canvas.toDataURL("image/jpeg", 0.93));
  }, [open, image, rotation, cropOnly]);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus =
      typeof document !== "undefined" ? document.activeElement : null;
    const focusTimer = setTimeout(() => {
      try {
        closeButtonRef.current?.focus?.();
      } catch {
        // Focus is best-effort.
      }
    }, 0);
    const onKey = (e) => {
      if (e.key === "Escape") {
        onCancelRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.getClientRects().length > 0);
      if (!focusable.length) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      try {
        if (previousFocus && typeof previousFocus.focus === "function") {
          previousFocus.focus({ preventScroll: true });
        }
      } catch {
        // Ignore focus restoration failures on detached elements.
      }
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (dragCleanupRef.current) dragCleanupRef.current();
    };
  }, []);

  if (!open || !image) return null;

  const W = sourceWidth || image.naturalWidth;
  const H = sourceHeight || image.naturalHeight;
  const stageAspect = W / H;
  const customWidth = isWholeNumber(customW) ? Number.parseInt(customW, 10) : NaN;
  const customHeight = isWholeNumber(customH) ? Number.parseInt(customH, 10) : NaN;
  const customValid =
    Number.isInteger(customWidth) &&
    Number.isInteger(customHeight) &&
    customWidth >= MIN_CUSTOM_DIM &&
    customWidth <= MAX_CUSTOM_DIM &&
    customHeight >= MIN_CUSTOM_DIM &&
    customHeight <= MAX_CUSTOM_DIM;
  const preset = presetById(presetId);
  const nativeCropW = Math.max(1, Math.round(W * crop.w));
  const nativeCropH = Math.max(1, Math.round(H * crop.h));
  const canApply = cropOnly || exportMode !== "custom" || customValid;
  const label = draftLabel(presetId, customValid, customWidth, customHeight, cropOnly);
  let targetW;
  let targetH;
  if (cropOnly) {
    targetW = nativeCropW;
    targetH = nativeCropH;
  } else if (exportMode === "platform" && preset) {
    targetW = preset.w;
    targetH = preset.h;
  } else if (exportMode === "custom" && customValid) {
    targetW = customWidth;
    targetH = customHeight;
  } else if (exportMode === "custom") {
    targetW = outW;
    targetH = outH;
  } else {
    targetW = nativeCropW;
    targetH = nativeCropH;
  }
  const normAspect = normalizedCropAspect(W, H, targetW / targetH);
  const promoActive = !!watermarkCfg?.enabled;

  const applyPreset = (nextId) => {
    setPresetId(nextId);
    if (nextId === ORIGINAL_PRESET) {
      setExportMode("max");
      setOutW(W);
      setOutH(H);
      setCrop(fitCropToAspect(W, H, W / H));
      return;
    }
    if (nextId === CUSTOM_PRESET) {
      const capped = capCustomDimensions(
        clamp(Math.round(targetW), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM),
        clamp(Math.round(targetH), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM)
      );
      const nextW = exportMode === "custom" && customValid ? customWidth : capped.w;
      const nextH = exportMode === "custom" && customValid ? customHeight : capped.h;
      setCustomW(String(nextW));
      setCustomH(String(nextH));
      setOutW(nextW);
      setOutH(nextH);
      setExportMode("custom");
      setCrop(fitCropToAspect(W, H, nextW / nextH));
      return;
    }
    const nextPreset = presetById(nextId);
    if (!nextPreset) return;
    setCustomW(String(nextPreset.w));
    setCustomH(String(nextPreset.h));
    setOutW(nextPreset.w);
    setOutH(nextPreset.h);
    setExportMode(cropOnly || exportMode !== "platform" ? "max" : "platform");
    setCrop(fitCropToAspect(W, H, nextPreset.w / nextPreset.h));
  };

  const updateCustom = (which, raw) => {
    const nextWText = which === "w" ? raw : customW;
    const nextHText = which === "h" ? raw : customH;
    if (which === "w") setCustomW(raw);
    else setCustomH(raw);
    if (!isWholeNumber(nextWText) || !isWholeNumber(nextHText)) return;
    const w = Number.parseInt(nextWText, 10);
    const h = Number.parseInt(nextHText, 10);
    if (
      w < MIN_CUSTOM_DIM ||
      w > MAX_CUSTOM_DIM ||
      h < MIN_CUSTOM_DIM ||
      h > MAX_CUSTOM_DIM
    ) {
      return;
    }
    setOutW(w);
    setOutH(h);
    setCrop(fitCropToAspect(W, H, w / h));
  };

  const chooseExportMode = (mode) => {
    if (mode === "platform") {
      if (!preset) return;
      setExportMode("platform");
      setOutW(preset.w);
      setOutH(preset.h);
      return;
    }
    if (mode === "custom") {
      const baseW = Number.isFinite(targetW) ? targetW : outW || W;
      const baseH = Number.isFinite(targetH) ? targetH : outH || H;
      const capped = capCustomDimensions(
        clamp(Math.round(baseW), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM),
        clamp(Math.round(baseH), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM)
      );
      setPresetId(CUSTOM_PRESET);
      setCustomW(String(capped.w));
      setCustomH(String(capped.h));
      setOutW(capped.w);
      setOutH(capped.h);
      setExportMode("custom");
      setCrop(fitCropToAspect(W, H, capped.w / capped.h));
      return;
    }
    // Max quality keeps the full native resolution of the current crop.
    setExportMode("max");
  };

  const rotateBy = (delta) => setRotation((r) => normalizeAngle(r + delta));

  const startDrag = (e, action) => {
    if (!stageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragCleanupRef.current) dragCleanupRef.current();
    const rect = stageRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startCrop = crop;

    const onMove = (ev) => {
      if (ev.cancelable) ev.preventDefault();
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      if (action === "move") {
        setCrop({
          ...startCrop,
          x: clamp(startCrop.x + dx, 0, Math.max(0, 1 - startCrop.w)),
          y: clamp(startCrop.y + dy, 0, Math.max(0, 1 - startCrop.h)),
        });
      } else {
        setCrop(resizeCrop(startCrop, action, dx, dy, normAspect));
      }
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      dragCleanupRef.current = null;
      setDragging(false);
    };
    dragCleanupRef.current = cleanup;
    setDragging(true);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const handleCropKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;
    e.preventDefault();
    if (e.altKey) {
      // Alt + arrows resizes the crop from the bottom-right corner.
      setCrop((prev) => resizeCrop(prev, "se", dx, dy, normAspect));
      return;
    }
    setCrop((prev) => ({
      ...prev,
      x: clamp(prev.x + dx, 0, Math.max(0, 1 - prev.w)),
      y: clamp(prev.y + dy, 0, Math.max(0, 1 - prev.h)),
    }));
  };

  const handleCornerKeyDown = (e, pos) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;
    e.preventDefault();
    e.stopPropagation();
    setCrop((prev) => resizeCrop(prev, pos, dx, dy, normAspect));
  };

  const handleReset = () => {
    setRotation(0);
    setPresetId(ORIGINAL_PRESET);
    setExportMode("max");
    setOutW(W);
    setOutH(H);
    setCustomW(String(Math.min(W, MAX_CUSTOM_DIM)));
    setCustomH(String(Math.min(H, MAX_CUSTOM_DIM)));
    setCrop({ ...FULL_CROP });
  };

  const openPromoWatermark = () => {
    if (!allowWatermark || !image) return;
    const canvas = renderEditedCanvas(
      image,
      {
        rotation: cropOnly ? 0 : rotation,
        crop,
        outW: Math.max(1, Math.round(targetW)),
        outH: Math.max(1, Math.round(targetH)),
      },
      1400
    );
    setPromoPreviewSrc(canvas.toDataURL("image/jpeg", 0.92));
    setPromoOpen(true);
  };

  const applyPromoWatermark = (next) => {
    const normalized = normalizeWatermarkConfig({ ...(next || {}), crop: null });
    setWatermarkCfg(normalized);
    setPromoOpen(false);
  };

  const removePromoWatermark = (next) => {
    const normalized = normalizeWatermarkConfig({
      ...(next || watermarkCfg || {}),
      enabled: false,
      crop: null,
    });
    setWatermarkCfg(normalized);
    setPromoOpen(false);
  };

  const handleApply = () => {
    if (!canApply) return;
    onApply({
      rotation: cropOnly ? 0 : rotation,
      crop,
      presetId,
      exportMode: cropOnly ? "max" : exportMode,
      outW: targetW,
      outH: targetH,
      customW: String(targetW),
      customH: String(targetH),
      label,
      watermark: allowWatermark ? watermarkCfg : null,
    });
  };

  const modalTitle = title || (cropOnly ? "Crop image" : "Edit & crop");
  const modalSubtitle =
    subtitle ||
    (cropOnly
      ? "Crop this showcase image — the public before/after uses the cropped result."
      : "Rotate freely with automatic zoom — no black edges — and crop to exact platform dimensions.");
  const primaryActionLabel =
    applyLabel || (cropOnly ? "Apply crop" : "Apply crop & rotation");
  const progressPhase = applyingProgress?.phase || "preparing";
  const progressLoaded = Math.max(0, Number(applyingProgress?.loaded) || 0);
  const progressTotal = Math.max(0, Number(applyingProgress?.total) || 0);
  const progressHasTotal = progressTotal > 0;
  const progressPercent = progressHasTotal
    ? Math.min(100, Math.round((progressLoaded / progressTotal) * 100))
    : 0;
  const progressElapsed = applyingProgress?.startedAt
    ? Math.max(0, Math.floor((progressNow - Number(applyingProgress.startedAt)) / 1000))
    : 0;
  const progressPreparing = progressPhase === "preparing";
  const progressDownloading = progressPhase === "downloading";
  const progressFinishing = progressPhase === "finishing";
  const progressDeterminate = progressDownloading && progressHasTotal;
  const progressHeading = progressDownloading
    ? "Downloading PNG"
    : progressFinishing
    ? "Starting download"
    : applyingProgressLabel;
  const progressDetail = progressDownloading
    ? progressHasTotal
      ? `${progressPercent}% · ${formatBytes(progressLoaded) || "0 B"} / ${formatBytes(progressTotal)}`
      : formatBytes(progressLoaded)
    : progressFinishing
    ? ""
    : `${progressElapsed}s`;
  const applyButtonLabel = progressActive
    ? progressDownloading
      ? progressHasTotal
        ? `Downloading… ${progressPercent}%`
        : "Downloading…"
      : progressFinishing
      ? "Starting download…"
      : applyingLabel
    : applyingLabel;

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[85] flex items-stretch justify-center bg-black/90 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit and crop image"
      onClick={() => {
        if (!dragging && !promoOpen) onCancel?.();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full max-w-5xl flex-col overflow-hidden bg-[#0b0b0c] shadow-[0_30px_80px_rgba(0,0,0,0.7)] sm:h-auto sm:max-h-[96dvh] sm:rounded-2xl sm:border sm:border-border"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:items-start sm:gap-3 sm:px-5 sm:py-3.5 sm:pt-3.5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white sm:text-base">
              <Crop className="h-4 w-4 shrink-0 text-orange-400" />
              {modalTitle}
            </h2>
            <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">
              {modalSubtitle}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onCancel}
            aria-label="Close editor"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* Stage: stay visible above the scrolling controls on phones. */}
          <div className="flex shrink-0 items-center justify-center overflow-hidden bg-black/70 p-2 [--stage-h:36dvh] sm:p-5 sm:[--stage-h:46dvh] lg:min-h-0 lg:flex-1 lg:[--stage-h:58vh]">
            <div
              className="w-full"
              style={{ maxWidth: `calc(var(--stage-h) * ${stageAspect})` }}
            >
              <div
                ref={stageRef}
                data-testid="editor-stage"
                className="relative w-full touch-none select-none overflow-hidden rounded-md bg-black"
                style={{ aspectRatio: `${W} / ${H}` }}
              >
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Rotated preview"
                    draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                  />
                )}
                <div
                  data-testid="editor-crop"
                  role="group"
                  tabIndex={0}
                  aria-label="Crop frame — drag to move, arrow keys to move, Alt+arrow keys to resize"
                  onKeyDown={handleCropKeyDown}
                  className={cn(
                    "absolute touch-none border-2 border-orange-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.64)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300",
                    dragging ? "cursor-grabbing" : "cursor-move"
                  )}
                  style={{
                    left: `${crop.x * 100}%`,
                    top: `${crop.y * 100}%`,
                    width: `${crop.w * 100}%`,
                    height: `${crop.h * 100}%`,
                  }}
                  onPointerDown={(e) => startDrag(e, "move")}
                >
                  {/* Rule-of-thirds guides */}
                  <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/20" />
                  <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/20" />
                  <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/20" />
                  <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/20" />
                  {["nw", "ne", "sw", "se"].map((pos) => (
                    <span
                      key={pos}
                      role="button"
                      tabIndex={0}
                      onPointerDown={(e) => startDrag(e, pos)}
                      onKeyDown={(e) => handleCornerKeyDown(e, pos)}
                      aria-label={`Resize crop from ${pos} corner — arrow keys resize`}
                      className={cn(
                        "absolute flex h-10 w-10 touch-none items-center justify-center rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300",
                        pos === "nw" && "left-0 top-0 cursor-nwse-resize",
                        pos === "ne" && "right-0 top-0 cursor-nesw-resize",
                        pos === "sw" && "bottom-0 left-0 cursor-nesw-resize",
                        pos === "se" && "bottom-0 right-0 cursor-nwse-resize"
                      )}
                    >
                      <span className="h-4 w-4 rounded-full border-2 border-orange-500 bg-black shadow-[0_0_0_2px_rgba(0,0,0,0.45)]" />
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Controls: independently scrollable on mobile and desktop. */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto border-t border-border/70 p-3.5 pb-5 sm:p-5 lg:border-l lg:border-t-0">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{errorMessage}</span>
              </div>
            )}

            {allowWatermark && (
              <section className="rounded-xl border border-orange-500/30 bg-orange-500/[0.06] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-orange-200">
                      {isAdmin ? "Admin promo watermark" : "Marketing watermark"}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {promoActive
                        ? "Included with this crop whenever you save/download."
                        : "Add the ∞ powered by image.8thfloorhq.com branding to this crop."}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant={promoActive ? "default" : "outline"}
                    size="sm"
                    onClick={openPromoWatermark}
                    disabled={applying}
                    data-testid="editor-promo-watermark"
                    className="min-h-11 shrink-0"
                  >
                    <Stamp className="h-3.5 w-3.5" />
                    {isAdmin ? "Promo watermark" : "Watermark"}
                    {promoActive ? " · On" : ""}
                  </Button>
                </div>
                {promoActive && (
                  <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground/80">
                    Style: {watermarkCfg?.font} · {watermarkCfg?.weight} ·{" "}
                    {Math.round((watermarkCfg?.opacity ?? 1) * 100)}% opacity
                  </p>
                )}
              </section>
            )}

            <section>
              <label
                htmlFor="editor-preset"
                className="mb-1.5 block font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
              >
                {cropOnly ? "Crop ratio / preset" : "Platform / crop ratio"}
              </label>
              <select
                id="editor-preset"
                data-testid="editor-preset"
                value={presetId}
                onChange={(e) => applyPreset(e.target.value)}
                disabled={applying}
                className="h-11 w-full rounded-xl border border-border bg-black/50 px-3 text-sm text-foreground outline-none transition-colors focus:border-orange-500/60 sm:h-10"
              >
                <option value={ORIGINAL_PRESET}>
                  {cropOnly ? "Full image" : "Original"} — {formatDims(W, H)}
                </option>
                {CROP_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.presets.map((presetOption) => (
                      <option key={presetOption.id} value={presetOption.id}>
                        {presetOption.label} — {presetOption.ratio}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {!cropOnly && <option value={CUSTOM_PRESET}>Custom crop size…</option>}
              </select>

              {presetId === CUSTOM_PRESET && !cropOnly ? (
                <div className="mt-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="editor-custom-w"
                        className="mb-1 block text-[11px] text-muted-foreground"
                      >
                        Width (px)
                      </label>
                      <input
                        id="editor-custom-w"
                        data-testid="editor-custom-w"
                        type="number"
                        min={MIN_CUSTOM_DIM}
                        max={MAX_CUSTOM_DIM}
                        step="1"
                        inputMode="numeric"
                        value={customW}
                        onChange={(e) => updateCustom("w", e.target.value)}
                        className={NUMBER_INPUT}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="editor-custom-h"
                        className="mb-1 block text-[11px] text-muted-foreground"
                      >
                        Height (px)
                      </label>
                      <input
                        id="editor-custom-h"
                        data-testid="editor-custom-h"
                        type="number"
                        min={MIN_CUSTOM_DIM}
                        max={MAX_CUSTOM_DIM}
                        step="1"
                        inputMode="numeric"
                        value={customH}
                        onChange={(e) => updateCustom("h", e.target.value)}
                        className={NUMBER_INPUT}
                      />
                    </div>
                  </div>
                  {!customValid && (
                    <p className="mt-2 text-[11px] text-red-300">
                      Enter whole numbers between {MIN_CUSTOM_DIM} and {MAX_CUSTOM_DIM} px.
                    </p>
                  )}
                </div>
              ) : null}

              {!cropOnly && (
                <div className="mt-4">
                  <p className="mb-1.5 font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                    Export size
                  </p>
                  <div
                    role="group"
                    aria-label="Export size"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {[
                      { id: "max", label: "Max quality" },
                      { id: "platform", label: "Platform upload" },
                      { id: "custom", label: "Custom size" },
                    ].map((option) => {
                      const active = exportMode === option.id;
                      const disabled = option.id === "platform" && !preset;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          data-testid={`editor-export-${option.id}`}
                          aria-pressed={active}
                          disabled={disabled || applying}
                          title={
                            disabled
                              ? "Pick a platform preset to use its upload size."
                              : option.id === "max"
                              ? "Keep the full native resolution of the crop (no downscaling)."
                              : option.id === "platform"
                              ? `Downscale to ${preset?.label || "platform"} upload size (${preset?.w || ""} × ${preset?.h || ""} px).`
                              : "Set your own output width and height."
                          }
                          onClick={() => chooseExportMode(option.id)}
                          className={cn(
                            "min-h-11 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-10",
                            active
                              ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                              : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
                    {exportMode === "max"
                      ? "Keeps the full cropped resolution — no downscaling."
                      : exportMode === "platform"
                      ? `Downscales to ${preset?.label || "platform"} upload size (${preset?.w} × ${preset?.h} px).`
                      : "Uses the custom width and height above."}
                  </p>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px]">
                <span className="truncate text-muted-foreground">{label}</span>
                <span
                  data-testid="editor-target-dims"
                  className="shrink-0 font-display font-medium tabular-nums text-orange-300"
                >
                  {targetW} × {targetH} px
                </span>
              </div>
            </section>

            {!cropOnly && (
              <section className="border-t border-border/60 pt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="editor-rotation"
                    className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
                  >
                    Rotation
                  </label>
                  <span className="font-display text-xs font-semibold tabular-nums text-orange-300">
                    {Math.round(rotation)}°
                  </span>
                </div>
                <input
                  id="editor-rotation"
                  data-testid="editor-rotation"
                  type="range"
                  min="-180"
                  max="180"
                  step="1"
                  value={rotation}
                  onChange={(e) => setRotation(Number(e.target.value))}
                  disabled={applying}
                  className="h-2 w-full cursor-pointer accent-orange-500"
                />
                <div className="mt-1 flex justify-between font-display text-[9px] text-muted-foreground/70">
                  <span>-180°</span>
                  <span>-90°</span>
                  <span>0°</span>
                  <span>90°</span>
                  <span>180°</span>
                </div>
                <div className="mt-3 flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => rotateBy(-90)}
                    disabled={applying}
                    className="min-h-11 flex-1 sm:min-h-0"
                    aria-label="Rotate left 90 degrees"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> -90°
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRotation(0)}
                    disabled={applying}
                    className="min-h-11 flex-1 sm:min-h-0"
                    aria-label="Reset rotation"
                  >
                    <Undo2 className="h-3.5 w-3.5" /> 0°
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => rotateBy(90)}
                    disabled={applying}
                    className="min-h-11 flex-1 sm:min-h-0"
                    aria-label="Rotate right 90 degrees"
                  >
                    +90° <RotateCw className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </section>
            )}

            <p className="flex items-start gap-1.5 rounded-xl border border-border/60 bg-black/30 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" />
              <span>
                {cropOnly ? (
                  cropHint ? (
                    <>{cropHint}</>
                  ) : (
                    <>
                      <strong className="font-medium text-foreground">Crop showcase image:</strong>{" "}
                      drag the orange frame or a corner to choose the public before/after framing.
                    </>
                  )
                ) : (
                  <>
                    <strong className="font-medium text-foreground">No black edges:</strong> the
                    image zooms automatically to fill the frame at every angle.
                  </>
                )}
                <span className="mt-1 flex items-center gap-1">
                  <Move className="h-3 w-3 text-orange-400/80" /> Drag the orange frame to move
                  the crop · drag a corner to resize.
                </span>
              </span>
            </p>
          </div>
        </div>

        {progressActive && (
          <div
            data-testid="editor-progress"
            className="shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5"
          >
            <div className="flex items-center justify-between gap-3 text-[11px] leading-none">
              <span className="min-w-0 truncate font-medium text-orange-200/90">
                {progressHeading}
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground/90">
                {progressDetail}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Marketing copy progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressDeterminate ? progressPercent : undefined}
              aria-valuetext={
                progressDeterminate
                  ? `${progressPercent}% downloaded`
                  : progressPreparing
                  ? `${applyingProgressLabel} (${progressElapsed}s elapsed)`
                  : progressHeading
              }
              className="mb-2.5 mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
            >
              {progressDeterminate ? (
                <div
                  className="h-full rounded-full bg-gradient-to-r from-orange-500 to-orange-300 transition-[width] duration-200 ease-out"
                  style={{ width: `${Math.max(1, progressPercent)}%` }}
                />
              ) : progressFinishing ? (
                <div className="h-full w-full rounded-full bg-gradient-to-r from-orange-500 to-orange-300" />
              ) : (
                <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-orange-500 to-orange-300 motion-safe:animate-[editor-progress-indeterminate_1.15s_ease-in-out_infinite]" />
              )}
            </div>
          </div>
        )}

        {/* Sticky action bar: always reachable on phones. */}
        <div
          className={cn(
            "flex shrink-0 items-center gap-2 bg-[#0b0b0c] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-5 sm:py-3",
            !progressActive && "border-t border-border/70"
          )}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            disabled={applying}
            aria-label="Reset crop"
            className="min-h-11 px-3"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="editor-cancel"
            onClick={onCancel}
            disabled={applying}
            className="min-h-11 px-3"
          >
            Cancel
          </Button>
          <Button
            type="button"
            data-testid="editor-apply"
            onClick={handleApply}
            disabled={!canApply || applying}
            className="min-h-11 min-w-0 flex-1 px-3 sm:flex-none"
          >
            {applying ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {applyButtonLabel}
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                <span className="truncate sm:hidden">
                  {cropOnly ? "Save" : "Apply crop"}
                </span>
                <span className="hidden sm:inline">{primaryActionLabel}</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {allowWatermark && promoOpen && (
        <PromoWatermarkModal
          open={promoOpen}
          imageSrc={promoPreviewSrc}
          title={watermarkTitle}
          subtitle="Applied to this crop whenever you save or download it."
          config={{
            ...(watermarkCfg || {}),
            crop: null,
            ...(watermarkCfg ? {} : { enabled: true }),
          }}
          onClose={() => setPromoOpen(false)}
          onApply={applyPromoWatermark}
          onRemove={promoActive ? removePromoWatermark : null}
          showRemove={promoActive}
          applyLabel="Save watermark"
          removeLabel="Remove watermark"
          savedEnabled={promoActive}
          previewNote="The preview shows the current crop. Saving returns to the crop editor; apply the crop to keep the watermark with your saved edit or showcase image."
        />
      )}
    </div>
  );
}
