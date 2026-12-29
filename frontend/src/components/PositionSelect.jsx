import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Direct position picker for admin-ordered lists (landing demo, showcase,
 * detail spotlights). Choosing a number moves the item there and shifts the
 * items in between instead of stepping with up/down arrows.
 */
export function PositionSelect({
  value,
  total,
  onChange,
  disabled = false,
  busy = false,
  label = "Move to position",
  className,
}) {
  const count = Math.max(1, Number(total) || 1);
  const current = Math.min(count, Math.max(1, Number(value) || 1));
  return (
    <label
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-black/40 px-2 text-[11px] text-muted-foreground",
        disabled && "opacity-60",
        className
      )}
    >
      <span className="whitespace-nowrap">Position</span>
      <select
        aria-label={label}
        value={current}
        disabled={disabled || busy}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next) && next !== current) onChange?.(next);
        }}
        className="h-8 min-w-[2.6rem] cursor-pointer rounded-md border border-border/70 bg-black px-1.5 font-display text-xs font-semibold tabular-nums text-white outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 disabled:cursor-not-allowed"
      >
        {Array.from({ length: count }, (_, index) => (
          <option key={index + 1} value={index + 1}>
            {index + 1}
          </option>
        ))}
      </select>
      <span className="whitespace-nowrap">of {count}</span>
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />}
    </label>
  );
}

export default PositionSelect;
