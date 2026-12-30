import { ArrowRight, BookOpen, Info } from "lucide-react";
import { navigate } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Shared layout and typography primitives for the public landing page.
 * The landing page is an editorial spread: one centred shell, numbered
 * chapters and hairline rules instead of stacked bordered cards.
 */

export const LANDING_SHELL =
  "mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-10 xl:px-12";

/** Numbered chapter marker used at the top of each landing section. */
export function SectionKicker({ index, children, tone = "light", className }) {
  const dark = tone === "dark";
  return (
    <p
      className={cn(
        "flex items-center gap-3 font-display text-[11px] font-medium uppercase tracking-[0.28em]",
        dark ? "text-black/75" : "text-orange-300",
        className
      )}
    >
      {index ? (
        <span className={cn("tabular-nums", dark ? "text-black" : "text-orange-400")}>{index}</span>
      ) : null}
      <span
        aria-hidden="true"
        className={cn("h-px w-8 shrink-0", dark ? "bg-black/40" : "bg-orange-500/70")}
      />
      <span>{children}</span>
    </p>
  );
}

/**
 * Preview-downscale disclosure. The exact wording is asserted by the public
 * E2E checks, so keep both sentences intact wherever this is rendered.
 */
export function DownscaleNotice({ className, tone = "light" }) {
  const dark = tone === "dark";
  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-2.5 border-l-2 pl-3 text-[11.5px] leading-relaxed sm:text-xs",
        dark
          ? "border-black/40 text-black/75"
          : "border-orange-500/60 text-muted-foreground",
        className
      )}
    >
      <Info
        className={cn(
          "mt-[3px] h-3.5 w-3.5 shrink-0",
          dark ? "text-black/70" : "text-orange-400"
        )}
        aria-hidden="true"
      />
      <span>
        <span className={cn("font-semibold", dark ? "text-black" : "text-white/90")}>
          Images shown on this website are downscaled previews
        </span>{" "}
        for fast loading. Full 8K resolution is available via download only.
      </span>
    </div>
  );
}

/**
 * "Open the help guide" entry point. Renders a real /help anchor so it works
 * before hydration and opens in a new tab on modified clicks; plain clicks use
 * the SPA router. The /help route is wired by the public help workstream.
 */
export function HelpLink({
  children = "Open the help guide",
  onClick,
  tone = "light",
  className,
}) {
  const dark = tone === "dark";
  const handleClick = (event) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate("/help");
  };
  return (
    <a
      href="/help"
      onClick={handleClick}
      className={cn(
        "group/help inline-flex min-h-11 items-center gap-2 font-display text-[11px] font-semibold uppercase tracking-[0.16em] underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70",
        dark
          ? "text-black/85 hover:text-black hover:underline"
          : "text-orange-300 hover:text-orange-200 hover:underline",
        className
      )}
    >
      <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
      <ArrowRight
        className="h-3.5 w-3.5 shrink-0 transition-transform group-hover/help:translate-x-0.5"
        aria-hidden="true"
      />
    </a>
  );
}
