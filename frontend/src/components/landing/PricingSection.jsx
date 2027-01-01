import { ArrowRight, Check, Gift, Layers, Lock, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { navigate } from "@/lib/api";
import { formatUnitPrice } from "@/lib/editor";
import { cn } from "@/lib/utils";
import { LANDING_SHELL, SectionKicker } from "./primitives";

const ROW_GRID =
  "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.55fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_auto]";

/**
 * Pricing as a typographic price list rather than six cramped cards: one
 * spacious row per pack (pack → price → tokens → per-image → choose), with
 * the popular row picked out in orange and the trust copy beside the list.
 */
export function PricingSection({
  packs,
  popularPack,
  bestNumeric,
  bestPrice,
  entryPrice,
  freeCount,
  hasFree,
  emailVerificationRequired,
  verifyPhrase,
  goPricing,
}) {
  const trust = [
    {
      icon: Gift,
      text: hasFree
        ? `Up to ${freeCount} free ${freeCount === 1 ? "image" : "images"} first${
            emailVerificationRequired ? " (after verification)" : ""
          }`
        : `Packs from ${entryPrice}`,
    },
    { icon: Check, text: "One-time payment · no subscription" },
    { icon: Lock, text: "Secure checkout by Stripe" },
    { icon: Layers, text: "Failed generations refunded automatically" },
  ];

  return (
    <section id="pricing" className="relative scroll-mt-24 border-y border-white/10 bg-[#070707]">
      <div className={cn(LANDING_SHELL, "py-20 sm:py-24 lg:py-28")}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.68fr)_minmax(0,1.32fr)] lg:gap-12 xl:gap-20">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionKicker index="06">Simple pricing</SectionKicker>
            <h2 className="mt-5 max-w-[13ch] font-display text-4xl font-bold leading-[1] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.4rem]">
              {hasFree ? "Start free. Then pay only for what you use." : "Pay only for what you use."}
            </h2>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted-foreground">
              {hasFree
                ? `New accounts can unlock up to ${freeCount} free watermarked ${
                    freeCount === 1 ? "image" : "images"
                  }${verifyPhrase}, no card required; free-trial availability is limited per account, device and network and isn't guaranteed. After that, one token per successful 8K image.`
                : "One token per successful 8K image, no subscription."}{" "}
              Prepaid packs never expire — bigger packs cost less per image, down to{" "}
              <span className="font-medium text-foreground">{bestPrice}</span> per image.
              {hasFree
                ? " Free trial credits stay with your account across browsers and devices."
                : ""}
            </p>

            <ul className="mt-7 grid gap-2.5 border-t border-white/10 pt-6 text-xs text-muted-foreground">
              {trust.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-2.5">
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>

            <p className="mt-6 max-w-md text-[11px] leading-relaxed text-muted-foreground/70">
              Prices in USD. Applicable sales tax or VAT may be added at checkout. Tokens never
              expire and are consumed only for successful generations.
            </p>
            <button
              type="button"
              onClick={() => navigate("/refunds")}
              className="mt-1 inline-flex min-h-11 items-center font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-400/80 underline-offset-4 transition-colors hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70"
            >
              Refund policy
            </button>
          </div>

          <div>
            <div
              className={cn(
                "hidden border-b border-white/15 px-4 pb-3 font-display text-[10px] font-semibold uppercase tracking-[0.22em] text-muted-foreground/70 lg:-mx-4 lg:grid lg:gap-x-5",
                ROW_GRID
              )}
            >
              <span>Pack</span>
              <span>Price</span>
              <span>Tokens</span>
              <span>Per image</span>
              <span className="sr-only">Choose pack</span>
            </div>

            <ul className="lg:-mx-4">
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
                      "relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 border-b border-white/10 px-0 py-5 transition-colors sm:py-6 lg:gap-x-5 lg:gap-y-0 lg:px-4",
                      ROW_GRID,
                      isPopular
                        ? "bg-gradient-to-r from-orange-500/[0.11] via-orange-500/[0.035] to-transparent"
                        : "lg:hover:bg-white/[0.025]"
                    )}
                  >
                    {isPopular && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-[2px] bg-orange-500"
                      />
                    )}

                    <div className="min-w-0 lg:col-start-1 lg:row-start-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <h3 className="font-display text-lg font-semibold tracking-[-0.01em] text-white sm:text-xl">
                          {pack.label}
                        </h3>
                        {badge && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 font-display text-[10px] font-bold uppercase tracking-[0.16em]",
                              isPopular ? "text-orange-400" : "text-orange-300/80"
                            )}
                          >
                            {isPopular && <Sparkles className="h-3 w-3" aria-hidden="true" />}
                            {badge}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="justify-self-end text-right lg:col-start-2 lg:row-start-1 lg:justify-self-start lg:text-left">
                      <span className="font-display text-3xl font-bold leading-none tracking-[-0.035em] text-white sm:text-[2.15rem]">
                        ${pack.amount_usd}
                      </span>
                    </div>

                    <div className="lg:col-start-3 lg:row-start-1">
                      <span className="font-display text-sm font-semibold text-white">
                        {Number(pack.tokens).toLocaleString()}{" "}
                        <span className="font-normal text-muted-foreground">tokens</span>
                      </span>
                    </div>

                    <div className="text-right lg:col-start-4 lg:row-start-1 lg:text-left">
                      <p className="inline-flex items-baseline gap-1.5 text-sm">
                        <span className="font-display font-medium text-foreground">
                          {formatUnitPrice(pack.unit_price_usd)}
                        </span>
                        <span className="text-[11px] text-muted-foreground">/ image</span>
                      </p>
                      {Number(pack.savings_pct) > 0 ? (
                        <p className="mt-0.5 text-[11px] font-medium text-orange-400/90">
                          save {pack.savings_pct}%
                        </p>
                      ) : (
                        <p className="mt-0.5 text-[11px] text-muted-foreground/60">Trial pack</p>
                      )}
                    </div>

                    <div className="col-span-2 mt-1.5 lg:col-span-1 lg:col-start-5 lg:row-start-1 lg:mt-0">
                      <Button
                        type="button"
                        variant={isPopular ? "default" : "outline"}
                        size="sm"
                        className={cn(
                          "h-11 w-full rounded-full px-5 text-xs sm:h-11 lg:w-auto lg:min-w-[9.5rem]",
                          !isPopular && "border-white/15"
                        )}
                        onClick={() => goPricing(pack)}
                      >
                        Choose {pack.label}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export default PricingSection;
