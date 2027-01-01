import { ArrowRight, Download } from "lucide-react";
import { LoadingImage } from "@/components/LoadingImage";
import { cn } from "@/lib/utils";
import { HelpLink, LANDING_SHELL, SectionKicker } from "./primitives";

/**
 * "Three steps to 8K." — the three pipeline frames (original → relit →
 * cropped) as a triptych of tall photographs, connected by arrow markers
 * and the soft orange scan sweep on the enhanced frame.
 */
export function PipelineSection({ steps, onHelp }) {
  return (
    <section
      id="how-it-works"
      className="relative scroll-mt-24 border-y border-white/10 bg-[#070707]"
    >
      <div className={cn(LANDING_SHELL, "py-20 sm:py-24 lg:py-28")}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)] lg:items-end lg:gap-16">
          <div>
            <SectionKicker index="03">How it works</SectionKicker>
            <h2 className="mt-5 font-display text-4xl font-bold leading-[1] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.6rem]">
              Three steps to 8K.
            </h2>
          </div>
          <div className="flex flex-col items-start gap-1.5 lg:items-end lg:pb-1 lg:text-right">
            <p className="max-w-sm text-[15px] leading-relaxed text-muted-foreground">
              Nano Banana 3 adjusts the light for you. On paid photos, you can also straighten
              the horizon, choose a crop and add your logo before downloading.
            </p>
            <HelpLink onClick={onHelp}>Open the help guide</HelpLink>
          </div>
        </div>

        <div
          data-testid="landing-pipeline"
          className="mt-12 grid grid-cols-1 gap-10 sm:mt-14 sm:grid-cols-3 sm:gap-5 lg:gap-7"
        >
          {steps.map((step, index) => {
            const Icon = step.icon;
            return (
              <div key={step.title} data-step={index + 1} className="group relative min-w-0">
                <div className="mb-4 flex items-end justify-between gap-3">
                  <span
                    aria-hidden="true"
                    className="font-display text-[2.5rem] font-bold leading-none tracking-[-0.04em] text-white/15 transition-colors duration-300 group-hover:text-orange-500/70 sm:text-[3.25rem]"
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="mb-1 inline-flex items-center gap-1.5 font-display text-[10px] font-semibold uppercase tracking-[0.2em] text-orange-300">
                    <span className="h-1 w-1 rounded-full bg-orange-500" aria-hidden="true" />
                    {step.tag}
                  </span>
                </div>

                <div className="relative aspect-[4/3] overflow-hidden rounded-[1.25rem] border border-white/10 bg-black shadow-[0_30px_70px_-30px_rgba(0,0,0,0.9)] sm:aspect-[4/5]">
                  <LoadingImage
                    src={step.image}
                    alt={step.imageAlt}
                    loading="lazy"
                    className={cn(
                      "absolute inset-0 h-full w-full",
                      step.zoom && "scale-[1.12]"
                    )}
                    imgClassName={cn(
                      "h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.05]",
                      step.imageClass
                    )}
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/20"
                  />
                  {step.scan && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-gradient-to-b from-transparent via-orange-400/40 to-transparent opacity-0 motion-safe:animate-[landing-scan_5s_ease-in-out_infinite]"
                    />
                  )}
                  {step.crop && (
                    <>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-[16%] z-10 border border-white/45"
                      >
                        {[
                          "-left-px -top-px border-l-2 border-t-2",
                          "-right-px -top-px border-r-2 border-t-2",
                          "-bottom-px -left-px border-b-2 border-l-2",
                          "-bottom-px -right-px border-b-2 border-r-2",
                        ].map((corner) => (
                          <span
                            key={corner}
                            className={cn("absolute h-4 w-4 border-orange-400", corner)}
                          />
                        ))}
                      </div>
                      <span className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-[0.14em] text-black">
                        <Download className="h-3 w-3" aria-hidden="true" />
                        PNG
                      </span>
                    </>
                  )}
                </div>

                <div className="mt-5">
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 text-orange-400" aria-hidden="true" />
                    <h3 className="font-display text-lg font-semibold tracking-[-0.01em] text-white sm:text-xl">
                      {step.title}
                    </h3>
                  </div>
                  <p className="mt-2 max-w-[34ch] text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
                    {step.body}
                  </p>
                </div>

                {index < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-[26px] top-[45%] z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-orange-500/40 bg-[#0b0b0c] text-orange-400 shadow-[0_8px_24px_rgba(0,0,0,0.6)] sm:flex lg:-right-[30px]"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <p className="mt-9 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 pt-5 text-[11px] leading-relaxed text-muted-foreground/75">
          <span>JPEG, PNG, WebP or HEIC</span>
          <span aria-hidden="true" className="text-orange-500/70">
            ∞
          </span>
          <span>Nano Banana 3 lighting and color adjustments</span>
          <span aria-hidden="true" className="text-orange-500/70">
            ∞
          </span>
          <span>Free trials include a watermark · paid photos start with a clean 8K PNG</span>
        </p>
      </div>
    </section>
  );
}

export default PipelineSection;
