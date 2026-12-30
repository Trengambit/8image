import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  Magnet,
  Move,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TouchRange } from "@/components/ui/TouchRange";
import { BusyProgress, InlineProgress } from "@/components/ProgressBar";
import { cn } from "@/lib/utils";
import {
  WATERMARK_ALIGN_OPTIONS,
  WATERMARK_BACKGROUND_PRESETS,
  WATERMARK_BASE_TEXT,
  WATERMARK_COLOR_SWATCHES,
  WATERMARK_DEFAULTS,
  WATERMARK_GUIDES,
  ensureWatermarkFont,
  fetchWatermarkFontMeta,
  infinityLogoDataUrl,
  isDynamicWatermarkFont,
  nearestWatermarkWeight,
  normalizeHexColor,
  registerWatermarkFontMeta,
  round4,
  snapWatermarkPosition,
  watermarkFontOption,
  watermarkPositionLimits,
  watermarkQuickPositions,
} from "@/lib/watermark";

const FONT_PAGE_SIZE = 24;
const FONT_PREVIEW_WEIGHT = 400;
const QUICK_MARGIN = 0.04;
const QUICK_COLUMNS = ["left", "center", "right"];
const QUICK_ROWS = ["top", "middle", "bottom"];

const CATEGORY_LABELS = {
  "": "All",
  "sans-serif": "Sans",
  serif: "Serif",
  display: "Display",
  handwriting: "Script",
  monospace: "Mono",
  "bold-headline": "Headlines",
  condensed: "Condensed",
  elegant: "Elegant",
  modern: "Modern",
  vintage: "Vintage",
  tech: "Tech",
  minimal: "Minimal",
};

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

function ChoiceButton({ active, onClick, children, disabled = false, title, className, testId }) {
  return (
    <button
      type="button"
      title={title}
      data-testid={testId}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex min-h-10 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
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

function CollapsibleSection({ title, hint, open, onToggle, children, "data-testid": testId }) {
  return (
    <section
      data-testid={testId}
      className="overflow-hidden rounded-xl border border-border/70 bg-black/30"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/40"
      >
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-foreground">{title}</span>
          {hint && (
            <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
              {hint}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180"
          )}
        />
      </button>
      <div className={cn("border-t border-border/60 px-3 py-3", !open && "hidden")}>
        {children}
      </div>
    </section>
  );
}

function RangeField({ id, label, value, min, max, step = 0.01, display, hint, disabled, onChange }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-foreground">
          {label}
        </label>
        <span className="font-display text-[11px] tabular-nums text-orange-300">{display}</span>
      </div>
      <TouchRange
        id={id}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={display != null ? String(display) : undefined}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 h-11 w-full touch-pan-y rounded accent-orange-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40 lg:h-10"
      />
      {hint && <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

function HexColorControl({ value, onChange, disabled = false, allowNone = false, inputLabel }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const safeHex = normalizeHexColor(value) || "#000000";
  return (
    <label className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-black/40 px-2 text-[11px] text-muted-foreground focus-within:border-orange-500/50">
      <input
        type="color"
        value={safeHex}
        disabled={disabled || (allowNone && value === "none")}
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(event.target.value);
        }}
        aria-label={inputLabel || "Pick custom color"}
        className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0 disabled:cursor-not-allowed"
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

function SwatchRow({ value, onChange, disabled, swatches = WATERMARK_COLOR_SWATCHES, labelPrefix = "Text color" }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {swatches.map((swatch) => (
        <button
          key={swatch.value}
          type="button"
          title={swatch.label}
          aria-label={`${labelPrefix}: ${swatch.label}`}
          aria-pressed={value === swatch.value}
          disabled={disabled}
          onClick={() => onChange(swatch.value)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-40"
        >
          <span
            aria-hidden="true"
            className={cn(
              "block h-6 w-6 rounded-full border border-white/25",
              value === swatch.value && "ring-2 ring-orange-400 ring-offset-2 ring-offset-[#0b0b0c]"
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

export function BrandingPanel({
  cfg,
  onChange,
  busy = false,
  logoUrl = "",
  logoImage = null,
  logoBusy = false,
  logoError = "",
  onLogoFile,
  layoutPct = null,
  signedIn = false,
}) {
  const [fontSearch, setFontSearch] = useState("");
  const [fontCategory, setFontCategory] = useState("");
  const [fontResults, setFontResults] = useState([]);
  const [fontTotal, setFontTotal] = useState(0);
  const [fontCategories, setFontCategories] = useState([]);
  const [fontLoading, setFontLoading] = useState(false);
  const [fontLoadingMore, setFontLoadingMore] = useState(false);
  const [fontLoadError, setFontLoadError] = useState("");
  const [readyFonts, setReadyFonts] = useState({});
  const [fontTick, setFontTick] = useState(0);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [openSection, setOpenSection] = useState("content");
  const fontGenerationRef = useRef(0);
  const fontLoadingMoreRef = useRef(false);
  const fontListRef = useRef(null);
  const fontSentinelRef = useRef(null);
  const fontPreviewRequestedRef = useRef(new Set());
  const logoInputRef = useRef(null);

  const fontOpt = watermarkFontOption(cfg.font);
  const effectiveWeight = nearestWatermarkWeight(cfg.font, cfg.weight);
  const hasBackground = cfg.background !== "none";
  const text = cfg.text;
  const defaultLogoPreview = useMemo(
    () => infinityLogoDataUrl(cfg.color),
    [cfg.color]
  );

  const patch = (next) => onChange({ ...cfg, ...next });
  const toggleSection = (section) =>
    setOpenSection((previous) => (previous === section ? "" : section));

  const preloadDynamicFont = useCallback((fontId) => {
    const id = String(fontId || "").trim();
    if (!id || fontPreviewRequestedRef.current.has(id)) return;
    fontPreviewRequestedRef.current.add(id);
    ensureWatermarkFont(id, FONT_PREVIEW_WEIGHT).then(() => {
      setReadyFonts((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
    });
  }, []);

  // Load the current font so the stage preview and font picker render it.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await ensureWatermarkFont(cfg.font, cfg.weight);
      if (cancelled) return;
      if (isDynamicWatermarkFont(cfg.font)) {
        try {
          await fetchWatermarkFontMeta(cfg.font);
          if (cancelled) return;
          setReadyFonts((prev) => (prev[cfg.font] ? prev : { ...prev, [cfg.font]: true }));
          setFontTick((tick) => tick + 1);
        } catch {
          // The fallback stack remains usable when offline.
        }
      } else {
        setReadyFonts((prev) => (prev[cfg.font] ? prev : { ...prev, [cfg.font]: true }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg.font, cfg.weight]);

  // Searchable, paged Fontsource catalog (built-in fonts included).
  useEffect(() => {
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
            if (!response.ok) throw new Error("Could not load fonts.");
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
            setFontCategories(Array.isArray(data?.categories) ? data.categories : []);
            setFontLoadError("");
          })
          .catch(() => {
            if (fontGenerationRef.current === generation) {
              setFontLoadError("Could not load the font catalog. Try again in a moment.");
            }
          })
          .finally(() => {
            if (fontGenerationRef.current === generation) setFontLoading(false);
          });
      },
      query ? 220 : 0
    );
    return () => window.clearTimeout(timer);
  }, [fontSearch, fontCategory]);

  const loadMoreFonts = useCallback(async () => {
    if (fontLoading || fontLoadingMoreRef.current) return;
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
      if (!response.ok) throw new Error("Could not load more fonts.");
      const data = await response.json();
      if (fontGenerationRef.current !== generation) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      items.forEach((item) => {
        if (item && !item.builtin) registerWatermarkFontMeta(item);
      });
      if (!items.length) {
        setFontTotal(offset);
        return;
      }
      setFontResults((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const next = [...prev];
        for (const item of items) {
          if (item?.id && !seen.has(item.id)) {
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
  }, [fontLoading, fontResults.length, fontTotal, fontSearch, fontCategory]);

  useEffect(() => {
    const sentinel = fontSentinelRef.current;
    const list = fontListRef.current;
    if (!sentinel || !list || typeof IntersectionObserver === "undefined") return undefined;
    if (fontLoading || fontLoadingMore || !fontTotal || fontResults.length >= fontTotal) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMoreFonts();
      },
      { rootMargin: "160px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [fontLoading, fontLoadingMore, fontResults.length, fontTotal, loadMoreFonts]);

  useEffect(() => {
    const list = fontListRef.current;
    if (!list) return undefined;
    const nodes = Array.from(list.querySelectorAll("[data-font-preview-id]")).filter((node) => {
      const id = node.getAttribute("data-font-preview-id") || "";
      return id && isDynamicWatermarkFont(id) && !fontPreviewRequestedRef.current.has(id);
    });
    if (!nodes.length) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      nodes.forEach((node) => preloadDynamicFont(node.getAttribute("data-font-preview-id")));
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = entry.target.getAttribute("data-font-preview-id") || "";
          observer.unobserve(entry.target);
          if (id) preloadDynamicFont(id);
        }
      },
      { rootMargin: "120px 0px" }
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [fontResults, preloadDynamicFont]);

  const selectFont = (nextFont) => {
    const id = String(nextFont || "").trim().toLowerCase();
    if (!id) return;
    const opt = watermarkFontOption(id);
    if (!opt.dynamic) {
      ensureWatermarkFont(opt.value, cfg.weight).then(() => {
        setReadyFonts((prev) => (prev[opt.value] ? prev : { ...prev, [opt.value]: true }));
      });
      patch({
        font: opt.value,
        weight: Math.min(opt.maxWeight, Math.max(opt.minWeight, cfg.weight)),
      });
      return;
    }
    patch({ font: id });
    preloadDynamicFont(id);
    (async () => {
      try {
        await fetchWatermarkFontMeta(id);
        await ensureWatermarkFont(id, cfg.weight);
        if (cfg.font === id) {
          patch({ weight: nearestWatermarkWeight(id, cfg.weight) });
        }
        setReadyFonts((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
        setFontTick((tick) => tick + 1);
      } catch {
        // Fallback stack remains usable.
      }
    })();
  };

  const categoryOptions = useMemo(() => {
    const ordered = ["sans-serif", "serif", "display", "handwriting", "monospace"];
    const styles = ["bold-headline", "condensed", "elegant", "modern", "vintage", "tech", "minimal"];
    const present = new Set(fontCategories);
    return [
      { value: "", label: "All" },
      ...[...ordered, ...styles]
        .filter((value) => present.size === 0 || present.has(value))
        .map((value) => ({ value, label: CATEGORY_LABELS[value] || value })),
    ];
  }, [fontCategories]);

  const snapThreshold = 0.022;
  const snappedGuideX = snapEnabled
    ? WATERMARK_GUIDES.find((guide) => Math.abs(cfg.x - round4(guide)) < 1e-9) ?? null
    : null;
  const snappedGuideY = snapEnabled
    ? WATERMARK_GUIDES.find((guide) => Math.abs(cfg.y - round4(guide)) < 1e-9) ?? null
    : null;

  const positionLimits = useMemo(
    () => watermarkPositionLimits(layoutPct, cfg.rotation),
    [layoutPct, cfg.rotation]
  );

  const setPosition = (x, y, allowSnap = snapEnabled) => {
    const next = snapWatermarkPosition(layoutPct, x, y, cfg.rotation, {
      snapX: allowSnap,
      snapY: allowSnap,
      threshold: snapThreshold,
    });
    patch({ x: next.x, y: next.y });
  };

  const quickPositions = useMemo(() => {
    const metrics = layoutPct || {
      boxW: Math.min(0.94, cfg.scale + 0.04),
      boxH: 0.16,
    };
    return watermarkQuickPositions(metrics, QUICK_MARGIN, cfg.rotation);
  }, [layoutPct, cfg.scale, cfg.rotation]);
  const selectedFontLabel =
    fontOpt.label ||
    (isDynamicWatermarkFont(cfg.font)
      ? cfg.font
          .split("-")
          .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
          .join(" ")
      : cfg.font);

  return (
    <div className="space-y-3" data-testid="branding-panel">
      {/* Add / remove branding without an extra on/off switch */}
      <div
        className={cn(
          "rounded-xl border p-2.5 sm:p-3",
          cfg.enabled
            ? "border-orange-500/40 bg-orange-500/[0.08]"
            : "border-border/70 bg-black/30"
        )}
      >
        {cfg.enabled ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-200">
                <Sparkles className="h-3.5 w-3.5" />
                Branding on
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
      Included in Download final image when branding is on.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch({ enabled: false })}
              disabled={busy}
              className="min-h-10 shrink-0 border-red-500/30 px-2.5 text-red-300 hover:border-red-400/60 hover:text-red-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove branding
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-foreground">Branding watermark</p>
              <p className="mt-0.5 hidden text-[11px] leading-relaxed text-muted-foreground sm:block">
                Add your text and/or logo. Your settings are prefilled from your last use
                {signedIn ? " and saved to your profile." : "."}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => patch({ enabled: true })}
              disabled={busy}
              data-testid="branding-add"
              className="min-h-10"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Add branding
            </Button>
          </div>
        )}
      </div>

      <fieldset disabled={busy || !cfg.enabled} className={cn("space-y-3", !cfg.enabled && "opacity-60")}>
        <CollapsibleSection
          title="Content"
          hint="Text appears exactly as typed — leave it empty for logo-only branding"
          open={openSection === "content"}
          onToggle={() => toggleSection("content")}
          data-testid="branding-content-section"
        >
          <label htmlFor="watermark-text" className="sr-only">
            Branding text
          </label>
          <textarea
            id="watermark-text"
            data-testid="watermark-text"
            rows={2}
            value={cfg.text}
            maxLength={200}
            disabled={busy || !cfg.enabled}
            onChange={(event) => patch({ text: event.target.value })}
            placeholder={
              cfg.logo || cfg.mark ? "Logo only — type to add text" : WATERMARK_BASE_TEXT
            }
            className="w-full resize-y rounded-lg border border-border bg-black/50 px-3 py-2 text-sm text-white outline-none placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20 disabled:opacity-50"
          />
          {!text.trim() && (cfg.logo || cfg.mark) && (
            <p
              data-testid="branding-logo-only-note"
              className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-orange-500/30 bg-orange-500/10 px-2 py-1 text-[10px] font-medium text-orange-200"
            >
              Logo-only branding — no text will be drawn
            </p>
          )}
          <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
            Prefilled with your saved text, or {WATERMARK_BASE_TEXT} on your first use. Clear
            the text while Show logo is on for a logo-only mark; without text or logo the
            default domain is used.
          </p>
        </CollapsibleSection>

        <CollapsibleSection
          title="Logo"
          hint="Built-in infinity mark or your own SVG logo — works with or without text"
          open={openSection === "logo"}
          onToggle={() => toggleSection("logo")}
          data-testid="branding-logo-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-foreground">Show logo</p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                {logoUrl
                  ? signedIn
                    ? "Your SVG logo is saved to your profile and reused next time; replace it anytime."
                    : "Sign in to save your logo to your profile. You can still use it for this download."
                  : "Without an upload, the built-in infinity mark is used — it takes your text color and scales with your text. Works with or without branding text."}
              </p>
            </div>
            <Toggle
              checked={!!cfg.logo}
              onChange={(value) => patch({ logo: value, ...(value ? { mark: false } : {}) })}
              label="Show logo with branding"
              disabled={busy || !cfg.enabled}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <div className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-[#111] p-1">
              {logoUrl ? (
                <img src={logoUrl} alt="Branding logo preview" className="max-h-full max-w-full object-contain" />
              ) : (
                <img
                  src={defaultLogoPreview}
                  alt="Branding logo preview"
                  data-testid="branding-default-logo-preview"
                  className={cn(
                    "max-h-full max-w-full object-contain transition-opacity",
                    !cfg.logo && "opacity-40"
                  )}
                />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <input
                ref={logoInputRef}
                type="file"
                accept=".svg,image/svg+xml"
                className="hidden"
                data-testid="branding-logo-input"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) onLogoFile?.(file);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => logoInputRef.current?.click()}
                disabled={busy || logoBusy || !cfg.enabled}
                className="min-h-10"
                data-testid="branding-logo-upload"
              >
                {logoBusy ? (
                  <InlineProgress active estimateMs={2400} />
                ) : logoUrl ? (
                  <Upload className="h-3.5 w-3.5" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {logoBusy ? "Uploading logo…" : logoUrl ? "Replace SVG logo" : "Upload SVG logo"}
              </Button>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                SVG only (max 512 KB). Transparent background works best.
              </p>
            </div>
          </div>
          {cfg.logo && (
            <div className="mt-3">
              <p className="text-xs font-medium text-foreground">Logo position</p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                Put the logo on either side of the text. It aligns and scales with the branding;
                with no text it sits centred on its own.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Logo position">
                {[
                  { value: "left", label: "Left of text" },
                  { value: "right", label: "Right of text" },
                ].map((option) => (
                  <ChoiceButton
                    key={option.value}
                    active={cfg.logo_side === option.value}
                    disabled={busy || !cfg.enabled}
                    onClick={() => patch({ logo_side: option.value })}
                    testId={`branding-logo-side-${option.value}`}
                  >
                    {option.label}
                  </ChoiceButton>
                ))}
              </div>
            </div>
          )}
          {logoBusy && (
            <BusyProgress
              active
              label="Processing SVG logo"
              estimateMs={2400}
              size="sm"
              className="mt-2"
            />
          )}
          {logoError && (
            <p role="alert" className="mt-2 text-[11px] leading-relaxed text-red-300">
              {logoError}
            </p>
          )}
          {cfg.logo && !logoUrl && (
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
              Using the built-in infinity mark. Upload an SVG to replace it with your own logo.
            </p>
          )}
        </CollapsibleSection>

        <CollapsibleSection
          title="Font"
          hint={`${selectedFontLabel} · browse thousands of open-source fonts`}
          open={openSection === "font"}
          onToggle={() => toggleSection("font")}
          data-testid="branding-font-section"
        >
          <div className="rounded-xl border border-border/70 bg-black/30 p-3">
            <label className="relative block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={fontSearch}
                disabled={busy || !cfg.enabled}
                onChange={(event) => {
                  setFontCategory("");
                  setFontSearch(event.target.value);
                }}
                placeholder="Search fonts — e.g. Bebas, Oswald, Lobster…"
                aria-label="Search fonts"
                className="h-10 w-full rounded-lg border border-border bg-black/50 pl-8 pr-3 text-xs text-white outline-none placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/20 disabled:opacity-40"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Font categories">
              {categoryOptions.map((option) => (
                <button
                  key={option.value || "all"}
                  type="button"
                  aria-pressed={fontCategory === option.value}
                  disabled={busy || !cfg.enabled}
                  onClick={() => setFontCategory(option.value)}
                  className={cn(
                    "min-h-8 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
                    fontCategory === option.value
                      ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                      : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {fontLoadError && (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-300">{fontLoadError}</p>
            )}
            {fontLoading && fontResults.length === 0 && (
              <BusyProgress
                active
                label="Loading fonts"
                estimateMs={1800}
                size="sm"
                className="mt-3"
              />
            )}
            <div
              ref={fontListRef}
              data-testid="watermark-font-catalog"
              className="mt-2 pr-1 lg:max-h-72 lg:overflow-y-auto"
            >
              {!fontLoading && fontResults.length === 0 ? (
                <p className="py-3 text-center text-xs text-muted-foreground">
                  {fontSearch.trim() ? "No fonts match that search." : "No fonts in this category."}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {fontResults.map((font) => {
                    const selected = cfg.font === font.id;
                    const loaded = font.builtin || readyFonts[font.id];
                    const option = watermarkFontOption(font.id);
                    return (
                      <button
                        key={font.id}
                        type="button"
                        data-font-preview-id={font.id}
                        aria-label={`Use font ${font.family}`}
                        aria-pressed={selected}
                        disabled={busy || !cfg.enabled}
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
                          {(CATEGORY_LABELS[font.category] || font.category || "font").replace(/-/g, " ")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {fontResults.length < fontTotal && (
                <div ref={fontSentinelRef} className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={loadMoreFonts}
                    disabled={busy || !cfg.enabled || fontLoadingMore}
                    className="min-h-10 w-full"
                  >
                    {fontLoadingMore && <InlineProgress active estimateMs={1800} />}
                    {fontLoadingMore
                      ? "Loading more fonts…"
                      : `Load more fonts (${Math.max(0, fontTotal - fontResults.length)} left)`}
                  </Button>
                </div>
              )}
              {fontTotal > 0 && fontResults.length >= fontTotal && (
                <p className="mt-2 text-center text-[10px] text-muted-foreground/70">
                  All {fontTotal} fonts loaded
                </p>
              )}
            </div>
            {fontTotal > 0 && (
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground/70">
                Showing {fontResults.length} of {fontTotal} fonts — sorted by popularity in each
                category.
              </p>
            )}
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Style"
          hint="Color, outline and background box"
          open={openSection === "style"}
          onToggle={() => toggleSection("style")}
          data-testid="branding-style-section"
        >
          <p className="mb-1.5 text-[11px] font-medium text-foreground">Text color</p>
          <div data-testid="watermark-color">
            <SwatchRow
              value={cfg.color}
              onChange={(value) => patch({ color: value })}
              disabled={busy || !cfg.enabled}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <HexColorControl
                value={cfg.color}
                onChange={(value) => patch({ color: value })}
                disabled={busy || !cfg.enabled}
                inputLabel="Text color"
              />
              <span className="text-[10px] text-muted-foreground">{cfg.color}</span>
            </div>
          </div>
          <div className="mt-4 border-t border-border/50 pt-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-foreground">Text outline</p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Stroke around glyphs for contrast on busy photos.
                </p>
              </div>
              <Toggle
                checked={cfg.outline}
                onChange={(value) => patch({ outline: value })}
                label="Enable text outline"
                disabled={busy || !cfg.enabled}
              />
            </div>
            <div className={cn("mt-2 space-y-2", !cfg.outline && "opacity-60")}>
              <SwatchRow
                value={cfg.outline_color}
                onChange={(value) => patch({ outline_color: value })}
                disabled={busy || !cfg.enabled || !cfg.outline}
                labelPrefix="Outline color"
              />
              <div className="flex flex-wrap items-center gap-2">
                <HexColorControl
                  value={cfg.outline_color}
                  onChange={(value) => patch({ outline_color: value })}
                  disabled={busy || !cfg.enabled || !cfg.outline}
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
                disabled={busy || !cfg.enabled || !cfg.outline}
                onChange={(value) => patch({ outline_width: round4(clampValue(value, 0, 0.35)) })}
              />
            </div>
          </div>
          <div className="mt-4 border-t border-border/50 pt-3">
            <p className="mb-1.5 text-xs font-medium text-foreground">Background box</p>
            <div data-testid="watermark-background" className="flex flex-wrap items-center gap-1.5">
              {WATERMARK_BACKGROUND_PRESETS.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={cfg.background === option.value}
                  disabled={busy || !cfg.enabled}
                  onClick={() =>
                    patch({
                      background: option.value,
                      color:
                        option.value === "#000000"
                          ? "#f97316"
                          : option.value === "#f97316"
                          ? "#000000"
                          : option.value === "#ffffff"
                          ? "#000000"
                          : cfg.color,
                    })
                  }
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
                onChange={(value) => patch({ background: value })}
                disabled={busy || !cfg.enabled}
                inputLabel="Background color"
              />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <RangeField
                id="watermark-background-opacity"
                label="Background opacity"
                value={cfg.background_opacity}
                min={0}
                max={1}
                step={0.01}
                display={`${Math.round(cfg.background_opacity * 100)}%`}
                disabled={busy || !cfg.enabled || !hasBackground}
                onChange={(value) =>
                  patch({ background_opacity: round4(clampValue(value, 0, 1)) })
                }
              />
              <RangeField
                id="watermark-radius"
                label="Corner radius"
                value={cfg.radius}
                min={0}
                max={1.5}
                step={0.01}
                display={`${(cfg.radius * 100).toFixed(0)}%`}
                disabled={busy || !cfg.enabled}
                onChange={(value) => patch({ radius: round4(clampValue(value, 0, 1.5)) })}
              />
              <RangeField
                id="watermark-padding-x"
                label="Box padding X"
                value={cfg.padding_x}
                min={0}
                max={1.5}
                step={0.01}
                display={`${(cfg.padding_x * 100).toFixed(0)}%`}
                disabled={busy || !cfg.enabled}
                onChange={(value) => patch({ padding_x: round4(clampValue(value, 0, 1.5)) })}
              />
              <RangeField
                id="watermark-padding-y"
                label="Box padding Y"
                value={cfg.padding_y}
                min={0}
                max={1.5}
                step={0.01}
                display={`${(cfg.padding_y * 100).toFixed(0)}%`}
                disabled={busy || !cfg.enabled}
                onChange={(value) => patch({ padding_y: round4(clampValue(value, 0, 1.5)) })}
              />
            </div>
            <div className="mt-3">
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
                      disabled={busy || !cfg.enabled}
                      onClick={() => patch({ align: option.value })}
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
        </CollapsibleSection>

        <CollapsibleSection
          title="Size, weight & position"
          hint="Drag the branding on the image to position it"
          open={openSection === "position"}
          onToggle={() => toggleSection("position")}
          data-testid="branding-position-section"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <RangeField
              id="watermark-weight"
              label="Boldness"
              value={cfg.weight}
              min={fontOpt.minWeight}
              max={fontOpt.maxWeight}
              step={10}
              display={`${effectiveWeight} · ${weightLabel(effectiveWeight)}`}
              disabled={busy || !cfg.enabled}
              onChange={(value) =>
                patch({ weight: nearestWatermarkWeight(cfg.font, value) })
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
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ scale: round4(clampValue(value, 0.05, 0.95)) })}
            />
            <RangeField
              id="watermark-letter-spacing"
              label="Letter spacing"
              value={cfg.letter_spacing}
              min={-0.08}
              max={0.5}
              step={0.005}
              display={`${cfg.letter_spacing >= 0 ? "+" : ""}${(cfg.letter_spacing * 100).toFixed(1)}%`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ letter_spacing: round4(clampValue(value, -0.08, 0.5)) })}
            />
            <RangeField
              id="watermark-line-height"
              label="Line height"
              value={cfg.line_height}
              min={0.8}
              max={2}
              step={0.01}
              display={`${Math.round(cfg.line_height * 100)}%`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ line_height: round4(clampValue(value, 0.8, 2)) })}
            />
            <RangeField
              id="watermark-opacity"
              label="Opacity"
              value={cfg.opacity}
              min={0.05}
              max={1}
              step={0.01}
              display={`${Math.round(cfg.opacity * 100)}%`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ opacity: round4(clampValue(value, 0.05, 1)) })}
            />
            <RangeField
              id="watermark-rotation"
              label="Rotation"
              value={cfg.rotation}
              min={-180}
              max={180}
              step={0.1}
              display={`${(Number(cfg.rotation) || 0).toFixed(1)}°`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ rotation: Math.round(value * 10) / 10 })}
            />
          </div>
          <div className="mt-4 border-t border-border/50 pt-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="mb-1.5 text-[11px] text-muted-foreground">Quick position</p>
                <div className="grid w-fit grid-cols-3 gap-1" role="group" aria-label="Quick branding position">
                  {QUICK_ROWS.map((_rowName, row) =>
                    QUICK_COLUMNS.map((colName, col) => {
                      const x = quickPositions.xs[col];
                      const y = quickPositions.ys[row];
                      const active =
                        Math.abs(cfg.x - x) < 0.015 &&
                        Math.abs(cfg.y - y) < 0.015 &&
                        cfg.align === colName;
                      return (
                        <button
                          key={`${row}-${col}`}
                          type="button"
                          data-testid={`quick-position-${row}-${col}`}
                          title={positionLabel(row, col)}
                          aria-label={`Move branding ${positionLabel(row, col)}`}
                          aria-pressed={active}
                          disabled={busy || !cfg.enabled}
                          onClick={() =>
                            patch({ x: round4(x), y: round4(y), align: colName })
                          }
                          className={cn(
                            "h-10 w-10 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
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
                    disabled={busy || !cfg.enabled}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <RangeField
                    id="watermark-x"
                    label="Horizontal position"
                    value={cfg.x}
                    min={positionLimits.minX}
                    max={positionLimits.maxX}
                    step="any"
                    display={`${Math.round(cfg.x * 100)}%`}
                    disabled={busy || !cfg.enabled}
                    onChange={(value) => setPosition(value, cfg.y)}
                  />
                  <RangeField
                    id="watermark-y"
                    label="Vertical position"
                    value={cfg.y}
                    min={positionLimits.minY}
                    max={positionLimits.maxY}
                    step="any"
                    display={`${Math.round(cfg.y * 100)}%`}
                    disabled={busy || !cfg.enabled}
                    onChange={(value) => setPosition(cfg.x, value)}
                  />
                </div>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Move className="h-3 w-3 text-orange-400" />
                Quick cells align the visible branding {Math.round(QUICK_MARGIN * 100)}% inside
                the corner, including the logo · drag on the preview for free placement with
                guides magnet at center and thirds · position sliders run edge to edge and
                include rotation
              </span>
              <span className="shrink-0 font-display tabular-nums">
                {snappedGuideX !== null || snappedGuideY !== null ? "snapped" : ""}
              </span>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
            <p className="min-w-0 truncate text-[10px] text-muted-foreground">
              Preview: {selectedFontLabel} · {effectiveWeight}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                onChange({
                  ...WATERMARK_DEFAULTS,
                  enabled: cfg.enabled,
                  text: cfg.text,
                  mark: false,
                  logo: cfg.logo,
                  logo_side: cfg.logo_side,
                  case: "original",
                })
              }
              disabled={busy || !cfg.enabled}
              className="shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset style
            </Button>
          </div>
        </CollapsibleSection>
      </fieldset>
    </div>
  );
}

export default BrandingPanel;
