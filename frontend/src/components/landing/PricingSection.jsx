import { ArrowRight, Check, Gift, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatUnitPrice } from "@/lib/editor";
import { cn } from "@/lib/utils";
import { LANDING_SHELL, SectionKicker } from "./primitives";

// The price headings and every pack use identical tracks, including the
// action column. On phones the same information stacks beside one button.
const ROW_GRID =
  "md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)_minmax(0,0.78fr)_minmax(0,1fr)_9rem] md:gap-x-3";

export function PricingSection({
  packs,
  popularPack,
  bestNumeric,
  entryPrice,
  freeCount,
  hasFree,
  verifyPhrase,
  goPricing,
}) {
  return (
    <section id="pricing" className="relative scroll-mt-24 border-y border-white/10 bg-[#070707]">
      <div className={cn(LANDING_SHELL, "py-9 sm:py-14 lg:py-20 [@media(max-height:500px)]:py-4")}>
        <div className="grid gap-5 [@media(max-height:500px)]:gap-3 lg:grid-cols-[minmax(0,0.65fr)_minmax(0,1.35fr)] lg:grid-rows-[auto_1fr] lg:gap-x-12 xl:gap-x-20">
          <div>
            <SectionKicker index="06">Simple pricing</SectionKicker>
            <h2 className="mt-3 [@media(max-height:500px)]:mt-1 [@media(max-height:500px)]:text-2xl font-display text-[clamp(1.7rem,7.5vw,2.7rem)] font-bold leading-[1.05] tracking-[-0.03em] text-white lg:mt-5 xl:text-5xl">
              One-time packs <span className="whitespace-nowrap">from <span className="text-orange-500">{entryPrice}.</span></span>
            </h2>
            <p className="mt-3 [@media(max-height:500px)]:mt-1 [@media(max-height:500px)]:text-sm [@media(max-height:500px)]:max-w-none max-w-lg text-[15px] leading-relaxed text-zinc-300 lg:mt-5">
              One token per successful 8K photo. No watermark or subscription.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Prices in USD. Sales tax or VAT may apply at checkout.
            </p>
          </div>

          <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <div className={cn(
              "hidden pb-3 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400 md:grid",
              ROW_GRID
            )}>
              <span>Pack</span>
              <span>Price</span>
              <span>Tokens</span>
              <span>Per image</span>
              <span className="sr-only">Choose pack</span>
            </div>

            <ul className="border-t border-white/15">
              {packs.map((pack) => {
                const isPopular = pack.id === popularPack?.id;
                const isBest =
                  Number(pack.unit_price_usd) <= bestNumeric + 0.0001 && packs.length > 2;
                const badge =
                  pack.badge || (isPopular ? "Most popular" : isBest ? "Best value" : null);
                return (
                  <li
                    key={pack.id}
                    className={cn(
                      "relative -mx-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-1 border-b border-white/10 px-3 py-3 transition-colors md:-mx-4 md:items-center md:px-4 md:py-5",
                      ROW_GRID,
                      isPopular
                        ? "bg-gradient-to-r from-orange-500/[0.12] via-orange-500/[0.04] to-transparent before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-orange-500"
                        : "hover:bg-white/[0.025]"
                    )}
                  >
                    <div className="col-start-2 row-start-1 min-w-0 md:col-start-1">
                      <h3 className="font-display text-[15px] font-semibold tracking-[-0.01em] text-white md:text-lg">
                        {pack.label}
                      </h3>
                      {badge && (
                        <span className="hidden text-[11px] font-medium text-orange-300 md:block">
                          {badge}
                        </span>
                      )}
                    </div>

                    <span className="col-start-1 row-start-1 font-display text-xl font-bold leading-none tracking-[-0.03em] text-white md:col-start-2 md:text-2xl xl:text-3xl">
                      ${pack.amount_usd}
                    </span>
                    <span className="col-span-2 row-start-2 text-[13px] text-zinc-300 md:col-span-1 md:col-start-3 md:row-start-1 md:text-base md:font-medium md:text-white">
                      <span className="whitespace-nowrap">{Number(pack.tokens).toLocaleString()}<span className="md:sr-only"> tokens</span></span>
                      {badge && <span className="block text-[11px] font-medium text-orange-300 min-[370px]:inline md:hidden"><span className="hidden min-[370px]:inline"> · </span>{badge}</span>}
                    </span>

                    <div className="col-span-2 row-start-3 flex flex-wrap items-baseline gap-x-2 text-xs text-zinc-400 md:col-span-1 md:col-start-4 md:row-start-1 md:block md:text-sm md:text-zinc-100">
                      <span>
                        {formatUnitPrice(pack.unit_price_usd)}
                        <span className="md:sr-only"> / image</span>
                      </span>
                      {Number(pack.savings_pct) > 0 && (
                        <span className="text-[11px] font-medium text-orange-400 md:block">
                          Save {pack.savings_pct}%
                        </span>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant={isPopular ? "default" : "outline"}
                      size="sm"
                      className={cn(
                        "col-start-3 row-span-3 row-start-1 h-11 w-[7.25rem] min-h-11 self-center rounded-full px-2 text-xs min-[370px]:w-[8.5rem] md:col-start-5 md:row-span-1 md:w-full",
                        !isPopular && "border-white/20"
                      )}
                      onClick={() => goPricing(pack)}
                    >
                      Choose {pack.label}
                      <ArrowRight className="hidden h-3.5 w-3.5 min-[370px]:block" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="max-w-xl border-white/10 text-[13px] leading-relaxed text-zinc-300 lg:border-t lg:pt-5">
            <ul className="space-y-2.5">
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" aria-hidden="true" />
                <span>Tokens never expire. If an enhancement fails, your token is returned automatically.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" aria-hidden="true" />
                <span>Secure checkout by Stripe.</span>
              </li>
              {hasFree && (
                <li className="flex items-start gap-2.5">
                  <Gift className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" aria-hidden="true" />
                  <span>
                    New accounts may get up to {freeCount} free watermarked {freeCount === 1 ? "photo" : "photos"}{verifyPhrase}.
                    {" "}No card required. Trial availability depends on your account, device and network.
                    {" "}Free credits stay with your account across devices and browsers.
                  </span>
                </li>
              )}
            </ul>
            <a href="/refunds" className="mt-1 inline-flex min-h-11 items-center text-xs font-semibold text-orange-400 underline-offset-4 hover:text-orange-300 hover:underline">
              Refund policy
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

export default PricingSection;
