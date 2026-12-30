import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Crop,
  Info,
  Maximize2,
  Move,
  RotateCcw,
  RotateCw,
  Scaling,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandingPanel } from "@/components/BrandingPanel";
import { BusyProgress, InlineProgress, ProgressBar } from "@/components/ProgressBar";
import { formatBytes } from "@/lib/api";
import {
  brandingPrefillFromUser,
  defaultBrandingConfig,
  loadImageFromUrl,
  prepareLogoSvgFile,
  profileLogoUrl,
  saveBrandingProfile,
  uploadBrandingLogo,
} from "@/lib/branding";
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
import {
  computeWatermarkLayout,
  ensureWatermarkFont,
  nearestWatermarkGuide,
  normalizeWatermarkConfig,
  round4,
} from "@/lib/watermark";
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

function makePreviewSource(image, maxEdge = 2000) {
  if (!image) return null;
  const w = image.naturalWidth || image.width || 0;
  const h = image.naturalHeight || image.height || 0;
  if (!w || !h) return image;
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return image;
  const scale = maxEdge / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function ImageEditor({
  open,
  image,
  value,
  onApply,
  onSave,
  onDownload,
  onCancel,
  applying = false,
  sourceWidth,
  sourceHeight,
  isAdmin = false,
  cropOnly = false,
  allowWatermark = true,
  allowBranding = true,
  promoConfig = null,
  title,
  subtitle,
  applyLabel,
  applyingLabel = "Saving…",
  applyingProgress = null,
  applyingProgressLabel = "Preparing PNG",
  cropHint = "",
  errorMessage = "",
  user = null,
  signedIn = false,
  onUserUpdated = null,
  onSuccessSubmit = null,
  successSubmitLabel = "Submit to public gallery",
}) {
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [tilt, setTilt] = useState(0);
  const [presetId, setPresetId] = useState(ORIGINAL_PRESET);
  const [exportMode, setExportMode] = useState("max");
  const [customW, setCustomW] = useState("1080");
  const [customH, setCustomH] = useState("1080");
  const [crop, setCrop] = useState({ ...FULL_CROP });
  const [watermarkCfg, setWatermarkCfg] = useState(() =>
    defaultBrandingConfig()
  );
  const [activeTab, setActiveTab] = useState(cropOnly ? "crop" : "size");
  const [stagePreviewUrl, setStagePreviewUrl] = useState("");
  const [outputPreviewUrl, setOutputPreviewUrl] = useState("");
  const [brandingHitPct, setBrandingHitPct] = useState({ w: 30, h: 12 });
  const [brandingLayoutPct, setBrandingLayoutPct] = useState(null);
  const [previewSource, setPreviewSource] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [brandDragging, setBrandDragging] = useState(false);
  const [localError, setLocalError] = useState("");
  const [savingLocal, setSavingLocal] = useState(false);
  const [downloadingLocal, setDownloadingLocal] = useState(false);
  const [successInfo, setSuccessInfo] = useState(null);
  const [progressNow, setProgressNow] = useState(() => Date.now());
  const [logoState, setLogoState] = useState({
    url: "",
    image: null,
    pngBase64: null,
    loading: false,
    error: "",
  });
  const stageRef = useRef(null);
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const dragCleanupRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const logoObjectUrlRef = useRef("");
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

  const localBusy = savingLocal || downloadingLocal || logoState.loading;
  const busy = applying || localBusy;
  const showWatermarkTab = allowBranding && allowWatermark && !freeTrialHidden();

  function freeTrialHidden() {
    return false;
  }

  const tabs = useMemo(() => {
    if (cropOnly) {
      return [
        { id: "crop", label: "Crop & ratio", icon: Crop },
        ...(showWatermarkTab ? [{ id: "branding", label: "Branding", icon: Stamp }] : []),
      ];
    }
    return [
      { id: "size", label: "Export size", icon: Scaling },
      { id: "crop", label: "Crop & ratio", icon: Crop },
      { id: "adjust", label: "Adjust", icon: SlidersHorizontal },
      ...(showWatermarkTab ? [{ id: "branding", label: "Branding", icon: Stamp }] : []),
    ];
  }, [cropOnly, showWatermarkTab]);

  // Load the applied edit (or defaults) whenever the modal opens.
  useEffect(() => {
    if (!open || !image) return;
    const W = sourceWidth || image.naturalWidth || image.width;
    const H = sourceHeight || image.naturalHeight || image.height;
    const current = value || {};
    const initialPreset = current.presetId || ORIGINAL_PRESET;
    const safePreset =
      initialPreset === ORIGINAL_PRESET ||
      initialPreset === CUSTOM_PRESET ||
      presetById(initialPreset)
        ? initialPreset
        : ORIGINAL_PRESET;
    setRotation(cropOnly ? 0 : Number(current.rotation || 0));
    setZoom(cropOnly ? 1 : Math.max(1, Number(current.zoom || 1)));
    setTilt(cropOnly ? 0 : Number(current.tilt || 0));
    setPresetId(safePreset);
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
    setCrop(current.crop ? { ...current.crop } : { ...FULL_CROP });
    setCustomW(String(current.customW || current.outW || Math.min(W, MAX_CUSTOM_DIM)));
    setCustomH(String(current.customH || current.outH || Math.min(H, MAX_CUSTOM_DIM)));
    const fromProfile = user
      ? brandingPrefillFromUser(user, { enabled: false })
      : defaultBrandingConfig();
    const rawWatermark =
      current.watermark && typeof current.watermark === "object"
        ? current.watermark
        : promoConfig && typeof promoConfig === "object"
        ? promoConfig
        : fromProfile;
    const normalizedWm = normalizeWatermarkConfig({
      ...fromProfile,
      ...rawWatermark,
      case: "original",
    });
    if (!rawWatermark || !("enabled" in rawWatermark)) {
      normalizedWm.enabled = false;
    }
    setWatermarkCfg(normalizedWm);
    setActiveTab(cropOnly ? "crop" : "size");
    setOutputPreviewUrl("");
    setBrandingLayoutPct(null);
    setStagePreviewUrl("");
    setSuccessInfo(null);
    setLocalError("");
    setSavingLocal(false);
    setDownloadingLocal(false);
    setDragging(false);
    setBrandDragging(false);

    // Prefill the logo from the user's profile (or a freshly uploaded local SVG).
    let cancelled = false;
    const initialLogoUrl = profileLogoUrl(user);
    setLogoState((prev) => {
      if (prev.pngBase64 && prev.url) return prev;
      return { url: initialLogoUrl, image: null, pngBase64: null, loading: false, error: "" };
    });
    if (initialLogoUrl) {
      loadImageFromUrl(initialLogoUrl)
        .then((img) => {
          if (!cancelled) {
            setLogoState((prev) =>
              prev.url === initialLogoUrl ? { ...prev, image: img, error: "" } : prev
            );
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, image, value, sourceWidth, sourceHeight, cropOnly, promoConfig, user?.id]);

  // Downscaled working image for fast live previews (full-resolution exports
  // are rendered server-side or from the master when available).
  useEffect(() => {
    if (!open || !image) {
      setPreviewSource(null);
      return;
    }
    setPreviewSource(makePreviewSource(image, 1800));
  }, [open, image]);

  // Keep open/close effects (focus trap, Escape, body scroll lock).
  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = typeof document !== "undefined" ? document.activeElement : null;
    const focusTimer = setTimeout(() => {
      try {
        closeButtonRef.current?.focus?.();
      } catch {
        // best-effort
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
        // ignore
      }
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (dragCleanupRef.current) dragCleanupRef.current();
      if (logoObjectUrlRef.current) URL.revokeObjectURL(logoObjectUrlRef.current);
    };
  }, []);

  const W = sourceWidth || image?.naturalWidth || image?.width || 1;
  const H = sourceHeight || image?.naturalHeight || image?.height || 1;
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
    targetW = Math.max(1, Math.round(Number(value?.outW) || nativeCropW));
    targetH = Math.max(1, Math.round(Number(value?.outH) || nativeCropH));
  } else {
    targetW = nativeCropW;
    targetH = nativeCropH;
  }
  const normAspect = normalizedCropAspect(W, H, targetW / targetH);
  const outputAspect = targetW / targetH;
  const showCropOverlay = activeTab === "crop" || activeTab === "adjust";
  const cropLocked = activeTab !== "crop";
  const currentStageAspect = showCropOverlay ? stageAspect : outputAspect;
  const wmActive = !!watermarkCfg?.enabled;

  const fullEdit = useMemo(
    () => ({
      rotation: cropOnly ? 0 : rotation,
      zoom: cropOnly ? 1 : zoom,
      tilt: cropOnly ? 0 : tilt,
      crop,
      presetId,
      exportMode: cropOnly ? "max" : exportMode,
      outW: targetW,
      outH: targetH,
      customW: String(targetW),
      customH: String(targetH),
      label,
      watermark: showWatermarkTab && watermarkCfg ? watermarkCfg : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      rotation,
      zoom,
      tilt,
      crop,
      presetId,
      exportMode,
      targetW,
      targetH,
      cropOnly,
      label,
      watermarkCfg,
      showWatermarkTab,
    ]
  );

  // Stage preview for crop/adjust (full stage with rotation/zoom/tilt).
  useEffect(() => {
    if (!open || !previewSource || !showCropOverlay) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      try {
        const canvas = renderEditedCanvas(
          previewSource,
          {
            rotation: cropOnly ? 0 : rotation,
            zoom: cropOnly ? 1 : zoom,
            tilt: cropOnly ? 0 : tilt,
            crop: FULL_CROP,
            outW: W,
            outH: H,
          },
          1500
        );
        if (!cancelled) {
          setStagePreviewUrl(canvas.toDataURL("image/jpeg", 0.92));
          canvas.width = 0;
          canvas.height = 0;
        }
      } catch {
        // Keep the previous preview if a frame fails.
      }
    }, 16);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, previewSource, showCropOverlay, rotation, zoom, tilt, cropOnly, W, H]);

  // Output preview for export-size/branding tabs, including crop + watermark.
  useEffect(() => {
    if (!open || !previewSource || showCropOverlay) return undefined;
    let cancelled = false;
    const render = async () => {
      try {
        if (wmActive) {
          await ensureWatermarkFont(watermarkCfg.font, watermarkCfg.weight);
        }
        if (cancelled) return;
        const useWm = wmActive ? watermarkCfg : null;
        const canvas = renderEditedCanvas(
          previewSource,
          fullEdit,
          1500,
          useWm,
          { logoImage: logoState.image }
        );
        if (cancelled) return;
        setOutputPreviewUrl(canvas.toDataURL("image/jpeg", 0.92));
        if (useWm) {
          try {
            const ctx = canvas.getContext("2d");
            const layout = computeWatermarkLayout(ctx, canvas.width, canvas.height, useWm, {
              logoImage: logoState.image,
            });
            if (layout) {
              const rad = ((layout.cfg.rotation || 0) * Math.PI) / 180;
              const cos = Math.abs(Math.cos(rad));
              const sin = Math.abs(Math.sin(rad));
              setBrandingHitPct({
                w: Math.max(4, (layout.boxW / canvas.width) * 100),
                h: Math.max(3, (layout.boxH / canvas.height) * 100),
              });
              setBrandingLayoutPct({
                boxW: layout.boxW / canvas.width,
                boxH: layout.boxH / canvas.height,
                aabbW: (layout.boxW * cos + layout.boxH * sin) / canvas.width,
                aabbH: (layout.boxW * sin + layout.boxH * cos) / canvas.height,
                padX: layout.padX / canvas.width,
                padY: layout.padY / canvas.height,
              });
            }
          } catch {
            // keep default hit box
          }
        } else {
          setBrandingLayoutPct(null);
        }
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        // Keep the previous preview if a frame fails.
      }
    };
    const timer = window.setTimeout(render, 16);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, previewSource, showCropOverlay, fullEdit, wmActive, watermarkCfg, logoState.image]);

  if (!open || !image) return null;

  const updateWatermark = (next) => {
    setWatermarkCfg(
      normalizeWatermarkConfig({
        ...next,
        case: "original",
      })
    );
  };

  const applyPreset = (nextId) => {
    setPresetId(nextId);
    const customDimsForAspect = (aspect) => {
      const safeAspect = Math.max(0.05, Number(aspect) || 1);
      const baseW = customValid ? customWidth : Math.min(W, MAX_CUSTOM_DIM);
      const baseH = customValid ? customHeight : Math.min(H, MAX_CUSTOM_DIM);
      const longSide = Math.max(baseW, baseH);
      let nextW;
      let nextH;
      if (safeAspect >= 1) {
        nextW = longSide;
        nextH = Math.round(longSide / safeAspect);
      } else {
        nextH = longSide;
        nextW = Math.round(longSide * safeAspect);
      }
      const capped = capCustomDimensions(
        clamp(nextW, MIN_CUSTOM_DIM, MAX_CUSTOM_DIM),
        clamp(nextH, MIN_CUSTOM_DIM, MAX_CUSTOM_DIM)
      );
      return capCustomDimensions(
        clamp(Math.round(capped.w), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM),
        clamp(Math.round(capped.h), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM)
      );
    };
    if (nextId === ORIGINAL_PRESET) {
      if (exportMode === "platform") setExportMode("max");
      if (exportMode === "custom" && customValid) {
        const next = customDimsForAspect(W / H);
        setCustomW(String(next.w));
        setCustomH(String(next.h));
      }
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
      setExportMode("custom");
      setCrop(fitCropToAspect(W, H, nextW / nextH));
      return;
    }
    const nextPreset = presetById(nextId);
    if (!nextPreset) return;
    if (exportMode === "custom" && customValid) {
      // Keep the user's custom export quality/size mode selected; adapt the
      // custom dimensions to the new crop ratio instead of dropping back to
      // Max quality.
      const next = customDimsForAspect(nextPreset.w / nextPreset.h);
      setCustomW(String(next.w));
      setCustomH(String(next.h));
    } else {
      setCustomW(String(nextPreset.w));
      setCustomH(String(nextPreset.h));
      setExportMode(
        cropOnly || exportMode !== "platform" ? "max" : "platform"
      );
    }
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
    setCrop(fitCropToAspect(W, H, w / h));
  };

  const chooseExportMode = (mode) => {
    if (mode === "platform") {
      if (!preset) return;
      setExportMode("platform");
      return;
    }
    if (mode === "custom") {
      const baseW = Number.isFinite(targetW) ? targetW : W;
      const baseH = Number.isFinite(targetH) ? targetH : H;
      const capped = capCustomDimensions(
        clamp(Math.round(baseW), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM),
        clamp(Math.round(baseH), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM)
      );
      setPresetId(CUSTOM_PRESET);
      setCustomW(String(capped.w));
      setCustomH(String(capped.h));
      setExportMode("custom");
      setCrop(fitCropToAspect(W, H, capped.w / capped.h));
      return;
    }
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

  const startBrandDrag = (e) => {
    if (!stageRef.current || !wmActive) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startCfg = watermarkCfg;
    const clampAxis = (value, footprint) => {
      if (!footprint || footprint <= 0) return clamp(value, 0, 1);
      if (footprint >= 1) return 0.5;
      const half = footprint / 2;
      return clamp(value, half, 1 - half);
    };
    const footX = brandingLayoutPct?.aabbW || brandingLayoutPct?.boxW || 0;
    const footY = brandingLayoutPct?.aabbH || brandingLayoutPct?.boxH || 0;
    const onMove = (ev) => {
      if (ev.cancelable) ev.preventDefault();
      let nx = clampAxis(startCfg.x + (ev.clientX - startX) / rect.width, footX);
      let ny = clampAxis(startCfg.y + (ev.clientY - startY) / rect.height, footY);
      if (!ev.altKey) {
        const gx = nearestWatermarkGuide(nx, 0.022);
        const gy = nearestWatermarkGuide(ny, 0.022);
        if (gx !== null) nx = gx;
        if (gy !== null) ny = gy;
      }
      setWatermarkCfg((prev) =>
        normalizeWatermarkConfig({ ...prev, x: round4(nx), y: round4(ny) })
      );
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      setBrandDragging(false);
    };
    setBrandDragging(true);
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
    setZoom(1);
    setTilt(0);
    setPresetId(ORIGINAL_PRESET);
    setExportMode("max");
    setCustomW(String(Math.min(W, MAX_CUSTOM_DIM)));
    setCustomH(String(Math.min(H, MAX_CUSTOM_DIM)));
    setCrop({ ...FULL_CROP });
    setLocalError("");
  };

  const handleLogoFile = async (file) => {
    setLogoState((prev) => ({ ...prev, loading: true, error: "" }));
    try {
      if (user) {
        const result = await uploadBrandingLogo(file);
        if (logoObjectUrlRef.current) URL.revokeObjectURL(logoObjectUrlRef.current);
        logoObjectUrlRef.current = result.dataUrl;
        if (logoObjectUrlRef.current) {
          // uploaded prepared dataUrl is a blob URL owned by the helper; keep it.
        }
        const img = await loadImageFromUrl(result.dataUrl);
        setLogoState({
          url: result.dataUrl,
          image: img,
          pngBase64: result.pngBase64,
          loading: false,
          error: "",
        });
        if (result.user && typeof onUserUpdated === "function") onUserUpdated(result.user);
        if (result.user) {
          try {
            const profile = await saveBrandingProfile({
              ...watermarkCfg,
              logo: true,
              mark: false,
              enabled: watermarkCfg.enabled,
            });
            if (profile?.user && typeof onUserUpdated === "function") {
              onUserUpdated(profile.user);
            }
          } catch {
            // Logo itself is already saved; profile config will retry on save/download.
          }
        }
      } else {
        const result = await prepareLogoSvgFile(file);
        const img = await loadImageFromUrl(result.dataUrl);
        setLogoState({
          url: result.dataUrl,
          image: img,
          pngBase64: result.pngBase64,
          loading: false,
          error: "",
        });
      }
      setWatermarkCfg((prev) =>
        normalizeWatermarkConfig({ ...prev, logo: true, mark: false })
      );
    } catch (err) {
      setLogoState((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || "Could not use that SVG logo.",
      }));
    }
  };

  const persistBrandingProfile = async () => {
    if (!user || !allowBranding || !showWatermarkTab) return;
    try {
      const data = await saveBrandingProfile({
        ...watermarkCfg,
        case: "original",
        mark: false,
      });
      if (data?.user && typeof onUserUpdated === "function") onUserUpdated(data.user);
    } catch {
      // Saving the profile is best-effort and never blocks the image download.
    }
  };

  const buildEdit = () => ({
    rotation: cropOnly ? 0 : rotation,
    zoom: cropOnly ? 1 : zoom,
    tilt: cropOnly ? 0 : tilt,
    crop,
    presetId,
    exportMode: cropOnly ? "max" : exportMode,
    outW: targetW,
    outH: targetH,
    customW: String(targetW),
    customH: String(targetH),
    label,
    watermark: showWatermarkTab ? normalizeWatermarkConfig(watermarkCfg) : null,
    logoPngBase64: logoState.pngBase64 || null,
    logoUrl: logoState.url || "",
  });

  const handleApply = () => {
    if (!canApply || busy) return;
    onApply?.(buildEdit());
  };

  const handleSave = async () => {
    if (!canApply || busy || !onSave) return;
    setSavingLocal(true);
    setLocalError("");
    try {
      await persistBrandingProfile();
      await onSave(buildEdit());
    } catch (err) {
      setLocalError(err?.message || "Could not save this edit.");
    } finally {
      setSavingLocal(false);
    }
  };

  const handleDownload = async () => {
    if (!canApply || busy || !onDownload) return;
    setDownloadingLocal(true);
    setLocalError("");
    try {
      await persistBrandingProfile();
      const info = await onDownload(buildEdit());
      setSuccessInfo(
        info && typeof info === "object"
          ? info
          : {
              filename: "8image-edited.png",
              width: targetW,
              height: targetH,
              size: 0,
            }
      );
    } catch (err) {
      setLocalError(err?.message || "Could not download the edited image.");
    } finally {
      setDownloadingLocal(false);
    }
  };

  const modalTitle = title || (cropOnly ? "Crop image" : "Editing mode");
  const modalSubtitle =
    subtitle ||
    (cropOnly
      ? "Crop this image — everything else stays untouched."
      : "Crop, resize, adjust and brand your image in one place. Everything is non-destructive.");
  const primaryActionLabel = applyLabel || (cropOnly ? "Apply crop" : "Apply changes");
  const hasAsyncActions = !!(onSave || onDownload);

  // Applying-progress display (used by admin/public server-baked copy flows).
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
  // Preparing/baking phase is time-averaged: it eases toward ~80% and never
  // hits 100% before the real download bytes start arriving.
  const prepEstimateMs = Number(applyingProgress?.estimateMs) || 6500;
  const prepEstimateSec = Math.max(1, prepEstimateMs / 1000);
  const prepPercent =
    progressElapsed <= prepEstimateSec
      ? Math.min(
          84,
          Math.round(6 + 78 * (1 - Math.exp(-progressElapsed / prepEstimateSec)))
        )
      : Math.min(
          96,
          Math.round(
            84 +
              12 *
                (1 -
                  Math.exp(
                    -(progressElapsed - prepEstimateSec) / (prepEstimateSec * 1.5)
                  ))
          )
        );
  const progressPreparing = progressPhase === "preparing";
  const progressDownloading = progressPhase === "downloading";
  const progressFinishing = progressPhase === "finishing";
  const progressDeterminate = progressDownloading && progressHasTotal;
  const progressHeading = progressDownloading
    ? "Downloading edited image"
    : progressFinishing
    ? "Starting download"
    : applyingProgressLabel;
  const progressDetail = progressDownloading
    ? progressHasTotal
      ? `${progressPercent}% · ${formatBytes(progressLoaded) || "0 B"} / ${formatBytes(progressTotal)}`
      : formatBytes(progressLoaded)
    : progressFinishing
    ? ""
    : progressPreparing
    ? `${prepPercent}% · ${progressElapsed}s`
    : `${progressElapsed}s`;
  const progressBarValue = progressDeterminate
    ? progressPercent
    : progressFinishing
    ? 100
    : prepPercent;
  const applyButtonLabel = progressActive
    ? progressDownloading
      ? progressHasTotal
        ? `Downloading… ${progressPercent}%`
        : "Downloading…"
      : progressFinishing
      ? "Starting download…"
      : applyingLabel
    : applying
    ? applyingLabel
    : primaryActionLabel;

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[85] flex flex-col bg-[#080809]"
      role="dialog"
      aria-modal="true"
      aria-label="Edit and crop image"
      onClick={() => {
        if (!dragging && !brandDragging && !busy) onCancel?.();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0b0b0c]"
      >
        {successInfo ? (
          <div
            data-testid="editor-success"
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-5 py-8 text-center"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Download complete
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                {successInfo.filename
                  ? "Your edited image is saved and ready to share."
                  : "Your image is ready."}
              </p>
              <div className="mx-auto mt-3 w-full max-w-md rounded-xl border border-border/70 bg-black/40 px-4 py-3 text-xs text-muted-foreground">
                <p className="truncate font-medium text-foreground">
                  {successInfo.filename || "8image-edited.png"}
                </p>
                <p className="mt-1 font-display tabular-nums">
                  {successInfo.width && successInfo.height
                    ? `${successInfo.width} × ${successInfo.height} px`
                    : targetW && targetH
                    ? `${targetW} × ${targetH} px`
                    : ""}
                  {successInfo.size ? ` · ${formatBytes(successInfo.size)}` : ""}
                </p>
              </div>
            </div>
            <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row sm:justify-center">
              <Button
                type="button"
                onClick={() => {
                  if (successInfo.onDone) successInfo.onDone();
                  else onCancel?.();
                }}
                className="min-h-11"
              >
                Done
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSuccessInfo(null)}
                className="min-h-11"
              >
                Keep editing
              </Button>
              {onSuccessSubmit && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSuccessInfo(null);
                    onSuccessSubmit();
                  }}
                  className="min-h-11"
                >
                  <Sparkles className="h-4 w-4" />
                  {successSubmitLabel}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 px-3 py-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] sm:px-5 sm:py-3">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  <Crop className="h-4 w-4 shrink-0 text-orange-400" />
                  {modalTitle}
                </h2>
                <p className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">
                  {modalSubtitle}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  data-testid="editor-target-dims"
                  className="hidden font-display text-xs font-medium tabular-nums text-orange-300 sm:inline"
                >
                  {formatDims(targetW, targetH)}
                </span>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={onCancel}
                  disabled={busy}
                  aria-label="Close editor"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Main workflow tabs */}
            <div
              role="tablist"
              aria-label="Editing steps"
              className="flex shrink-0 gap-1 overflow-x-auto border-b border-border/70 bg-black/40 px-2 py-1.5 sm:px-4"
            >
              {tabs.map((tab, index) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`editor-tab-${tab.id}`}
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id === "size" && presetId === ORIGINAL_PRESET) {
                        // keep full image unless user picks a size; no-op
                      }
                    }}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40",
                      active
                        ? "bg-orange-500/15 text-orange-300"
                        : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                    )}
                  >
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-current/30 text-[10px] font-semibold">
                      {index + 1}
                    </span>
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
              <span className="ml-auto hidden items-center self-center pr-2 font-display text-[10px] uppercase tracking-[0.16em] text-muted-foreground lg:inline-flex">
                Non-destructive · original stays clean
              </span>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(410px,520px)] xl:grid-cols-[minmax(0,1fr)_minmax(440px,580px)]">
              {/* Preview stage: fixed at the top on phones, full remaining width on desktop */}
              <div className="flex shrink-0 items-center justify-center overflow-hidden bg-black/70 p-2 [--stage-h:34dvh] sm:p-4 sm:[--stage-h:42dvh] lg:min-h-0 lg:flex-1 lg:p-5 lg:[--stage-h:calc(100dvh-190px)]">
                <div
                  className="w-full"
                  style={{ maxWidth: `calc(var(--stage-h) * ${currentStageAspect})` }}
                >
                  <div
                    ref={stageRef}
                    data-testid="editor-stage"
                    className="relative w-full touch-none select-none overflow-hidden rounded-md bg-black"
                    style={{ aspectRatio: `${currentStageAspect}` }}
                  >
                    {showCropOverlay ? (
                      <>
                        {stagePreviewUrl && (
                          <img
                            src={stagePreviewUrl}
                            alt="Edited preview"
                            draggable={false}
                            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                          />
                        )}
                        <div
                          data-testid="editor-crop"
                          role="group"
                          tabIndex={cropLocked ? -1 : 0}
                          aria-label={
                            cropLocked
                              ? "Crop frame locked while adjusting — change it in Crop & ratio"
                              : "Crop frame — drag to move, arrow keys to move, Alt+arrow keys to resize"
                          }
                          onKeyDown={cropLocked ? undefined : handleCropKeyDown}
                          className={cn(
                            "absolute touch-none border-2 border-orange-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.64)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300",
                            cropLocked
                              ? "pointer-events-none cursor-default"
                              : dragging
                              ? "cursor-grabbing"
                              : "cursor-move"
                          )}
                          style={{
                            left: `${crop.x * 100}%`,
                            top: `${crop.y * 100}%`,
                            width: `${crop.w * 100}%`,
                            height: `${crop.h * 100}%`,
                          }}
                          onPointerDown={
                            cropLocked ? undefined : (e) => startDrag(e, "move")
                          }
                        >
                          <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/20" />
                          <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/20" />
                          <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/20" />
                          <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/20" />
                          {!cropLocked &&
                            ["nw", "ne", "sw", "se"].map((pos) => (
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
                      </>
                    ) : (
                      <>
                        {outputPreviewUrl && (
                          <img
                            src={outputPreviewUrl}
                            alt="Edited output preview"
                            draggable={false}
                            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                          />
                        )}
                        {activeTab === "branding" && wmActive && (
                          <>
                            <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5]">
                              {[1 / 3, 0.5, 2 / 3].map((guide) => (
                                <span
                                  key={`v-${guide}`}
                                  className="absolute top-0 h-full w-px -translate-x-1/2 bg-white/15"
                                  style={{ left: `${guide * 100}%` }}
                                />
                              ))}
                              {[1 / 3, 0.5, 2 / 3].map((guide) => (
                                <span
                                  key={`h-${guide}`}
                                  className="absolute left-0 h-px w-full -translate-y-1/2 bg-white/15"
                                  style={{ top: `${guide * 100}%` }}
                                />
                              ))}
                            </div>
                            <div
                              role="group"
                              tabIndex={0}
                              aria-label="Branding overlay — drag to move"
                              onPointerDown={startBrandDrag}
                              className={cn(
                                "absolute z-20 cursor-grab touch-none rounded border border-dashed border-orange-400/80 bg-orange-500/[0.06] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-orange-400",
                                brandDragging && "cursor-grabbing bg-orange-500/15"
                              )}
                              style={{
                                left: `${watermarkCfg.x * 100}%`,
                                top: `${watermarkCfg.y * 100}%`,
                                width: `${brandingHitPct.w}%`,
                                height: `${brandingHitPct.h}%`,
                                transform: `translate(-50%, -50%) rotate(${watermarkCfg.rotation || 0}deg)`,
                              }}
                            />
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Controls: independently scrollable on phones and desktop */}
              <div className="min-h-0 flex-1 overflow-y-auto border-t border-border/70 p-3 pb-6 sm:p-5 lg:border-l lg:border-t-0">
                {(errorMessage || localError) && (
                  <div
                    role="alert"
                    className="mb-3 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="flex-1">{errorMessage || localError}</span>
                  </div>
                )}

                {activeTab === "crop" && (
                  <div className="space-y-4" data-testid="editor-panel-crop">
                    <section>
                      <label
                        htmlFor="editor-preset"
                        className="mb-1.5 block font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
                      >
                        Platform / crop ratio
                      </label>
                      <select
                        id="editor-preset"
                        data-testid="editor-preset"
                        value={presetId}
                        onChange={(e) => applyPreset(e.target.value)}
                        disabled={busy}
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
                        {!cropOnly && <option value={CUSTOM_PRESET}>Custom size…</option>}
                      </select>
                      {presetId === CUSTOM_PRESET && !cropOnly && (
                        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                          Set the exact custom width and height in{" "}
                          <button
                            type="button"
                            className="font-medium text-orange-300 underline underline-offset-2"
                            onClick={() => setActiveTab("size")}
                          >
                            Export size
                          </button>
                          .
                        </p>
                      )}
                    </section>
                    <p className="flex items-start gap-1.5 rounded-xl border border-border/60 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                      <Move className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" />
                      <span>
                        {cropOnly
                          ? cropHint ||
                            "Drag the orange frame or a corner to choose the framing. The rest of the image stays untouched."
                          : "Drag the orange frame to move the crop, or drag a corner to resize it while keeping the chosen ratio."}
                      </span>
                    </p>
                  </div>
                )}

                {activeTab === "size" && !cropOnly && (
                  <div className="space-y-4" data-testid="editor-panel-size">
                    <div>
                      <p className="mb-1.5 font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                        Export size
                      </p>
                      <div role="group" aria-label="Export size" className="grid grid-cols-3 gap-1.5">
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
                              disabled={disabled || busy}
                              title={
                                disabled
                                  ? "Pick a platform preset in Crop & ratio first."
                                  : option.id === "max"
                                  ? "Keep the full native resolution of the crop."
                                  : option.id === "platform"
                                  ? `Downscale to ${preset?.label || "platform"} upload size (${preset?.w || ""} × ${preset?.h || ""} px).`
                                  : "Set your own output width and height."
                              }
                              onClick={() => chooseExportMode(option.id)}
                              className={cn(
                                "min-h-11 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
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
                      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                        {exportMode === "max"
                          ? "Keeps the full cropped resolution — no downscaling."
                          : exportMode === "platform"
                          ? `Downscales to ${preset?.label || "platform"} upload size (${preset?.w} × ${preset?.h} px).`
                          : "Uses the custom width and height below."}
                      </p>
                    </div>
                    {exportMode === "custom" && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label htmlFor="editor-custom-w" className="mb-1 block text-[11px] text-muted-foreground">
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
                            disabled={busy}
                            className={NUMBER_INPUT}
                          />
                        </div>
                        <div>
                          <label htmlFor="editor-custom-h" className="mb-1 block text-[11px] text-muted-foreground">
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
                            disabled={busy}
                            className={NUMBER_INPUT}
                          />
                        </div>
                        {!customValid && (
                          <p className="col-span-2 text-[11px] text-red-300">
                            Enter whole numbers between {MIN_CUSTOM_DIM} and {MAX_CUSTOM_DIM} px.
                          </p>
                        )}
                      </div>
                    )}
                    <div className="rounded-xl border border-border/60 bg-black/30 p-3">
                      <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                        Output
                      </p>
                      <p className="mt-1 font-display text-lg font-semibold tabular-nums text-orange-300">
                        {targetW} × {targetH} px
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        PNG is lossless. The smallest size is forced to 64 px and the largest to{" "}
                        {MAX_CUSTOM_DIM} px.
                      </p>
                    </div>
                  </div>
                )}

                {activeTab === "adjust" && !cropOnly && (
                  <div className="space-y-4" data-testid="editor-panel-adjust">
                    <section>
                      <div className="mb-1 flex items-center justify-between gap-2">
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
                        disabled={busy}
                        className="h-2 w-full cursor-pointer accent-orange-500"
                      />
                      <div className="mt-2 flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => rotateBy(-90)}
                          disabled={busy}
                          className="min-h-11 flex-1"
                          aria-label="Rotate left 90 degrees"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> -90°
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setRotation(0)}
                          disabled={busy}
                          className="min-h-11 flex-1"
                          aria-label="Reset rotation"
                        >
                          <Undo2 className="h-3.5 w-3.5" /> 0°
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => rotateBy(90)}
                          disabled={busy}
                          className="min-h-11 flex-1"
                          aria-label="Rotate right 90 degrees"
                        >
                          +90° <RotateCw className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </section>

                    <section className="border-t border-border/60 pt-3">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="editor-zoom"
                          className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
                        >
                          Zoom
                        </label>
                        <span className="font-display text-xs font-semibold tabular-nums text-orange-300">
                          {zoom <= 1.001 ? "Auto fill" : `${zoom.toFixed(2)}×`}
                        </span>
                      </div>
                      <input
                        id="editor-zoom"
                        data-testid="editor-zoom"
                        type="range"
                        min="1"
                        max="3"
                        step="0.01"
                        value={zoom}
                        onChange={(e) => setZoom(Math.max(1, Number(e.target.value)))}
                        disabled={busy}
                        className="h-2 w-full cursor-pointer accent-orange-500"
                      />
                      <div className="mt-1 flex justify-between font-display text-[9px] text-muted-foreground/70">
                        <span>1×</span>
                        <span>1.5×</span>
                        <span>2×</span>
                        <span>3×</span>
                      </div>
                    </section>

                    <section className="border-t border-border/60 pt-3">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="editor-tilt"
                          className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
                        >
                          Lean forward / back
                        </label>
                        <span className="font-display text-xs font-semibold tabular-nums text-orange-300">
                          {tilt === 0 ? "0°" : `${tilt > 0 ? "+" : ""}${Math.round(tilt)}°`}
                        </span>
                      </div>
                      <input
                        id="editor-tilt"
                        data-testid="editor-tilt"
                        type="range"
                        min="-30"
                        max="30"
                        step="1"
                        value={tilt}
                        onChange={(e) => setTilt(Number(e.target.value))}
                        disabled={busy}
                        className="h-2 w-full cursor-pointer accent-orange-500"
                      />
                      <div className="mt-1 flex justify-between font-display text-[9px] text-muted-foreground/70">
                        <span>Lean back</span>
                        <span>Straight</span>
                        <span>Lean forward</span>
                      </div>
                      <div className="mt-3 flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setTilt((v) => clamp(v - 5, -30, 30))}
                          disabled={busy}
                          className="min-h-11 flex-1"
                        >
                          Lean back
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setTilt(0)}
                          disabled={busy}
                          className="min-h-11 flex-1"
                        >
                          0°
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setTilt((v) => clamp(v + 5, -30, 30))}
                          disabled={busy}
                          className="min-h-11 flex-1"
                        >
                          Lean forward
                        </Button>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                        A natural perspective tilt. The image auto-zooms to fill the frame at every
                        angle, so no black corners are ever added.
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground/80">
                        The crop from Crop &amp; ratio stays locked here; rotation, zoom and lean
                        carry through to Branding and the export.
                      </p>
                    </section>

                    <p className="flex items-start gap-1.5 rounded-xl border border-border/60 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" />
                      <span>
                        Rotation, zoom and lean are stored as editable settings — the original
                        pixels are never overwritten, so you can always come back and change them.
                      </span>
                    </p>
                  </div>
                )}

                {activeTab === "branding" && showWatermarkTab && (
                  <BrandingPanel
                    cfg={watermarkCfg}
                    onChange={updateWatermark}
                    busy={busy}
                    logoUrl={logoState.url}
                    logoImage={logoState.image}
                    logoBusy={logoState.loading}
                    logoError={logoState.error}
                    onLogoFile={handleLogoFile}
                    layoutPct={brandingLayoutPct}
                    signedIn={!!user || signedIn}
                  />
                )}
              </div>
            </div>

            {progressActive && (
              <div
                data-testid="editor-progress"
                className="shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5"
              >
                <ProgressBar
                  value={progressBarValue}
                  label={progressHeading}
                  detail={progressDetail}
                  size="md"
                />
                <div className="h-2" />
              </div>
            )}
            {!progressActive && (savingLocal || downloadingLocal) && (
              <div className="shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5">
                <BusyProgress
                  active
                  label={downloadingLocal ? "Preparing edited image" : "Saving your edit"}
                  estimateMs={downloadingLocal ? 4200 : 1800}
                  size="md"
                />
                <div className="h-2" />
              </div>
            )}

            {/* Sticky action bar */}
            <div
              className={cn(
                "flex shrink-0 items-center gap-2 bg-[#0b0b0c] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3",
                !progressActive && "border-t border-border/70"
              )}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                disabled={busy}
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
                disabled={busy}
                className="min-h-11 px-3"
              >
                Cancel
              </Button>

              {hasAsyncActions ? (
                <>
                  {onSave && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="editor-save"
                      onClick={handleSave}
                      disabled={!canApply || busy}
                      className="ml-auto min-h-11 px-3"
                    >
                      {savingLocal ? (
                        <InlineProgress active estimateMs={1800} />
                      ) : (
                        <Check className="h-4 w-4" />
                      )}
                      <span className="truncate">Save</span>
                    </Button>
                  )}
                  {onDownload && (
                    <Button
                      type="button"
                      data-testid="editor-download"
                      onClick={handleDownload}
                      disabled={!canApply || busy}
                      className={cn(
                        "min-h-11 min-w-0 flex-1 px-3 sm:flex-none",
                        !onSave && "ml-auto"
                      )}
                    >
                      {downloadingLocal ? (
                        <InlineProgress active estimateMs={4200} />
                      ) : (
                        <Maximize2 className="h-4 w-4" />
                      )}
                      <span className="truncate">
                        {downloadingLocal
                          ? "Preparing…"
                          : cropOnly
                          ? "Download"
                          : "Download edited PNG"}
                      </span>
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  type="button"
                  data-testid="editor-apply"
                  onClick={handleApply}
                  disabled={!canApply || busy}
                  className="ml-auto min-h-11 min-w-0 flex-1 px-3 sm:flex-none"
                >
                  {applying ? (
                    <>
                      <InlineProgress active estimateMs={2800} />
                      {applyButtonLabel}
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" />
                      <span className="truncate">{primaryActionLabel}</span>
                    </>
                  )}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
