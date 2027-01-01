import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Magnet,
  Move,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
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

const BRAND_TOOLS = [
  { id: "content", label: "Text", help: "Type a name or message. To use only a logo, turn it on in Logo and clear the text." },
  { id: "logo", label: "Logo", help: "Use the built-in infinity mark or upload your own logo. You can show it with or without text." },
  { id: "font", label: "Font", help: "Choose a typeface for your text. Open Layout to change how bold the letters look." },
  { id: "style", label: "Style", help: "Choose a color, add a background or outline the letters to make them stand out." },
  { id: "position", label: "Layout", help: "Change size, position, opacity or spacing. You can also drag your branding directly on the photo." },
];

function BrandTools({ active, onSelect, buttonRef }) {
  const handleKey = (event, index) => {
    const count = BRAND_TOOLS.length;
    const next = {
      ArrowLeft: (index + count - 1) % count,
      ArrowRight: (index + 1) % count,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const row = event.currentTarget.closest('[role="tablist"]');
    row.querySelectorAll('[role="tab"]')[next].focus({ preventScroll: true });
    onSelect(BRAND_TOOLS[next].id);
  };

  return (
    <div className="edit-brand-tools sticky top-0 z-10 flex items-center gap-1 border-b border-white/10 bg-[#0b0b0c] shadow-[0_-24px_0_#0b0b0c]">
      <div role="tablist" aria-label="Branding tools" className="grid min-w-0 flex-1 grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.18fr)] gap-0.5">
        {BRAND_TOOLS.map(({ id, label, help }, index) => (
          <div key={id} data-testid={`branding-${id}-section`} role="presentation" className="flex min-w-0 items-center">
            <button
              ref={id === active ? buttonRef : undefined}
              type="button"
              role="tab"
              id={`brand-tool-${id}`}
              aria-selected={id === active}
              aria-expanded={id === active}
              aria-controls={`brand-panel-${id}`}
              tabIndex={id === active ? 0 : -1}
              onClick={() => onSelect(id)}
              onKeyDown={(event) => handleKey(event, index)}
              className={cn(
                "h-11 min-w-0 flex-1 rounded-lg text-[11px] font-medium transition-colors min-[380px]:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400",
                id === active
                  ? "bg-orange-500/15 text-orange-300"
                  : "text-zinc-300 hover:bg-white/5 hover:text-white"
              )}
            >
              {label}
            </button>
            <ActionHelp label={label} className="w-6 min-[380px]:w-7 [&>svg]:h-3.5 [&>svg]:w-3.5">
              {help}
            </ActionHelp>
          </div>
        ))}
      </div>
    </div>
  );
}

function ToolPanel({ id, active, children }) {
  return (
    <section
      id={`brand-panel-${id}`}
      role="tabpanel"
      aria-labelledby={`brand-tool-${id}`}
      hidden={active !== id}
      className="space-y-1 py-1 [&_button]:scroll-mt-14 [&_input]:scroll-mt-14 [&_textarea]:scroll-mt-14"
    >
      {children}
    </section>
  );
}

function ControlLabel({ label, help, htmlFor }) {
  return (
    <div className="flex items-center text-xs font-medium text-foreground">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      <ActionHelp label={label} className="h-8">{help}</ActionHelp>
    </div>
  );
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
      className="inline-flex h-11 w-11 shrink-0 items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-40"
    >
      <span className={cn(
        "flex h-6 w-full items-center rounded-full border transition-colors",
        checked ? "border-orange-500 bg-orange-500" : "border-white/20 bg-zinc-700"
      )}>
        <span className={cn(
          "h-4 w-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[22px]" : "translate-x-[3px]"
        )} />
      </span>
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
        "inline-flex min-h-11 items-center justify-center rounded-lg border px-1.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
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

function RangeField({ id, label, value, min, max, step = 0.01, display, help, disabled, onChange, onKeyDown }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-1">
        <ControlLabel htmlFor={id} label={label} help={help} />
        <span className="text-right text-xs font-medium tabular-nums text-orange-300">{display}</span>
      </div>
      <TouchRange
        id={id}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={display != null ? String(display) : undefined}
        onKeyDown={onKeyDown}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function HexColorControl({ value, onChange, disabled, inputLabel }) {
  const [draft, setDraft] = useState(null);
  const safeHex = normalizeHexColor(value) || "#000000";
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-black/40 pr-1 focus-within:border-orange-400">
      <input
        type="color"
        value={safeHex}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-label={inputLabel}
        className="h-11 w-11 cursor-pointer rounded border-0 bg-transparent p-2 disabled:cursor-not-allowed"
      />
      <input
        type="text"
        value={draft ?? safeHex}
        disabled={disabled}
        aria-label={`${inputLabel} hex value`}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          const normalized = normalizeHexColor(next);
          if (normalized) onChange(normalized);
        }}
        onBlur={() => setDraft(null)}
        spellCheck={false}
        maxLength={7}
        className="h-11 w-[5rem] bg-transparent font-mono text-sm text-foreground outline-none disabled:opacity-50"
      />
    </div>
  );
}

function ColorField({ label, help, value, onChange, disabled }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-1">
        <ControlLabel label={label} help={help} />
        <HexColorControl value={value} onChange={onChange} disabled={disabled} inputLabel={label} />
      </div>
      <div role="group" aria-label={label} className="grid grid-cols-6 justify-items-center py-0.5">
        {WATERMARK_COLOR_SWATCHES.map((swatch) => (
          <button
            key={swatch.value}
            type="button"
            title={swatch.label}
            aria-label={`${label}: ${swatch.label}`}
            aria-pressed={value === swatch.value}
            disabled={disabled}
            onClick={() => onChange(swatch.value)}
            className="inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400 disabled:opacity-40"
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
  logoBusy = false,
  logoError = "",
  onLogoFile,
  layoutPct = null,
  snapEnabled,
  setSnapEnabled,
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
  const [, setFontTick] = useState(0);
  const [openSection, setOpenSection] = useState("content");
  const fontGenerationRef = useRef(0);
  const fontLoadingMoreRef = useRef(false);
  const fontListRef = useRef(null);
  const fontSentinelRef = useRef(null);
  const fontPreviewRequestedRef = useRef(new Set());
  const logoInputRef = useRef(null);
  const activeToolRef = useRef(null);
  const addButtonRef = useRef(null);
  const focusAfterToggle = useRef(false);

  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    const target = cfg.enabled ? activeToolRef.current : addButtonRef.current;
    target?.focus({ preventScroll: true });
  }, [cfg.enabled]);

  const fontOpt = watermarkFontOption(cfg.font);
  const effectiveWeight = nearestWatermarkWeight(cfg.font, cfg.weight);
  const hasBackground = cfg.background !== "none";
  // The saved recipe trims text and falls back to the domain. Keep a draft
  // while typing so spaces, line breaks and clearing the field work naturally.
  const [textDraft, setTextDraft] = useState(null);
  const text = textDraft ?? cfg.text;
  const defaultLogoPreview = useMemo(
    () => infinityLogoDataUrl(cfg.color),
    [cfg.color]
  );

  const patch = (next) => onChange({ ...cfg, ...next });
  const selectTool = (section) => {
    const scroller = activeToolRef.current?.closest('[data-testid="editor-controls"]');
    if (scroller) scroller.scrollTop = 0;
    setTextDraft(null);
    setOpenSection(section);
  };
  const setBranding = (enabled) => {
    focusAfterToggle.current = true;
    selectTool("content");
    patch({ enabled });
  };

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

  const nudgePosition = (event, axis) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const delta = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[event.key];
    if (!delta) return;
    event.preventDefault();
    setPosition(cfg.x + (axis === "x" ? delta : 0), cfg.y + (axis === "y" ? delta : 0), false);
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
    <div data-testid="branding-panel" className="min-w-0">
      {!cfg.enabled && (
        <div className="flex flex-col items-center gap-3 px-2 py-4 text-center">
          <div className="space-y-1">
            <p className="text-sm font-semibold">Sign your photo</p>
            <p className="text-xs leading-relaxed text-zinc-400">Add text or a logo to your download.</p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              ref={addButtonRef}
              onClick={() => setBranding(true)}
              disabled={busy}
              data-testid="branding-add"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Add branding
            </Button>
            <ActionHelp label="Add branding">
              Your branding appears on your download. Other versions and Community photos leave it out.
              {signedIn && " Your last settings are saved to your profile."}
            </ActionHelp>
          </div>
        </div>
      )}

      {/* Keep the catalog mounted so its lazy previews and paging observers survive tab switches. */}
      <fieldset disabled={busy || !cfg.enabled} hidden={!cfg.enabled} className="min-w-0">
        <BrandTools active={openSection} onSelect={selectTool} buttonRef={activeToolRef} />

        <ToolPanel id="content" active={openSection}>
          <div className="flex items-center justify-between gap-2">
            <ControlLabel
              label="Branding text"
              htmlFor="watermark-text"
              help={`Type up to 200 characters on six lines. Clear the text to show only your logo. Without a logo, empty text uses ${WATERMARK_BASE_TEXT}.`}
            />
            <span className="text-xs tabular-nums text-muted-foreground">{text.length}/200</span>
          </div>
          <textarea
            id="watermark-text"
            data-testid="watermark-text"
            rows={2}
            value={text}
            maxLength={200}
            disabled={busy || !cfg.enabled}
            onChange={(event) => {
              const next = event.target.value.split("\n").slice(0, 6).join("\n");
              setTextDraft(next);
              patch({ text: next });
            }}
            onBlur={() => setTextDraft(null)}
            placeholder={
              cfg.logo || cfg.mark ? "Logo only — type to add text" : WATERMARK_BASE_TEXT
            }
            className="block w-full resize-y rounded-xl border border-border bg-black/40 px-3 py-2 text-sm text-white outline-none placeholder:text-muted-foreground focus:border-orange-400 focus:ring-2 focus:ring-orange-500/20 disabled:opacity-50"
          />
          <div className="flex flex-wrap items-center justify-between gap-x-1">
            {!text.trim() && (cfg.logo || cfg.mark) ? (
              <span role="status" data-testid="branding-logo-only-note" className="text-xs text-orange-300">
                Logo-only branding
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                <Move className="h-3.5 w-3.5" aria-hidden="true" /> Drag on photo
              </span>
            )}
            <div className="ml-auto flex items-center">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setBranding(false)}
                disabled={busy}
                className="min-h-11 gap-1.5 px-1.5"
                data-testid="branding-remove"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Remove branding
              </Button>
              <ActionHelp label="Remove branding">Leave text and logo off this photo. Add them again to reuse these settings.</ActionHelp>
            </div>
          </div>
        </ToolPanel>

        <ToolPanel id="logo" active={openSection}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-lg border border-border bg-black/40 p-1">
              <img
                src={logoUrl || defaultLogoPreview}
                alt="Branding logo preview"
                data-testid={logoUrl ? undefined : "branding-default-logo-preview"}
                className={cn("max-h-full max-w-full object-contain", !cfg.logo && "opacity-60")}
              />
            </div>
            <div className="flex-1">
              <ControlLabel
                label="Show logo"
                help="Use the infinity mark in your text color or upload your own logo. For just a logo, clear the text in Text."
              />
            </div>
            <Toggle
              checked={!!cfg.logo}
              onChange={(value) => patch({ logo: value, ...(value ? { mark: false } : {}) })}
              label="Show logo with branding"
              disabled={busy || !cfg.enabled}
            />
          </div>
          <div className="flex items-center gap-1">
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
              className="min-h-11 flex-1"
              data-testid="branding-logo-upload"
            >
              {logoBusy ? <InlineProgress active estimateMs={2400} /> : <Upload className="h-4 w-4" aria-hidden="true" />}
              {logoBusy ? "Uploading logo…" : logoUrl ? "Replace SVG logo" : "Upload SVG logo"}
            </Button>
            <ActionHelp label={logoUrl ? "Replace SVG logo" : "Upload SVG logo"}>
              Choose an SVG up to 512 KB. A transparent background works best.
              {signedIn ? " Your logo is saved to your profile." : " Sign in to reuse it next time."}
            </ActionHelp>
          </div>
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
          {cfg.logo && (
            <div className="flex items-center gap-1" role="group" aria-label="Logo position">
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
                  className="flex-1"
                >
                  {option.label}
                </ChoiceButton>
              ))}
              <ActionHelp label="Logo position">Choose which side of the text the logo sits on. Without text, the logo stands alone.</ActionHelp>
            </div>
          )}
        </ToolPanel>

        <ToolPanel id="font" active={openSection}>
          <div className="flex items-center gap-1">
            <label className="relative min-w-0 flex-1">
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
                placeholder="Search fonts"
                aria-label="Search fonts"
                className="h-11 w-full rounded-lg border border-border bg-black/40 pl-9 pr-3 text-sm text-white outline-none placeholder:text-muted-foreground focus:border-orange-400 focus:ring-2 focus:ring-orange-500/20 disabled:opacity-40"
              />
            </label>
            <ActionHelp label="Search fonts">Search by name across all fonts. Type a few letters, then select a result to try it on your photo.</ActionHelp>
          </div>
          <div className="flex items-start gap-1">
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto lg:flex-wrap" role="group" aria-label="Font categories">
              {categoryOptions.map((option) => (
                <button
                  key={option.value || "all"}
                  type="button"
                  aria-pressed={fontCategory === option.value}
                  disabled={busy || !cfg.enabled}
                  onClick={() => setFontCategory(option.value)}
                  className={cn(
                    "min-h-10 shrink-0 rounded-lg border px-3 text-xs lg:px-2 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/40 disabled:opacity-40",
                    fontCategory === option.value
                      ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                      : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <ActionHelp label="Font categories">Choose a style to narrow the list or All to see every category. Swipe sideways to see more styles.</ActionHelp>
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
            className="pr-1 lg:max-h-72 lg:overflow-y-auto"
          >
            {!fontLoading && fontResults.length === 0 ? (
              <p className="py-3 text-center text-xs text-muted-foreground">
                {fontSearch.trim() ? "No fonts match that search." : "No fonts in this category."}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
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
                        "flex min-h-11 min-w-0 items-center justify-center rounded-lg border px-2 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/60 disabled:opacity-40",
                        selected
                          ? "border-orange-500/60 bg-orange-500/15 text-orange-200"
                          : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
                      )}
                    >
                      <span className="line-clamp-2 break-words">{font.family}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {fontResults.length < fontTotal && (
              <div ref={fontSentinelRef} className="flex items-center gap-1 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={loadMoreFonts}
                  disabled={busy || !cfg.enabled || fontLoadingMore}
                  className="min-h-11 flex-1"
                >
                  {fontLoadingMore && <InlineProgress active estimateMs={1800} />}
                  {fontLoadingMore
                    ? "Loading more fonts…"
                    : `Load more fonts (${Math.max(0, fontTotal - fontResults.length)} left)`}
                </Button>
                <ActionHelp label="Load more fonts">Show the next group without losing your search or category.</ActionHelp>
              </div>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">
              <Check className="mr-1 inline h-4 w-4 text-orange-400" aria-hidden="true" />{selectedFontLabel}
            </span>
            {fontTotal > 0 && <span className="text-xs tabular-nums text-zinc-400">{fontResults.length} of {fontTotal}</span>}
            <ActionHelp label="Font previews">Pick a font to see it on your photo. More choices load as you scroll.</ActionHelp>
          </div>
        </ToolPanel>

        <ToolPanel id="style" active={openSection}>
          <div data-testid="watermark-color">
            <ColorField
              label="Text color"
              help="Pick a swatch, open the color square or type a code like #FF8800. The built-in infinity mark uses this color too."
              value={cfg.color}
              onChange={(value) => patch({ color: value })}
              disabled={busy || !cfg.enabled}
            />
          </div>
          <div data-testid="watermark-background" className="space-y-1 border-t border-white/10 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-x-1">
              <ControlLabel
                label="Background box"
                help="Pick a preset or set a custom color with the square or hex code. Presets also set a contrasting text color. Choose None to remove the box."
              />
              <HexColorControl
                value={cfg.background === "none" ? "#000000" : cfg.background}
                onChange={(value) => patch({ background: value })}
                disabled={busy || !cfg.enabled}
                inputLabel="Background color"
              />
            </div>
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Background box">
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
                  <span className="inline-flex items-center gap-1">
                    {option.value !== "none" && (
                      <span
                        className="h-2 w-2 rounded-full border border-white/30"
                        style={{ backgroundColor: option.value }}
                      />
                    )}
                    {option.label}
                  </span>
                </ChoiceButton>
              ))}
            </div>
          </div>
          <div className="border-t border-white/10 pt-1">
            <div className="flex items-center justify-between gap-2">
              <ControlLabel label="Text outline" help="Draw a border around each letter so it stays legible against a busy photo." />
              <Toggle
                checked={cfg.outline}
                onChange={(value) => patch({ outline: value })}
                label="Enable text outline"
                disabled={busy || !cfg.enabled}
              />
            </div>
            <div hidden={!cfg.outline} className="space-y-1">
              <ColorField
                label="Outline color"
                help="Try a dark outline on light text, or the reverse. Pick a swatch, use the color square or enter a hex code."
                value={cfg.outline_color}
                onChange={(value) => patch({ outline_color: value })}
                disabled={busy || !cfg.enabled || !cfg.outline}
              />
              <RangeField
                id="watermark-outline-width"
                label="Outline thickness"
                help="Drag right for thicker edges around the letters. A small amount adds contrast."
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
          <div className="border-t border-white/10 pt-1">
            <RangeField
              id="watermark-background-opacity"
              label="Background opacity"
              help="Choose a background first, then drag left to let more of the photo show through."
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
              help="Round the corners of the background box. Keep this at zero for square corners."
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
              help="Add space inside the box to the left and right of your branding."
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
              help="Add space above and below your branding inside the box."
              value={cfg.padding_y}
              min={0}
              max={1.5}
              step={0.01}
              display={`${(cfg.padding_y * 100).toFixed(0)}%`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ padding_y: round4(clampValue(value, 0, 1.5)) })}
            />
            <ControlLabel label="Text alignment in box" help="Line up text on the left, in the center or on the right. This is most visible with multiple lines." />
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Text alignment in box">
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
        </ToolPanel>

        <ToolPanel id="position" active={openSection}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <div className="min-w-0">
              <RangeField
                id="watermark-scale"
                label="Size"
                help="Set the width of your branding as a share of the photo. The logo scales with the text."
                value={cfg.scale}
                min={0.05}
                max={0.95}
                step={0.01}
                display={`${Math.round(cfg.scale * 100)}%`}
                disabled={busy || !cfg.enabled}
                onChange={(value) => patch({ scale: round4(clampValue(value, 0.05, 0.95)) })}
              />
              <RangeField
                id="watermark-opacity"
                label="Opacity"
                help="Drag left to make the entire mark more transparent. Drag right for stronger branding."
                value={cfg.opacity}
                min={0.05}
                max={1}
                step={0.01}
                display={`${Math.round(cfg.opacity * 100)}%`}
                disabled={busy || !cfg.enabled}
                onChange={(value) => patch({ opacity: round4(clampValue(value, 0.05, 1)) })}
              />
            </div>
            <div>
              <ControlLabel
                label="Quick position"
                help={`Tap a spot to align your branding with a ${Math.round(QUICK_MARGIN * 100)}% margin. Drag on the photo to reach the exact edge.`}
              />
              <div className="grid w-fit grid-cols-3 gap-0.5" role="group" aria-label="Quick branding position">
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
                          "grid h-10 w-10 place-items-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-40",
                          active
                            ? "border-orange-500/70 bg-orange-500/20 text-orange-300"
                            : "border-border bg-white/[0.03] text-zinc-500 hover:border-orange-400"
                        )}
                      >
                        <span aria-hidden="true" className={cn("rounded-full bg-current", active ? "h-3 w-3" : "h-1.5 w-1.5")} />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 border-y border-white/10">
            <Magnet className="h-4 w-4 text-orange-400" aria-hidden="true" />
            <ControlLabel
              label="Snap to guides"
              help="Dragging the mark or using its sliders lines it up with the center and thirds of your photo. Turn this off for precise placement."
            />
            <span className="ml-auto text-xs text-orange-300">
              {snappedGuideX !== null || snappedGuideY !== null ? "Snapped" : ""}
            </span>
            <Toggle
              checked={snapEnabled}
              onChange={setSnapEnabled}
              label="Snap to guides"
              disabled={busy || !cfg.enabled}
            />
          </div>
          <div>
            <RangeField
              id="watermark-x"
              label="Horizontal position"
              help="Move the whole mark left or right. The slider stops when the mark reaches the photo edge."
              value={cfg.x}
              min={positionLimits.minX}
              max={positionLimits.maxX}
              step="any"
              display={`${Math.round(cfg.x * 100)}%`}
              disabled={busy || !cfg.enabled}
              onKeyDown={(e) => nudgePosition(e, "x")}
              onChange={(value) => setPosition(value, cfg.y)}
            />
            <RangeField
              id="watermark-y"
              label="Vertical position"
              help="Drag left to move the mark up or right to move it down. You can also drag directly on the photo."
              value={cfg.y}
              min={positionLimits.minY}
              max={positionLimits.maxY}
              step="any"
              display={`${Math.round(cfg.y * 100)}%`}
              disabled={busy || !cfg.enabled}
              onKeyDown={(e) => nudgePosition(e, "y")}
              onChange={(value) => setPosition(cfg.x, value)}
            />
            <RangeField
              id="watermark-rotation"
              label="Rotation"
              help="Turn the text and logo together. The middle of the slider keeps them level."
              value={cfg.rotation}
              min={-180}
              max={180}
              step={0.1}
              display={`${(Number(cfg.rotation) || 0).toFixed(1)}°`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ rotation: Math.round(value * 10) / 10 })}
            />
          </div>
          <div className="border-t border-white/10 pt-1">
            <RangeField
              id="watermark-weight"
              label="Boldness"
              help="Drag right for heavier letters. Available weights depend on the font."
              value={cfg.weight}
              min={fontOpt.minWeight}
              max={fontOpt.maxWeight}
              step={10}
              display={`${effectiveWeight} · ${weightLabel(effectiveWeight)}`}
              disabled={busy || !cfg.enabled || fontOpt.minWeight === fontOpt.maxWeight}
              onChange={(value) =>
                patch({ weight: nearestWatermarkWeight(cfg.font, value) })
              }
            />
            <RangeField
              id="watermark-letter-spacing"
              label="Letter spacing"
              help="Increase the gap between letters or bring them closer together."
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
              help="Set the space between lines when your text spans more than one line."
              value={cfg.line_height}
              min={0.8}
              max={2}
              step={0.01}
              display={`${Math.round(cfg.line_height * 100)}%`}
              disabled={busy || !cfg.enabled}
              onChange={(value) => patch({ line_height: round4(clampValue(value, 0.8, 2)) })}
            />
          </div>
          <div className="flex items-center gap-1 border-t border-white/10 pt-1">
            <p className="mr-auto min-w-0 truncate text-xs text-muted-foreground">{selectedFontLabel}</p>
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
              className="min-h-11 shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset style
            </Button>
            <ActionHelp label="Reset style">Restore the default font, colors, size and placement while keeping your text and logo.</ActionHelp>
          </div>
        </ToolPanel>
      </fieldset>
    </div>
  );
}

export default BrandingPanel;
