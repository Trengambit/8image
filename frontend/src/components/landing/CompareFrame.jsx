import { useRef, useState } from "react";
import { ChevronsLeftRight, Maximize2 } from "lucide-react";
import { LoadingImage } from "@/components/LoadingImage";
import { cn } from "@/lib/utils";

/**
 * Landing-only before/after compare frame.
 *
 * Drag (mouse, pen or touch) or the visually-hidden range input wipes between
 * the original and the enhanced frame. A click/tap without dragging calls
 * `onOpen` so the gallery tiles open the fullscreen viewer naturally.
 *
 * The split belongs to this frame. Moving it should not re-render all the
 * other photos on the page. A different sample mounts with a fresh split.
 */
export function CompareFrame({
  beforeSrc,
  afterSrc,
  beforeAlt = "Before",
  afterAlt = "After",
  onOpen,
  openLabel,
  showOpenChip = true,
  rangeLabel = "Reveal before and after",
  beforeLabel = "Before",
  afterLabel = "After · preview",
  showLabels = true,
  fit = "contain",
  eager = false,
  compact = false,
  aspectClass = "aspect-[4/3]",
  aspectStyle,
  className,
}) {
  const frameRef = useRef(null);
  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: null,
    startX: 0,
    startY: 0,
  });
  const [position, setPosition] = useState(50);

  const updateFromClientX = (clientX) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.min(100, Math.max(0, Math.round(pct * 10) / 10)));
  };

  const handlePointerDown = (event) => {
    if (!event.isPrimary) {
      dragRef.current.active = false;
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target?.closest?.("button")) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture isn't available everywhere; dragging inside the frame still works.
    }
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag.active || event.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      const dx = Math.abs(event.clientX - drag.startX);
      const dy = Math.abs(event.clientY - drag.startY);
      if (Math.max(dx, dy) < 6) return;
      if (event.pointerType === "touch" && dy > dx) {
        drag.active = false;
        return;
      }
      drag.moved = true;
    }
    updateFromClientX(event.clientX);
  };

  const handlePointerEnd = (event, cancelled) => {
    const drag = dragRef.current;
    if (!drag.active || event.pointerId !== drag.pointerId) return;
    drag.active = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already have been released by the browser.
    }
    if (!cancelled && !drag.moved) onOpen?.();
  };

  const fitClass = fit === "cover" ? "object-cover" : "object-contain";
  const handleSize = compact ? "h-8 w-8" : "h-11 w-11";
  const handleIcon = compact ? "h-4 w-4" : "h-5 w-5";
  const tagLayout = compact ? "left-2.5 top-2.5" : "left-4 top-4";
  const tagLayoutRight = compact ? "right-2.5 top-2.5" : "right-4 top-4";

  return (
    <div
      ref={frameRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => handlePointerEnd(event, false)}
      onPointerCancel={(event) => handlePointerEnd(event, true)}
      className={cn(
        "group/compare relative w-full cursor-ew-resize touch-pan-y touch-pinch-zoom select-none overflow-hidden bg-black focus-within:outline focus-within:outline-2 focus-within:outline-orange-400/80",
        aspectClass,
        className
      )}
      style={aspectStyle}
    >
      <input
        type="range"
        min="0"
        max="100"
        step="1"
        value={position}
        onChange={(event) => setPosition(Number(event.target.value))}
        aria-label={rangeLabel}
        aria-valuetext={`${Math.round(position)}% before, ${100 - Math.round(position)}% after`}
        className="sr-only"
      />
      <LoadingImage
        src={afterSrc}
        alt={afterAlt}
        eager={eager}
        fetchPriority={eager ? "high" : undefined}
        loading={eager ? undefined : "lazy"}
        className="pointer-events-none absolute inset-0 h-full w-full"
        imgClassName={cn("h-full w-full", fitClass)}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        <LoadingImage
          src={beforeSrc}
          alt={beforeAlt}
          eager={eager}
          fetchPriority={eager ? "high" : undefined}
          loading={eager ? undefined : "lazy"}
          showLoader={false}
          className="absolute inset-0 h-full w-full"
          imgClassName={cn("h-full w-full", fitClass)}
        />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-orange-500 shadow-[0_0_18px_rgba(249,115,22,0.65)]"
        style={{ left: `${position}%` }}
      />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-orange-300/70 bg-orange-500 text-black shadow-[0_8px_28px_rgba(0,0,0,0.55)] transition-transform duration-200 group-hover/compare:scale-105",
          handleSize
        )}
        style={{ left: `${position}%`, top: "50%" }}
      >
        <ChevronsLeftRight className={handleIcon} strokeWidth={2.6} />
      </div>
      {showLabels && (
        <>
          <span
            className={cn(
              "pointer-events-none absolute z-20 rounded-[5px] border border-white/15 bg-black/65 font-display font-semibold uppercase leading-none tracking-[0.16em] text-white/90 shadow-lg backdrop-blur-sm",
              compact ? "hidden px-2 py-1 text-[9.5px] md:inline" : "px-2.5 py-1.5 text-[10px]",
              tagLayout,
              position < 30 && "invisible"
            )}
          >
            {beforeLabel}
          </span>
          <span
            className={cn(
              "pointer-events-none absolute z-20 rounded-[5px] bg-orange-500 font-display font-semibold uppercase leading-none tracking-[0.16em] text-black shadow-lg",
              compact ? "hidden px-2 py-1 text-[9.5px] md:inline" : "px-2.5 py-1.5 text-[10px]",
              tagLayoutRight,
              position > 70 && "invisible"
            )}
          >
            {afterLabel}
          </span>
        </>
      )}
      {onOpen && showOpenChip && (
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
          aria-label={openLabel || "Open fullscreen before and after viewer"}
          className={cn(
            "absolute bottom-3 right-3 z-30 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-3.5 py-2 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur transition-colors hover:border-orange-500/70 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70",
            "max-sm:bottom-2 max-sm:right-2 max-sm:h-11 max-sm:w-11 max-sm:justify-center max-sm:p-0",
            compact && "bottom-2.5 right-2.5 min-h-10 px-3"
          )}
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Open fullscreen</span>
        </button>
      )}
    </div>
  );
}

export default CompareFrame;
