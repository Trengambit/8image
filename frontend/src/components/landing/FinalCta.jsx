import { Fragment } from "react";
import { ArrowRight, Infinity as InfinityIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { navigate } from "@/lib/api";
import { cn } from "@/lib/utils";
import { HelpLink, LANDING_SHELL } from "./primitives";

const LEGAL_LINKS = [
  { label: "Terms", path: "/terms" },
  { label: "Privacy Policy", path: "/privacy" },
  { label: "Refund Policy", path: "/refunds" },
];

/**
 * Closing spread: a full-bleed demo photograph behind the final call to
 * action, with the legal links and a help-guide link kept close at hand.
 */
export function FinalCta({
  signedIn,
  hasFree,
  freeCount,
  verifyPhrase,
  entryPrice,
  goSignup,
  goAccountOrLogin,
  onHelp,
  imageSrc,
}) {
  return (
    <section className="relative overflow-hidden border-t border-white/10">
      <div className={cn(LANDING_SHELL, "pb-12 pt-10 sm:pb-16 sm:pt-14 lg:pb-20 lg:pt-20")}>
        <div className="relative isolate overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#0a0a0b] sm:rounded-[2.5rem]">
          {imageSrc && (
            <img
              src={imageSrc}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              className="absolute inset-0 -z-10 h-full w-full scale-105 object-cover opacity-45"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-r from-black via-black/85 to-black/40"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-t from-black via-transparent to-black/30"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 -z-10 h-72 w-72 rounded-full bg-orange-500/25 blur-3xl"
          />
          <InfinityIcon
            aria-hidden="true"
            strokeWidth={1}
            className="pointer-events-none absolute -bottom-16 -right-12 -z-10 h-72 w-72 rotate-[-10deg] text-white/[0.06] sm:h-96 sm:w-96"
          />

          <div className="relative px-5 py-8 sm:px-12 sm:py-16 lg:px-16 lg:py-20">
            <p className="flex items-center gap-3 font-display text-[11px] font-medium uppercase tracking-[0.28em] text-orange-300">
              <InfinityIcon className="h-4 w-4" strokeWidth={2.6} aria-hidden="true" />
              <span aria-hidden="true" className="h-px w-8 bg-orange-500/70" />
              Ready when you are
            </p>
            <h2 className="mt-6 max-w-[14ch] font-display text-[clamp(2rem,9vw,2.5rem)] font-bold leading-[0.96] tracking-[-0.035em] text-white sm:text-6xl lg:text-[4.1rem]">
              Try it on your own photo.
            </h2>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/70 sm:mt-6 sm:text-base">
              Upload a shot and see the difference in about 1–3 minutes.{" "}
              {signedIn
                ? "You can return to your saved photos in My photos."
                : hasFree
                ? `Eligible accounts get up to ${freeCount} free watermarked ${
                    freeCount === 1 ? "enhancement" : "enhancements"
                  }${verifyPhrase} — no card, no subscription.`
                : `Get started with a prepaid pack from ${entryPrice} — no subscription.`}
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button
                type="button"
                size="lg"
                onClick={() => goSignup("footer")}
                className="h-[3.25rem] rounded-full px-7 text-sm shadow-[0_0_45px_rgba(249,115,22,0.3)]"
              >
                {signedIn ? "Enhance a photo" : hasFree ? "Try it free" : "Get started"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={goAccountOrLogin}
                className="h-[3.25rem] rounded-full border-white/20 bg-black/40 px-7 text-sm backdrop-blur transition-colors hover:bg-black/70"
              >
                {signedIn ? "Open My photos" : "Sign in"}
              </Button>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1">
              <HelpLink onClick={onHelp} className="text-orange-200/90 hover:text-orange-100">
                Open the help guide
              </HelpLink>
            </div>

            <p className="mt-5 max-w-2xl text-xs leading-relaxed text-white/70">
              By continuing you agree to our{" "}
              {LEGAL_LINKS.map((link, index) => (
                <Fragment key={link.path}>
                  {index === LEGAL_LINKS.length - 1 ? "and " : null}
                  <button
                    type="button"
                    onClick={() => navigate(link.path)}
                    className="inline-block -my-2 py-2 text-orange-300/80 underline-offset-4 transition-colors hover:text-orange-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70"
                  >
                    {link.label}
                  </button>
                  {index < LEGAL_LINKS.length - 1 ? ", " : "."}
                </Fragment>
              ))}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default FinalCta;
