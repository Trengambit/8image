import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  Info,
  Infinity as InfinityIcon,
  MoveHorizontal,
  SquareStack,
  X,
} from "lucide-react";
import { LoadingImage } from "@/components/LoadingImage";
import { communityCreditLine, copyText } from "@/lib/community";
import { lockBodyScroll, unlockBodyScroll } from "@/lib/dialogA11y";
import { publicEntryEdited } from "@/lib/showcase";
import { cn } from "@/lib/utils";

/**
 * Shared before/after components used by the landing page, the Community
 * gallery and the admin Community post preview.
 *
 * `item` shape:
 *   {
 *     id, label, note, title, creditName, downloadCount,
 *     beforeSrc, afterSrc, beforeThumb, afterThumb,
 *     beforeDownload, rawDownload, editedDownload,
 *     (legacy alias: afterDownload = raw 8K download)
 *     beforeWidth, beforeHeight, afterWidth, afterHeight,
 *   }
 * Download buttons only render when the *Download URL is provided; clicking
 * one also calls `onDownloadClick(item, variant)` (without blocking the
 * download) so callers can offer the optional Community use prompt.
 */

export function beforeAfterItemFromEntry(entry) {
  if (!entry) return null;
  // Public "After" is the creator's final edit; `entry.after` stays the raw
  // 8K used by the Raw 8K download.
  const finalEdit = publicEntryEdited(entry) || {};
  const raw = entry.after || {};
  const before = entry.before || {};
  return {
    id: entry.id,
    label: entry.label || "Customer result",
    note: entry.caption || "",
    title: entry.display_name || entry.label || "Customer result",
    // Trimmed maker name for the Community byline ("Photo by …") and the
    // optional credit line. History Compare builds its own items and simply
    // omits this, so it keeps its filename title.
    creditName: String(entry.display_name || "").trim(),
    downloadCount: Math.max(0, Number(entry.download_count) || 0),
    beforeSrc: before.display_url || before.thumb_url || "",
    afterSrc:
      finalEdit.display_url ||
      finalEdit.thumb_url ||
      raw.display_url ||
      raw.thumb_url ||
      "",
    beforeThumb: before.thumb_url || before.display_url || "",
    afterThumb:
      finalEdit.thumb_url ||
      finalEdit.display_url ||
      raw.thumb_url ||
      raw.display_url ||
      "",
    beforeDownload: before.download_url || "",
    rawDownload: raw.download_url || "",
    editedDownload: finalEdit.download_url || "",
    // Legacy alias kept for callers (e.g. History compare) that only know the
    // raw 8K value as `afterDownload`.
    afterDownload: raw.download_url || "",
    beforeWidth: before.width || 0,
    beforeHeight: before.height || 0,
    afterWidth: finalEdit.width || raw.width || 0,
    afterHeight: finalEdit.height || raw.height || 0,
  };
}

/**
 * "Copy credit" control shared by Community cards, the fullscreen viewer's
 * download bar and the post-download use prompt. It copies the credit line
 * from `lib/community.js`, switches its label to "Copied" and announces the
 * result through an aria-live region. Callers may pass their own test id.
 */
export function CopyCreditButton({
  displayName,
  testId = "copy-credit",
  className,
}) {
  const [status, setStatus] = useState("idle");
  const timerRef = useRef(null);
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );
  const handleCopy = async (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const ok = await copyText(communityCreditLine(displayName));
    setStatus(ok ? "copied" : "error");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setStatus("idle");
    }, 2400);
  };
  const copied = status === "copied";
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        data-testid={testId}
        onClick={handleCopy}
        className={cn(
          "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400/60 sm:min-h-8",
          copied
            ? "text-emerald-300"
            : status === "error"
            ? "text-red-300"
            : "text-muted-foreground hover:text-orange-300",
          className
        )}
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {copied ? "Copied" : status === "error" ? "Copy failed" : "Copy credit"}
        {status !== "idle" && (
          // Hidden mirror of the live-region message (the visible label above
          // stays exactly "Copied"/"Copy failed"); the aria-live region below
          // is what screen readers announce.
          <span role="status" aria-hidden="true" className="hidden">
            {copied
              ? "Credit line copied to clipboard."
              : "Could not copy the credit line. Select it and copy it manually."}
          </span>
        )}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {copied
          ? "Credit line copied to clipboard."
          : status === "error"
          ? "Could not copy the credit line. Select it and copy it manually."
          : ""}
      </span>
    </span>
  );
}

export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeAlt = "Before",
  afterAlt = "After",
  className,
  aspectClass = "aspect-[4/3]",
  initialPosition = 50,
  onOpen,
  showLabels = true,
  afterLabel = "After · preview",
}) {
  const [position, setPosition] = useState(initialPosition);
  const clamp = Math.max(0, Math.min(100, position));
  // Use a padding-based spacer rather than CSS aspect-ratio on the root:
  // Safari can collapse aspect-ratio flex children inside column flex cards.
  const aspectPadding = {
    "aspect-[4/3]": "pb-[75%]",
    "aspect-video": "pb-[56.25%]",
    "aspect-[16/9]": "pb-[56.25%]",
    "aspect-square": "pb-[100%]",
    "aspect-[3/4]": "pb-[133.333%]",
    "aspect-[9/16]": "pb-[177.778%]",
  }[aspectClass] || "pb-[75%]";
  return (
    <div
      className={cn(
        "group relative w-full select-none overflow-hidden rounded-2xl border border-border bg-black shadow-[0_30px_80px_rgba(0,0,0,0.55)] focus-within:ring-2 focus-within:ring-inset focus-within:ring-orange-400/80",
        className
      )}
    >
      <div aria-hidden="true" className={cn("w-full", aspectPadding)} />
      <LoadingImage
        src={afterSrc}
        alt={afterAlt}
        loading="lazy"
        className="absolute inset-0 h-full w-full"
        imgClassName="h-full w-full object-contain"
      />
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - clamp}% 0 0)` }}
      >
        <LoadingImage
          src={beforeSrc}
          alt={beforeAlt}
          loading="lazy"
          showLoader={false}
          className="absolute inset-0 h-full w-full"
          imgClassName="h-full w-full object-contain"
        />
      </div>
      <div
        className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-orange-500 shadow-[0_0_18px_rgba(249,115,22,0.65)]"
        style={{ left: `${clamp}%` }}
      />
      <div
        className="pointer-events-none absolute z-20 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-orange-300/70 bg-orange-500 text-black shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
        style={{ left: `${clamp}%`, top: "50%" }}
      >
        <InfinityIcon className="h-5 w-5" strokeWidth={2.6} />
      </div>
      {showLabels && (
        <>
          <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
            Before
          </span>
          <span className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-black">
            {afterLabel}
          </span>
        </>
      )}
      <input
        type="range"
        min="0"
        max="100"
        step="0.1"
        value={clamp}
        onChange={(e) => setPosition(Number(e.target.value))}
        onClick={(e) => e.stopPropagation()}
        aria-label="Reveal before and after"
        aria-valuetext={`${Math.round(clamp)}% before, ${Math.round(100 - clamp)}% after`}
        className="absolute inset-0 z-30 h-full w-full cursor-ew-resize touch-pan-y opacity-0"
      />
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open fullscreen before and after viewer"
          className="absolute bottom-2.5 right-2.5 z-40 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3 py-2 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur transition-colors hover:border-orange-500/70 hover:text-orange-300 sm:bottom-3 sm:right-3"
        >
          <SquareStack className="h-3 w-3" />
          Fullscreen
        </button>
      )}
    </div>
  );
}

const MODES = [
  { id: "before", label: "Before" },
  { id: "after", label: "After" },
  { id: "both", label: "Both" },
];

export function BeforeAfterViewer({
  entries = [],
  index = 0,
  onIndexChange,
  onClose,
  showDownloads = true,
  downloadTestIds = null,
  onDownloadClick,
  className,
}) {
  const safeEntries = useMemo(() => entries.filter(Boolean), [entries]);
  const safeIndex = Math.max(0, Math.min(safeEntries.length - 1, index || 0));
  const item = safeEntries[safeIndex] || null;
  const [mode, setMode] = useState("both");
  const [bothLayout, setBothLayout] = useState("slider");
  const [position, setPosition] = useState(50);
  const touchStartRef = useRef(null);
  const sliderFrameRef = useRef(null);
  const sliderDragRef = useRef({ active: false, moved: false, pointerId: null, rect: null });
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const goRef = useRef(null);
  const viewerId = useId().replace(/:/g, "");
  const modeTabId = (id) => `${viewerId}-mode-${id}`;
  const stagePanelId = `${viewerId}-stage-panel`;

  const go = useCallback(
    (delta) => {
      if (!safeEntries.length || !onIndexChange) return;
      const next = (safeIndex + delta + safeEntries.length) % safeEntries.length;
      onIndexChange(next);
    },
    [onIndexChange, safeEntries.length, safeIndex]
  );
  onCloseRef.current = onClose;
  goRef.current = go;

  useEffect(() => {
    setPosition(50);
  }, [safeIndex, item?.id]);

  const viewerOpen = !!item;
  useEffect(() => {
    if (!viewerOpen) return undefined;
    const previousFocus = document.activeElement;
    // Share the dialogA11y body lock so a layered prompt (or another dialog)
    // can open/close without the viewer's cleanup restoring a stale value.
    lockBodyScroll();
    try {
      closeRef.current?.focus({ preventScroll: true });
    } catch {
      closeRef.current?.focus();
    }
    const focusableSelector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled]):not([type='hidden'])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const getFocusable = () =>
      Array.from(dialogRef.current?.querySelectorAll(focusableSelector) || []).filter(
        (el) => el.getClientRects().length > 0
      );
    const onKey = (e) => {
      // Another dialog is layered above the viewer (e.g. the post-download
      // "Using this photo?" prompt) — let it own keyboard interaction until
      // it closes, including Tab and the viewer's arrow-key shortcuts.
      const activeDialog = document.activeElement?.closest?.(
        '[role="dialog"][aria-modal="true"]'
      );
      if (activeDialog && activeDialog !== dialogRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Tab") {
        const focusable = getFocusable();
        if (!focusable.length) {
          e.preventDefault();
          dialogRef.current?.focus?.();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!dialogRef.current?.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && (active === first || active === dialogRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      // Let native form controls handle their own keyboard shortcuts and
      // ignore browser/OS modifier combinations.
      const target = e.target;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.getAttribute?.("role") === "textbox");
      if (isEditable) return;
      const key = typeof e.key === "string" ? e.key : "";
      // The view-mode tablist handles its own arrow keys; leave global
      // previous/next browsing to the rest of the viewer.
      if (
        (key === "ArrowLeft" || key === "ArrowRight") &&
        target &&
        typeof target.closest === "function" &&
        target.closest('[role="tablist"]')
      ) {
        return;
      }
      if (key === "ArrowLeft") {
        e.preventDefault();
        goRef.current?.(-1);
      } else if (key === "ArrowRight") {
        e.preventDefault();
        goRef.current?.(1);
      } else if (key === "1") {
        setMode("before");
      } else if (key === "2") {
        setMode("after");
      } else if (key === "3") {
        setMode("both");
      } else if (key.toLowerCase() === "s") {
        setBothLayout((v) => (v === "slider" ? "side" : "slider"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener("keydown", onKey);
      if (previousFocus && typeof previousFocus.focus === "function" && document.contains(previousFocus)) {
        try {
          previousFocus.focus({ preventScroll: true });
        } catch {
          previousFocus.focus();
        }
      }
    };
  }, [viewerOpen]);

  if (!item) return null;

  const clamp = Math.max(0, Math.min(100, position));
  // Community photos show the maker's byline as the title; entries without a
  // credit name fall back to the existing title (History keeps its filename,
  // the legacy "Customer result" label is presented as "Community photo").
  const rawTitle = item.title || item.label || "";
  const title = item.creditName
    ? `Photo by ${item.creditName}`
    : !rawTitle || rawTitle === "Customer result"
    ? "Community photo"
    : rawTitle;
  const note = item.note || "";
  const labelText = item.label === "Customer result" ? "Community photo" : item.label || "";
  const showLabelPill =
    !!labelText && labelText.trim().toLowerCase() !== title.trim().toLowerCase();
  const rawDownload =
    item.rawDownload || item.afterDownload || "";
  const hasDownloads =
    showDownloads &&
    (item.beforeDownload || rawDownload || item.editedDownload);

  const setPositionFromClientX = (clientX) => {
    const rect = sliderDragRef.current.rect || sliderFrameRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(0, Math.min(100, pct)));
  };

  const onSliderPointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const frame = sliderFrameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (!rect.width) return;
    sliderDragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rect,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is optional; drag still works inside the frame.
    }
    if (e.pointerType === "mouse") {
      sliderDragRef.current.moved = true;
      setPositionFromClientX(e.clientX);
    }
  };

  const onSliderPointerMove = (e) => {
    const drag = sliderDragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - (drag.startX ?? e.clientX);
    if (!drag.moved) {
      const dy = e.clientY - (drag.startY ?? e.clientY);
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 6) {
        drag.active = false;
        return;
      }
      if (Math.abs(dx) < 3) return;
      drag.moved = true;
    }
    setPositionFromClientX(e.clientX);
  };

  const onSliderPointerEnd = (e) => {
    const drag = sliderDragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    drag.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Capture may already have been released.
    }
  };

  const onTouchStart = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || mode === "both") return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      go(dx < 0 ? 1 : -1);
    }
  };

  // WAI-ARIA tabs keyboard support: roving tabindex + arrow/Home/End.
  const handleModeTabKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;
    const current = target.closest('[role="tab"]');
    if (!current || !event.currentTarget.contains(current)) return;
    const currentId = current.getAttribute("data-mode");
    const index = MODES.findIndex((m) => m.id === currentId);
    if (index < 0) return;
    let nextIndex = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % MODES.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + MODES.length) % MODES.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = MODES.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const next = MODES[nextIndex];
    setMode(next.id);
    document.getElementById(modeTabId(next.id))?.focus();
  };

  return (
    <div
      ref={dialogRef}
      className={cn(
        "fixed inset-0 z-[90] flex flex-col bg-black/95 pt-[env(safe-area-inset-top)] text-white backdrop-blur-md",
        className
      )}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} before and after viewer`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      {/* Top bar */}
      <div className="relative flex shrink-0 flex-col gap-2 border-b border-white/10 bg-black/70 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-3 pr-11 sm:pr-0">
          {showLabelPill && (
            <span className="hidden shrink-0 rounded-full border border-orange-500/40 bg-orange-500/10 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-300 sm:inline-flex">
              {labelText}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-white">
              {title}
            </p>
            {note && (
              <p className="max-w-[46ch] truncate text-[11px] text-muted-foreground">
                {note}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 self-start sm:self-auto">
          <div
            className="flex items-center rounded-full border border-border/80 bg-card/70 p-1"
            role="tablist"
            aria-label="View mode"
            aria-orientation="horizontal"
            onKeyDown={handleModeTabKeyDown}
          >
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                id={modeTabId(m.id)}
                role="tab"
                aria-selected={mode === m.id}
                aria-controls={stagePanelId}
                tabIndex={mode === m.id ? 0 : -1}
                data-mode={m.id}
                onClick={() => setMode(m.id)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full px-3.5 py-2 font-display text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
                  mode === m.id
                    ? "bg-orange-500 text-black"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close viewer (Esc)"
          className="absolute right-3 top-2.5 inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/70 text-muted-foreground transition-colors hover:border-orange-500/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:static sm:ml-1"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Main stage */}
      <div
        id={stagePanelId}
        role="tabpanel"
        aria-labelledby={modeTabId(mode)}
        className="relative flex min-h-0 flex-1 items-center justify-center p-2 sm:p-5"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {safeEntries.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous result"
              className="absolute left-2 top-1/2 z-40 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white backdrop-blur transition-colors hover:border-orange-500/70 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:left-4 sm:h-12 sm:w-12"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next result"
              className="absolute right-2 top-1/2 z-40 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white backdrop-blur transition-colors hover:border-orange-500/70 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:right-4 sm:h-12 sm:w-12"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        {mode === "both" && bothLayout === "side" ? (
          <div className="grid h-full w-full max-w-[1600px] grid-cols-1 gap-2 overflow-auto sm:grid-cols-2 sm:gap-3">
            {[
              { key: "before", src: item.beforeSrc, label: "Before" },
              { key: "after", src: item.afterSrc, label: "After · preview" },
            ].map((pane) => (
              <figure
                key={pane.key}
                className="relative flex min-h-[38vh] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black sm:min-h-0"
              >
                <img
                  src={pane.src}
                  alt={`${pane.label}: ${title}`}
                  draggable={false}
                  className="max-h-[58dvh] w-full object-contain sm:max-h-[calc(100dvh-12rem)]"
                />
                <figcaption
                  className={cn(
                    "absolute left-3 top-3 rounded-full px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider",
                    pane.key === "after"
                      ? "bg-orange-500 text-black"
                      : "border border-white/15 bg-black/70 text-white backdrop-blur"
                  )}
                >
                  {pane.label}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : mode === "both" ? (
          <div className="relative flex h-full w-full max-w-[1500px] items-center justify-center">
            <div
              ref={sliderFrameRef}
              onPointerDown={onSliderPointerDown}
              onPointerMove={onSliderPointerMove}
              onPointerUp={onSliderPointerEnd}
              onPointerCancel={onSliderPointerEnd}
              style={{ touchAction: "pan-y" }}
              className="relative flex max-h-full w-full cursor-ew-resize touch-pan-y select-none items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black focus-within:ring-2 focus-within:ring-inset focus-within:ring-orange-400/80"
            >
              <img
                src={item.afterSrc}
                alt={`After preview: ${title}`}
                draggable={false}
                className="max-h-[58dvh] w-full object-contain sm:max-h-[calc(100dvh-12rem)]"
              />
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={{ clipPath: `inset(0 ${100 - clamp}% 0 0)` }}
              >
                <img
                  src={item.beforeSrc}
                  alt={`Before: ${title}`}
                  draggable={false}
                  className="max-h-[58dvh] w-full object-contain sm:max-h-[calc(100dvh-12rem)]"
                />
              </div>
              <div
                className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-orange-500 shadow-[0_0_18px_rgba(249,115,22,0.65)]"
                style={{ left: `${clamp}%` }}
              />
              <div
                className="pointer-events-none absolute z-20 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-orange-300/70 bg-orange-500 text-black shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
                style={{ left: `${clamp}%`, top: "50%" }}
              >
                <InfinityIcon className="h-5 w-5" strokeWidth={2.6} />
              </div>
              <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
                Before
              </span>
              <span className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-black">
                After · preview
              </span>
              <input
                type="range"
                min="0"
                max="100"
                step="0.1"
                value={clamp}
                onChange={(e) => setPosition(Number(e.target.value))}
                aria-label="Reveal before and after"
                aria-valuetext={`${Math.round(clamp)}% before, ${Math.round(100 - clamp)}% after`}
                className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-2 focus-visible:right-2 focus-visible:z-30 focus-visible:h-11 focus-visible:w-44 focus-visible:rounded-lg focus-visible:bg-black/80 focus-visible:px-2 focus-visible:text-xs focus-visible:text-white"
              />
            </div>
          </div>
        ) : (
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black">
            <img
              src={mode === "before" ? item.beforeSrc : item.afterSrc}
              alt={`${mode === "before" ? "Before" : "After preview"}: ${title}`}
              draggable={false}
              className="max-h-[58dvh] w-full object-contain sm:max-h-[calc(100dvh-12rem)]"
            />
            <span
              className={cn(
                "absolute left-3 top-3 rounded-full px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider",
                mode === "after"
                  ? "bg-orange-500 text-black"
                  : "border border-white/15 bg-black/70 text-white backdrop-blur"
              )}
            >
              {mode === "before" ? "Before" : "After · preview"}
            </span>
          </div>
        )}
      </div>

      {/* Bottom bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/70 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {mode === "both" && (
            <div
              className="inline-flex items-center rounded-full border border-border/80 bg-card/70 p-1"
              role="group"
              aria-label="Both layout"
            >
              <button
                type="button"
                onClick={() => setBothLayout("slider")}
                aria-pressed={bothLayout === "slider"}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 font-display text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
                  bothLayout === "slider"
                    ? "bg-white/10 text-white"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                <MoveHorizontal className="h-3.5 w-3.5" />
                Slider
              </button>
              <button
                type="button"
                onClick={() => setBothLayout("side")}
                aria-pressed={bothLayout === "side"}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 font-display text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
                  bothLayout === "side"
                    ? "bg-white/10 text-white"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                <Columns2 className="h-3.5 w-3.5" />
                Side by side
              </button>
            </div>
          )}
          {safeEntries.length > 1 && (
            <span className="font-display text-[11px] tabular-nums text-muted-foreground">
              {safeIndex + 1} / {safeEntries.length}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {item.downloadCount > 0 && (
            <span
              data-testid="viewer-download-count"
              title="Total file downloads — Original, Raw 8K and Final edit each count."
              className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Downloaded {item.downloadCount} {item.downloadCount === 1 ? "time" : "times"}
            </span>
          )}
          {item.creditName && (
            <CopyCreditButton
              displayName={item.creditName}
              testId="viewer-copy-credit"
              className="rounded-full px-2.5"
            />
          )}
          {hasDownloads && (
            <>
              {item.beforeDownload && (
                <a
                  href={item.beforeDownload}
                  download
                  data-testid={downloadTestIds?.original}
                  onClick={() => onDownloadClick?.(item, "original")}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 py-2 font-display text-[11px] font-semibold text-white transition-colors hover:border-orange-500/60 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Original
                </a>
              )}
              {rawDownload && (
                <a
                  href={rawDownload}
                  download
                  data-testid={downloadTestIds?.raw}
                  onClick={() => onDownloadClick?.(item, "raw")}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 py-2 font-display text-[11px] font-semibold text-white transition-colors hover:border-orange-500/60 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Raw 8K
                </a>
              )}
              {item.editedDownload && (
                <a
                  href={item.editedDownload}
                  download
                  data-testid={downloadTestIds?.edited}
                  onClick={() => onDownloadClick?.(item, "edited")}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-orange-500 px-3.5 py-2 font-display text-[11px] font-semibold text-black transition-colors hover:bg-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  Final edit
                </a>
              )}
            </>
          )}
        </div>
      </div>
      <p className="flex shrink-0 items-center justify-center gap-1.5 border-t border-white/5 bg-black/60 px-4 py-1.5 text-center font-display text-[10px] text-orange-100/80">
        <Info className="h-3 w-3 shrink-0 text-orange-400" aria-hidden="true" />
        Preview images are downscaled for fast loading · full-resolution files are download-only
      </p>
      <p className="hidden shrink-0 border-t border-white/5 bg-black/60 px-4 py-1.5 text-center font-display text-[10px] text-muted-foreground/70 sm:block">
        Esc closes · ← → browse · 1 Before · 2 After · 3 Both · S toggles slider / side-by-side
      </p>
    </div>
  );
}
