import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Loader2, Move, Stamp, Trash2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  WATERMARK_BACKGROUND_OPTIONS,
  WATERMARK_CASES,
  WATERMARK_COLOR_OPTIONS,
  normalizeWatermarkConfig,
  round4,
  watermarkBoxMetrics,
  watermarkColorsFor,
  watermarkTextFor,
} from "@/lib/watermark";

function clampValue(value, lo, hi) {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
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

function ChoiceButton({ active, onClick, children, disabled = false, title }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex min-h-10 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-40",
        active
          ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
          : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function snapToCenter(value) {
  return Math.abs(value - 0.5) <= 0.015 ? 0.5 : value;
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
  const wrapRef = useRef(null);
  const previewRef = useRef(null);
  const dragRef = useRef(null);

  const busy = submitting !== null;
  const text = watermarkTextFor(cfg);
  const colors = watermarkColorsFor(cfg);
  const hasBackground = cfg.background !== "none";
  const configSignature = JSON.stringify(normalizeWatermarkConfig(config));

  useEffect(() => {
    if (!open) return;
    setCfg(normalizeWatermarkConfig(config));
    setError("");
    setSubmitting(null);
    setImgError(false);
    setNatural({ w: 0, h: 0 });
    setDragMode(null);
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
      const maxHeight = Math.max(
        160,
        Math.min(460, Math.round((window.innerHeight || 800) * 0.42))
      );
      const imageWidth = natural.w > 0 ? natural.w : 4;
      const imageHeight = natural.h > 0 ? natural.h : 3;
      const ratio = imageWidth / imageHeight;
      let width = availableWidth;
      let height = width / ratio;
      if (height > maxHeight) {
        height = maxHeight;
        width = height * ratio;
      }
      const next = { width: Math.round(width), height: Math.round(height) };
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

  // Approximate the server's font scaling: text width = image width * scale.
  const fontSize = useMemo(() => {
    if (!box.width) return 0;
    const targetWidth = Math.max(8, box.width * cfg.scale);
    const fallback = targetWidth / Math.max(1, text.length * 0.52);
    try {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return Math.max(12, Math.min(box.width, fallback));
      const base = 100;
      ctx.font = `700 ${base}px "Space Grotesk", Inter, ui-sans-serif, sans-serif`;
      let measured = ctx.measureText(text).width;
      if (!(measured > 0)) measured = text.length * base * 0.52;
      return Math.max(12, Math.min(box.width, (targetWidth / measured) * base));
    } catch {
      return Math.max(12, Math.min(box.width, fallback));
    }
  }, [box.width, cfg.scale, text]);

  const boxMetrics = useMemo(() => watermarkBoxMetrics(fontSize), [fontSize]);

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
    const x = clampValue(round4(drag.origX + (event.clientX - drag.startX) / rect.width), 0, 1);
    const y = clampValue(round4(drag.origY + (event.clientY - drag.startY) / rect.height), 0, 1);
    setCfg((prev) => ({ ...prev, x: snapToCenter(x), y: snapToCenter(y) }));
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
    setCfg((prev) => ({
      ...prev,
      x: clampValue(round4(prev.x + dx), 0, 1),
      y: clampValue(round4(prev.y + dy), 0, 1),
    }));
  };

  const selectBackground = (background) => {
    setCfg((prev) => ({
      ...prev,
      background,
      // Pair readable defaults automatically; the text color can still be changed.
      color:
        background === "black" ? "orange" : background === "orange" ? "black" : prev.color,
    }));
  };

  const submit = async (event, mode) => {
    event?.preventDefault?.();
    if (busy) return;
    setError("");
    setSubmitting(mode);
    try {
      const next = normalizeWatermarkConfig(cfg);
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

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={title}
      subtitle={subtitle}
      className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col"
      bodyClassName="min-h-0 overflow-y-auto p-4 sm:p-5"
    >
      <form onSubmit={(event) => submit(event, "apply")} className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}

        {/* Live preview with center alignment guides */}
        <div className="rounded-xl border border-border/70 bg-black/50 p-2 sm:p-3">
          <div ref={wrapRef} className="flex w-full justify-center">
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
                    className="pointer-events-none h-full w-full object-contain"
                  />
                )}
                {imgError && (
                  <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-red-300">
                    Could not load the image preview.
                  </div>
                )}

                {/* Center lines: vertical + horizontal guides to align the mark */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5]">
                  <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/35" />
                  <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-white/35" />
                  <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/60" />
                </div>

                {cfg.enabled && fontSize > 0 && (
                  <div
                    role="group"
                    tabIndex={0}
                    aria-label="Watermark overlay. Drag to move, use the arrow keys, or use the Overlay width slider to resize."
                    onPointerDown={beginDrag}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onLostPointerCapture={endDrag}
                    onKeyDown={handleOverlayKeyDown}
                    className={cn(
                      "absolute z-10 cursor-grab touch-none select-none rounded-sm outline-none ring-1 transition-shadow focus-visible:ring-orange-400",
                      dragMode === "move"
                        ? "cursor-grabbing ring-orange-400/80"
                        : "ring-white/25 hover:ring-orange-400/70"
                    )}
                    style={{
                      left: `${cfg.x * 100}%`,
                      top: `${cfg.y * 100}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                  >
                    <span
                      className="pointer-events-none block font-display"
                      style={{
                        fontFamily: '"Space Grotesk", Inter, ui-sans-serif, sans-serif',
                        fontSize: `${fontSize}px`,
                        fontWeight: 700,
                        lineHeight: 1,
                        color: colors.text,
                        backgroundColor: hasBackground ? colors.background : "transparent",
                        padding: hasBackground
                          ? `${boxMetrics.padY}px ${boxMetrics.padX}px`
                          : 0,
                        borderRadius: hasBackground ? `${boxMetrics.radius}px` : 0,
                        opacity: 0.92,
                        whiteSpace: "pre",
                      }}
                    >
                      {text}
                    </span>
                  </div>
                )}

                {!cfg.enabled && (
                  <span className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
                    Watermark off
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Move className="h-3.5 w-3.5 text-orange-400" />
            Drag the text to position it · center guides snap
          </span>
          <span className="font-display tabular-nums text-foreground/80">
            x {(cfg.x * 100).toFixed(0)}% · y {(cfg.y * 100).toFixed(0)}% · width{" "}
            {(cfg.scale * 100).toFixed(0)}%
          </span>
        </div>

        {/* Controls */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5 sm:col-span-2">
            <div>
              <p className="text-xs font-medium text-foreground">Watermark enabled</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Turn off to export the image without any promo watermark.
              </p>
            </div>
            <Toggle
              checked={cfg.enabled}
              onChange={(value) => setCfg((prev) => ({ ...prev, enabled: value }))}
              label="Enable watermark"
              disabled={busy}
            />
          </div>

          <div
            data-testid="watermark-background"
            className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5 sm:col-span-2"
          >
            <p className="text-xs font-medium text-foreground">Background style</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {WATERMARK_BACKGROUND_OPTIONS.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={cfg.background === option.value}
                  onClick={() => selectBackground(option.value)}
                  disabled={busy}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full border border-white/30",
                        option.dotClass
                      )}
                    />
                    {option.label}
                  </span>
                </ChoiceButton>
              ))}
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
              Black background pairs with orange text; orange background pairs with black text.
              You can still fine-tune the text color below.
            </p>
          </div>

          <div
            data-testid="watermark-color"
            className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5"
          >
            <p className="text-xs font-medium text-foreground">Text color</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {WATERMARK_COLOR_OPTIONS.map((option) => (
                <ChoiceButton
                  key={option.value}
                  active={cfg.color === option.value}
                  onClick={() => setCfg((prev) => ({ ...prev, color: option.value }))}
                  disabled={busy}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full border border-white/30",
                        option.dotClass
                      )}
                    />
                    {option.label}
                  </span>
                </ChoiceButton>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <p className="text-xs font-medium text-foreground">Letter case</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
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
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium text-foreground">∞ mark</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Prefixes the text with ∞.
              </p>
            </div>
            <Toggle
              checked={cfg.mark}
              onChange={(value) => setCfg((prev) => ({ ...prev, mark: value }))}
              label="Show infinity mark"
              disabled={busy}
            />
          </div>

          <div className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="watermark-scale" className="text-xs font-medium text-foreground">
                Overlay width
              </label>
              <span className="font-display text-[11px] tabular-nums text-orange-300">
                {Math.round(cfg.scale * 100)}%
              </span>
            </div>
            <input
              id="watermark-scale"
              type="range"
              min="0.05"
              max="0.95"
              step="0.01"
              value={cfg.scale}
              onChange={(event) =>
                setCfg((prev) => ({
                  ...prev,
                  scale: round4(clampValue(Number(event.target.value), 0.05, 0.95)),
                }))
              }
              disabled={busy}
              className="mt-2 w-full accent-orange-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/70 bg-black/30 px-3 py-2.5 sm:grid-cols-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="watermark-x" className="text-xs font-medium text-foreground">
                Horizontal position
              </label>
              <span className="font-display text-[11px] tabular-nums text-orange-300">
                {Math.round(cfg.x * 100)}%
              </span>
            </div>
            <input
              id="watermark-x"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={cfg.x}
              onChange={(event) =>
                setCfg((prev) => ({
                  ...prev,
                  x: round4(clampValue(Number(event.target.value), 0, 1)),
                }))
              }
              disabled={busy}
              className="mt-2 w-full accent-orange-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="watermark-y" className="text-xs font-medium text-foreground">
                Vertical position
              </label>
              <span className="font-display text-[11px] tabular-nums text-orange-300">
                {Math.round(cfg.y * 100)}%
              </span>
            </div>
            <input
              id="watermark-y"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={cfg.y}
              onChange={(event) =>
                setCfg((prev) => ({
                  ...prev,
                  y: round4(clampValue(Number(event.target.value), 0, 1)),
                }))
              }
              disabled={busy}
              className="mt-2 w-full accent-orange-500"
            />
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground/90">Preview text</p>
          <p className="mt-2">
            <span
              className="inline-block font-display text-xs font-semibold"
              style={{
                color: colors.text,
                backgroundColor: hasBackground ? colors.background : "transparent",
                padding: hasBackground ? "4px 9px" : 0,
                borderRadius: hasBackground ? "6px" : 0,
                whiteSpace: "pre",
              }}
            >
              {text}
            </span>
          </p>
          {previewNote && <p className="mt-2">{previewNote}</p>}
          {savedEnabled && cfg.enabled && (
            <p className="mt-1 text-amber-300/90">
              This image already has a saved promo watermark baked into the showcase after image.
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {showRemove && onRemove && (
            <Button
              type="button"
              variant="destructive"
              onClick={() => submit(null, "remove")}
              disabled={busy}
            >
              {submitting === "remove" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {submitting === "remove" ? "Removing…" : removeLabel}
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {submitting === "apply" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Stamp className="h-4 w-4" />
            )}
            {submitting === "apply"
              ? "Saving…"
              : cfg.enabled
              ? applyLabel
              : "Apply without watermark"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
