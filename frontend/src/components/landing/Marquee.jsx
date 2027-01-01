import { Infinity as InfinityIcon } from "lucide-react";

const TICKER_ITEMS = [
  "True 8K PNG downloads",
  "Compare before and after",
  "No subscription",
  "Nano Banana 3",
  "Real results, free to download",
  "Full-resolution crops",
];

function TickerRow() {
  return (
    <div className="flex shrink-0 items-center">
      {TICKER_ITEMS.map((item) => (
        <span key={item} className="flex items-center">
          <span className="whitespace-nowrap font-display text-[11px] font-bold uppercase tracking-[0.24em] text-black">
            {item}
          </span>
          <InfinityIcon
            className="mx-5 h-3.5 w-3.5 shrink-0 text-black/80 sm:mx-7"
            strokeWidth={2.8}
            aria-hidden="true"
          />
        </span>
      ))}
    </div>
  );
}

/**
 * Full-bleed orange ticker ribbon between the hero and the spotlight section.
 * Purely decorative: the same facts are stated in the page copy below, and
 * motion is disabled for visitors who prefer reduced motion.
 */
export function LandingMarquee() {
  return (
    <div className="relative overflow-hidden border-y border-black/25 bg-orange-500">
      <p className="sr-only">
        True 8K PNG downloads. Compare before and after. No subscription. Powered by Nano Banana 3.
        Real results, free to download from the Community. Full-resolution crops.
      </p>
      <div
        aria-hidden="true"
        className="flex w-max py-3.5 motion-safe:animate-[landing-marquee_46s_linear_infinite] motion-safe:hover:[animation-play-state:paused] sm:py-4"
      >
        <TickerRow />
        <TickerRow />
      </div>
    </div>
  );
}

export default LandingMarquee;
