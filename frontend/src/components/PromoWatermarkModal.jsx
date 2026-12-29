import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Loader2,
  Magnet,
  Move,
  RotateCcw,
  Search,
  Stamp,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  WATERMARK_ALIGN_OPTIONS,
  WATERMARK_BACKGROUND_PRESETS,
  WATERMARK_BASE_TEXT,
  WATERMARK_CASES,
  WATERMARK_COLOR_SWATCHES,
  WATERMARK_DEFAULTS,
  WATERMARK_FONTS,
  WATERMARK_GUIDES,
  drawPromoWatermark,
  ensureWatermarkFont,
  fetchWatermarkFontMeta,
  isDynamicWatermarkFont,
  nearestWatermarkGuide,
  nearestWatermarkWeight,
  normalizeHexColor,
  normalizeWatermarkConfig,
  registerWatermarkFontMeta,
  round4,
  watermarkFontOption,
  watermarkTextFor,
} from "@/lib/watermark";

function clampValue(value, lo, hi) {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

function weightLabel(weight) {
  if (weight <= 250) return "Thin";
  if (weight <= 350) return "Light";
  if (weight <= 450) return "Regular";
  if (weight <= 550) return "Medium";
  if (weight <= 650) return "SemiBold";
  if (weight <= 750) return "Bold";
  if (weight <= 850) return "ExtraBold";
  return "Black";
}

const FONT_PAGE_SIZE = 24;
const FONT_PREVIEW_WEIGHT = 400;

function Toggle({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
        checked ? "border-orange-500/60 bg-orange-500/80" : "border-border bg-black/50"
      )}
    >
      <span
        className={cn(
          "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[22px]" : "translate-x-[3px]"
        )}
      />
    </button>
  );
}

function ChoiceButton({ active, onClick, children, disabled = false, title, className }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40 sm:min-h-10",
        active
          ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
          : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground",
        className
      )}
    >
      {children}
    </button>
  );
}

function SectionCard({ title, hint, children, className }) {
  return (
    <section className={cn("rounded-xl border border-border/70 bg-black/30 px-3 py-2.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="text-xs font-medium text-foreground">{title}</h3>
        {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function RangeField({
  id,
  label,
  value,
  min,
  max,
  step = 0.01,
  display,
  hint,
  disabled = false,
  onChange,
}) {
  const keyboardRef = useRef(false);
  const NUDGE_KEYS = new Set([
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "PageUp",
    "PageDown",
  ]);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-foreground">
          {label}
        </label>
        <span className="font-display text-[11px] tabular-nums text-orange-300">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={display != null ? String(display) : undefined}
        onKeyDown={(event) => {
          if (NUDGE_KEYS.has(event.key)) keyboardRef.current = true;
        }}
        onPointerDown={() => {
          keyboardRef.current = false;
        }}
        onMouseDown={() => {
          keyboardRef.current = false;
        }}
        onTouchStart={() => {
          keyboardRef.current = false;
        }}
        onChange={(event) =>
          onChange(Number(event.target.value), event, keyboardRef.current)
        }
        className="mt-1 h-11 w-full touch-pan-y rounded accent-orange-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40 sm:h-10"
      />
      {hint && <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

function HexColorControl({ value, onChange, disabled = false, allowNone = false, inputLabel }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const safeHex = normalizeHexColor(value) || "#000000";
  const commitDraft = (raw) => {
    if (allowNone && String(raw).trim().toLowerCase() === "none") {
      onChange("none");
      return;
    }
    const normalized = normalizeHexColor(raw);
    if (normalized) onChange(normalized);
  };
  return (
    <label className="inline-flex h-11 items-center gap-2 rounded-lg border border-border bg-black/40 px-2 text-[11px] text-muted-foreground focus-within:border-orange-500/50 sm:h-10">
      <input
        type="color"
        value={safeHex}
        disabled={disabled}
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(event.target.value);
        }}
        aria-label={inputLabel || "Pick custom color"}
        className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent p-0 disabled:cursor-not-allowed sm:h-6 sm:w-6"
      />
      <input
        type="text"
        value={draft}
        disabled={disabled || allowNone}
        aria-label={`${inputLabel || "Custom color"} hex value`}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          if (allowNone && next.trim().toLowerCase() === "none") {
            onChange("none");
            return;
          }
          const normalized = normalizeHexColor(next);
          if (normalized) onChange(normalized);
        }}
        onBlur={() => setDraft(normalizeHexColor(draft) || (allowNone ? value : safeHex))}
        spellCheck={false}
        className="w-[72px] bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/60 disabled:opacity-50"
      />
    </label>
  );
}

function SwatchRow({ value, onChange, disabled = false, swatches = WATERMARK_COLOR_SWATCHES, labelPrefix = "Text color" }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {swatches.map((swatch) => (
        <button
          key={swatch.value}
          type="button"
          title={swatch.label}
          aria-label={`${labelPrefix}: ${swatch.label}`}
          aria-pressed={value === swatch.value}
          disabled={disabled}
          onClick={() => onChange(swatch.value)}
          className={cn(
            "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-40 sm:h-8 sm:w-8",
            value === swatch.value
              ? "scale-110"
              : "hover:scale-105"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "block h-8 w-8 rounded-full border border-white/25 sm:h-5 sm:w-5",
              value === swatch.value &&
                "ring-2 ring-orange-400 ring-offset-2 ring-offset-[#0b0b0c]"
            )}
            style={{ backgroundColor: swatch.value }}
          />
        </button>
      ))}
    </div>
  );
}

function positionLabel(row, col) {
  const vertical = ["top", "middle", "bottom"][row];
  const horizontal = ["left", "center", "right"][col];
  if (row === 1 && col === 1) return "Center";
  if (col === 1) return vertical === "middle" ? "Middle" : `${vertical} center`;
  if (row === 1) return `${horizontal} middle`;
  return `${vertical} ${horizontal}`;
}

/**
 * Shared admin promo-watermark editor used by both the showcase moderation
 * panel and the right-after-enhancement admin export flow.
 */
export function PromoWatermarkModal({
  open,
  imageSrc,
  title = "Promo watermark",
  subtitle = "",
  config,
  onClose,
  onApply,
  onRemove = null,
  showRemove = false,
  applyLabel = "Apply watermark",
  removeLabel = "Remove watermark",
  previewNote = null,
  savedEnabled = false,
}) {
  const [cfg, setCfg] = useState(() => normalizeWatermarkConfig(config));
  const [submitting, setSubmitting] = useState(null); // null | "apply" | "remove"
  const [error, setError] = useState("");
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [imgError, setImgError] = useState(false);
  const [dragMode, setDragMode] = useState(null);
  const [hitBox, setHitBox] = useState({ w: 0, h: 0 });
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [readyFonts, setReadyFonts] = useState({});
  const [fontSearch, setFontSearch] = useState("");
  const [fontCategory, setFontCategory] = useState("");
  const [fontResults, setFontResults] = useState([]);
  const [fontTotal, setFontTotal] = useState(0);
  const [fontLoading, setFontLoading] = useState(false);
  const [fontLoadingMore, setFontLoadingMore] = useState(false);
  const [fontLoadError, setFontLoadError] = useState("");
  const [fontTick, setFontTick] = useState(0);
  const fontGenerationRef = useRef(0);
  const fontLoadingMoreRef = useRef(false);
  const fontListRef = useRef(null);
  const fontSentinelRef = useRef(null);
  const fontPreviewRequestedRef = useRef(new Set());
  const [mobileTab, setMobileTab] = useState("text");
  const wrapRef = useRef(null);
  const previewRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const dragRef = useRef(null);
  const sliderSnapRef = useRef({ x: null, y: null });

  const busy = submitting !== null;
  const text = watermarkTextFor(cfg);
  const fontOpt = watermarkFontOption(cfg.font);
  const effectiveWeight = nearestWatermarkWeight(cfg.font, cfg.weight);
  const hasBackground = cfg.background !== "none";
  const configSignature = JSON.stringify(normalizeWatermarkConfig(config));

  useEffect(() => {
    if (!open) return;
    setCfg(normalizeWatermarkConfig(config));
    setError("");
    setSubmitting(null);
    setImgError(false);
    setNatural({ w: 0, h: 0 });
    setHitBox({ w: 0, h: 0 });
    setDragMode(null);
    setSnapEnabled(true);
    setMobileTab("text");
    dragRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, configSignature]);

  // Measure the available preview area and fit the image box to its aspect ratio.
  useEffect(() => {
    if (!open) return undefined;
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => {
      const availableWidth = el.clientWidth || 0;
      const fallbackHeight = Math.max(
        170,
        Math.round((window.innerHeight || 800) * 0.62)
      );
      const availableHeight = el.clientHeight || fallbackHeight;
      const maxHeight = Math.max(140, availableHeight);
      const imageWidth = natural.w > 0 ? natural.w : 4;
      const imageHeight = natural.h > 0 ? natural.h : 3;
      const ratio = imageWidth / imageHeight;
      let width = availableWidth;
      let height = width / ratio;
      if (height > maxHeight) {
        height = maxHeight;
        width = height * ratio;
      }
      const next = { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
      setBox((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener("resize", measure);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [open, natural.w, natural.h]);

  // Draw the watermark with the exact same canvas renderer used for exports.
  useEffect(() => {
    if (!open || !box.width || !box.height) return undefined;
    let cancelled = false;
    const render = async () => {
      await ensureWatermarkFont(cfg.font, cfg.weight);
      if (cancelled) return;
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const pixelWidth = Math.max(1, Math.round(box.width * dpr));
      const pixelHeight = Math.max(1, Math.round(box.height * dpr));
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, box.width, box.height);
      const layout = drawPromoWatermark(ctx, box.width, box.height, cfg);
      const nextBox = layout
        ? { w: Math.max(1, layout.boxW), h: Math.max(1, layout.boxH) }
        : { w: 0, h: 0 };
      setHitBox((prev) =>
        Math.abs(prev.w - nextBox.w) < 0.25 && Math.abs(prev.h - nextBox.h) < 0.25 ? prev : nextBox
      );
    };
    render();
    return () => {
      cancelled = true;
    };
  }, [open, box.width, box.height, cfg]);

  // Load only the currently selected font (the modal used to rely on the
  // startup preload of all seven fonts). The canvas render awaits the font
  // before drawing; this effect also refreshes CSS previews/pickers.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      await ensureWatermarkFont(cfg.font, cfg.weight);
      if (cancelled) return;
      if (isDynamicWatermarkFont(cfg.font)) {
        try {
          await fetchWatermarkFontMeta(cfg.font);
          if (cancelled) return;
          setCfg((prev) => {
            if (prev.font !== cfg.font) return prev;
            const snapped = nearestWatermarkWeight(prev.font, prev.weight);
            return snapped === prev.weight ? prev : { ...prev, weight: snapped };
          });
          setFontTick((tick) => tick + 1);
        } catch {
          // Fallback stack remains usable if the metadata endpoint is unavailable.
        }
      }
      if (cancelled) return;
      setReadyFonts((prev) => (prev[cfg.font] ? prev : { ...prev, [cfg.font]: true }));
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [open, cfg.font, cfg.weight]);

  const preloadDynamicFont = useCallback((fontId) => {
    const id = String(fontId || "").trim();
    if (!id || fontPreviewRequestedRef.current.has(id)) return;
    fontPreviewRequestedRef.current.add(id);
    ensureWatermarkFont(id, FONT_PREVIEW_WEIGHT).then(() => {
      setReadyFonts((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
    });
  }, []);

  // Searchable Fontsource catalog (public API) for the "more fonts" picker.
  // Loads pages of FONT_PAGE_SIZE; more pages arrive on scroll/button.
  useEffect(() => {
    if (!open) return undefined;
    const generation = fontGenerationRef.current + 1;
    fontGenerationRef.current = generation;
    fontLoadingMoreRef.current = false;
    setFontLoading(true);
    setFontLoadingMore(false);
    setFontResults([]);
    setFontTotal(0);
    setFontLoadError("");
    const query = fontSearch.trim();
    const timer = window.setTimeout(
      () => {
        const params = new URLSearchParams({ limit: String(FONT_PAGE_SIZE) });
        if (query) params.set("q", query);
        if (fontCategory) params.set("category", fontCategory);
        fetch(`/api/watermark/fonts?${params.toString()}`, {
          headers: { Accept: "application/json" },
        })
          .then((response) => {
            if (!response.ok) throw new Error("Could not load the font catalog.");
            return response.json();
          })
          .then((data) => {
            if (fontGenerationRef.current !== generation) return;
            const items = Array.isArray(data?.items) ? data.items : [];
            items.forEach((item) => {
              if (item && !item.builtin) registerWatermarkFontMeta(item);
            });
            setFontResults(items);
            setFontTotal(Number(data?.total) || items.length);
            setFontLoadError("");
          })
          .catch(() => {
            if (fontGenerationRef.current === generation) {
              setFontLoadError("Could not load the font catalog. Built-in fonts still work.");
            }
          })
          .finally(() => {
            if (fontGenerationRef.current === generation) setFontLoading(false);
          });
      },
      query ? 220 : 0
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, fontSearch, fontCategory]);

  const loadMoreFonts = useCallback(async () => {
    if (!open || fontLoading || fontLoadingMoreRef.current) return;
    if (!fontTotal || fontResults.length >= fontTotal) return;
    const generation = fontGenerationRef.current;
    const offset = fontResults.length;
    const query = fontSearch.trim();
    fontLoadingMoreRef.current = true;
    setFontLoadingMore(true);
    try {
      const params = new URLSearchParams({
        limit: String(FONT_PAGE_SIZE),
        offset: String(offset),
      });
      if (query) params.set("q", query);
      if (fontCategory) params.set("category", fontCategory);
      const response = await fetch(`/api/watermark/fonts?${params.toString()}`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Could not load the font catalog.");
      const data = await response.json();
      if (fontGenerationRef.current !== generation) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      items.forEach((item) => {
        if (item && !item.builtin) registerWatermarkFontMeta(item);
      });
      if (!items.length) {
        setFontTotal(offset);
        setFontLoadError("");
        return;
      }
      setFontResults((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const next = [...prev];
        for (const item of items) {
          if (item && item.id && !seen.has(item.id)) {
            seen.add(item.id);
            next.push(item);
          }
        }
        return next;
      });
      setFontTotal(Number(data?.total) || offset + items.length);
      setFontLoadError("");
    } catch {
      if (fontGenerationRef.current === generation) {
        setFontLoadError("Could not load more fonts. Try again or search by name.");
      }
    } finally {
      if (fontGenerationRef.current === generation) {
        fontLoadingMoreRef.current = false;
        setFontLoadingMore(false);
      }
    }
  }, [
    open,
    fontLoading,
    fontResults.length,
    fontTotal,
    fontSearch,
    fontCategory,
  ]);

  // Auto-load the next font page when the bottom sentinel scrolls into view.
  useEffect(() => {
    if (!open) return undefined;
    const sentinel = fontSentinelRef.current;
    const list = fontListRef.current;
    if (!sentinel || !list || typeof IntersectionObserver === "undefined") return undefined;
    if (fontLoading || fontLoadingMore || !fontTotal || fontResults.length >= fontTotal) {
      return undefined;
    }
    const style = window.getComputedStyle(list);
    const scrollable =
      /(auto|scroll)/.test(style.overflowY) && list.scrollHeight > list.clientHeight + 1;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreFonts();
        }
      },
      { root: scrollable ? list : null, rootMargin: "140px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    open,
    fontLoading,
    fontLoadingMore,
    fontResults.length,
    fontTotal,
    loadMoreFonts,
  ]);

  // Preview each visible Fontsource font in its own typeface automatically.
  useEffect(() => {
    if (!open) return undefined;
    const list = fontListRef.current;
    if (!list) return undefined;
    const nodes = Array.from(list.querySelectorAll("[data-font-preview-id]")).filter(
      (node) => {
        const id = node.getAttribute("data-font-preview-id") || "";
        return id && !fontPreviewRequestedRef.current.has(id);
      }
    );
    if (!nodes.length) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      nodes.forEach((node) => preloadDynamicFont(node.getAttribute("data-font-preview-id")));
      return undefined;
    }
    const style = window.getComputedStyle(list);
    const scrollable =
      /(auto|scroll)/.test(style.overflowY) && list.scrollHeight > list.clientHeight + 1;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = entry.target.getAttribute("data-font-preview-id") || "";
          observer.unobserve(entry.target);
          if (id) preloadDynamicFont(id);
        }
      },
      { root: scrollable ? list : null, rootMargin: "100px 0px" }
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [open, fontResults, preloadDynamicFont]);

  const preloadFontOption = (fontValue) => {
    const opt = watermarkFontOption(fontValue);
    if (opt.dynamic) return;
    const weight = Math.min(opt.maxWeight, Math.max(opt.minWeight, cfg.weight));
    ensureWatermarkFont(opt.value, weight).then(() => {
      setReadyFonts((prev) => (prev[opt.value] ? prev : { ...prev, [opt.value]: true }));
    });
  };

  const snapThresholdX = box.width
    ? Math.min(0.05, Math.max(0.022, 12 / box.width))
    : 0.02;
  const snapThresholdY = box.height
    ? Math.min(0.05, Math.max(0.022, 12 / box.height))
    : 0.02;
  const snappedGuideX = snapEnabled
    ? WATERMARK_GUIDES.find((guide) => Math.abs(cfg.x - round4(guide)) < 1e-9) ?? null
    : null;
  const snappedGuideY = snapEnabled
    ? WATERMARK_GUIDES.find((guide) => Math.abs(cfg.y - round4(guide)) < 1e-9) ?? null
    : null;

  const snapThresholdFor = (axis) => (axis === "x" ? snapThresholdX : snapThresholdY);

  const applySnap = (nextX, nextY, allowSnap = snapEnabled) => {
    if (!allowSnap) return { x: round4(nextX), y: round4(nextY) };
    const gx = nearestWatermarkGuide(nextX, snapThresholdX);
    const gy = nearestWatermarkGuide(nextY, snapThresholdY);
    return {
      x: round4(gx ?? nextX),
      y: round4(gy ?? nextY),
    };
  };

  // Sticky magnetic snap for keyboard nudges: moving away from a guide leaves
  // the magnet immediately, while moving toward it (or crossing it) snaps.
  const nudgeAxisValue = (axis, rawValue, currentValue, allowSnap) => {
    const next = clampValue(rawValue, 0, 1);
    if (!allowSnap) return round4(next);
    const guideRaw = nearestWatermarkGuide(next, snapThresholdFor(axis));
    if (guideRaw === null) return round4(next);
    const guide = round4(guideRaw);
    const dCur = currentValue - guide;
    const dNext = next - guide;
    const movingAway =
      Math.abs(dCur) < 1e-9
        ? Math.abs(dNext) > 1e-9
        : Math.sign(dCur) === Math.sign(dNext) &&
          Math.abs(dNext) > Math.abs(dCur) + 1e-9;
    return movingAway ? round4(next) : guide;
  };

  const updatePosition = (nextX, nextY, allowSnap = snapEnabled) => {
    const next = applySnap(clampValue(nextX, 0, 1), clampValue(nextY, 0, 1), allowSnap);
    setCfg((prev) => ({ ...prev, ...next }));
  };

  // Position sliders can be controlled by pointer drags or keyboard arrows.
  // A controlled range input resets to the snapped value between keyboard
  // steps, so repeated identical input must be allowed to escape the magnet.
  const handlePositionSlider = (axis, value, event, fromKeyboard = false) => {
    const raw = clampValue(value, 0, 1);
    const allowSnap = snapEnabled && !event?.altKey;
    if (!allowSnap) {
      sliderSnapRef.current = { ...sliderSnapRef.current, [axis]: null };
      setCfg((prev) => ({ ...prev, [axis]: round4(raw) }));
      return;
    }
    const guideRaw = nearestWatermarkGuide(raw, snapThresholdFor(axis));
    const guide = guideRaw === null ? null : round4(guideRaw);
    if (fromKeyboard) {
      // Keyboard nudges use the live value as the "previous" position so a
      // single ArrowRight from a snapped center guide moves off it right away,
      // while nudging toward a guide still snaps onto it.
      if (guide === null) {
        sliderSnapRef.current = { ...sliderSnapRef.current, [axis]: null };
        setCfg((prev) => ({ ...prev, [axis]: round4(raw) }));
        return;
      }
      const current = Number(cfg[axis]) || 0;
      const currentDist = Math.abs(current - guide);
      const nextDist = Math.abs(raw - guide);
      const result = nextDist > currentDist + 1e-9 ? round4(raw) : guide;
      sliderSnapRef.current = {
        ...sliderSnapRef.current,
        [axis]: { raw, result, ts: Date.now() },
      };
      setCfg((prevState) => ({ ...prevState, [axis]: result }));
      return;
    }
    const now = Date.now();
    const prev = sliderSnapRef.current[axis];
    const continuous =
      prev &&
      now - prev.ts < 1200 &&
      Math.abs(cfg[axis] - prev.result) < 1e-9;
    let result;
    if (guide === null) {
      result = round4(raw);
    } else if (continuous && prev.result === guide) {
      // Previously snapped to this guide. Moving away (or a repeated controlled
      // input that resets to the same raw value) must escape the magnet;
      // moving closer stays snapped.
      const prevDist = Math.abs(prev.raw - guide);
      const nextDist = Math.abs(raw - guide);
      const movingAway =
        nextDist > prevDist + 1e-9 || Math.abs(raw - prev.raw) < 1e-9;
      result = movingAway ? round4(raw) : guide;
    } else if (continuous && prev.result !== guide) {
      const prevDist = Math.abs(prev.raw - guide);
      const nextDist = Math.abs(raw - guide);
      result = nextDist > prevDist + 1e-9 ? round4(raw) : guide;
    } else {
      result = guide;
    }
    sliderSnapRef.current = {
      ...sliderSnapRef.current,
      [axis]: { raw, result, ts: now },
    };
    setCfg((prevState) => ({ ...prevState, [axis]: result }));
  };

  const beginDrag = (event) => {
    if (!cfg.enabled || busy) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origX: cfg.x,
      origY: cfg.y,
    };
    setDragMode("move");
  };

  const moveDrag = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    event.preventDefault();
    const rawX = drag.origX + (event.clientX - drag.startX) / rect.width;
    const rawY = drag.origY + (event.clientY - drag.startY) / rect.height;
    const allowSnap = snapEnabled && !event.altKey;
    updatePosition(rawX, rawY, allowSnap);
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (event?.pointerId !== undefined && drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragMode(null);
    try {
      event?.currentTarget?.releasePointerCapture?.(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handleOverlayKeyDown = (event) => {
    if (!cfg.enabled || busy) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;
    event.preventDefault();
    const allowSnap = snapEnabled && !event.altKey;
    if (dx !== 0) {
      const nextX = nudgeAxisValue("x", cfg.x + dx, cfg.x, allowSnap);
      setCfg((prev) => ({ ...prev, x: nextX }));
    } else if (dy !== 0) {
      const nextY = nudgeAxisValue("y", cfg.y + dy, cfg.y, allowSnap);
      setCfg((prev) => ({ ...prev, y: nextY }));
    }
  };

  const selectBackground = (background) => {
    setCfg((prev) => ({
      ...prev,
      background,
      color:
        background === "#000000"
          ? "#f97316"
          : background === "#f97316"
          ? "#000000"
          : background === "#ffffff"
          ? "#000000"
          : prev.color,
    }));
  };

  const selectFont = (nextFont) => {
    const id = String(nextFont || "").trim().toLowerCase();
    if (!id) return;
    const builtinOpt = watermarkFontOption(id);
    if (!builtinOpt.dynamic) {
      preloadFontOption(builtinOpt.value);
      setCfg((prev) => {
        const weight = Math.min(
          builtinOpt.maxWeight,
          Math.max(builtinOpt.minWeight, prev.weight)
        );
        return { ...prev, font: builtinOpt.value, weight };
      });
      return;
    }
    setCfg((prev) => ({ ...prev, font: id }));
    preloadDynamicFont(id);
    (async () => {
      try {
        await fetchWatermarkFontMeta(id);
        await ensureWatermarkFont(id, cfg.weight);
        setCfg((prev) => {
          if (prev.font !== id) return prev;
          return { ...prev, font: id, weight: nearestWatermarkWeight(id, prev.weight) };
        });
        setReadyFonts((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
        setFontTick((tick) => tick + 1);
      } catch {
        // Keep the selection; the stack falls back to a system font if offline.
      }
    })();
  };

  const resetToDefaults = () => {
    sliderSnapRef.current = { x: null, y: null };
    setCfg(normalizeWatermarkConfig(WATERMARK_DEFAULTS));
  };

  const submit = async (event, mode) => {
    event?.preventDefault?.();
    if (busy) return;
    setError("");
    setSubmitting(mode);
    try {
      const next = normalizeWatermarkConfig(cfg);
      await ensureWatermarkFont(next.font, next.weight);
      if (mode === "remove") {
        if (onRemove) await onRemove({ ...next, enabled: false });
      } else {
        await onApply(next);
      }
      setSubmitting(null);
    } catch (err) {
      setError(
        err?.message ||
          (mode === "remove"
            ? "Could not remove the promo watermark."
            : "Could not apply the promo watermark.")
      );
      setSubmitting(null);
    }
  };

  const previewStyle = useMemo(
    () => ({
      fontFamily: fontOpt.stack,
      fontWeight: effectiveWeight,
      letterSpacing: `${cfg.letter_spacing}em`,
      color: cfg.color,
      backgroundColor: hasBackground ? cfg.background : "transparent",
      opacity: cfg.opacity,
      outline: cfg.outline
        ? `${Math.max(1, Math.round(cfg.outline_width * 100))}px solid ${cfg.outline_color}`
        : "none",
    }),
    [cfg, fontOpt.stack, hasBackground, effectiveWeight, fontTick]
  );

  const quickColumns = [0.15, 0.5, 0.85];
  const quickRows = [0.12, 0.5, 0.88];
  const dynamicFontResults = fontResults.filter((item) => isDynamicWatermarkFont(item.id));
  const tabClass = (tab) =>
    cn("space-y-4", mobileTab === tab ? "block" : "hidden", "lg:block");

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={title}
      subtitle={subtitle}
      fullscreen
      zClass="z-[110]"
      className="sm:w-[min(96vw,1500px)] sm:max-w-none"
      bodyClassName="min-h-0 flex-1 overflow-hidden p-0"
    >
      <form
        onSubmit={(event) => submit(event, "apply")}
        className="flex h-full min-h-0 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] xl:grid-cols-[minmax(0,1fr)_minmax(420px,500px)]"
      >
        {/* Large sticky preview column */}
        <div className="flex h-[38dvh] min-h-[220px] max-h-[360px] shrink-0 flex-col border-b border-border/70 bg-black/40 p-2 sm:p-4 lg:h-auto lg:max-h-none lg:min-h-0 lg:flex-1 lg:border-b-0 lg:border-r lg:border-border/70 lg:p-5">
          <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-border/70 bg-black/50 p-1.5 sm:p-3">
            <div ref={wrapRef} className="flex h-full w-full items-center justify-center">
              {box.width > 0 && (
              <div
                ref={previewRef}
                className="relative select-none overflow-hidden rounded-lg bg-black"
                style={{ width: `${box.width}px`, height: `${box.height}px` }}
              >
                {!imgError && imageSrc && (
                  <img
                    src={imageSrc}
                    alt="Watermark preview"
                    draggable={false}
                    onLoad={(event) => {
                      const img = event.currentTarget;
                      if (img.naturalWidth && img.naturalHeight) {
                        setNatural((prev) =>
                          prev.w === img.naturalWidth && prev.h === img.naturalHeight
                            ? prev
                            : { w: img.naturalWidth, h: img.naturalHeight }
                        );
                      }
                    }}
                    onError={() => setImgError(true)}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  />
                )}
                {imgError && (
                  <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-red-300">
                    Could not load the image preview.
                  </div>
                )}

                {/* Alignment guides: center + thirds, stronger when snapped */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5]">
                  {WATERMARK_GUIDES.map((guide) => {
                    const active = snappedGuideX === guide;
                    return (
                      <span
                        key={`v-${guide}`}
                        className={cn(
                          "absolute top-0 h-full w-px -translate-x-1/2",
                          active
                            ? "bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.9)]"
                            : guide === 0.5
                            ? "bg-white/35"
                            : "bg-white/15"
                        )}
                        style={{ left: `${guide * 100}%` }}
                      />
                    );
                  })}
                  {WATERMARK_GUIDES.map((guide) => {
                    const active = snappedGuideY === guide;
                    return (
                      <span
                        key={`h-${guide}`}
                        className={cn(
                          "absolute left-0 h-px w-full -translate-y-1/2",
                          active
                            ? "bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.9)]"
                            : guide === 0.5
                            ? "bg-white/35"
                            : "bg-white/15"
                        )}
                        style={{ top: `${guide * 100}%` }}
                      />
                    );
                  })}
                  <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/60" />
                </div>

                {/* Watermark pixels: same canvas renderer as the export */}
                <canvas
                  ref={previewCanvasRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                />

                {cfg.enabled && hitBox.w > 0 && (
                  <div
                    role="group"
                    tabIndex={0}
                    aria-label="Watermark overlay. Drag to move, use the arrow keys, or use the Position and Size controls."
                    onPointerDown={beginDrag}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onLostPointerCapture={endDrag}
                    onKeyDown={handleOverlayKeyDown}
                    className={cn(
                      "absolute z-20 cursor-grab touch-none select-none rounded-sm outline-none ring-1 transition-shadow focus-visible:ring-orange-400",
                      dragMode === "move"
                        ? "cursor-grabbing ring-orange-400/80"
                        : "ring-transparent hover:ring-orange-400/60"
                    )}
                    style={{
                      left: `${cfg.x * 100}%`,
                      top: `${cfg.y * 100}%`,
                      width: `${Math.max(20, hitBox.w)}px`,
                      height: `${Math.max(20, hitBox.h)}px`,
                      transform: `translate(-50%, -50%) rotate(${cfg.rotation}deg)`,
                    }}
                  />
                )}

                {!cfg.enabled && (
                  <span className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
                    Watermark off — image saved without it
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-1.5 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] text-muted-foreground sm:text-[11px] lg:mt-0 lg:gap-x-4 lg:gap-y-1.5">
          <span className="hidden items-center gap-1.5 lg:inline-flex">
            <Move className="h-3.5 w-3.5 text-orange-400" />
            Drag the watermark to position it · guides magnet at center and thirds
            {snapEnabled ? " · hold Alt while dragging or nudging to bypass" : ""}
          </span>
          <span className="inline-flex items-center gap-1 lg:hidden">
            <Move className="h-3 w-3 text-orange-400" />
            Drag to position
          </span>
          <span className="font-display tabular-nums text-foreground/80">
            x {(cfg.x * 100).toFixed(0)}% · y {(cfg.y * 100).toFixed(0)}% · width{" "}
            {(cfg.scale * 100).toFixed(0)}%
            {snappedGuideX !== null || snappedGuideY !== null ? (
              <span className="ml-2 text-orange-300">· snapped</span>
            ) : null}
          </span>
        </div>
        </div>

        {/* Side controls panel — mobile tabs keep the preview fixed while one
            group of controls scrolls; desktop shows every group in one column. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            role="tablist"
            aria-label="Watermark controls"
            className="flex shrink-0 gap-1 border-b border-border/70 bg-black/40 p-1.5 lg:hidden"
          >
            {[
              { id: "text", label: "Text" },
              { id: "font", label: "Font" },
              { id: "style", label: "Style" },
              { id: "layout", label: "Layout" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mobileTab === tab.id}
                onClick={() => setMobileTab(tab.id)}
                className={cn(
                  "min-h-10 flex-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40",
                  mobileTab === tab.id
                    ? "bg-orange-500/15 text-orange-300"
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
            <div className="space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{error}</span>
              </div>
            )}

            <div className={tabClass("text")}>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground">Watermark</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {cfg.enabled
                    ? "On — the watermark is included when this image is saved."
                    : "Off — the image will be saved without a watermark. Turn it on to re-enable."}
                </p>
              </div>
              <label className="inline-flex shrink-0 items-center gap-2 text-xs font-medium text-foreground">
                <span aria-live="polite">{cfg.enabled ? "On" : "Off"}</span>
                <Toggle
                  checked={cfg.enabled}
                  onChange={(value) =>
                    setCfg((prev) => ({ ...prev, enabled: value }))
                  }
                  label="Enable watermark"
                  disabled={busy}
                />
              </label>
            </div>

        {/* Content + typography */}
        <SectionCard title="Content" hint="Custom text supports line breaks (up to 6 lines)">
          <label htmlFor="watermark-text" className="sr-only">
            Watermark text
          </label>
          <textarea
            id="watermark-text"
            data-testid="watermark-text"
            rows={2}
            value={cfg.text}
            maxLength={200}
            disabled={busy}
            onChange={(event) =>
              setCfg((prev) => ({ ...prev, text: event.target.value }))
            }
            onBlur={(event) =>
              setCfg((prev) => ({
                ...prev,
                text: event.target.value.trim() || WATERMARK_BASE_TEXT,
              }))
            }
            placeholder={WATERMARK_BASE_TEXT}
            className="w-full resize-y rounded-lg border border-border bg-black/50 px-3 py-2 text-sm text-white outline-none placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20"
          />
          <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {WATERMARK_CASES.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={cfg.case === option.value}
                  onClick={() => setCfg((prev) => ({ ...prev, case: option.value }))}
                  disabled={busy}
                >
                  {option.label}
                </ChoiceButton>
              ))}
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>∞ mark</span>
              <Toggle
                checked={cfg.mark}
                onChange={(value) => setCfg((prev) => ({ ...prev, mark: value }))}
                label="Show infinity mark"
                disabled={busy}
              />
            </label>
          </div>
        </SectionCard>
            </div>

        <div className={tabClass("font")}>
        <SectionCard
          title="Font"
          hint="All fonts preview in their own typeface · scroll for more"
        >
          <div
            data-testid="watermark-font"
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
          >
            {WATERMARK_FONTS.map((font) => (
              <button
                key={font.value}
                type="button"
                aria-pressed={cfg.font === font.value}
                onClick={() => selectFont(font.value)}
                onPointerEnter={() => preloadFontOption(font.value)}
                onFocus={() => preloadFontOption(font.value)}
                disabled={busy}
                style={{
                  fontFamily: font.stack,
                  fontWeight: Math.min(font.maxWeight, Math.max(font.minWeight, cfg.weight)),
                }}
                className={cn(
                  "min-h-11 truncate rounded-lg border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40 sm:min-h-10",
                  cfg.font === font.value
                    ? "border-orange-500/60 bg-orange-500/15 text-orange-200"
                    : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                )}
              >
                {font.label}
              </button>
            ))}
          </div>
          <div className="mt-3 rounded-xl border border-border/70 bg-black/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">
                More fonts{" "}
                <span className="font-normal text-muted-foreground/70">
                  · thousands of open-source families via Fontsource
                </span>
              </p>
              {isDynamicWatermarkFont(cfg.font) && (
                <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">
                  Selected: {fontOpt.label}
                </span>
              )}
            </div>
            <label className="relative mt-2 block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={fontSearch}
                disabled={busy}
                onChange={(event) => {
                  setFontCategory("");
                  setFontSearch(event.target.value);
                }}
                placeholder="Search fonts by name — e.g. Bebas, Lobster, Cinzel…"
                aria-label="Search fonts"
                className="h-10 w-full rounded-lg border border-border bg-black/50 pl-8 pr-3 text-xs text-white outline-none placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20 disabled:opacity-40"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                ["", "All"],
                ["sans-serif", "Sans"],
                ["serif", "Serif"],
                ["display", "Display"],
                ["handwriting", "Script"],
                ["monospace", "Mono"],
              ].map(([value, label]) => (
                <button
                  key={value || "all"}
                  type="button"
                  aria-pressed={fontCategory === value}
                  disabled={busy}
                  onClick={() => setFontCategory(value)}
                  className={cn(
                    "min-h-8 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
                    fontCategory === value
                      ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                      : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {fontLoadError && (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-300">{fontLoadError}</p>
            )}
            <div
              ref={fontListRef}
              data-testid="watermark-font-catalog"
              className="mt-2 pr-1 lg:max-h-56 lg:overflow-y-auto"
            >
              {fontLoading && dynamicFontResults.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />
                  Loading fonts…
                </div>
              ) : dynamicFontResults.length ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {dynamicFontResults.map((font) => {
                    const selected =
                      cfg.font === font.id && isDynamicWatermarkFont(font.id);
                    const loaded = readyFonts[font.id];
                    const option = watermarkFontOption(font.id);
                    return (
                      <button
                        key={font.id}
                        type="button"
                        data-font-preview-id={font.id}
                        aria-label={`Use font ${font.family}`}
                        aria-pressed={selected}
                        disabled={busy}
                        onClick={() => selectFont(font.id)}
                        style={{
                          fontFamily: loaded ? option.stack : undefined,
                          fontWeight: loaded
                            ? nearestWatermarkWeight(font.id, FONT_PREVIEW_WEIGHT)
                            : undefined,
                        }}
                        className={cn(
                          "flex min-h-10 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
                          selected
                            ? "border-orange-500/60 bg-orange-500/15 text-orange-200"
                            : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                        )}
                      >
                        <span className="truncate">{font.family}</span>
                        <span className="shrink-0 text-[9px] uppercase tracking-wider text-muted-foreground/60">
                          {font.category ? font.category.replace("-", " ") : "font"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="py-3 text-center text-xs text-muted-foreground">
                  {fontSearch.trim()
                    ? "No fonts match that search."
                  : "No additional fonts in this category."}
                </p>
              )}
              {fontResults.length < fontTotal && (
                <div ref={fontSentinelRef} className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={loadMoreFonts}
                    disabled={busy || fontLoadingMore}
                    className="min-h-10 w-full"
                  >
                    {fontLoadingMore ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    {fontLoadingMore
                      ? "Loading more fonts…"
                      : `Load more fonts (${Math.max(0, fontTotal - fontResults.length)} left)`}
                  </Button>
                </div>
              )}
              {fontTotal > 0 && fontResults.length >= fontTotal && dynamicFontResults.length > 0 && (
                <p className="mt-2 text-center text-[10px] text-muted-foreground/70">
                  All {fontTotal} catalog fonts loaded
                </p>
              )}
            </div>
            {fontTotal > 0 && (
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground/70">
                Showing {dynamicFontResults.length} additional font
                {dynamicFontResults.length === 1 ? "" : "s"} · {fontTotal} catalog font
                {fontTotal === 1 ? "" : "s"} total
                {fontResults.length < fontTotal
                  ? " — scroll or load more to browse the rest."
                  : "."}
              </p>
            )}
          </div>
        </SectionCard>
        </div>

        <div className={tabClass("layout")}>
        <SectionCard title="Size, weight & spacing">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <RangeField
              id="watermark-weight"
              label="Boldness"
              value={cfg.weight}
              min={fontOpt.minWeight}
              max={fontOpt.maxWeight}
              step={10}
              display={`${effectiveWeight} · ${weightLabel(effectiveWeight)}`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  weight: nearestWatermarkWeight(
                    prev.font,
                    clampValue(value, fontOpt.minWeight, fontOpt.maxWeight)
                  ),
                }))
              }
            />
            <RangeField
              id="watermark-scale"
              label="Size (overlay width)"
              value={cfg.scale}
              min={0.05}
              max={0.95}
              step={0.01}
              display={`${Math.round(cfg.scale * 100)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  scale: round4(clampValue(value, 0.05, 0.95)),
                }))
              }
            />
            <RangeField
              id="watermark-letter-spacing"
              label="Letter spacing"
              value={cfg.letter_spacing}
              min={-0.08}
              max={0.5}
              step={0.005}
              display={`${cfg.letter_spacing >= 0 ? "+" : ""}${(cfg.letter_spacing * 100).toFixed(1)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  letter_spacing: round4(clampValue(value, -0.08, 0.5)),
                }))
              }
            />
            <RangeField
              id="watermark-line-height"
              label="Line height"
              value={cfg.line_height}
              min={0.8}
              max={2}
              step={0.01}
              display={`${Math.round(cfg.line_height * 100)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  line_height: round4(clampValue(value, 0.8, 2)),
                }))
              }
            />
            <RangeField
              id="watermark-opacity"
              label="Opacity"
              value={cfg.opacity}
              min={0.05}
              max={1}
              step={0.01}
              display={`${Math.round(cfg.opacity * 100)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  opacity: round4(clampValue(value, 0.05, 1)),
                }))
              }
            />
            <RangeField
              id="watermark-rotation"
              label="Rotation"
              value={cfg.rotation}
              min={-180}
              max={180}
              step={1}
              display={`${cfg.rotation}°`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  rotation: Math.round(clampValue(value, -180, 180)),
                }))
              }
            />
          </div>
        </SectionCard>
        </div>

        <div className={tabClass("style")}>
        {/* Colors */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SectionCard title="Text color" className="h-full">
            <div data-testid="watermark-color">
              <SwatchRow
                value={cfg.color}
                onChange={(value) => setCfg((prev) => ({ ...prev, color: value }))}
                disabled={busy}
                labelPrefix="Text color"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <HexColorControl
                  value={cfg.color}
                  onChange={(value) => setCfg((prev) => ({ ...prev, color: value }))}
                  disabled={busy}
                  inputLabel="Text color"
                />
                <span className="text-[10px] text-muted-foreground">{cfg.color}</span>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Text outline" className="h-full">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Stroke around each glyph for contrast on busy photos.
              </p>
              <Toggle
                checked={cfg.outline}
                onChange={(value) => setCfg((prev) => ({ ...prev, outline: value }))}
                label="Enable text outline"
                disabled={busy}
              />
            </div>
            <div className={cn("mt-2 space-y-2", !cfg.outline && "opacity-60")}>
              <SwatchRow
                value={cfg.outline_color}
                onChange={(value) => setCfg((prev) => ({ ...prev, outline_color: value }))}
                disabled={busy}
                labelPrefix="Outline color"
              />
              <div className="flex flex-wrap items-center gap-2">
                <HexColorControl
                  value={cfg.outline_color}
                  onChange={(value) =>
                    setCfg((prev) => ({ ...prev, outline_color: value }))
                  }
                  disabled={busy}
                  inputLabel="Outline color"
                />
                <span className="font-display text-[11px] tabular-nums text-orange-300">
                  {(cfg.outline_width * 100).toFixed(0)}%
                </span>
              </div>
              <RangeField
                id="watermark-outline-width"
                label="Outline thickness"
                value={cfg.outline_width}
                min={0}
                max={0.35}
                step={0.005}
                display={`${(cfg.outline_width * 100).toFixed(1)}%`}
                disabled={busy}
                onChange={(value) =>
                  setCfg((prev) => ({
                    ...prev,
                    outline_width: round4(clampValue(value, 0, 0.35)),
                  }))
                }
              />
            </div>
          </SectionCard>
        </div>

        {/* Background box + centering */}
        <SectionCard
          title="Background box"
          hint="Text is centered vertically and horizontally inside the box"
        >
          <div data-testid="watermark-background" className="flex flex-wrap items-center gap-1.5">
            {WATERMARK_BACKGROUND_PRESETS.map((option) => (
              <ChoiceButton
                key={option.value}
                active={cfg.background === option.value}
                onClick={() => selectBackground(option.value)}
                disabled={busy}
              >
                <span className="inline-flex items-center gap-1.5">
                  {option.value !== "none" && (
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-white/30"
                      style={{ backgroundColor: option.value }}
                    />
                  )}
                  {option.label}
                </span>
              </ChoiceButton>
            ))}
            <HexColorControl
              value={cfg.background === "none" ? "#000000" : cfg.background}
              onChange={(value) => setCfg((prev) => ({ ...prev, background: value }))}
              disabled={busy}
              inputLabel="Background color"
            />
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            Black and orange presets automatically pair a readable text color; you can always
            override the text or background color above.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <RangeField
              id="watermark-background-opacity"
              label="Background opacity"
              value={cfg.background_opacity}
              min={0}
              max={1}
              step={0.01}
              display={`${Math.round(cfg.background_opacity * 100)}%`}
              disabled={busy || !hasBackground}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  background_opacity: round4(clampValue(value, 0, 1)),
                }))
              }
            />
            <RangeField
              id="watermark-padding-x"
              label="Box padding X"
              value={cfg.padding_x}
              min={0}
              max={1.5}
              step={0.01}
              display={`${(cfg.padding_x * 100).toFixed(0)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  padding_x: round4(clampValue(value, 0, 1.5)),
                }))
              }
            />
            <RangeField
              id="watermark-padding-y"
              label="Box padding Y"
              value={cfg.padding_y}
              min={0}
              max={1.5}
              step={0.01}
              display={`${(cfg.padding_y * 100).toFixed(0)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  padding_y: round4(clampValue(value, 0, 1.5)),
                }))
              }
            />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <RangeField
              id="watermark-radius"
              label="Corner radius"
              value={cfg.radius}
              min={0}
              max={1.5}
              step={0.01}
              display={`${(cfg.radius * 100).toFixed(0)}%`}
              disabled={busy}
              onChange={(value) =>
                setCfg((prev) => ({
                  ...prev,
                  radius: round4(clampValue(value, 0, 1.5)),
                }))
              }
            />
            <div>
              <p className="text-xs font-medium text-foreground">Text alignment in box</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {WATERMARK_ALIGN_OPTIONS.map((option) => {
                  const Icon =
                    option.value === "left"
                      ? AlignLeft
                      : option.value === "right"
                        ? AlignRight
                        : AlignCenter;
                  return (
                    <ChoiceButton
                      key={option.value}
                      active={cfg.align === option.value}
                      onClick={() =>
                        setCfg((prev) => ({ ...prev, align: option.value }))
                      }
                      disabled={busy}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5" />
                        {option.label}
                      </span>
                    </ChoiceButton>
                  );
                })}
              </div>
            </div>
          </div>
        </SectionCard>
        </div>

        <div className={tabClass("layout")}>
        {/* Position + snapping */}
        <SectionCard title="Position & guides">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-1.5 text-[11px] text-muted-foreground">Quick position</p>
              <div className="grid w-fit grid-cols-3 gap-1" role="group" aria-label="Quick watermark position">
                {quickRows.map((y, row) =>
                  quickColumns.map((x, col) => {
                    const active =
                      Math.abs(cfg.x - x) < 0.015 && Math.abs(cfg.y - y) < 0.015;
                    return (
                      <button
                        key={`${row}-${col}`}
                        type="button"
                        title={positionLabel(row, col)}
                        aria-label={`Move watermark ${positionLabel(row, col)}`}
                        aria-pressed={active}
                        disabled={busy}
                        onClick={() => setCfg((prev) => ({ ...prev, x, y }))}
                        className={cn(
                          "h-11 w-11 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
                          active
                            ? "border-orange-500/70 bg-orange-500/25"
                            : "border-border bg-black/40 hover:border-orange-500/40"
                        )}
                      />
                    );
                  })
                )}
              </div>
            </div>
            <div className="min-w-[180px] flex-1 space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-black/30 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-foreground">
                  <Magnet className="h-3.5 w-3.5 text-orange-400" />
                  Snap to guides
                </span>
                <Toggle
                  checked={snapEnabled}
                  onChange={setSnapEnabled}
                  label="Snap to guides"
                  disabled={busy}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <RangeField
                  id="watermark-x"
                  label="Horizontal position"
                  value={cfg.x}
                  min={0}
                  max={1}
                  step={0.005}
                  display={`${Math.round(cfg.x * 100)}%`}
                  disabled={busy}
                  onChange={(value, event, fromKeyboard) =>
                    handlePositionSlider("x", value, event, fromKeyboard)
                  }
                />
                <RangeField
                  id="watermark-y"
                  label="Vertical position"
                  value={cfg.y}
                  min={0}
                  max={1}
                  step={0.005}
                  display={`${Math.round(cfg.y * 100)}%`}
                  disabled={busy}
                  onChange={(value, event, fromKeyboard) =>
                    handlePositionSlider("y", value, event, fromKeyboard)
                  }
                />
              </div>
            </div>
          </div>
        </SectionCard>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground/90">
              Preview text{" "}
              <span className="font-normal text-muted-foreground/80">
                · {fontOpt.label} · {effectiveWeight} · {cfg.enabled ? "on" : "off"}
              </span>
            </p>
            <p className="mt-2">
              <span
                className="inline-block whitespace-pre rounded px-2 py-1 text-xs"
                style={previewStyle}
              >
                {text}
              </span>
            </p>
            {previewNote && <p className="mt-2">{previewNote}</p>}
            {savedEnabled && cfg.enabled && (
              <p className="mt-1 text-amber-300/90">
                This image already has a saved promo watermark; saving replaces it with
                this configuration.
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetToDefaults}
            disabled={busy}
            className="shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset style
          </Button>
        </div>
        </div>
          </div>
          </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-border/70 bg-[#0b0b0c] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-5 sm:py-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={busy}
            className="min-h-11 px-3"
          >
            Cancel
          </Button>
          {showRemove && onRemove && cfg.enabled && (
            <Button
              type="button"
              variant="destructive"
              onClick={() => submit(null, "remove")}
              disabled={busy}
              className="min-h-11 px-3"
            >
              {submitting === "remove" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">
                {submitting === "remove" ? "Removing…" : removeLabel}
              </span>
              <span className="sm:hidden">
                {submitting === "remove" ? "Removing…" : "Remove"}
              </span>
            </Button>
          )}
          <Button
            type="submit"
            disabled={busy}
            className="ml-auto min-h-11 flex-1 px-3 sm:flex-none"
          >
            {submitting === "apply" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Stamp className="h-4 w-4" />
            )}
            <span className="truncate">
              {submitting === "apply"
                ? "Saving…"
                : cfg.enabled
                ? applyLabel
                : "Apply without watermark"}
            </span>
          </Button>
        </div>
        </div>
      </form>
    </Modal>
  );
}
