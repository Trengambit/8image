import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Time-based render progress.
 *
 * The backend reports only queued/processing/success, so we estimate progress
 * from a rolling average of the user's recent render durations (falling back to
 * a sensible default). The bar approaches ~90% at the average duration and
 * only reaches 100% when the render is taking noticeably longer than usual,
 * at which point we show a heavy-load message instead of leaving the user
 * staring at a spinner forever.
 */

export const DEFAULT_RENDER_SECONDS = 90;
const STORAGE_KEY = "8image_render_seconds_v1";
const MAX_SAMPLES = 8;

function clampAverage(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_RENDER_SECONDS;
  return Math.min(300, Math.max(20, n));
}

export function readAverageRenderSeconds() {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return DEFAULT_RENDER_SECONDS;
    }
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return DEFAULT_RENDER_SECONDS;
    const samples = parsed
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value >= 1 && value <= 600);
    if (!samples.length) return DEFAULT_RENDER_SECONDS;
    const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
    return Math.round(clampAverage(average));
  } catch {
    return DEFAULT_RENDER_SECONDS;
  }
}

export function recordRenderSeconds(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 1 || value > 600) return;
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    const samples = (Array.isArray(parsed) ? parsed : [])
      .map((item) => Number(item))
      .filter((item) => Number.isFinite(item) && item >= 1 && item <= 600);
    samples.push(Math.round(value));
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(samples.slice(-MAX_SAMPLES))
    );
  } catch {
    // Progress estimation is best-effort; storage failures are harmless.
  }
}

/** Returns 0–100; reaches ~78% at the average and 100% only after a long grace window. */
export function progressForElapsed(elapsedSeconds, averageSeconds) {
  const elapsed = Number(elapsedSeconds);
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  const average = clampAverage(averageSeconds);
  if (elapsed <= average) {
    const ratio = elapsed / average;
    return Math.min(78, 4 + 74 * Math.pow(ratio, 0.92));
  }
  const grace = average; // completes at ~2x the average duration
  const over = (elapsed - average) / grace;
  return Math.min(100, 78 + 22 * over);
}

export function useRenderProgress(startedAt, averageSeconds, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [active, startedAt]);
  const startMs =
    typeof startedAt === "number"
      ? startedAt
      : startedAt
      ? new Date(startedAt).getTime()
      : NaN;
  const elapsed =
    Number.isFinite(startMs) && startMs > 0 ? Math.max(0, (now - startMs) / 1000) : 0;
  const average = clampAverage(averageSeconds);
  const percent = active ? progressForElapsed(elapsed, average) : 0;
  return {
    percent,
    elapsed,
    average,
    heavy: percent >= 100,
  };
}

export function RenderProgress({
  startedAt,
  averageSeconds = DEFAULT_RENDER_SECONDS,
  uploadProgress = null,
  compact = false,
  label,
  className,
}) {
  const { percent, elapsed, average, heavy } = useRenderProgress(
    startedAt,
    averageSeconds,
    !!startedAt
  );
  const uploading =
    uploadProgress !== null &&
    uploadProgress !== undefined &&
    uploadProgress > 0 &&
    uploadProgress < 100;
  const shown = uploading ? Math.max(1, Math.min(100, Math.round(uploadProgress))) : Math.round(percent);
  const showHeavy = !uploading && heavy;
  const displayLabel =
    label ||
    (uploading ? "Uploading" : showHeavy ? "Still rendering" : "Rendering");
  const remainingHint =
    !uploading && !showHeavy && elapsed < average
      ? `Usually about ${Math.round(average)}s`
      : null;

  return (
    <div className={cn("w-full", compact ? "max-w-[240px]" : "max-w-sm", className)}>
      <div
        className={cn(
          "flex items-center justify-between gap-2 font-display tabular-nums",
          compact ? "text-[10px] text-muted-foreground" : "text-[11px] text-muted-foreground"
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "inline-block rounded-full",
              showHeavy ? "bg-amber-400" : "bg-orange-500",
              compact ? "h-1.5 w-1.5" : "h-2 w-2"
            )}
            aria-hidden="true"
          />
          {displayLabel}
        </span>
        <span className={cn("font-semibold", showHeavy ? "text-amber-300" : "text-orange-300")}>
          {shown}%
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={compact ? "Render progress" : "Enhancement progress"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
        className={cn(
          "mt-1.5 w-full overflow-hidden rounded-full bg-white/10",
          compact ? "h-1.5" : "h-2"
        )}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500 ease-out",
            showHeavy
              ? "animate-pulse bg-gradient-to-r from-amber-500 to-orange-400"
              : "bg-gradient-to-r from-orange-500 to-orange-300"
          )}
          style={{ width: `${shown}%` }}
        />
      </div>
      {!compact && showHeavy && (
        <p
          role="status"
          className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Taking a bit longer than usual because of heavy load — your render is still
            running, no need to retry.
          </span>
        </p>
      )}
      {!compact && !showHeavy && remainingHint && (
        <p className="mt-1.5 text-[10px] text-muted-foreground/75">
          {remainingHint} · checking automatically
        </p>
      )}
    </div>
  );
}

export default RenderProgress;
