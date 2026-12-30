import { Info } from "lucide-react";
import { TouchRange } from "@/components/ui/TouchRange";
import { cn } from "@/lib/utils";

export function formatAngle(value) {
  const n = Number(value) || 0;
  const rounded = Math.round(n * 10) / 10;
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  return `${safe > 0 ? "+" : ""}${safe.toFixed(1)}°`;
}

const QUICK_STEPS = [
  { delta: -1, key: "minus1", label: "-1°", aria: "minus 1" },
  { delta: -0.1, key: "minus01", label: "-0.1°", aria: "minus 0.1" },
  { delta: 0, key: "reset", label: "0°", aria: "reset" },
  { delta: 0.1, key: "plus01", label: "+0.1°", aria: "plus 0.1" },
  { delta: 1, key: "plus1", label: "+1°", aria: "plus 1" },
];

const QUICK_BUTTON =
  "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-lg border border-border bg-black/40 px-1 text-[11px] font-medium tabular-nums text-muted-foreground transition-colors hover:border-orange-500/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-40";

function QuickRow({ label, testId, busy, onNudge, onReset }) {
  return (
    <div
      role="group"
      aria-label={`${label} quick adjustments`}
      className="mt-2 grid grid-cols-5 gap-1"
      data-testid={`${testId}-quick`}
    >
      {QUICK_STEPS.map((step) => {
        const isReset = step.key === "reset";
        return (
          <button
            key={step.key}
            type="button"
            data-testid={`${testId}-${step.key}`}
            aria-label={
              isReset
                ? `Reset ${label} to 0 degrees`
                : `Nudge ${label} ${step.aria} degrees`
            }
            title={isReset ? `Reset ${label} to 0°` : `Nudge ${label} ${step.label}`}
            onClick={() => (isReset ? onReset() : onNudge(step.delta))}
            disabled={busy}
            className={cn(
              QUICK_BUTTON,
              isReset &&
                "border-orange-500/30 text-orange-200/90 hover:border-orange-500/60 hover:text-orange-100"
            )}
          >
            {step.label}
          </button>
        );
      })}
    </div>
  );
}

function AngleSlider({
  id,
  testId,
  label,
  value,
  min,
  max,
  scaleLabels,
  busy,
  onChange,
  onNudge,
  onReset,
}) {
  const formatted = formatAngle(value);
  return (
    <section className="border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
        >
          {label}
        </label>
        <span
          data-testid={`${testId}-value`}
          className="font-display text-xs font-semibold tabular-nums text-orange-300"
        >
          {formatted}
        </span>
      </div>
      <TouchRange
        id={id}
        data-testid={testId}
        min={min}
        max={max}
        step="0.1"
        value={value}
        aria-valuetext={`${formatted.replace("°", "")} degrees`}
        onChange={(event) => onChange(Number(event.target.value))}
        disabled={busy}
        className="h-11 w-full cursor-pointer touch-pan-y accent-orange-500 lg:h-2"
      />
      {scaleLabels && (
        <div className="mt-1 flex justify-between font-display text-[9px] text-muted-foreground/70">
          {scaleLabels.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </div>
      )}
      <QuickRow label={label} testId={testId} busy={busy} onNudge={onNudge} onReset={onReset} />
    </section>
  );
}

/**
 * The four Adjust sliders (tilt forward/back, rotate, tilt side-to-side,
 * zoom). The three angle sliders each have a five-button relative-nudge row
 * (-1° / -0.1° / 0° reset / +0.1° / +1°). Values are owned by ImageEditor.
 */
export function AdjustControls({
  rotation,
  zoom,
  tilt,
  tiltSide,
  busy,
  onRotationChange,
  onZoomChange,
  onTiltChange,
  onTiltSideChange,
  onNudge,
  onResetAngle,
}) {
  return (
    <div className="space-y-3">
      <AngleSlider
        id="editor-tilt"
        testId="editor-tilt"
        label="Tilt forward / back"
        value={tilt}
        min="-30"
        max="30"
        scaleLabels={["Back", "Straight", "Forward"]}
        busy={busy}
        onChange={onTiltChange}
        onNudge={(delta) => onNudge("tilt", delta)}
        onReset={() => onResetAngle("tilt")}
      />

      <AngleSlider
        id="editor-rotation"
        testId="editor-rotation"
        label="Rotate"
        value={rotation}
        min="-180"
        max="180"
        scaleLabels={["-180°", "0°", "+180°"]}
        busy={busy}
        onChange={onRotationChange}
        onNudge={(delta) => onNudge("rotation", delta)}
        onReset={() => onResetAngle("rotation")}
      />

      <AngleSlider
        id="editor-tilt-side"
        testId="editor-tilt-side"
        label="Tilt side-to-side"
        value={tiltSide}
        min="-30"
        max="30"
        scaleLabels={["Left", "Straight", "Right"]}
        busy={busy}
        onChange={onTiltSideChange}
        onNudge={(delta) => onNudge("tiltSide", delta)}
        onReset={() => onResetAngle("tiltSide")}
      />

      <section className="border-t border-border/60 pt-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <label
            htmlFor="editor-zoom"
            className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground"
          >
            Zoom
          </label>
          <span
            data-testid="editor-zoom-value"
            className="font-display text-xs font-semibold tabular-nums text-orange-300"
          >
            {zoom <= 1.001 ? "Auto fill" : `${zoom.toFixed(2)}×`}
          </span>
        </div>
        <TouchRange
          id="editor-zoom"
          data-testid="editor-zoom"
          min="1"
          max="3"
          step="0.01"
          value={zoom}
          aria-valuetext={`${Number(zoom).toFixed(2)} times`}
          onChange={(event) => onZoomChange(Number(event.target.value))}
          disabled={busy}
          className="h-11 w-full cursor-pointer touch-pan-y accent-orange-500 lg:h-2"
        />
        <div className="mt-1 flex justify-between font-display text-[9px] text-muted-foreground/70">
          <span>1×</span>
          <span>1.5×</span>
          <span>2×</span>
          <span>3×</span>
        </div>
      </section>

      <p className="flex items-start gap-1.5 rounded-xl border border-border/60 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" />
        <span>
          This preview is the final cropped output at your target size. Tilt and rotation auto-zoom
          so the frame never shows black corners; every value stays editable and non-destructive.
        </span>
      </p>
    </div>
  );
}

export default AdjustControls;
