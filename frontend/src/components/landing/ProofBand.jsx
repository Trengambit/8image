import { Infinity as InfinityIcon, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { LANDING_SHELL, SectionKicker } from "./primitives";

/**
 * "Enhancement, not reinvention." — a high-impact orange certificate band
 * with the four proof stats (data-stat) sitting on hairline dividers. This is
 * the page's single loud colour moment between two dark editorial spreads.
 */
export function ProofBand({ stats }) {
  return (
    <section className="relative" aria-labelledby="landing-proof-heading">
      <div className={cn(LANDING_SHELL, "pb-20 pt-14 sm:pb-24 sm:pt-16 lg:pb-28 lg:pt-20")}>
        <div
          data-testid="landing-proof"
          className="relative isolate overflow-hidden rounded-[1.75rem] bg-[linear-gradient(130deg,#fb923c_0%,#f97316_46%,#ea580c_100%)] text-black shadow-[0_50px_120px_-45px_rgba(249,115,22,0.55)] sm:rounded-[2.5rem]"
        >
          <InfinityIcon
            aria-hidden="true"
            strokeWidth={1.1}
            className="pointer-events-none absolute -bottom-24 -right-14 -z-10 h-[20rem] w-[20rem] rotate-[-8deg] text-black/[0.08] sm:-right-10 sm:h-[28rem] sm:w-[28rem] lg:-bottom-28 lg:-right-4 lg:h-[32rem] lg:w-[32rem]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 opacity-[0.13]"
            style={{
              backgroundImage: "radial-gradient(rgba(0,0,0,0.7) 1px, transparent 1px)",
              backgroundSize: "15px 15px",
            }}
          />

          <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.78fr)] lg:items-end lg:gap-16 lg:p-14">
            <div>
              <SectionKicker index="04" tone="dark">
                Why 8image
              </SectionKicker>
              <h2
                id="landing-proof-heading"
                className="mt-5 max-w-[14ch] font-display text-[2.35rem] font-bold leading-[0.96] tracking-[-0.035em] text-black sm:text-5xl lg:text-[3.75rem]"
              >
                Enhancement, not reinvention.
              </h2>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-black/80 sm:text-base">
                Same face. Same scene. Better light — and a true 8K file at the end of it.
              </p>
            </div>
            <div className="flex flex-col items-start gap-4 lg:items-end lg:pb-1 lg:text-right">
              <p className="max-w-sm text-sm leading-relaxed text-black/80">
                <span className="font-semibold text-black">Nothing moved. Nothing replaced.</span>{" "}
                Only light, color, clarity and texture are rebuilt.
              </p>
              <span className="inline-flex w-fit items-center gap-2 border border-black/30 px-3 py-1.5 font-display text-[10px] font-semibold uppercase tracking-[0.18em] text-black">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Same face &amp; scene
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 border-t border-black/20 lg:grid-cols-4">
            {stats.map((stat, index) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  data-stat={stat.label}
                  className={cn(
                    "relative px-6 py-7 sm:px-10 sm:py-8 lg:px-12 lg:py-10",
                    index % 2 === 1 && "border-l border-black/20",
                    index >= 2 && "border-t border-black/20",
                    index >= 1 && "lg:border-l lg:border-black/20",
                    index >= 2 && "lg:border-t-0"
                  )}
                >
                  <Icon
                    className="absolute right-5 top-7 h-4 w-4 text-black/45 sm:right-8 sm:top-8"
                    aria-hidden="true"
                  />
                  <p className="font-display text-[3rem] font-bold leading-none tracking-[-0.045em] text-black sm:text-6xl lg:text-[3.85rem]">
                    {stat.value}
                  </p>
                  <p className="mt-3 font-display text-[11px] font-bold uppercase tracking-[0.16em] text-black/90 sm:text-xs">
                    {stat.label}
                  </p>
                  <p className="mt-1.5 max-w-[24ch] text-[13px] leading-relaxed text-black/75">
                    {stat.detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export default ProofBand;
