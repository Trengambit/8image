import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Crop,
  Expand,
  Info,
  Maximize2,
  Minimize2,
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
import { TouchRange } from "@/components/ui/TouchRange";
import { BrandingPanel } from "@/components/BrandingPanel";
import { BusyProgress, InlineProgress, ProgressBar } from "@/components/ProgressBar";
import { formatBytes } from "@/lib/api";
import { getFocusable } from "@/lib/dialogA11y";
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
  clampWatermarkPosition,
  computeWatermarkLayout,
  ensureWatermarkFont,
  normalizeWatermarkConfig,
  snapWatermarkPosition,
  watermarkLayoutPct,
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

function isMobileViewport() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 1023px)").matches
  );
}

function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  if (target.getAttribute?.("role") === "textbox") return true;
  try {
    return !!target.closest?.("[contenteditable]");
  } catch {
    return false;
  }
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
  const [immersive, setImmersive] = useState(false);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [stageBox, setStageBox] = useState({ w: 0, h: 0 });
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
  const stageAreaRef = useRef(null);
  const stagePointerStartRef = useRef(null);
  const immersiveRef = useRef(false);
  const valueRef = useRef(value);
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const dragCleanupRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const logoObjectUrlRef = useRef("");
  const editorId = useId().replace(/:/g, "");
  const tabElementId = (id) => `${editorId}-tab-${id}`;
  const tabPanelId = `${editorId}-tabpanel`;
  valueRef.current = value;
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
        { id: "crop", label: "Crop & ratio", shortLabel: "Crop", icon: Crop },
        ...(showWatermarkTab
          ? [{ id: "branding", label: "Branding", shortLabel: "Brand", icon: Stamp }]
          : []),
      ];
    }
    return [
      { id: "size", label: "Export size", shortLabel: "Size", icon: Scaling },
      { id: "crop", label: "Crop & ratio", shortLabel: "Crop", icon: Crop },
      { id: "adjust", label: "Adjust", shortLabel: "Adjust", icon: SlidersHorizontal },
      ...(showWatermarkTab
        ? [{ id: "branding", label: "Branding", shortLabel: "Brand", icon: Stamp }]
        : []),
    ];
  }, [cropOnly, showWatermarkTab]);

  // Load the applied edit (or defaults) whenever the modal opens.
  useEffect(() => {
    if (!open || !image) return;
    const W = sourceWidth || image.naturalWidth || image.width;
    const H = sourceHeight || image.naturalHeight || image.height;
    // Read the latest `value` only when (re)opening. The parent can refresh
    // `edit` in place after a download/save; treating that as a new initial
    // value would reset the active tab and fullscreen preview right before
    // "Keep editing" returns the user to the editor.
    const current = valueRef.current || {};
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
    setImmersive(false);
    setSheetCollapsed(false);
    stagePointerStartRef.current = null;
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
    // `value` is intentionally not a dependency: it is read through valueRef
    // on open so in-place edit refreshes do not discard editor UI state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, image, sourceWidth, sourceHeight, cropOnly, promoConfig, user?.id]);

  // Downscaled working image for fast live previews (full-resolution exports
  // are rendered server-side or from the master when available).
  useEffect(() => {
    if (!open || !image) {
      setPreviewSource(null);
      return;
    }
    setPreviewSource(makePreviewSource(image, 1800));
  }, [open, image]);

  // Fit the stage to the exact space left by the header, bottom tabs and
  // controls sheet (mobile) or the side panel (desktop).
  useEffect(() => {
    if (!open) return undefined;
    const el = stageAreaRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(0, Math.round(rect.width));
      const h = Math.max(0, Math.round(rect.height));
      setStageBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, [open, successInfo, immersive]);

  useEffect(() => {
    immersiveRef.current = immersive;
  }, [immersive]);

  // Keep open/close effects (focus trap, Escape, body scroll lock).
  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = typeof document !== "undefined" ? document.activeElement : null;
    const focusTimer = setTimeout(() => {
      try {
        const root = dialogRef.current;
        const active = document.activeElement;
        // Only set the initial focus when focus is not already inside the
        // dialog. A user (or test) can focus a tab before this zero-timeout
        // fires on a slow device; stealing it back to the close button would
        // break keyboard tab navigation.
        if (root && active && active !== root && root.contains(active)) return;
        closeButtonRef.current?.focus?.();
      } catch {
        // best-effort
      }
    }, 0);
    const onKey = (e) => {
      if (e.key === "Escape") {
        // Let text fields, selects and contenteditable regions handle Escape
        // themselves (e.g. closing a picker) instead of closing the editor.
        if (isEditableTarget(e.target)) return;
        if (immersiveRef.current) {
          setImmersive(false);
        } else {
          onCancelRef.current?.();
        }
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = getFocusable(root);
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
  let stageFitW = 0;
  let stageFitH = 0;
  if (stageBox.w > 0 && stageBox.h > 0) {
    const availW = Math.max(0, stageBox.w);
    const availH = Math.max(0, stageBox.h);
    if (availW / Math.max(1, availH) > currentStageAspect) {
      stageFitH = availH;
      stageFitW = availH * currentStageAspect;
    } else {
      stageFitW = availW;
      stageFitH = availW / currentStageAspect;
    }
  }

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
              const layoutPct = watermarkLayoutPct(layout, canvas.width, canvas.height);
              setBrandingHitPct({
                w: Math.max(1, (layoutPct?.inkRight - layoutPct?.inkLeft) * 100 || 30),
                h: Math.max(1, (layoutPct?.inkBottom - layoutPct?.inkTop) * 100 || 12),
              });
              setBrandingLayoutPct(layoutPct);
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

  // Keep the branding centre valid after layout-affecting changes (rotation,
  // scale, text, outline, background): the rotated *visible* bounds must never
  // leave the image. Runs once the preview layout for the new settings arrives.
  useEffect(() => {
    if (!open || !wmActive || !brandingLayoutPct) return;
    const next = clampWatermarkPosition(
      brandingLayoutPct,
      watermarkCfg.x,
      watermarkCfg.y,
      watermarkCfg.rotation
    );
    if (next.x !== watermarkCfg.x || next.y !== watermarkCfg.y) {
      setWatermarkCfg((prev) => ({ ...prev, x: next.x, y: next.y }));
    }
  }, [
    open,
    wmActive,
    brandingLayoutPct,
    watermarkCfg.x,
    watermarkCfg.y,
    watermarkCfg.rotation,
  ]);

  if (!open || !image) return null;

  const updateWatermark = (next) => {
    const normalized = normalizeWatermarkConfig({
      ...next,
      case: "original",
    });
    // Clamp against the current visible bounds synchronously (rotation only
    // changes the AABB, so the unrotated ink bounds stay valid); the effect
    // above re-clamps after text/scale/style changes arrive from the preview.
    const clamped = clampWatermarkPosition(
      brandingLayoutPct,
      normalized.x,
      normalized.y,
      normalized.rotation
    );
    setWatermarkCfg({ ...normalized, x: clamped.x, y: clamped.y });
  };

  // Tight overlay around the *visible* branding (glyphs + logo/mark + outline,
  // or the visible background box): the dashed box and its drag hit area no
  // longer include invisible padding, and they rotate with the branding.
  const brandOverlayStyle = (() => {
    const bounds = brandingLayoutPct;
    if (
      bounds &&
      [bounds.inkLeft, bounds.inkRight, bounds.inkTop, bounds.inkBottom].every(Number.isFinite)
    ) {
      const rad = ((watermarkCfg.rotation || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const aspect = Number.isFinite(bounds.aspect) && bounds.aspect > 0 ? bounds.aspect : 1;
      const offsetX = (bounds.inkLeft + bounds.inkRight) / 2;
      const offsetY = (bounds.inkTop + bounds.inkBottom) / 2;
      return {
        left: `${(watermarkCfg.x + offsetX * cos - (offsetY / aspect) * sin) * 100}%`,
        top: `${(watermarkCfg.y + offsetX * aspect * sin + offsetY * cos) * 100}%`,
        width: `${Math.max(0.5, (bounds.inkRight - bounds.inkLeft) * 100)}%`,
        height: `${Math.max(0.5, (bounds.inkBottom - bounds.inkTop) * 100)}%`,
        transform: `translate(-50%, -50%) rotate(${watermarkCfg.rotation || 0}deg)`,
      };
    }
    return {
      left: `${watermarkCfg.x * 100}%`,
      top: `${watermarkCfg.y * 100}%`,
      width: `${brandingHitPct.w}%`,
      height: `${brandingHitPct.h}%`,
      transform: `translate(-50%, -50%) rotate(${watermarkCfg.rotation || 0}deg)`,
    };
  })();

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
    let moved = false;
    const onMove = (ev) => {
      if (ev.cancelable) ev.preventDefault();
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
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
    const cleanup = (ev) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      dragCleanupRef.current = null;
      setDragging(false);
      if (
        action === "move" &&
        !moved &&
        ev &&
        ev.type === "pointerup" &&
        isMobileViewport() &&
        !busy
      ) {
        setImmersive((value) => !value);
      }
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
    let moved = false;
    const onMove = (ev) => {
      if (ev.cancelable) ev.preventDefault();
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
      // Clamp against the rotated visible ink bounds; invisible padding never
      // stops the branding at the image edge, and it can never leave the image.
      const next = snapWatermarkPosition(
        brandingLayoutPct,
        startCfg.x + (ev.clientX - startX) / rect.width,
        startCfg.y + (ev.clientY - startY) / rect.height,
        startCfg.rotation || 0,
        { snapX: !ev.altKey, snapY: !ev.altKey, threshold: 0.022 }
      );
      setWatermarkCfg((prev) =>
        normalizeWatermarkConfig({ ...prev, x: next.x, y: next.y })
      );
    };
    const cleanup = (ev) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
      setBrandDragging(false);
      if (
        !moved &&
        ev &&
        ev.type === "pointerup" &&
        isMobileViewport() &&
        !busy
      ) {
        setImmersive((value) => !value);
      }
    };
    if (dragCleanupRef.current) dragCleanupRef.current();
    dragCleanupRef.current = cleanup;
    setBrandDragging(true);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const handleBrandKeyDown = (e) => {
    if (!wmActive) return;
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
    setWatermarkCfg((prev) => {
      const next = snapWatermarkPosition(
        brandingLayoutPct,
        Number(prev.x || 0) + dx,
        Number(prev.y || 0) + dy,
        prev.rotation || 0,
        { snapX: !e.altKey, snapY: !e.altKey, threshold: 0.022 }
      );
      return normalizeWatermarkConfig({ ...prev, x: next.x, y: next.y });
    });
  };

  const handleStagePointerDown = (e) => {
    if (!isMobileViewport()) return;
    stagePointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleStageClick = (e) => {
    const start = stagePointerStartRef.current;
    stagePointerStartRef.current = null;
    if (!start || !isMobileViewport() || busy) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
    setImmersive((value) => !value);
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

  // WAI-ARIA tabs keyboard support: roving tabindex + arrow/Home/End.
  const handleTabListKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;
    const current = target.closest('[role="tab"]');
    if (!current || !event.currentTarget.contains(current)) return;
    const currentId = current.getAttribute("data-tab-id");
    const index = tabs.findIndex((tab) => tab.id === currentId);
    if (index < 0) return;
    let nextIndex = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const next = tabs[nextIndex];
    setActiveTab(next.id);
    setSheetCollapsed(false);
    document.getElementById(tabElementId(next.id))?.focus();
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
  const activeTabMeta = tabs.find((tab) => tab.id === activeTab);
  const activeTabLabel = activeTabMeta?.label || "Controls";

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
        className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0b0b0c]"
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
            <div
              className={cn(
                "order-1 flex shrink-0 items-center gap-2 border-b border-border/70 px-2 py-1.5 pt-[max(0.45rem,env(safe-area-inset-top))] sm:px-5 sm:py-3 lg:order-none lg:gap-3",
                immersive && "hidden"
              )}
            >
              <div className="order-2 min-w-0 flex-1 lg:order-1">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  <Crop className="h-4 w-4 shrink-0 text-orange-400" />
                  <span className="truncate sm:hidden">Edit</span>
                  <span className="hidden truncate sm:inline">{modalTitle}</span>
                </h2>
                <p className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">
                  {modalSubtitle}
                </p>
              </div>
              <span
                data-testid="editor-target-dims"
                className="hidden font-display text-xs font-medium tabular-nums text-orange-300 lg:order-2 lg:inline"
              >
                {formatDims(targetW, targetH)}
              </span>
              <div className="order-3 flex shrink-0 items-center gap-1 sm:gap-1.5 lg:hidden">
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={busy}
                  aria-label="Reset crop"
                  data-testid="editor-reset-mobile"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground disabled:opacity-40"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                {hasAsyncActions ? (
                  <>
                    {onSave && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="editor-save-mobile"
                        aria-label="Save edit"
                        title="Save edit"
                        onClick={handleSave}
                        disabled={!canApply || busy}
                        className="min-h-11 px-2.5"
                      >
                        {savingLocal ? (
                          <InlineProgress active estimateMs={1800} />
                        ) : (
                          <Check className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                    {onDownload && (
                      <Button
                        type="button"
                        data-testid="editor-download-mobile"
                        onClick={handleDownload}
                        disabled={!canApply || busy}
                        className="min-h-11 px-3"
                      >
                        {downloadingLocal ? (
                          <InlineProgress active estimateMs={4200} />
                        ) : (
                          <Maximize2 className="h-4 w-4" />
                        )}
                        <span className="truncate">
                          {downloadingLocal ? "Preparing…" : "Download"}
                        </span>
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    type="button"
                    data-testid="editor-apply-mobile"
                    onClick={handleApply}
                    disabled={!canApply || busy}
                    className="min-h-11 px-3"
                  >
                    {applying ? (
                      <InlineProgress active estimateMs={2800} />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    <span className="truncate">
                      {applying ? applyingLabel : "Apply"}
                    </span>
                  </Button>
                )}
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onCancel}
                disabled={busy}
                aria-label="Close editor"
                className="order-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground disabled:opacity-40 lg:order-4"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Main workflow tabs: bottom rail on phones, top strip on desktop */}
            <div
              role="tablist"
              aria-label="Editing steps"
              aria-orientation="horizontal"
              onKeyDown={handleTabListKeyDown}
              className={cn(
                "order-4 flex shrink-0 gap-1 overflow-x-auto border-t border-border/70 bg-[#0b0b0c] px-1.5 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:order-none lg:border-b lg:border-t-0 lg:bg-black/40 lg:px-4",
                immersive && "hidden"
              )}
            >
              {tabs.map((tab, index) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    id={tabElementId(tab.id)}
                    role="tab"
                    aria-selected={active}
                    aria-controls={tabPanelId}
                    aria-label={tab.label}
                    tabIndex={active ? 0 : -1}
                    data-tab-id={tab.id}
                    data-testid={`editor-tab-${tab.id}`}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setSheetCollapsed(false);
                    }}
                    className={cn(
                      "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 sm:gap-1.5 sm:px-3 sm:text-xs lg:flex-none lg:justify-start",
                      active
                        ? "bg-orange-500/15 text-orange-300"
                        : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                    )}
                  >
                    <span className="hidden h-5 w-5 items-center justify-center rounded-full border border-current/30 text-[10px] font-semibold lg:inline-flex">
                      {index + 1}
                    </span>
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="sm:hidden">{tab.shortLabel}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </button>
                );
              })}
              <span className="ml-auto hidden items-center self-center pr-2 font-display text-[10px] uppercase tracking-[0.16em] text-muted-foreground lg:inline-flex">
                Non-destructive · original stays clean
              </span>
            </div>

            <div className="order-2 flex min-h-0 flex-1 flex-col overflow-hidden lg:order-none lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(410px,520px)] xl:grid-cols-[minmax(0,1fr)_minmax(440px,580px)]">
              {/* Preview stage: takes all remaining space on phones, full panel height on desktop */}
              <div
                className={cn(
                  "flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black/70 p-1 sm:p-3 lg:min-h-0 lg:flex-1 lg:p-5",
                  immersive && "bg-black p-0"
                )}
              >
                <div
                  ref={stageAreaRef}
                  data-testid="editor-stage-area"
                  onPointerDown={handleStagePointerDown}
                  onClick={handleStageClick}
                  className="flex h-full w-full touch-none items-center justify-center overflow-hidden"
                >
                  <div
                    className="relative"
                    style={
                      stageFitW > 0 && stageFitH > 0
                        ? { width: `${stageFitW}px`, height: `${stageFitH}px` }
                        : {
                            width: "100%",
                            aspectRatio: `${currentStageAspect}`,
                            maxHeight: "100%",
                          }
                    }
                  >
                    <div
                      ref={stageRef}
                      data-testid="editor-stage"
                      className={cn(
                        "relative h-full w-full touch-none select-none overflow-hidden bg-black",
                        immersive ? "rounded-none" : "rounded-md"
                      )}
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
                              data-testid="branding-overlay"
                              aria-label="Branding overlay — drag to move, arrow keys to nudge"
                              onPointerDown={startBrandDrag}
                              onKeyDown={handleBrandKeyDown}
                              className={cn(
                                "absolute z-20 cursor-grab touch-none rounded border border-dashed border-orange-400/80 bg-orange-500/[0.06] outline-none transition-colors after:absolute after:-inset-4 after:content-[''] focus-visible:ring-2 focus-visible:ring-orange-400",
                                brandDragging && "cursor-grabbing bg-orange-500/15"
                              )}
                              style={brandOverlayStyle}
                            />
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
              </div>

              {/* Controls: compact collapsible sheet on phones, side panel on desktop */}
              <div
                data-testid="editor-controls"
                className={cn(
                  "min-h-0 border-t border-border/70 lg:min-h-0 lg:flex-1 lg:self-stretch lg:overflow-y-auto lg:border-l lg:border-t-0 lg:p-5",
                  sheetCollapsed
                    ? "shrink-0 lg:max-h-none"
                    : "max-h-[34dvh] overflow-y-auto lg:max-h-none",
                  immersive && "hidden"
                )}
              >
                <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border/50 bg-[#0b0b0c]/95 px-2 py-1 backdrop-blur lg:hidden">
                  <button
                    type="button"
                    data-testid="editor-sheet-toggle"
                    aria-expanded={!sheetCollapsed}
                    aria-label={sheetCollapsed ? "Show editing controls" : "Hide editing controls"}
                    onClick={() => setSheetCollapsed((value) => !value)}
                    className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40"
                  >
                    <span aria-hidden="true" className="h-1 w-7 rounded-full bg-white/25" />
                    <span>{activeTabLabel}</span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 transition-transform",
                        !sheetCollapsed && "rotate-180"
                      )}
                    />
                  </button>
                  <button
                    type="button"
                    data-testid="editor-fullscreen-toggle"
                    aria-label="Open fullscreen preview"
                    onClick={() => setImmersive(true)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40"
                  >
                    <Expand className="h-4 w-4" />
                  </button>
                </div>
                <div
                  role="tabpanel"
                  id={tabPanelId}
                  aria-labelledby={tabElementId(activeTab)}
                  data-testid="editor-tabpanel"
                  className={cn(
                    "p-3 pt-2 pb-5 sm:p-5 sm:pt-3 lg:p-0",
                    sheetCollapsed && "hidden lg:block"
                  )}
                >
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
                      <TouchRange
                        id="editor-rotation"
                        data-testid="editor-rotation"
                        min="-180"
                        max="180"
                        step="1"
                        value={rotation}
                        onChange={(e) => setRotation(Number(e.target.value))}
                        disabled={busy}
                        className="h-11 w-full cursor-pointer touch-pan-y accent-orange-500 lg:h-2"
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
                      <TouchRange
                        id="editor-zoom"
                        data-testid="editor-zoom"
                        min="1"
                        max="3"
                        step="0.01"
                        value={zoom}
                        onChange={(e) => setZoom(Math.max(1, Number(e.target.value)))}
                        disabled={busy}
                        className="h-11 w-full cursor-pointer touch-pan-y accent-orange-500 lg:h-2"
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
                      <TouchRange
                        id="editor-tilt"
                        data-testid="editor-tilt"
                        min="-30"
                        max="30"
                        step="1"
                        value={tilt}
                        onChange={(e) => setTilt(Number(e.target.value))}
                        disabled={busy}
                        className="h-11 w-full cursor-pointer touch-pan-y accent-orange-500 lg:h-2"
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
            </div>

            {progressActive && (
              <div
                data-testid="editor-progress"
                className={cn(
                  "order-3 shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5 lg:order-none",
                  immersive && "hidden"
                )}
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
              <div
                className={cn(
                  "order-3 shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5 lg:order-none",
                  immersive && "hidden"
                )}
              >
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
                "order-5 hidden shrink-0 items-center gap-2 bg-[#0b0b0c] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3 lg:order-none lg:flex",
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

            {immersive && (
              <>
                <button
                  type="button"
                  data-testid="editor-fullscreen-exit"
                  aria-label="Exit fullscreen preview"
                  onClick={(e) => {
                    e.stopPropagation();
                    setImmersive(false);
                  }}
                  className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-30 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                >
                  <Minimize2 className="h-4 w-4" />
                </button>
                <span className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-black/60 px-3 py-1.5 text-[11px] font-medium text-white/80 backdrop-blur">
                  Tap image to exit fullscreen
                </span>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
