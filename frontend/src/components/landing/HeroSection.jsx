import {
  ArrowDown,
  ArrowRight,
  Check,
  Images,
  MoveHorizontal,
  Play,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CompareFrame } from "./CompareFrame";
import {
  DownscaleNotice,
  HelpLink,
  LANDING_SHELL,
  SectionKicker,
} from "./primitives";

const HERO_CHECKS = [
  "Nano Banana 3 engine",
  "Faces and composition preserved",
  "True 8K PNG downloads",
  "Usually ready in 1–3 minutes",
];

function formatCount(value) {
  return String(value).padStart(2, "0");
}

/**
 * Editorial hero: the pitch reads like a magazine opener and the live
 * before/after comparison sits beside it as the lead photograph, with the
 * curated demo reel underneath. On small screens the image moves up between
 * the headline and the calls to action so the proof is seen immediately.
 */
export function HeroSection({
  sample,
  sampleIndex,
  demoItems,
  sampleId,
  position,
  onPosition,
  onOpen,
  onSelectSample,
  thumbStripRef,
  trialHelper,
  mainCtaLabel,
  goSignup,
  scrollToPricing,
  scrollToResults,
  scrollToHowItWorks,
  onHelp,
}) {
  const total = demoItems.length;
  const counter = formatCount(sampleIndex + 1);

  return (
    <section id="samples" className="relative scroll-mt-24">
      <div
        className={cn(
          LANDING_SHELL,
          "flex flex-col pb-14 pt-8 sm:pt-12 lg:grid lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:items-center lg:gap-x-14 lg:pb-16 lg:pt-16 xl:gap-x-20"
        )}
      >
        {/* Left column. On phones this wrapper becomes display:contents so the
            order utilities below can lift the CTA pair above the demo image
            (headline → CTAs + helper → live demo → links + checks). */}
        <div className="contents lg:col-start-1 lg:row-start-1 lg:flex lg:min-w-0 lg:flex-col">
          {/* Intro: headline + pitch */}
          <div className="order-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <SectionKicker index="01">Before / after</SectionKicker>
              <span aria-hidden="true" className="hidden h-3 w-px bg-white/15 sm:block" />
              <span className="font-display text-[11px] uppercase tracking-[0.24em] text-muted-foreground">
                Nano Banana 3 · True 8K PNG
              </span>
            </div>
            <h1 className="mt-5 font-display text-[2.65rem] font-bold leading-[0.97] tracking-[-0.035em] text-white sm:mt-6 sm:text-[3.5rem] lg:text-[3.45rem] xl:text-[3.85rem]">
              Your phone photos,{" "}
              <br className="hidden sm:block" />
              rebuilt at <span className="text-orange-500">8K.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted-foreground sm:mt-6 sm:text-base">
              Upload an everyday shot and get DSLR-quality lighting, color and detail — with every
              face, object and detail exactly where you left it. Clean 8K PNG downloads on paid
              packs, no subscription, plus a public gallery where approved customer results are
              free to view and download in full resolution.
            </p>
          </div>

          {/* Primary actions + the concise trial helper: above the demo on phones. */}
          <div className="order-2 mt-6 min-w-0 sm:mt-7">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button
                type="button"
                size="lg"
                onClick={() => goSignup("hero")}
                className="h-[3.25rem] w-full rounded-full px-7 text-sm shadow-[0_0_40px_rgba(249,115,22,0.28)] sm:w-auto"
              >
                {mainCtaLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={scrollToHowItWorks}
                className="h-[3.25rem] w-full rounded-full border-white/15 bg-white/[0.03] px-6 text-sm hover:border-orange-500/50 sm:w-auto"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/20"
                >
                  <Play className="h-2.5 w-2.5 fill-current" />
                </span>
                See how it works
              </Button>
            </div>

            <p
              data-testid="landing-trial-helper"
              className="mt-4 max-w-xl border-l border-white/10 pl-3 text-xs leading-relaxed text-muted-foreground"
            >
              {trialHelper}
            </p>
          </div>

          {/* Secondary links + reassuring details: after the demo on phones. */}
          <div className="order-4 mt-6 min-w-0">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <button
                type="button"
                onClick={scrollToPricing}
                className="inline-flex min-h-11 items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-white/80 underline-offset-4 transition-colors hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70"
              >
                See pricing
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={scrollToResults}
                className="group/link inline-flex min-h-11 items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-white/80 underline-offset-4 transition-colors hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70"
              >
                Explore the public gallery
                <ArrowDown
                  className="h-3.5 w-3.5 transition-transform group-hover/link:translate-y-0.5"
                  aria-hidden="true"
                />
              </button>
              <HelpLink onClick={onHelp}>Open the help guide</HelpLink>
            </div>

            <ul className="mt-5 grid grid-cols-1 gap-x-6 gap-y-2.5 border-t border-white/10 pt-5 text-xs text-muted-foreground sm:grid-cols-2">
              {HERO_CHECKS.map((item) => (
                <li key={item} className="inline-flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Lead photograph: live before/after + reel (after the CTAs on phones). */}
        <div className="order-3 mt-6 min-w-0 lg:col-start-2 lg:row-start-1 lg:mt-0 lg:self-center">
          {sample ? (
            <div className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-10 -z-10 hidden rounded-[3rem] bg-[radial-gradient(closest-side,rgba(249,115,22,0.16),transparent)] blur-2xl lg:block"
              />
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 font-display text-[11px] font-medium uppercase tracking-[0.22em] text-muted-foreground">
                  <span className="h-1.5 w-1.5 rounded-full bg-orange-500" aria-hidden="true" />
                  Selected result
                  <span className="tabular-nums text-white/80">
                    {counter} / {formatCount(total)}
                  </span>
                </p>
                <span className="hidden items-center gap-1.5 text-[11px] text-muted-foreground sm:inline-flex">
                  <MoveHorizontal className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
                  Drag to compare
                </span>
              </div>

              <CompareFrame
                beforeSrc={sample.before}
                afterSrc={sample.after}
                beforeAlt={`Before: ${sample.label}`}
                afterAlt={`After 8image enhancement: ${sample.label}`}
                position={position}
                onPosition={onPosition}
                onOpen={onOpen}
                openLabel={`Open fullscreen before and after viewer for ${sample.label}`}
                rangeLabel={`Reveal before and after for ${sample.label}`}
                beforeLabel="Before"
                afterLabel="After · preview"
                eager
                className="rounded-[1.5rem] border border-white/10 shadow-[0_40px_110px_-30px_rgba(0,0,0,0.9)] ring-1 ring-orange-500/10 sm:rounded-[1.75rem]"
              />

              <div className="mt-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <p className="font-display text-base font-semibold text-white sm:text-lg">
                  {sample.label}
                </p>
                {sample.note && (
                  <p className="max-w-xl text-[13px] leading-relaxed text-muted-foreground sm:text-right">
                    {sample.note}
                  </p>
                )}
              </div>

              <DownscaleNotice className="mt-4" />

              {demoItems.length > 1 && (
                <div className="mt-5">
                  <div className="mb-2.5 flex items-center justify-between gap-3">
                    <p className="font-display text-[10px] font-semibold uppercase tracking-[0.24em] text-orange-300">
                      The reel
                    </p>
                    <p className="text-[11px] text-muted-foreground/80">
                      {total} real results · scroll or drag →
                    </p>
                  </div>
                  <div
                    ref={thumbStripRef}
                    className="flex gap-2.5 overflow-x-auto pb-2"
                    role="group"
                    aria-label="Choose a demo sample"
                  >
                    {demoItems.map((item, index) => {
                      const active = sampleId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectSample(item.id)}
                          title={item.label}
                          aria-label={`Show ${item.label} before and after`}
                          aria-pressed={active}
                          className={cn(
                            "group/thumb relative aspect-[4/3] w-[84px] shrink-0 overflow-hidden rounded-lg border bg-black transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70 sm:w-[104px]",
                            active
                              ? "border-orange-500 opacity-100 shadow-[0_0_0_1px_rgba(249,115,22,0.55),0_12px_30px_rgba(0,0,0,0.55)]"
                              : "border-white/10 opacity-55 hover:opacity-100"
                          )}
                        >
                          <img
                            src={item.afterThumb}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                          <span
                            className={cn(
                              "absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/85 via-black/30 to-transparent px-1.5 pb-1 pt-5 font-display text-[10px] font-semibold leading-none",
                              active ? "text-orange-300" : "text-white/75"
                            )}
                          >
                            {formatCount(index + 1)}
                            {active && (
                              <span className="h-1 w-1 rounded-full bg-orange-500" aria-hidden="true" />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground/75">
                    Real 8image output, not mockups · click the image for fullscreen with before,
                    after and side-by-side views.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-[1.5rem] border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
              <Images className="h-7 w-7 text-muted-foreground/50" aria-hidden="true" />
              <p className="font-display text-sm font-semibold text-white">
                Fresh demo images are being curated
              </p>
              <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                Check back soon, or try 8image with your own photo — the public gallery is open
                below.
              </p>
            </div>
          )}
        </div>

      </div>
    </section>
  );
}

export default HeroSection;
