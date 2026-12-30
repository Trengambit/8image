import { ArrowRight, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { HelpLink, LANDING_SHELL, SectionKicker } from "./primitives";

/**
 * FAQ as a two-column editorial spread: a sticky chapter title and help/contact
 * prompts on the left, a hairline accordion of every question on the right.
 */
export function FaqSection({ faqs, openFaq, onToggle, onContact, onHelp }) {
  return (
    <section id="faq" className="scroll-mt-24">
      <div className={cn(LANDING_SHELL, "py-20 sm:py-24 lg:py-28")}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.62fr)_minmax(0,1.38fr)] lg:gap-14 xl:gap-24">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionKicker index="07">FAQ</SectionKicker>
            <h2 className="mt-5 max-w-[10ch] font-display text-4xl font-bold leading-[0.98] tracking-[-0.035em] text-white sm:text-5xl lg:text-[3.6rem]">
              Questions, answered
            </h2>
            <p className="mt-5 max-w-xs text-sm leading-relaxed text-muted-foreground">
              The short version of how tokens, privacy, the free trial and the public gallery
              work.
            </p>

            <div className="mt-8 flex flex-col items-start gap-1.5 border-t border-white/10 pt-5">
              <p className="text-xs text-muted-foreground">Still have a question?</p>
              <button
                type="button"
                onClick={onContact}
                className="inline-flex min-h-11 items-center gap-2 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-orange-300 underline-offset-4 transition-colors hover:text-orange-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70"
              >
                Contact support
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <HelpLink onClick={onHelp}>Open the help guide</HelpLink>
            </div>
          </div>

          <div className="border-t border-white/15">
            {faqs.map((item, index) => {
              const open = openFaq === index;
              return (
                <div
                  key={item.q}
                  className={cn(
                    "border-b border-white/10 transition-colors",
                    open && "border-orange-500/30"
                  )}
                >
                  <h3>
                    <button
                      type="button"
                      id={`faq-trigger-${index}`}
                      aria-expanded={open}
                      aria-controls={`faq-panel-${index}`}
                      onClick={() => onToggle(index)}
                      className="group flex w-full items-start justify-between gap-5 py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/60 sm:gap-8 sm:py-6"
                    >
                      <span className="flex min-w-0 items-baseline gap-4">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "hidden w-6 shrink-0 font-display text-[11px] font-semibold tabular-nums tracking-[0.14em] sm:inline-block",
                            open ? "text-orange-400" : "text-white/25"
                          )}
                        >
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span
                          className={cn(
                            "font-display text-[15px] font-medium leading-snug transition-colors sm:text-lg",
                            open ? "text-white" : "text-white/85 group-hover:text-white"
                          )}
                        >
                          {item.q}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all duration-300",
                          open
                            ? "rotate-180 border-orange-500/60 bg-orange-500 text-black"
                            : "border-white/15 text-muted-foreground group-hover:border-orange-500/50 group-hover:text-orange-300"
                        )}
                      >
                        <ChevronDown className="h-4 w-4" />
                      </span>
                    </button>
                  </h3>
                  {open && (
                    <div
                      id={`faq-panel-${index}`}
                      role="region"
                      aria-labelledby={`faq-trigger-${index}`}
                      className="pb-6 pr-8 motion-safe:animate-[landing-answer_220ms_ease-out] sm:pr-14"
                    >
                      <p className="max-w-[68ch] text-[13px] leading-relaxed text-muted-foreground sm:pl-10 sm:text-[14px]">
                        {item.a}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export default FaqSection;
