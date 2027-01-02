import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/api";
import { cn } from "@/lib/utils";

// The server reports job status, not percent complete. Estimate the fill
// from completed runs and let the ready photo replace it on confirmation.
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

/** Slow down beyond the average and leave room for the confirmed result. */
export function progressForElapsed(elapsedSeconds, averageSeconds) {
  const elapsed = Number(elapsedSeconds);
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  const average = clampAverage(averageSeconds);
  if (elapsed <= average) {
    const ratio = elapsed / average;
    return Math.min(78, 4 + 74 * Math.pow(ratio, 0.92));
  }
  return 78 + 18 * (1 - Math.exp(-(elapsed - average) / average));
}

export function useRenderProgress(startedAt, averageSeconds, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active, startedAt]);
  const startMs =
    typeof startedAt === "number"
      ? (startedAt < 1e12 ? startedAt * 1000 : startedAt)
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
    heavy: elapsed >= average * 1.5,
  };
}

export function RenderProgress({
  startedAt,
  averageSeconds = DEFAULT_RENDER_SECONDS,
  compact = false,
  label = "Rendering 8K result",
  className,
}) {
  // A different photo finishing can change the stored average mid-render.
  const [estimate] = useState(() => clampAverage(averageSeconds));
  const { percent, elapsed, average, heavy } = useRenderProgress(startedAt, estimate, !!startedAt);
  const elapsedLabel = formatDuration(Math.floor(elapsed));

  return (
    <div className={cn("w-full", compact ? "max-w-[240px]" : "max-w-sm", className)}>
      <div className="flex items-center justify-between gap-2 font-display text-xs">
        <span className="font-medium text-white">{label}</span>
        <span role="timer" className="shrink-0 tabular-nums text-orange-300">
          {elapsedLabel}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Render progress"
        aria-valuenow={Math.round(percent)}
        aria-valuetext={`Estimated progress, ${elapsedLabel} elapsed`}
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-orange-500 to-orange-300 transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p role="status" className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {heavy ? (
          <span className="text-amber-300">Taking longer than usual. No need to retry.</span>
        ) : (
          <>Usually about {formatDuration(Math.round(average))}.</>
        )}{" "}
        My photos updates automatically.
      </p>
    </div>
  );
}

export default RenderProgress;
