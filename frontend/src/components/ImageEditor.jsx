import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Crop,
  Expand,
  Minimize2,
  Move,
  Scaling,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandingPanel } from "@/components/BrandingPanel";
import { AdjustControls } from "@/components/editor/AdjustControls";
import { ActionHelp, ShareHelp } from "@/components/PhotoActions";
import { FinalizePanel } from "@/components/editor/FinalizePanel";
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

const DRAFT_DEBOUNCE_MS = 600;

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

function round1(value) {
  return Math.round(Number(value) * 10) / 10;
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function sameAspect(a, b) {
  const aa = Number(a);
  const bb = Number(b);
  if (!Number.isFinite(aa) || !Number.isFinite(bb) || aa <= 0 || bb <= 0) return false;
  return Math.abs(aa - bb) <= 0.002 * Math.max(aa, bb);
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

/** Track the desktop breakpoint so the tab rail can be vertical beside the stage. */
function useDesktopLayout() {
  const [desktop, setDesktop] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return true;
    }
    return window.matchMedia("(min-width: 1024px)").matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    if (typeof query.addListener === "function") {
      query.addListener(update);
      return () => query.removeListener(update);
    }
    return undefined;
  }, []);
  return desktop;
}

export function ImageEditor({
  open,
  image,
  value,
  onApply,
  onSave,
  onDraftSave,
  onFinalize,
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
  successSubmitLabel = "Share with Community",
  originalDownloadUrl = null,
  rawDownloadUrl = null,
}) {
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [tilt, setTilt] = useState(0);
  const [tiltSide, setTiltSide] = useState(0);
  const [presetId, setPresetId] = useState(ORIGINAL_PRESET);
  const [customW, setCustomW] = useState("1080");
  const [customH, setCustomH] = useState("1080");
  const [crop, setCrop] = useState({ ...FULL_CROP });
  const [watermarkCfg, setWatermarkCfg] = useState(() =>
    defaultBrandingConfig()
  );
  const [activeTab, setActiveTab] = useState(cropOnly ? "crop" : "size");
  const [finalized, setFinalized] = useState(false);
  const [finalizedAt, setFinalizedAt] = useState(null);
  const [finalizingLocal, setFinalizingLocal] = useState(false);
  const [draftState, setDraftState] = useState("idle");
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
  const controlsRef = useRef(null);
  const stagePointerStartRef = useRef(null);
  const immersiveRef = useRef(false);
  const valueRef = useRef(value);
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const dragCleanupRef = useRef(null);
  const logoObjectUrlRef = useRef("");
  const editorId = useId().replace(/:/g, "");
  const desktopLayout = useDesktopLayout();
  const tabElementId = (id) => `${editorId}-tab-${id}`;
  const tabPanelId = `${editorId}-tabpanel`;
  valueRef.current = value;

  // ── Refs shared by the Finalize gate, draft auto-save and close handling ──
  const finalizedRef = useRef(false);
  const busyRef = useRef(false);
  const closeHandlerRef = useRef(null);
  const buildEditRef = useRef(null);
  const draftTimerRef = useRef(null);
  const draftChainRef = useRef(Promise.resolve());
  const draftPendingRef = useRef(false);
  const sessionRef = useRef(0);
  const customFallbackRef = useRef({ w: 1080, h: 1080 });
  // Focus hand-offs for the Finalize gate and the Download complete view.
  const focusAfterFinalizeRef = useRef(false);
  const focusFinalizeAfterFailureRef = useRef(false);
  const focusActiveTabAfterRef = useRef(false);

  finalizedRef.current = finalized;

  const progressActive = !!(applying && applyingProgress);
  useEffect(() => {
    if (!progressActive) return undefined;
    setProgressNow(Date.now());
    const id = window.setInterval(() => setProgressNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [progressActive]);

  const localBusy = savingLocal || finalizingLocal || downloadingLocal || logoState.loading;
  const busy = applying || localBusy;

  const showWatermarkTab = allowBranding && allowWatermark && !freeTrialHidden();

  function freeTrialHidden() {
    return false;
  }

  const tabs = useMemo(() => {
    if (cropOnly) {
      return [
        { id: "crop", label: "Crop & ratio", icon: Crop },
        ...(showWatermarkTab
          ? [{ id: "branding", label: "Branding", icon: Stamp }]
          : []),
      ];
    }
    return [
      { id: "size", label: "Size", icon: Scaling },
      { id: "crop", label: "Crop", icon: Crop },
      { id: "adjust", label: "Adjust", icon: SlidersHorizontal },
      ...(showWatermarkTab
        ? [{ id: "branding", label: "Brand", icon: Stamp }]
        : []),
      { id: "finalize", label: "Finish", icon: CheckCircle2 },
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

    setRotation(cropOnly ? 0 : clamp(Number(current.rotation || 0), -180, 180));
    setZoom(cropOnly ? 1 : Math.max(1, Number(current.zoom || 1)));
    setTilt(cropOnly ? 0 : clamp(Number(current.tilt || 0), -30, 30));
    setTiltSide(cropOnly ? 0 : clamp(Number(current.tiltSide ?? current.tilt_side ?? 0) || 0, -30, 30));

    // Restore the target from preset_id/out_w/out_h. New recipes carry an
    // export_mode that matches the Size step; legacy recipes saved a platform
    // preset with exportMode "max" and native crop pixels, so keep those exact
    // pixels as a custom target rather than silently rescaling them.
    let restoredPreset = safePreset;
    let restoredW = String(
      current.customW || current.outW || Math.min(W, MAX_CUSTOM_DIM)
    );
    let restoredH = String(
      current.customH || current.outH || Math.min(H, MAX_CUSTOM_DIM)
    );
    const savedMode = current.exportMode || current.export_mode || "";
    const savedOutW = Number(current.outW || 0);
    const savedOutH = Number(current.outH || 0);
    if (!cropOnly) {
      if (safePreset === ORIGINAL_PRESET) {
        if (savedMode === "custom" && savedOutW > 0 && savedOutH > 0) {
          restoredPreset = CUSTOM_PRESET;
          restoredW = String(savedOutW);
          restoredH = String(savedOutH);
        }
      } else if (safePreset !== CUSTOM_PRESET) {
        const savedPreset = presetById(safePreset);
        const matchesPreset =
          savedPreset && savedOutW === savedPreset.w && savedOutH === savedPreset.h;
        if (!matchesPreset && savedMode !== "platform" && savedOutW > 0 && savedOutH > 0) {
          restoredPreset = CUSTOM_PRESET;
          restoredW = String(savedOutW);
          restoredH = String(savedOutH);
        }
      }
      if (restoredPreset === CUSTOM_PRESET) {
        const rw = Math.max(
          MIN_CUSTOM_DIM,
          Math.min(MAX_CUSTOM_DIM, Math.round(Number(restoredW) || Math.min(W, MAX_CUSTOM_DIM)))
        );
        const rh = Math.max(
          MIN_CUSTOM_DIM,
          Math.min(MAX_CUSTOM_DIM, Math.round(Number(restoredH) || Math.min(H, MAX_CUSTOM_DIM)))
        );
        const capped = capCustomDimensions(rw, rh);
        restoredW = String(capped.w);
        restoredH = String(capped.h);
      }
    }
    setPresetId(restoredPreset);
    setCustomW(restoredW);
    setCustomH(restoredH);
    customFallbackRef.current = {
      w: Math.max(1, Number(restoredW) || Math.min(W, MAX_CUSTOM_DIM)),
      h: Math.max(1, Number(restoredH) || Math.min(H, MAX_CUSTOM_DIM)),
    };

    // The crop must match the restored target aspect. Legacy edits that framed
    // a different aspect are fitted to the target instead of distorting.
    const savedCrop = current.crop ? { ...current.crop } : { ...FULL_CROP };
    if (cropOnly) {
      setCrop(savedCrop);
    } else {
      let restoredAspect = W / H;
      if (restoredPreset === CUSTOM_PRESET) {
        restoredAspect = Number(restoredW) / Number(restoredH) || W / H;
      } else if (restoredPreset !== ORIGINAL_PRESET) {
        const restoredPresetDef = presetById(restoredPreset);
        if (restoredPresetDef) restoredAspect = restoredPresetDef.w / restoredPresetDef.h;
      }
      const savedCropAspect =
        (Math.max(0.0001, Number(savedCrop.w) || 1) * W) /
        (Math.max(0.0001, Number(savedCrop.h) || 1) * H);
      setCrop(
        sameAspect(savedCropAspect, restoredAspect)
          ? savedCrop
          : fitCropToAspect(W, H, restoredAspect)
      );
    }

    setFinalized(!cropOnly && Boolean(current.finalized));
    finalizedRef.current = !cropOnly && Boolean(current.finalized);
    setFinalizedAt(current.finalizedAt || current.finalized_at || null);
    setFinalizingLocal(false);
    setDraftState("idle");
    focusAfterFinalizeRef.current = false;
    focusFinalizeAfterFailureRef.current = false;
    focusActiveTabAfterRef.current = false;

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

    // Reset the draft pipeline: opening is never a save, and a pending draft
    // from a previous session must not land against this one.
    sessionRef.current += 1;
    if (draftTimerRef.current) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    draftPendingRef.current = false;
    draftChainRef.current = Promise.resolve();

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

  // Fit the stage to the exact space left by the header, bottom steps and
  // controls sheet (mobile) or the side rail + controls column (desktop).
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
  }, [open, successInfo, immersive, activeTab]);

  useEffect(() => {
    immersiveRef.current = immersive;
  }, [immersive]);

  // Each step starts at the top of the controls sheet/column so a step's
  // heading (and the Finalize summary) is not left scrolled under the sticky
  // mobile sheet toggle.
  useEffect(() => {
    controlsRef.current?.scrollTo?.({ top: 0 });
  }, [activeTab]);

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
          closeHandlerRef.current?.();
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
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
      sessionRef.current += 1;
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
  if (customValid) {
    customFallbackRef.current = { w: customWidth, h: customHeight };
  }
  const preset = presetById(presetId);
  const nativeCropW = Math.max(1, Math.round(W * crop.w));
  const nativeCropH = Math.max(1, Math.round(H * crop.h));
  // Target-first: the Size choice alone decides both aspect and pixels.
  const exportMode = cropOnly
    ? "max"
    : presetId === ORIGINAL_PRESET
    ? "max"
    : presetId === CUSTOM_PRESET
    ? "custom"
    : "platform";
  const customTarget = !cropOnly && presetId === CUSTOM_PRESET;
  const customTargetW = customValid ? customWidth : customFallbackRef.current.w;
  const customTargetH = customValid ? customHeight : customFallbackRef.current.h;
  let targetW;
  let targetH;
  let targetAspect;
  if (cropOnly) {
    targetW = nativeCropW;
    targetH = nativeCropH;
    targetAspect = targetW / targetH;
  } else if (presetId === ORIGINAL_PRESET) {
    // Source aspect, native cropped resolution.
    targetW = nativeCropW;
    targetH = nativeCropH;
    targetAspect = stageAspect;
  } else if (presetId === CUSTOM_PRESET) {
    targetW = Math.max(1, Math.round(customTargetW));
    targetH = Math.max(1, Math.round(customTargetH));
    targetAspect = targetW / targetH;
  } else if (preset) {
    targetW = preset.w;
    targetH = preset.h;
    targetAspect = targetW / targetH;
  } else {
    targetW = nativeCropW;
    targetH = nativeCropH;
    targetAspect = stageAspect;
  }
  const canApply = cropOnly || !customTarget || customValid;
  const label = draftLabel(presetId, customValid, customWidth, customHeight, cropOnly);
  const normAspect = normalizedCropAspect(W, H, targetAspect);
  const outputAspect = targetAspect;
  const showCropOverlay = activeTab === "crop";
  const cropLocked = activeTab !== "crop";
  const currentStageAspect = showCropOverlay ? stageAspect : outputAspect;
  const wmActive = !!watermarkCfg?.enabled;
  const previewWatermark = activeTab === "branding" || activeTab === "finalize";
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
      tiltSide: cropOnly ? 0 : tiltSide,
      crop,
      presetId,
      exportMode,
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
      tiltSide,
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

  // Stage preview for Crop (full stage with rotation/zoom/tilt, crop frame overlay).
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
            tiltSide: cropOnly ? 0 : tiltSide,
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
  }, [open, previewSource, showCropOverlay, rotation, zoom, tilt, tiltSide, cropOnly, W, H]);

  // Output preview for Size / Adjust / Brand / Finalize: crop + rotation + zoom
  // + both tilts applied. Branding is drawn only on the Brand and Finalize
  // steps (Adjust shows the cropped geometry on its own).
  useEffect(() => {
    if (!open || !previewSource || showCropOverlay) return undefined;
    let cancelled = false;
    const render = async () => {
      try {
        const useWm = wmActive && previewWatermark ? watermarkCfg : null;
        if (useWm) {
          await ensureWatermarkFont(watermarkCfg.font, watermarkCfg.weight);
        }
        if (cancelled) return;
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
  }, [
    open,
    previewSource,
    showCropOverlay,
    fullEdit,
    wmActive,
    previewWatermark,
    watermarkCfg,
    logoState.image,
  ]);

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

  // ── Focus hand-offs ─────────────────────────────────────────────────────
  // The Finalize button is replaced by the final actions when finalize
  // succeeds, so without this focus would fall back to <body>. Prefer the
  // primary Download action, then the gallery action, then the status region.
  useEffect(() => {
    if (!open || !finalized || !focusAfterFinalizeRef.current) return;
    focusAfterFinalizeRef.current = false;
    const root = dialogRef.current;
    if (!root) return;
    const target =
      root.querySelector('[data-testid="editor-download"]') ||
      root.querySelector('[data-testid="editor-gallery-submit"]') ||
      root.querySelector('[data-testid="editor-finalized-status"]') ||
      root.querySelector('[data-testid="editor-finalize"]');
    target?.focus?.();
  }, [finalized, open]);

  // When the Download complete view replaces the editor, land focus on Done.
  useEffect(() => {
    if (!open || !successInfo) return;
    dialogRef.current
      ?.querySelector('[data-testid="editor-success-done"]')
      ?.focus?.();
  }, [successInfo, open]);

  // "Keep editing" in the success view returns focus to the
  // active step tab once the editor UI is visible again.
  useEffect(() => {
    if (!open || !focusActiveTabAfterRef.current) return;
    focusActiveTabAfterRef.current = false;
    document.getElementById(tabElementId(activeTab))?.focus?.();
  }, [activeTab, successInfo, open]);

  // A failed Finalize re-enables the Finalize button (which lost focus when it
  // was disabled during the request); put focus back on it beside the error.
  useEffect(() => {
    if (!open || finalizingLocal || !focusFinalizeAfterFailureRef.current) return;
    focusFinalizeAfterFailureRef.current = false;
    dialogRef.current?.querySelector('[data-testid="editor-finalize"]')?.focus?.();
  }, [finalizingLocal, open]);

  if (!open || !image) return null;

  // ── Draft auto-save + Finalize invalidation ─────────────────────────────
  const clearDraftTimer = () => {
    if (draftTimerRef.current) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  };

  const invalidateFinalized = () => {
    if (finalizedRef.current) {
      finalizedRef.current = false;
      setFinalized(false);
      setFinalizedAt(null);
    }
  };

  const runDraftSave = () => {
    if (cropOnly || !onDraftSave) return Promise.resolve();
    clearDraftTimer();
    draftPendingRef.current = false;
    const session = sessionRef.current;
    const edit = (buildEditRef.current || buildEdit)();
    if (sessionRef.current === session) setDraftState("saving");
    const task = draftChainRef.current
      .catch(() => {})
      .then(() => onDraftSave(edit))
      .then(() => {
        if (sessionRef.current === session) {
          // A newer edit may have been queued while this save was in flight;
          // keep the status honest until that latest save settles.
          setDraftState(draftPendingRef.current ? "pending" : "saved");
        }
      })
      .catch(() => {
        // Draft errors are non-blocking: keep editing and retry on the next
        // change or when the editor closes; never replace the editor's error
        // banner or claim success. Keep the edit dirty so a close flushes it.
        if (sessionRef.current === session) {
          setDraftState("error");
          draftPendingRef.current = true;
        }
      });
    draftChainRef.current = task;
    return task;
  };

  const scheduleDraftSave = () => {
    if (cropOnly || !onDraftSave) return;
    draftPendingRef.current = true;
    setDraftState("pending");
    clearDraftTimer();
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = null;
      runDraftSave();
    }, DRAFT_DEBOUNCE_MS);
  };

  /** Any user edit: invalidate Finalize and schedule a debounced draft save. */
  const markEdited = () => {
    invalidateFinalized();
    scheduleDraftSave();
  };

  const flushDraftOnClose = () => {
    if (cropOnly || !onDraftSave || finalizedRef.current) {
      clearDraftTimer();
      draftPendingRef.current = false;
      return;
    }
    if (!draftPendingRef.current) {
      clearDraftTimer();
      return;
    }
    // Fire-and-forget the still-pending draft; the parent serializes writes.
    runDraftSave();
  };

  const handleClose = () => {
    if (busyRef.current) return;
    flushDraftOnClose();
    onCancel?.();
  };

  const updateWatermark = (next) => {
    if (busy || finalizingLocal) return;
    markEdited();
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

  // CropOnly admin path: keep the old "Crop & ratio" preset select behavior
  // (changing the preset only refits the crop; output stays native crop size).
  const applyPreset = (nextId) => {
    if (busy || finalizingLocal) return;
    markEdited();
    if (cropOnly) {
      setPresetId(nextId);
      if (nextId === ORIGINAL_PRESET) {
        setCrop(fitCropToAspect(W, H, W / H));
        return;
      }
      const nextPreset = presetById(nextId);
      if (nextPreset) setCrop(fitCropToAspect(W, H, nextPreset.w / nextPreset.h));
      return;
    }
    const previousAspect = targetAspect;
    if (nextId === ORIGINAL_PRESET) {
      setPresetId(ORIGINAL_PRESET);
      if (!sameAspect(previousAspect, stageAspect)) {
        setCrop(fitCropToAspect(W, H, stageAspect));
      }
      return;
    }
    if (nextId === CUSTOM_PRESET) {
      const capped = capCustomDimensions(
        clamp(Math.round(targetW), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM),
        clamp(Math.round(targetH), MIN_CUSTOM_DIM, MAX_CUSTOM_DIM)
      );
      setPresetId(CUSTOM_PRESET);
      setCustomW(String(capped.w));
      setCustomH(String(capped.h));
      if (!sameAspect(previousAspect, capped.w / capped.h)) {
        setCrop(fitCropToAspect(W, H, capped.w / capped.h));
      }
      return;
    }
    const nextPreset = presetById(nextId);
    if (!nextPreset) return;
    setPresetId(nextId);
    setCustomW(String(nextPreset.w));
    setCustomH(String(nextPreset.h));
    if (!sameAspect(previousAspect, nextPreset.w / nextPreset.h)) {
      setCrop(fitCropToAspect(W, H, nextPreset.w / nextPreset.h));
    }
  };

  const updateCustom = (which, raw) => {
    if (busy || finalizingLocal) return;
    markEdited();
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
    const nextAspect = w / h;
    if (!sameAspect(targetAspect, nextAspect)) {
      setCrop(fitCropToAspect(W, H, nextAspect));
    }
  };

  const changeRotation = (raw) => {
    if (busy || finalizingLocal) return;
    markEdited();
    const n = Number(raw);
    setRotation(Number.isFinite(n) ? round1(clamp(n, -180, 180)) : 0);
  };
  const changeTilt = (raw) => {
    if (busy || finalizingLocal) return;
    markEdited();
    const n = Number(raw);
    setTilt(Number.isFinite(n) ? round1(clamp(n, -30, 30)) : 0);
  };
  const changeTiltSide = (raw) => {
    if (busy || finalizingLocal) return;
    markEdited();
    const n = Number(raw);
    setTiltSide(Number.isFinite(n) ? round1(clamp(n, -30, 30)) : 0);
  };
  const changeZoom = (raw) => {
    if (busy || finalizingLocal) return;
    markEdited();
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    setZoom(round2(clamp(n, 1, 3)));
  };
  const nudgeAngle = (key, delta) => {
    if (busy || finalizingLocal) return;
    markEdited();
    if (key === "rotation") setRotation((v) => round1(clamp(v + delta, -180, 180)));
    else if (key === "tilt") setTilt((v) => round1(clamp(v + delta, -30, 30)));
    else if (key === "tiltSide") setTiltSide((v) => round1(clamp(v + delta, -30, 30)));
  };
  const resetAngle = (key) => {
    if (busy || finalizingLocal) return;
    markEdited();
    if (key === "rotation") setRotation(0);
    else if (key === "tilt") setTilt(0);
    else if (key === "tiltSide") setTiltSide(0);
  };

  const startDrag = (e, action) => {
    if (!stageRef.current || busy || finalizingLocal) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragCleanupRef.current) dragCleanupRef.current();
    const rect = stageRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startCrop = crop;
    let moved = false;
    const onMove = (ev) => {
      if (busyRef.current) return;
      if (ev.cancelable) ev.preventDefault();
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
      markEdited();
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
    if (!stageRef.current || !wmActive || busy || finalizingLocal) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startCfg = watermarkCfg;
    let moved = false;
    const onMove = (ev) => {
      if (busyRef.current) return;
      if (ev.cancelable) ev.preventDefault();
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
      markEdited();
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
    if (!wmActive || busy || finalizingLocal) return;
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
    markEdited();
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
    if (e.target !== e.currentTarget || busy || finalizingLocal) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;
    e.preventDefault();
    markEdited();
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
    if (busy || finalizingLocal) return;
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
    markEdited();
    setCrop((prev) => resizeCrop(prev, pos, dx, dy, normAspect));
  };

  const handleReset = () => {
    if (busy || finalizingLocal) return;
    markEdited();
    setRotation(0);
    setZoom(1);
    setTilt(0);
    setTiltSide(0);
    setPresetId(ORIGINAL_PRESET);
    setCustomW(String(Math.min(W, MAX_CUSTOM_DIM)));
    setCustomH(String(Math.min(H, MAX_CUSTOM_DIM)));
    setCrop({ ...FULL_CROP });
    setLocalError("");
  };

  // WAI-ARIA tabs keyboard support: roving tabindex + arrow/Home/End.
  // Both axes work in either orientation (horizontal on the mobile bottom rail,
  // vertical on the desktop side rail).
  const handleTabListKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // No step switching while an edit request is in flight (Finalize or a
    // final download): a crop/brand change could otherwise queue a draft
    // /edits request that lands after /finalize and clears finalized_at.
    if (busy || finalizingLocal) return;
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
    if (busy || finalizingLocal) return;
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
      markEdited();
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
    tiltSide: cropOnly ? 0 : tiltSide,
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
    finalized: !cropOnly && finalized,
  });
  buildEditRef.current = buildEdit;
  busyRef.current = busy;
  closeHandlerRef.current = handleClose;

  /**
   * 1000px, branding-free capture of the current final edit for the gallery
   * submit/update modal preview. The backend still renders the real public
   * "final edit" from the clean master; this is only the modal's visual.
   */
  const captureGalleryPreview = () => {
    try {
      const source = previewSource || image;
      if (!source) return null;
      const canvas = renderEditedCanvas(source, fullEdit, 1000, null);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
      canvas.width = 0;
      canvas.height = 0;
      return dataUrl;
    } catch {
      // A preview-capture failure must never block submitting/updating.
      return null;
    }
  };

  const handleSuccessSubmit = () => {
    if (typeof onSuccessSubmit !== "function") return;
    onSuccessSubmit({ previewSrc: captureGalleryPreview() });
  };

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

  const handleFinalize = async () => {
    if (cropOnly || !canApply || busy || finalizingLocal || typeof onFinalize !== "function") {
      return;
    }
    setFinalizingLocal(true);
    setLocalError("");
    try {
      // Cancel the pending debounce first, then wait out any draft already in
      // flight so a stale draft can never land after the finalize request.
      clearDraftTimer();
      draftPendingRef.current = false;
      try {
        await draftChainRef.current;
      } catch {
        // A failed draft save must not block finalizing the current edit.
      }
      await persistBrandingProfile();
      const edit = buildEditRef.current ? buildEditRef.current() : buildEdit();
      const saved = await onFinalize(edit);
      const nextFinalizedAt =
        (saved && (saved.finalizedAt || saved.finalized_at)) || new Date().toISOString();
      focusAfterFinalizeRef.current = true;
      focusFinalizeAfterFailureRef.current = false;
      draftPendingRef.current = false;
      finalizedRef.current = true;
      setFinalized(true);
      setFinalizedAt(nextFinalizedAt);
      setDraftState("saved");
    } catch (err) {
      setLocalError(err?.message || "Could not save your photo. Please try again.");
      // The debounce was cancelled when finalize started: queue the latest
      // edit as a draft again so a failed Finalize never loses work and a
      // close flushes it. The error banner stays visible.
      focusFinalizeAfterFailureRef.current = true;
      scheduleDraftSave();
    } finally {
      setFinalizingLocal(false);
    }
  };

  const handleDownload = async () => {
    if (!canApply || busy || !onDownload) return;
    if (!cropOnly && !finalizedRef.current) return;
    setDownloadingLocal(true);
    setLocalError("");
    try {
      if (cropOnly) await persistBrandingProfile();
      const info = await onDownload(
        buildEditRef.current ? buildEditRef.current() : buildEdit()
      );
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
      : "Open Finish to save your photo, download it or share it.");
  const primaryActionLabel = applyLabel || (cropOnly ? "Apply crop" : "Apply changes");
  // Legacy cropOnly admin flow keeps its Save/Download/Apply actions; the
  // normal user flow has no pre-Finalize download/submit actions at all.
  const hasAsyncActions = cropOnly && !!(onSave || onDownload);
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

  const renderedTabPanel = (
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
          {cropOnly ? (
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
                <option value={ORIGINAL_PRESET}>Full image — {formatDims(W, H)}</option>
                {CROP_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.presets.map((presetOption) => (
                      <option key={presetOption.id} value={presetOption.id}>
                        {presetOption.label} — {presetOption.ratio}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </section>
          ) : (
            <section className="rounded-xl border border-border/60 bg-black/30 p-3">
              <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                Crop target
              </p>
              <p
                data-testid="editor-crop-target-dims"
                className="mt-1 font-display text-lg font-semibold tabular-nums text-orange-300"
              >
                {formatDims(targetW, targetH)}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {label} — the frame is locked to this aspect. Change the target in Size to change
                the aspect or pixel dimensions.
              </p>
            </section>
          )}
          <p className="flex items-start gap-1.5 rounded-xl border border-border/60 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <Move className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" />
            <span>
              {cropOnly
                ? cropHint ||
                  "Drag the orange frame or a corner to choose the framing. The rest of the image stays untouched."
                : "Drag the orange frame to move the crop, or drag a corner to resize it while keeping the chosen aspect. Later steps use this crop automatically."}
            </span>
          </p>
        </div>
      )}

      {activeTab === "size" && !cropOnly && (
        <div className="space-y-4" data-testid="editor-panel-size">
          <section>
            <label
              htmlFor="editor-preset"
              className="mb-1.5 block font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
            >
              Target format, aspect &amp; pixels
            </label>
            <select
              id="editor-preset"
              data-testid="editor-preset"
              value={presetId}
              onChange={(e) => applyPreset(e.target.value)}
              disabled={busy}
              className="h-11 w-full rounded-xl border border-border bg-black/50 px-3 text-sm text-foreground outline-none transition-colors focus:border-orange-500/60 sm:h-10"
            >
              <option value={ORIGINAL_PRESET}>Original — {formatDims(W, H)}</option>
              {CROP_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.presets.map((presetOption) => (
                    <option key={presetOption.id} value={presetOption.id}>
                      {presetOption.label} — {presetOption.ratio} · {presetOption.w} ×{" "}
                      {presetOption.h} px
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value={CUSTOM_PRESET}>Custom size…</option>
            </select>
            {presetId === CUSTOM_PRESET && (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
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
                    disabled={busy}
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
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              {presetId === ORIGINAL_PRESET
                ? "Keeps the source aspect and uses the native pixel size of the crop — no downscaling."
                : presetId === CUSTOM_PRESET
                ? "Uses your custom width and height; the crop frame fits this aspect."
                : `Outputs the platform size${
                    preset ? ` (${preset.w} × ${preset.h} px)` : ""
                  } and fits the crop to its aspect.`}
            </p>
          </section>
          <div
            data-testid="editor-size-output"
            className="rounded-xl border border-border/60 bg-black/30 p-3"
          >
            <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Output</p>
            <p className="mt-1 font-display text-lg font-semibold tabular-nums text-orange-300">
              {targetW} × {targetH} px
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {label}
              {presetId === ORIGINAL_PRESET ? " · native crop resolution" : ""}. Changing the
              target fits the crop to the new aspect; framing is preserved when the aspect stays
              the same.
            </p>
          </div>
        </div>
      )}

      {activeTab === "adjust" && !cropOnly && (
        <div className="space-y-4" data-testid="editor-panel-adjust">
          <AdjustControls
            rotation={rotation}
            zoom={zoom}
            tilt={tilt}
            tiltSide={tiltSide}
            busy={busy}
            onRotationChange={changeRotation}
            onZoomChange={changeZoom}
            onTiltChange={changeTilt}
            onTiltSideChange={changeTiltSide}
            onNudge={nudgeAngle}
            onResetAngle={resetAngle}
          />
        </div>
      )}

      {activeTab === "branding" && showWatermarkTab && (
        <div data-testid="editor-panel-branding">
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
        </div>
      )}

      {activeTab === "finalize" && !cropOnly && (
        <div className="space-y-4" data-testid="editor-panel-finalize">
          <FinalizePanel
            label={label}
            targetW={targetW}
            targetH={targetH}
            rotation={rotation}
            zoom={zoom}
            tilt={tilt}
            tiltSide={tiltSide}
            brandEnabled={showWatermarkTab && wmActive}
            previewUrl={outputPreviewUrl}
            finalized={finalized}
            finalizedAt={finalizedAt}
            finalizing={finalizingLocal}
            downloading={downloadingLocal}
            busy={busy}
            canApply={canApply}
            onFinalize={handleFinalize}
            onDownload={onDownload ? handleDownload : null}
            onSuccessSubmit={onSuccessSubmit ? handleSuccessSubmit : null}
            successSubmitLabel={successSubmitLabel}
            originalDownloadUrl={originalDownloadUrl}
            rawDownloadUrl={rawDownloadUrl}
            draftState={draftState}
            hasDraftSave={!!onDraftSave}
          />
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[85] flex flex-col bg-[#080809]"
      role="dialog"
      aria-modal="true"
      aria-label="Edit and crop image"
      onClick={() => {
        if (!dragging && !brandDragging && !busy) handleClose();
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
            <div className="flex w-full max-w-sm flex-col gap-1 sm:max-w-xl sm:flex-row sm:flex-wrap sm:justify-center">
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  data-testid="editor-success-done"
                  onClick={() => {
                    if (successInfo.onDone) successInfo.onDone();
                    else handleClose();
                  }}
                  className="min-h-11 flex-1"
                >
                  Done
                </Button>
                <ActionHelp label="Done">Close the editor. Your saved version stays in My photos until it expires.</ActionHelp>
              </div>
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="editor-success-keep-editing"
                  onClick={() => {
                    focusActiveTabAfterRef.current = true;
                    setSuccessInfo(null);
                  }}
                  className="min-h-11 flex-1 px-3"
                >
                  Keep editing
                </Button>
                <ActionHelp label="Keep editing">Return to the editor. Changes won’t affect the file you just downloaded.</ActionHelp>
              </div>
              {onSuccessSubmit && (
                <div className="flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="editor-success-gallery"
                    onClick={() => {
                      setSuccessInfo(null);
                      handleSuccessSubmit();
                    }}
                    className="min-h-11 flex-1 px-3"
                  >
                    <Sparkles className="h-4 w-4" />
                    {successSubmitLabel}
                  </Button>
                  <ShareHelp label={successSubmitLabel} />
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Top bar: title, target dims, reset icon (normal) or legacy cropOnly actions, close */}
            <div
              className={cn(
                "flex shrink-0 items-center gap-2 border-b border-border/70 px-2 py-1.5 pt-[max(0.45rem,env(safe-area-inset-top))] sm:gap-3 sm:px-5 sm:py-3",
                immersive && "hidden"
              )}
            >
              <div className="min-w-0 flex-1">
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
                className="shrink-0 font-display text-[10px] font-medium tabular-nums text-orange-300 sm:text-xs"
              >
                {formatDims(targetW, targetH)}
              </span>
              {cropOnly ? (
                <div className="flex shrink-0 items-center gap-1 sm:gap-1.5 lg:hidden">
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
                            <CheckCircle2 className="h-4 w-4" />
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
              ) : (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={busy}
                  aria-label="Reset crop, size & adjustments"
                  title="Reset crop, size & adjustments"
                  data-testid="editor-reset-mobile"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground disabled:opacity-40"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
              )}
              <button
                ref={closeButtonRef}
                type="button"
                onClick={handleClose}
                disabled={busy}
                aria-label="Close editor"
                data-testid={cropOnly ? "editor-close" : "editor-cancel"}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body: steps rail beside the stage on desktop, bottom rail on mobile */}
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <div
                role="tablist"
                aria-label="Editing steps"
                aria-orientation={desktopLayout ? "vertical" : "horizontal"}
                onKeyDown={handleTabListKeyDown}
                className={cn(
                  "order-4 flex shrink-0 gap-1 overflow-x-auto border-t border-border/70 bg-[#0b0b0c] px-1.5 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:order-none lg:w-36 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:border-r lg:border-t-0 lg:bg-black/40 lg:px-2.5 lg:py-4",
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
                      aria-disabled={busy ? "true" : undefined}
                      aria-controls={tabPanelId}
                      aria-label={tab.label}
                      tabIndex={active ? 0 : -1}
                      disabled={busy}
                      data-tab-id={tab.id}
                      data-testid={`editor-tab-${tab.id}`}
                      onClick={() => {
                        if (busy || finalizingLocal) return;
                        setActiveTab(tab.id);
                        setSheetCollapsed(false);
                      }}
                      className={cn(
                        "inline-flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-row sm:gap-1.5 sm:px-3 sm:text-xs lg:w-full lg:flex-none lg:flex-row lg:justify-start lg:gap-2 lg:text-xs",
                        active
                          ? "bg-orange-500/15 text-orange-300"
                          : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                      )}
                    >
                      <span className="hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current/30 text-[10px] font-semibold lg:inline-flex">
                        {index + 1}
                      </span>
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
                <span className="ml-auto hidden items-center self-center pr-2 font-display text-[10px] uppercase tracking-[0.16em] text-muted-foreground lg:ml-0 lg:mt-auto lg:block lg:self-start lg:px-1 lg:pr-0 lg:text-[9px] lg:leading-relaxed">
                  Non-destructive · original stays clean
                </span>
              </div>

              <div className="order-2 flex min-h-0 flex-1 flex-col lg:order-none">
                <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                  {/* Preview stage */}
                  <div
                    className={cn(
                      "flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden bg-black/70 p-1 sm:p-3 lg:p-5",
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
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-0 z-[5]"
                                  >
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
                    ref={controlsRef}
                    data-testid="editor-controls"
                    className={cn(
                      "min-h-0 border-t border-border/70 lg:h-auto lg:min-h-0 lg:w-[350px] lg:shrink-0 lg:self-stretch lg:overflow-y-auto lg:border-l lg:border-t-0 lg:p-5 xl:w-[380px] 2xl:w-[420px]",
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
                        aria-label={
                          sheetCollapsed ? "Show editing controls" : "Hide editing controls"
                        }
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
                    {renderedTabPanel}
                  </div>
                </div>

                {progressActive && (
                  <div
                    data-testid="editor-progress"
                    className={cn(
                      "shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5",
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
                {!progressActive &&
                  (savingLocal || finalizingLocal || downloadingLocal) && (
                    <div
                      className={cn(
                        "shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5",
                        immersive && "hidden"
                      )}
                    >
                      <BusyProgress
                        active
                        label={
                          downloadingLocal
                            ? "Preparing final image"
                            : finalizingLocal
                            ? "Saving your photo"
                            : "Saving your edit"
                        }
                        estimateMs={downloadingLocal ? 4200 : 1800}
                        size="md"
                      />
                      <div className="h-2" />
                    </div>
                  )}
              </div>
            </div>

            {/* Legacy cropOnly admin action bar. The normal flow has no bar here:
                Finalize is the only gate for download / gallery actions. */}
            {cropOnly && (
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
                  onClick={handleClose}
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
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        <span className="truncate">
                          {downloadingLocal ? "Preparing…" : "Download edited PNG"}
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
            )}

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

export default ImageEditor;
