import { Infinity as InfinityIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { LANDING_SHELL, SectionKicker } from "./primitives";

export function ProofBand({ stats }) {
  return (
    <section className="relative" aria-labelledby="landing-proof-heading">
      <div className={cn(LANDING_SHELL, "pb-10 pt-5 sm:pb-14 sm:pt-10 lg:pb-20 lg:pt-16")}>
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

          <div className="grid items-end gap-4 p-5 sm:p-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.82fr)] lg:gap-14 lg:p-12">
            <div>
              <SectionKicker index="04" tone="dark">
                Why 8image
              </SectionKicker>
              <h2
                id="landing-proof-heading"
                className="mt-4 max-w-[16ch] font-display text-[clamp(1.8rem,8vw,3rem)] font-bold leading-[1.03] tracking-[-0.035em] text-black xl:text-[3.55rem]"
              >
                Keep every pixel in your crop.
              </h2>
            </div>
            <p className="max-w-lg text-[15px] leading-relaxed text-black/85 sm:text-base">
              On paid photos, download the whole 8K image or frame a post or story at the
              full resolution of your selection. AI can change fine details, so compare
              faces and text with the original first.
            </p>
          </div>

          <div className="grid grid-cols-2 border-t border-black/20 lg:grid-cols-4">
            {stats.map((stat, index) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  data-stat={stat.label}
                  className={cn(
                    "relative min-w-0 px-3.5 py-5 min-[390px]:px-5 sm:px-8 sm:py-7 lg:px-7 xl:px-12 xl:py-9",
                    index % 2 === 1 && "border-l border-black/20",
                    index >= 2 && "border-t border-black/20",
                    index >= 1 && "lg:border-l lg:border-black/20",
                    index >= 2 && "lg:border-t-0"
                  )}
                >
                  <Icon
                    className="absolute right-4 top-5 hidden h-4 w-4 text-black/50 min-[390px]:block sm:right-7 sm:top-7"
                    aria-hidden="true"
                  />
                  <p className="font-display text-[2.4rem] font-bold leading-none tracking-[-0.045em] text-black min-[390px]:text-[2.7rem] sm:text-[3.4rem] xl:text-6xl">
                    {stat.value}
                  </p>
                  <p className="mt-2 font-display text-[10px] font-bold uppercase tracking-[0.1em] text-black/90 min-[390px]:text-[11px] sm:text-xs sm:tracking-[0.14em]">
                    {stat.label}
                  </p>
                  <p className="mt-1.5 max-w-[24ch] text-[13px] leading-relaxed text-black/85">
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
