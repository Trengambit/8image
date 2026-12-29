import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Compact quarter-credit progress banner for the History page.
 * Hidden when the user payload does not include public gallery credit fields.
 */
export function ShowcaseCreditBadge({ user, className }) {
  if (!user) return null;
  const hasCredit = user.showcase_credit !== undefined && user.showcase_credit !== null;
  const hasQuarters =
    user.showcase_quarters !== undefined && user.showcase_quarters !== null;
  if (!hasCredit && !hasQuarters) return null;

  const rawQuarters = hasQuarters
    ? Number(user.showcase_quarters)
    : Number(user.showcase_credit) * 4;
  const quarters = Number.isFinite(rawQuarters) ? Math.max(0, Math.round(rawQuarters)) : 0;
  const rawCredit = hasCredit ? Number(user.showcase_credit) : quarters * 0.25;
  const credit = Number.isFinite(rawCredit)
    ? Math.max(0, Math.min(1, rawCredit))
    : 0;
  const filled = Math.min(4, Math.max(0, quarters || Math.round(credit * 4)));
  const approved = Number.isFinite(Number(user.showcase_approved_total))
    ? Math.max(0, Number(user.showcase_approved_total))
    : 0;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border border-border/70 bg-card/50 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3",
        className
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 text-orange-400">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <p className="min-w-0 break-words text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">Public gallery credits: </span>
          <span className="font-display font-semibold tabular-nums text-orange-300">
            {credit.toFixed(2)} / 1.00
          </span>{" "}
          — every 4 approved results adds 1 free token.
          {approved > 0 && (
            <span className="text-muted-foreground/70">
              {" "}
              · {approved} approved result{approved === 1 ? "" : "s"} so far.
            </span>
          )}
        </p>
      </div>
      <div
        className="flex shrink-0 items-center gap-1.5"
        role="progressbar"
        aria-label="Public gallery credit progress"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={filled}
        aria-valuetext={`${credit.toFixed(2)} of 1.00 credits; ${filled} of 4 approved results toward 1 free token`}
      >
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className={cn(
              "h-1.5 w-7 rounded-full transition-colors sm:w-6",
              i < filled ? "bg-orange-500" : "bg-white/10"
            )}
          />
        ))}
      </div>
    </div>
  );
}

export default ShowcaseCreditBadge;
