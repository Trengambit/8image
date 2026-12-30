import { ChevronDown, LifeBuoy } from "lucide-react";

const GROUP_HINTS = {
  fixes: "Failed renders, uploads, expired files, sliders and branding edge cases",
  basics: "Pricing, privacy, public gallery, accounts, quality and billing",
};

/**
 * Two collapsible FAQ groups (closed by default to keep the page short), each
 * holding native <details> answers. Fully keyboard/screen-reader accessible,
 * findable with in-page search, and useful before JavaScript expands them.
 */
export default function HelpFaq({ groups }) {
  return (
    <div className="space-y-3">
      <p className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
        <LifeBuoy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" aria-hidden="true" />
        <span>
          Open a group to read the answers. Every question is also in the{" "}
          <a
            href="/help/8image-help-guide.txt"
            download
            className="font-medium text-orange-300 underline decoration-orange-500/40 underline-offset-4 hover:text-orange-200"
          >
            written guide
          </a>
          .
        </span>
      </p>
      {groups.map((group) => (
        <details
          key={group.id}
          id={`faq-${group.id}`}
          className="help-faq-group group scroll-mt-12 overflow-hidden rounded-2xl border border-border/70 bg-black/30 open:border-orange-500/25 lg:scroll-mt-3"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/60 sm:px-4 [&::-webkit-details-marker]:hidden">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/[0.08] text-orange-400">
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-display text-sm font-bold text-white sm:text-base">
                  {group.title}
                </span>
                <span className="rounded-full border border-border/70 bg-black/40 px-1.5 py-0.5 font-display text-[9px] font-semibold tabular-nums text-muted-foreground">
                  {group.items.length} answers
                </span>
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                {GROUP_HINTS[group.id] || "Common questions"}
              </span>
            </span>
            <ChevronDown
              className="h-4 w-4 shrink-0 text-orange-400/80 transition-transform duration-200 group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="divide-y divide-border/60 border-t border-border/60">
            {group.items.map((item, index) => (
              <details key={`${group.id}-${index}`} className="help-faq-item group/item">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-left font-display text-[12.5px] font-semibold leading-snug text-foreground transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/60 sm:text-[13px] [&::-webkit-details-marker]:hidden">
                  <span>{item.q}</span>
                  <ChevronDown
                    className="h-3.5 w-3.5 shrink-0 text-orange-400/80 transition-transform duration-200 group-open/item:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="px-4 pb-3.5 pt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
                  <p>{item.a}</p>
                </div>
              </details>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
