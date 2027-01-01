import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Images,
  MoveHorizontal,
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
import "./hero.css";

const formatCount = (value) => String(value).padStart(2, "0");

function SampleStrip({ items, selected, onSelect, stripRef }) {
  const change = (offset) => {
    const next = (selected + offset + items.length) % items.length;
    onSelect(items[next].id);
  };

  return (
    <div className="mt-3 flex items-center gap-1 sm:mt-4 sm:gap-2">
      <button type="button" className="demo-arrow" aria-label="Previous example" onClick={() => change(-1)}>
        <ChevronLeft size={19} aria-hidden="true" />
      </button>
      <div
        ref={stripRef}
        className="demo-thumbnails flex min-w-0 flex-1 gap-2 overflow-x-auto py-1"
        role="group"
        aria-label="Choose a demo sample"
      >
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            onFocus={(event) => {
              const thumb = event.currentTarget;
              if (thumb.matches(":focus-visible")) {
                thumb.scrollIntoView({ block: "nearest", inline: "nearest" });
              }
            }}
            title={item.label}
            aria-label={`Show ${item.label} before and after`}
            aria-pressed={selected === index}
            className="group relative aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-lg border-2 border-transparent bg-black opacity-[0.65] transition-opacity hover:opacity-100 focus-visible:outline focus-visible:-outline-offset-4 focus-visible:outline-white aria-pressed:border-orange-500 aria-pressed:opacity-100 sm:w-[90px] xl:w-24"
          >
            <img
              src={item.afterThumb}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-cover"
            />
          </button>
        ))}
      </div>
      <button type="button" className="demo-arrow" aria-label="Next example" onClick={() => change(1)}>
        <ChevronRight size={19} aria-hidden="true" />
      </button>
    </div>
  );
}

export function HeroSection({
  sample,
  sampleIndex,
  demoItems,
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
  return (
    <section id="samples" className="relative scroll-mt-24">
      <div className={cn(LANDING_SHELL, "landing-hero")}>
        <div className="hero-copy">
          <div className="hero-intro">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <SectionKicker index="01">Before / after</SectionKicker>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-zinc-300">
                <Clock size={14} className="text-orange-400" aria-hidden="true" />
                1–3 min
              </span>
            </div>
            <h1 className="font-display font-bold tracking-[-0.04em] text-white">
              Your phone photos,<br />
              rebuilt at <span className="text-orange-500">8K.</span>
            </h1>
            <p className="hero-pitch max-w-lg text-zinc-300">
              AI enhances light, color and detail. Compare with your original before downloading.
            </p>
          </div>

          <div className="hero-start">
            <div className="hero-actions">
              <Button
                type="button"
                data-testid="landing-start"
                size="lg"
                onClick={() => goSignup("hero")}
                className="rounded-full shadow-[0_8px_32px_-8px_rgba(249,115,22,0.44)]"
              >
                {mainCtaLabel}
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={scrollToHowItWorks}
                className="rounded-full border-white/20 bg-white/[0.03] hover:border-orange-500/60 hover:bg-white/10"
              >
                How it works
                <ArrowDown size={15} aria-hidden="true" />
              </Button>
            </div>
            <p data-testid="landing-trial-helper" className="hero-trial max-w-lg text-xs leading-relaxed text-zinc-400">
              {trialHelper}
            </p>
          </div>

          <div className="hero-more">
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-zinc-300">
              {["Paid PNGs have no watermark", "No subscription"].map((item) => (
                <li key={item} className="inline-flex items-center gap-1.5">
                  <Check size={15} className="shrink-0 text-orange-400" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <div className="hero-links mt-2 flex flex-wrap items-center gap-x-5">
              <button type="button" onClick={scrollToPricing}>See pricing</button>
              <button type="button" onClick={scrollToResults}>Community photos</button>
              <HelpLink onClick={onHelp} className="text-xs normal-case tracking-normal">
                Help guide
              </HelpLink>
            </div>
          </div>
        </div>

        <div className="hero-demo min-w-0">
          {sample ? (
            <>
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-zinc-300 sm:mb-3">
                <span className="inline-flex items-center gap-2">
                  <MoveHorizontal size={17} className="text-orange-400" aria-hidden="true" />
                  Drag to compare
                </span>
                <span className="font-display tabular-nums text-zinc-400">
                  <span className="font-semibold text-white">{formatCount(sampleIndex + 1)}</span>
                  {" / "}{formatCount(demoItems.length)}
                </span>
              </div>

              <CompareFrame
                key={sample.id}
                beforeSrc={sample.before}
                afterSrc={sample.after}
                beforeAlt={`Before: ${sample.label}`}
                afterAlt={`After 8image enhancement: ${sample.label}`}
                onOpen={onOpen}
                openLabel={`Open fullscreen before and after viewer for ${sample.label}`}
                rangeLabel={`Reveal before and after for ${sample.label}`}
                afterLabel="After"
                fit="cover"
                eager
                aspectClass="hero-frame"
                className="rounded-2xl border border-white/15 shadow-[0_24px_70px_-35px_rgba(0,0,0,0.9)] sm:rounded-3xl"
              />

              {demoItems.length > 1 && (
                <SampleStrip items={demoItems} selected={sampleIndex} onSelect={onSelectSample} stripRef={thumbStripRef} />
              )}
              <div className="mt-3 break-words text-[13px] leading-relaxed text-zinc-400" aria-live="polite" aria-atomic="true">
                <span className="mr-2 font-display font-semibold text-white">{sample.label}</span>
                {sample.note}
              </div>
              <DownscaleNotice className="mt-3" />
            </>
          ) : (
            <div className="flex min-h-[230px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 p-5 text-center">
              <Images className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
              <p className="font-display text-sm font-semibold text-white">Photo examples are loading</p>
              <p className="text-sm text-muted-foreground">You can also compare real photos in the Community.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default HeroSection;
