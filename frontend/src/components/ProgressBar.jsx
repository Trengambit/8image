import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Time-averaged operation progress.
 *
 * Real backend operations rarely expose byte-level progress, so bars follow an
 * estimate calibrated to be slightly longer than the operation usually takes.
 * The bar approaches `hold` (~80%) over `estimateMs` and only creeps beyond it
 * when the operation runs longer than expected. It never jumps to 100 early.
 */
export function useOperationProgress(active, { estimateMs = 2200, hold = 82 } = {}) {
  const [percent, setPercent] = useState(0);
  const startedRef = useRef(0);
  useEffect(() => {
    if (!active) {
      setPercent(0);
      return undefined;
    }
    startedRef.current = Date.now();
    setPercent(3);
    const tick = () => {
      const elapsed = Date.now() - startedRef.current;
      const ratio = Math.min(1, elapsed / Math.max(250, estimateMs));
      // Fast at first, easing into the hold percentage.
      const eased = 1 - Math.pow(1 - ratio, 2.1);
      let next = 3 + (hold - 3) * eased;
      if (elapsed > estimateMs) {
        const over = (elapsed - estimateMs) / Math.max(1200, estimateMs * 1.6);
        next = hold + (Math.min(97, hold + 13) - hold) * (1 - Math.exp(-over));
      }
      setPercent(Math.min(97, Math.round(next)));
    };
    tick();
    const id = window.setInterval(tick, 110);
    return () => window.clearInterval(id);
  }, [active, estimateMs, hold]);
  return percent;
}

export function ProgressBar({
  value = 0,
  label,
  detail,
  className,
  barClassName,
  size = "md",
  showPercent = true,
  labeledBy,
}) {
  const safe = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const height = size === "sm" ? "h-1" : size === "lg" ? "h-2.5" : "h-1.5";
  return (
    <div className={cn("w-full", className)}>
      {(label || detail || showPercent) && (
        <div className="mb-1 flex items-center justify-between gap-2 text-[10px] leading-none text-muted-foreground">
          <span className="min-w-0 truncate">{label || ""}</span>
          <span className="shrink-0 tabular-nums text-orange-300">
            {detail || (showPercent ? `${safe}%` : "")}
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label || "Operation progress"}
        aria-labelledby={labeledBy}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safe}
        className={cn("w-full overflow-hidden rounded-full bg-white/10", height, barClassName)}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-orange-500 to-orange-300 transition-[width] duration-200 ease-out"
          style={{ width: `${Math.max(safe > 0 ? 2 : 0, safe)}%` }}
        />
      </div>
    </div>
  );
}

/** Compact byte-sized progress for icon slots / inline busy states. */
export function InlineProgress({
  active = true,
  estimateMs = 1800,
  className,
  showPercent = false,
}) {
  const percent = useOperationProgress(active, { estimateMs, hold: 80 });
  if (!active) return null;
  return (
    <span
      className={cn("inline-flex items-center gap-1 align-middle", className)}
      data-testid="inline-progress"
    >
      <span
        role="progressbar"
        aria-label="In progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="relative block h-1.5 w-7 overflow-hidden rounded-full bg-white/15"
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-orange-500 to-orange-300 transition-[width] duration-150"
          style={{ width: `${Math.max(6, percent)}%` }}
        />
      </span>
      {showPercent && (
        <span className="font-display text-[10px] tabular-nums text-orange-300">
          {percent}%
        </span>
      )}
    </span>
  );
}

/** Time-based progress bar that renders only while `active` is true. */
export function BusyProgress({
  active = true,
  label,
  estimateMs = 2200,
  className,
  size = "md",
  showPercent = true,
}) {
  const percent = useOperationProgress(active, { estimateMs, hold: 82 });
  if (!active) return null;
  return (
    <ProgressBar
      value={percent}
      label={label}
      className={className}
      size={size}
      showPercent={showPercent}
    />
  );
}

export default ProgressBar;
