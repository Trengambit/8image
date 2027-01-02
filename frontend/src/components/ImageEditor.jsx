import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Crop,
  Expand,
  Minimize2,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandingPanel } from "@/components/BrandingPanel";
import { AdjustControls, adjustmentValue } from "@/components/editor/AdjustControls";
import { CropControls } from "@/components/editor/CropControls";
import { PhotoStage } from "@/components/editor/PhotoStage";
import { useEditorLayout } from "@/components/editor/useEditorLayout";
import "@/components/editor/editor.css";
import "@/components/editor/mobile.css";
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
  SAVED_CROP,
  FULL_CROP,
  ORIGINAL_PRESET,
  cropDimensions,
  clamp,
  fitCropToAspect,
  normalizedCropAspect,
  presetById,
  renderEditedCanvas,
  reframe,
} from "@/lib/editor";
import {
  clampWatermarkPosition,
  normalizeWatermarkConfig,
  snapWatermarkPosition,
} from "@/lib/watermark";
import { cn } from "@/lib/utils";

const STEP_HELP = {
  crop: "Drag the photo under the frame. Pinch to zoom or pull a white corner to resize. Only the area inside the grid is saved.",
  adjust: "Choose an adjustment, then move the ruler or swipe across the photo. The grid helps you line things up and stays out of the saved photo.",
  branding: "Add your name or logo. Drag it on the photo to move it. Your Community version stays free of personal branding.",
  finalize: "Review your photo and choose Save photo. You can then download it or share it with the Community.",
};

const DRAFT_DEBOUNCE_MS = 600;

function formatDims(w, h) {
  return `${Math.round(w).toLocaleString()} × ${Math.round(h).toLocaleString()} px`;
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

/** Keep the desktop editor and the separate admin copy flow independent. */
function useDesktopLayout(cropOnly) {
  const queryString = cropOnly
    ? "(min-width: 1024px)"
    : "(min-width: 1024px) and (min-height: 521px) and (orientation: landscape), (min-width: 1280px) and (min-height: 521px)";
  const [desktop, setDesktop] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return true;
    }
    return window.matchMedia(queryString).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const query = window.matchMedia(queryString);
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
  }, [queryString]);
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
  communityBusy = false,
  successSubmitLabel = "Share with Community",
  originalDownloadUrl = null,
  rawDownloadUrl = null,
}) {
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [adjustTool, setAdjustTool] = useState("rotation");
  const [rulerMoving, setRulerMoving] = useState(false);
  const [tilt, setTilt] = useState(0);
  const [tiltSide, setTiltSide] = useState(0);
  const [presetId, setPresetId] = useState(ORIGINAL_PRESET);
  const [crop, setCrop] = useState({ ...FULL_CROP });
  const [watermarkCfg, setWatermarkCfg] = useState(() =>
    defaultBrandingConfig()
  );
  const [activeTab, setActiveTab] = useState("crop");
  const [finalized, setFinalized] = useState(false);
  const [finalizedAt, setFinalizedAt] = useState(null);
  const [finalizingLocal, setFinalizingLocal] = useState(false);
  const [draftState, setDraftState] = useState("idle");
  const [immersive, setImmersive] = useState(false);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [openingAspect, setOpeningAspect] = useState(1);
  const [stageBox, setStageBox] = useState({ w: 0, h: 0 });
  const [brandingLayoutPct, setBrandingLayoutPct] = useState(null);
  const [previewSource, setPreviewSource] = useState(null);
  const [brandDragging, setBrandDragging] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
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
  const immersiveRef = useRef(false);
  const valueRef = useRef(value);
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const dragCleanupRef = useRef(null);
  const logoObjectUrlRef = useRef("");
  const editorId = useId().replace(/:/g, "");
  const desktopLayout = useDesktopLayout(cropOnly);
  const mobile = !desktopLayout && !cropOnly;
  const layout = useEditorLayout(dialogRef, open && mobile, openingAspect, sheetCollapsed);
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

  const showWatermarkTab = allowBranding && allowWatermark;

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
      { id: "crop", label: "Crop", icon: Crop },
      { id: "adjust", label: "Adjust", icon: SlidersHorizontal },
      ...(showWatermarkTab
        ? [{ id: "branding", label: "Brand", icon: Stamp }]
        : []),
      { id: "finalize", label: "Finish", icon: CheckCircle2 },
    ];
  }, [cropOnly, showWatermarkTab]);

  // Restore the saved frame before the first paint, including the shape
  // used to choose the initial mobile layout.
  useLayoutEffect(() => {
    if (!open || !image) return;
    const W = sourceWidth || image.naturalWidth || image.width;
    const H = sourceHeight || image.naturalHeight || image.height;
    // Read the latest `value` only when (re)opening. The parent can refresh
    // `edit` in place after a download/save; treating that as a new initial
    // value would reset the active tab and fullscreen preview right before
    // "Keep editing" returns the user to the editor.
    const current = valueRef.current || {};
    setRotation(cropOnly ? 0 : clamp(Number(current.rotation || 0), -180, 180));
    setZoom(cropOnly ? 1 : Math.max(1, Number(current.zoom || 1)));
    setPan({
      x: cropOnly ? 0 : clamp(Number(current.panX ?? current.pan_x ?? 0), -1, 1),
      y: cropOnly ? 0 : clamp(Number(current.panY ?? current.pan_y ?? 0), -1, 1),
    });
    setAdjustTool("rotation");
    setRulerMoving(false);
    setTilt(cropOnly ? 0 : clamp(Number(current.tilt || 0), -30, 30));
    setTiltSide(cropOnly ? 0 : clamp(Number(current.tiltSide ?? current.tilt_side ?? 0) || 0, -30, 30));

    // A previous fixed-size target must never resize a reopened crop. Preserve
    // the framing, including old arbitrary crops, even when the preset changed.
    const savedCrop = { ...(current.crop || FULL_CROP) };
    const savedPreset = presetById(current.presetId);
    const savedAspect = (savedCrop.w * W) / (savedCrop.h * H);
    setOpeningAspect(savedAspect);
    const original = !current.presetId || current.presetId === ORIGINAL_PRESET;
    const matches = savedPreset && sameAspect(savedAspect, savedPreset.aspect);
    setPresetId(matches ? savedPreset.id :
      original && sameAspect(savedAspect, W / H) ? ORIGINAL_PRESET : SAVED_CROP);
    setCrop(savedCrop);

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
    setActiveTab("crop");
    setImmersive(false);
    setSheetCollapsed(false);
    setBrandingLayoutPct(null);
    setSuccessInfo(null);
    setLocalError("");
    setSavingLocal(false);
    setDownloadingLocal(false);
    setBrandDragging(false);
    setSnapEnabled(true);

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

  // Measure before painting so switching layouts never shows the old frame.
  useLayoutEffect(() => {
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
  }, [open, successInfo, immersive, activeTab, sheetCollapsed, layout.sides, layout.aside, desktopLayout]);

  useEffect(() => {
    const changed = immersiveRef.current !== immersive;
    immersiveRef.current = immersive;
    if (!changed || !open) return;
    const target = immersive ? "editor-fullscreen-exit" : "editor-fullscreen-toggle";
    dialogRef.current?.querySelector(`[data-testid="${target}"]`)?.focus({ preventScroll: true });
  }, [immersive, open]);

  // Each step starts at the top of the controls sheet/column so a step's
  // heading (and the Finalize summary) is not left scrolled under the sticky
  // mobile sheet toggle.
  useEffect(() => {
    controlsRef.current?.scrollTo?.({ top: 0 });
  }, [activeTab]);

  // The keyboard can shrink and offset Safari’s visual viewport even while
  // 100dvh is unchanged. Keep the active setting above it without trapping zoom.
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = dialogRef.current;
    if (!open || !viewport || !root) return;
    function fitVisibleArea() {
      if (viewport.scale !== 1) return;
      root.style.setProperty("--edit-height", viewport.height + "px");
      root.style.setProperty("--edit-top", viewport.offsetTop + "px");
      root.toggleAttribute("data-keyboard", window.innerHeight - viewport.height > 100);
    }
    fitVisibleArea();
    viewport.addEventListener("resize", fitVisibleArea);
    viewport.addEventListener("scroll", fitVisibleArea);
    return () => {
      viewport.removeEventListener("resize", fitVisibleArea);
      viewport.removeEventListener("scroll", fitVisibleArea);
    };
  }, [open]);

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

  const preset = presetById(presetId);
  const targetAspect = preset?.aspect || (presetId === SAVED_CROP
    ? (W * crop.w) / (H * crop.h) : stageAspect);
  const { outW: targetW, outH: targetH } = cropDimensions(W, H, crop);
  const label = preset?.label || (presetId === SAVED_CROP ? "Saved crop" :
    cropOnly ? "Full image" : "Original");
  const normAspect = normalizedCropAspect(W, H, targetAspect);
  const wmActive = !!watermarkCfg?.enabled;
  const previewWatermark = activeTab === "branding" || activeTab === "finalize";

  const fullEdit = useMemo(
    () => ({
      rotation: cropOnly ? 0 : rotation,
      zoom: cropOnly ? 1 : zoom,
      panX: pan.x,
      panY: pan.y,
      tilt: cropOnly ? 0 : tilt,
      tiltSide: cropOnly ? 0 : tiltSide,
      crop,
      presetId,
      exportMode: "max",
      outW: targetW,
      outH: targetH,
      label,
      watermark: showWatermarkTab && watermarkCfg ? watermarkCfg : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      rotation,
      zoom,
      pan,
      tilt,
      tiltSide,
      crop,
      presetId,
      targetW,
      targetH,
      cropOnly,
      label,
      watermarkCfg,
      showWatermarkTab,
    ]
  );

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
    const updated = { ...normalized, x: clamped.x, y: clamped.y };
    if (JSON.stringify(updated) === JSON.stringify(watermarkCfg)) return;
    markEdited();
    setWatermarkCfg(updated);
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
      width: "30%",
      height: "12%",
      transform: `translate(-50%, -50%) rotate(${watermarkCfg.rotation || 0}deg)`,
    };
  })();

  const applyPreset = (nextId) => {
    if (busy || nextId === presetId) return;
    const shape = presetById(nextId);
    if (!shape && nextId !== ORIGINAL_PRESET) return;
    const aspect = shape?.aspect || stageAspect;
    markEdited();
    setPresetId(nextId);
    // Keep a carefully composed frame when switching platforms with the same shape.
    if (!sameAspect(targetAspect, aspect) || nextId === ORIGINAL_PRESET) {
      setCrop(fitCropToAspect(W, H, aspect));
    }
  };

  const reframePhoto = (next) => {
    if (busy) return;
    const different = (a, b) => Math.abs(a - b) > 1e-7;
    const frameChanged = ["x", "y", "w", "h"].some((key) => different(crop[key], next.crop[key]));
    const moved = different(pan.x, next.panX) || different(pan.y, next.panY);
    if (!moved && !frameChanged && zoom === next.zoom) return;
    markEdited();
    if (moved) setPan({ x: next.panX, y: next.panY });
    if (frameChanged) setCrop(next.crop);
    if (zoom !== next.zoom) setZoom(next.zoom);
  };

  const adjust = (key, raw) => {
    if (busy || !Number.isFinite(raw)) return;
    const value = adjustmentValue(key, raw);
    if (fullEdit[key] === value) return;
    if (key === "zoom") {
      const centre = { x: crop.x + crop.w / 2, y: crop.y + crop.h / 2 };
      // Moving the zoom ruler (including reset) must not move a crop the
      // user already positioned. Only a direct pan can move the frame.
      reframePhoto({ ...reframe(fullEdit, centre, centre, value), crop });
      return;
    }
    markEdited();
    if (key === "rotation") setRotation(value);
    if (key === "tilt") setTilt(value);
    if (key === "tiltSide") setTiltSide(value);
  };

  const startBrandDrag = (e) => {
    if (!stageRef.current || !wmActive || busy || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startCfg = watermarkCfg;
    let last = startCfg;
    let moved = false;
    const onMove = (ev) => {
      if (busyRef.current || ev.pointerId !== e.pointerId) return;
      if (ev.cancelable) ev.preventDefault();
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
      if (!moved) return;
      // Clamp against the rotated visible ink bounds; invisible padding never
      // stops the branding at the image edge, and it can never leave the image.
      const next = snapWatermarkPosition(
        brandingLayoutPct,
        startCfg.x + (ev.clientX - startX) / rect.width,
        startCfg.y + (ev.clientY - startY) / rect.height,
        startCfg.rotation || 0,
        { snapX: snapEnabled && !ev.altKey, snapY: snapEnabled && !ev.altKey }
      );
      if (next.x === last.x && next.y === last.y) return;
      last = next;
      markEdited();
      setWatermarkCfg((prev) => ({ ...prev, ...next }));
    };
    const cleanup = (ev) => {
      if (ev && ev.pointerId !== e.pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
      setBrandDragging(false);
      if (
        !moved &&
        ev &&
        ev.type === "pointerup" &&
        !desktopLayout &&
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
    // A one-percent nudge must be able to leave a two-percent snap zone.
    const next = clampWatermarkPosition(
      brandingLayoutPct, watermarkCfg.x + dx, watermarkCfg.y + dy, watermarkCfg.rotation
    );
    if (next.x === watermarkCfg.x && next.y === watermarkCfg.y) return;
    markEdited();
    setWatermarkCfg({ ...watermarkCfg, ...next });
  };

  const handleReset = () => {
    if (busy || (rotation === 0 && zoom === 1 && tilt === 0 && tiltSide === 0 &&
      presetId === ORIGINAL_PRESET && crop.w === 1 && crop.h === 1)) return;
    markEdited();
    setRotation(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setTilt(0);
    setTiltSide(0);
    setPresetId(ORIGINAL_PRESET);
    setCrop({ ...FULL_CROP });
    setLocalError("");
  };

  const selectStep = (id, toggle = false) => {
    if (busy) return;
    if (toggle && mobile && id === activeTab) {
      setSheetCollapsed((value) => !value);
      return;
    }
    if (id !== activeTab) setAdjustTool("rotation");
    setActiveTab(id);
    setSheetCollapsed(false);
  };

  // WAI-ARIA tabs keyboard support: roving tabindex + arrow/Home/End.
  // Both axes work in either orientation. Keyboard navigation opens the panel.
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
    selectStep(next.id);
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
    ...fullEdit,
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
    if (busy) return;
    onApply?.(buildEdit());
  };

  const handleSave = async () => {
    if (busy || !onSave) return;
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
    if (cropOnly || busy || finalizingLocal || typeof onFinalize !== "function") {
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
    if (busy || !onDownload) return;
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

  const modalTitle = title || (cropOnly ? "Crop image" : "Edit photo");
  const modalSubtitle =
    subtitle ||
    (cropOnly
      ? "Crop this image — everything else stays untouched."
      : "Open Finish to save your photo, download it or share it.");
  const primaryActionLabel = applyLabel || (cropOnly ? "Apply crop" : "Apply changes");
  // Legacy cropOnly admin flow keeps its Save/Download/Apply actions; the
  // normal user flow has no pre-Finalize download/submit actions at all.
  const hasAsyncActions = cropOnly && !!(onSave || onDownload);
  const adminApplyHelp = "Save a separate copy with this crop and branding. The published Community photo stays the same.";
  const canPan = crop.w < 1 || crop.h < 1 || zoom > 1;
  const cropHintText = cropOnly || desktopLayout
    ? canPan ? "Drag photo or corners" : "Drag corners to crop"
    : zoom > 1
    ? `Drag to move · ${zoom.toFixed(2)}×`
    : canPan ? "Drag photo · Pinch to zoom" : "Pinch to zoom · Drag corners";
  const adjustHint = adjustTool === "zoom"
    ? desktopLayout ? "Drag the ruler to zoom" : "Pinch or drag the photo"
    : desktopLayout ? "Drag the photo or ruler" : "Swipe photo or ruler";
  const gestureHint = {
    crop: cropHintText,
    adjust: adjustHint,
    branding: wmActive ? "Drag your name or logo" : "Brand",
    finalize: "Finish",
  }[activeTab];
  const expandButton = (
    <div className="edit-expand">
      <button type="button" data-testid="editor-fullscreen-toggle"
        aria-label="Open fullscreen preview" onClick={() => setImmersive(true)}>
        <Expand size={17} aria-hidden="true" />
        {mobile && (layout.sides ? "View" : "Fullscreen")}
      </button>
      <ActionHelp label="Fullscreen preview">
        See your cropped photo with your edits and branding, without the grid. Tap the photo to return.
      </ActionHelp>
    </div>
  );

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
      className="edit-panel"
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
        <CropControls
          presetId={presetId} onPreset={applyPreset} width={W} height={H}
          targetW={targetW} targetH={targetH} busy={busy} cropOnly={cropOnly} cropHint={cropHint}
        />
      )}

      {activeTab === "adjust" && !cropOnly && (
        <AdjustControls edit={fullEdit} active={adjustTool} onSelect={setAdjustTool}
          busy={busy} onChange={adjust} onDrag={setRulerMoving} />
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
            snapEnabled={snapEnabled} setSnapEnabled={setSnapEnabled}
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
            finalized={finalized}
            finalizedAt={finalizedAt}
            finalizing={finalizingLocal}
            downloading={downloadingLocal}
            busy={busy}
            communityBusy={communityBusy}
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
      className={cn("photo-editor fixed inset-0 z-[85] flex flex-col bg-[#080809]",
        mobile && !immersive && !successInfo && "edit-phone")}
      data-immersive={immersive}
      data-admin-crop={cropOnly}
      data-layout={desktopLayout ? "desktop" : layout.sides ? "sides" : "rows"}
      data-aside={layout.aside}
      data-collapsed={sheetCollapsed}
      style={layout.style}
      data-step={activeTab}
      role="dialog"
      aria-modal="true"
      aria-label="Edit and crop image"
      onClick={() => {
        // The narrow margins on a phone are safe areas for the notch and home indicator.
        if (!mobile && !brandDragging && !busy) handleClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="edit-layout relative flex h-full w-full flex-col overflow-hidden bg-[#0b0b0c]"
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
            <div className="edit-header">
              <div className="edit-title">
                <h2 className="flex items-center gap-2 font-display font-semibold">
                  <Crop className="h-4 w-4 shrink-0 text-orange-400" />
                  <span className="truncate">{modalTitle}</span>
                </h2>
                <p className="truncate text-xs text-zinc-400">{modalSubtitle}</p>
              </div>
              {(cropOnly || (desktopLayout && activeTab !== "crop" && activeTab !== "finalize")) && (
                <span data-testid="editor-target-dims" className="edit-target">
                  {formatDims(targetW, targetH)}
                </span>
              )}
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
                  <ActionHelp label="Reset crop">Restore the full frame without changing the branding.</ActionHelp>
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
                          disabled={busy}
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
                          disabled={busy}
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
                      disabled={busy}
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
                  {!hasAsyncActions && <ActionHelp label="Apply">{adminApplyHelp}</ActionHelp>}
                </div>
              ) : (
                <div className="edit-reset">
                  <button type="button" onClick={handleReset} disabled={busy}
                    aria-label="Reset crop and adjustments" data-testid="editor-reset-mobile">
                    <Undo2 aria-hidden="true" size={17} />
                    Reset
                  </button>
                  <ActionHelp label="Reset">
                    Restore the full photo and reset zoom, rotation and perspective. Your branding stays in place.
                  </ActionHelp>
                </div>
              )}
              {mobile && expandButton}
              <div className="edit-close">
                <button ref={closeButtonRef} type="button" onClick={handleClose} disabled={busy}
                  aria-label="Close editor" data-testid={cropOnly ? "editor-close" : "editor-cancel"}>
                  <X size={20} aria-hidden="true" />
                  {mobile && "Close"}
                </button>
                <ActionHelp label="Close editor">
                  {cropOnly
                    ? "Close without saving the changes to this copy."
                    : onDraftSave
                    ? "Return to your photos. Valid changes save as a draft. Open Finish to save a version for download."
                    : "Leave the editor. Save your changes in Finish before closing."}
                </ActionHelp>
              </div>
            </div>

            <div className="edit-body">
              <div role="tablist" aria-label="Editing steps" className="edit-nav"
                aria-orientation={desktopLayout || layout.sides ? "vertical" : "horizontal"}
                onKeyDown={handleTabListKeyDown}>
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <div className="edit-nav-item" key={tab.id}>
                      <button type="button" id={tabElementId(tab.id)}
                        role="tab" aria-selected={active} aria-disabled={busy || undefined}
                        aria-expanded={mobile && active ? !sheetCollapsed : undefined}
                        aria-controls={tabPanelId} aria-label={tab.label}
                        tabIndex={active ? 0 : -1} disabled={busy} data-tab-id={tab.id}
                        data-testid={`editor-tab-${tab.id}`} onClick={() => selectStep(tab.id, true)}>
                        <Icon size={20} aria-hidden="true" />
                        <span>{tab.label}</span>
                      </button>
                      <ActionHelp label={tab.label}>
                        {cropOnly && tab.id === "crop"
                          ? "Drag the photo under the frame or pull a corner to resize it. Choose Apply to keep the crop."
                          : cropOnly
                          ? "Add text or a logo to a separate copy. Drag the branding on the photo to move it."
                          : STEP_HELP[tab.id]}
                        {mobile && active && " Tap the selected step again to hide or show its controls."}
                      </ActionHelp>
                    </div>
                  );
                })}
              </div>

              <div className="edit-workspace">
                <div className="edit-work-row">
                  <PhotoStage
                    areaRef={stageAreaRef} stageRef={stageRef} box={stageBox} stageAspect={stageAspect}
                    normAspect={normAspect} source={previewSource} edit={fullEdit} tab={activeTab} tool={adjustTool}
                    busy={busy} immersive={immersive} cropOnly={cropOnly} rulerMoving={rulerMoving}
                    watermark={wmActive && (previewWatermark || immersive) ? watermarkCfg : null}
                    logoImage={logoState.image} onLayout={setBrandingLayoutPct}
                    onReframe={reframePhoto} onAdjust={adjust}
                    onTap={() => {
                      if (immersive || !desktopLayout) setImmersive(!immersive);
                    }}>
                    {activeTab === "branding" && wmActive && (
                      <>
                        {brandDragging && (
                          <div className="edit-brand-guides" aria-hidden="true">
                            {[1 / 3, 0.5, 2 / 3].map((guide) => (
                              <div key={guide} style={{ "--guide": `${guide * 100}%` }} />
                            ))}
                          </div>
                        )}
                        <div role="group" tabIndex={0} data-testid="branding-overlay"
                          aria-label="Branding overlay — drag to move, arrow keys to nudge"
                          onPointerDown={startBrandDrag} onKeyDown={handleBrandKeyDown}
                          className={cn(
                            "absolute z-20 cursor-grab touch-none rounded border border-dashed border-orange-400/80 bg-orange-500/[0.06] outline-none transition-colors after:absolute after:-inset-4 after:content-[''] focus-visible:ring-2 focus-visible:ring-orange-400",
                            brandDragging && "cursor-grabbing bg-orange-500/15"
                          )}
                          style={brandOverlayStyle} />
                      </>
                    )}
                  </PhotoStage>

                  <div className="edit-sheet" data-collapsed={sheetCollapsed}>
                    <div className="edit-sheet-bar">
                      <div className="edit-fold">
                        <button type="button" data-testid="editor-sheet-toggle"
                          aria-controls={tabPanelId}
                          disabled={busy}
                          aria-expanded={!sheetCollapsed}
                          aria-label={sheetCollapsed ? "Show editing controls" : "Hide editing controls"}
                          onClick={() => setSheetCollapsed((value) => !value)}>
                          <ChevronDown size={18} aria-hidden="true" />
                          {mobile && <span className="edit-hint">{sheetCollapsed ? "Show tools" : gestureHint}</span>}
                        </button>
                        <ActionHelp label="Editing controls">
                          Hide the tools to give your photo more room. Tap the arrow or a step to bring them back.
                        </ActionHelp>
                      </div>
                      {!mobile && <span className="edit-hint">{sheetCollapsed && !desktopLayout ? "Show tools" : gestureHint}</span>}
                      {!mobile && expandButton}
                    </div>
                    <div ref={controlsRef} data-testid="editor-controls" className="edit-controls">
                      {renderedTabPanel}
                    </div>
                  </div>
                </div>

                {progressActive && (
                  <div
                    data-testid="editor-progress"
                    className={cn(
                      "edit-progress shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5",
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
                        "edit-progress shrink-0 border-t border-border/70 bg-[#0b0b0c] px-3 pt-2.5 sm:px-5",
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

            {/* The separate admin copy keeps its own save action. */}
            {cropOnly && !immersive && (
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
                <ActionHelp label="Reset crop">Restore the full frame without changing the branding.</ActionHelp>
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
                <ActionHelp label="Cancel">Close without saving the changes to this copy.</ActionHelp>

                {hasAsyncActions ? (
                  <>
                    {onSave && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="editor-save"
                        onClick={handleSave}
                        disabled={busy}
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
                        disabled={busy}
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
                    disabled={busy}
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
                {!hasAsyncActions && <ActionHelp label={primaryActionLabel}>{adminApplyHelp}</ActionHelp>}
              </div>
            )}

            {immersive && (
              <div className="edit-exit">
                <button type="button" data-testid="editor-fullscreen-exit" aria-label="Exit fullscreen preview"
                  onClick={() => setImmersive(false)}>
                  <Minimize2 size={17} />
                </button>
                <ActionHelp label="Exit fullscreen">
                  Go back to your editing tools. Your photo stays as you left it.
                </ActionHelp>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default ImageEditor;
