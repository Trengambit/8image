import { useEffect, useState } from "react";
import { Infinity as InfinityIcon, ZoomIn } from "lucide-react";
import { DetailCropImage } from "@/components/DetailCrop";
import { LANDING_SHELL, SectionKicker } from "@/components/landing/primitives";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Public landing-page section showing admin-curated zoomed detail crops of
 * real 8image results (original vs enhanced side by side).
 *
 * Redesigned as an editorial diptych wall: each detail is a hairline-framed
 * pair of crops joined by the orange infinity seam, with its index, title and
 * copy set beneath. Every returned item renders (no cap), in the curated order.
 */
export function DetailSpotlightSection() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    let cancelled = false;
    api("/api/landing/details")
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.items) ? data.items.filter(Boolean) : [];
        setItems(list);
      })
      .catch(() => {
        // The section simply stays hidden if the endpoint is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!items.length) return null;

  return (
    <section id="details" className="relative scroll-mt-24">
      <div className={cn(LANDING_SHELL, "py-20 sm:py-24 lg:py-28")}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)] lg:items-end lg:gap-16">
          <div>
            <SectionKicker index="02">Detail spotlight</SectionKicker>
            <h2 className="mt-5 max-w-[16ch] font-display text-4xl font-bold leading-[1] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.6rem]">
              Look closer — the small details tell the story
            </h2>
          </div>
          <div className="lg:pb-1">
            <p className="text-[15px] leading-relaxed text-muted-foreground">
              Same shot, same objects — zoomed in on the details. Compare the original with the
              enhanced crop side by side and see the texture, lettering and light that Nano
              Banana 3 rebuilds.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 font-display text-[10px] font-semibold uppercase tracking-[0.2em]">
              <span className="inline-flex items-center gap-2 text-white/70">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full border border-white/45 bg-black"
                />
                Original
              </span>
              <span className="inline-flex items-center gap-2 text-orange-300">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-orange-500" />
                Enhanced
              </span>
              <span className="font-medium tracking-[0.16em] text-muted-foreground/60">
                {items.length} details · same frame
              </span>
            </div>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-x-7 gap-y-12 sm:mt-14 md:grid-cols-2 lg:gap-x-10 lg:gap-y-10">
          {items.map((item, index) => {
            const beforeCrop = item.before_crop || item.crop;
            const afterCrop = item.after_crop || beforeCrop;
            const afterAspect = cropAspect(afterCrop, item.after);
            const panes = [
              { key: "before", label: "Original", data: item.before },
              { key: "after", label: "Enhanced", data: item.after },
            ];
            return (
              <article
                key={item.id}
                className="group min-w-0 md:even:mt-16"
              >
                <div className="relative overflow-hidden rounded-[1.4rem] bg-black ring-1 ring-white/10 transition-shadow duration-500 group-hover:ring-orange-500/35 group-hover:shadow-[0_35px_90px_-35px_rgba(0,0,0,0.9)]">
                  <div className="grid grid-cols-2 gap-px bg-white/10">
                    {panes.map((pane) => (
                      <figure key={pane.key} className="relative m-0 overflow-hidden bg-black">
                        <DetailCropImage
                          src={pane.data?.src}
                          alt={`${pane.label}: ${item.title}`}
                          crop={pane.key === "before" ? beforeCrop : afterCrop}
                          width={pane.data?.width}
                          height={pane.data?.height}
                          targetAspect={afterAspect}
                          loading="lazy"
                          className="transition-transform duration-700 ease-out group-hover:scale-[1.025]"
                        />
                        <figcaption
                          className={cn(
                            "pointer-events-none absolute top-3 z-10 rounded-[5px] px-2 py-1 font-display text-[10px] font-semibold uppercase leading-none tracking-[0.16em] shadow-lg",
                            pane.key === "after"
                              ? "right-3 bg-orange-500 text-black"
                              : "left-3 border border-white/15 bg-black/65 text-white/90 backdrop-blur-sm"
                          )}
                        >
                          {pane.label}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 top-1/2 z-10 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-orange-200/60 bg-orange-500 text-black shadow-[0_8px_24px_rgba(0,0,0,0.55)]"
                  >
                    <InfinityIcon className="h-4 w-4" strokeWidth={2.8} />
                  </span>
                </div>

                <div className="mt-5 flex items-start gap-4">
                  <span className="mt-1 font-display text-xs font-semibold tabular-nums tracking-[0.18em] text-orange-400">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-xl font-semibold leading-snug tracking-[-0.015em] text-white sm:text-[1.35rem]">
                      {item.title}
                    </h3>
                    {item.description && (
                      <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                    {item.source_label && (
                      <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground/65">
                        <ZoomIn className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          Source: {item.source_label} · cropped from downscaled previews; full 8K
                          is download-only
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default DetailSpotlightSection;

function cropAspect(crop, dims) {
  const width = Number(dims?.width) > 0 ? Number(dims.width) : 4;
  const height = Number(dims?.height) > 0 ? Number(dims.height) : 3;
  const cropW = Number(crop?.w) || 0;
  const cropH = Number(crop?.h) || 0;
  if (!cropW || !cropH) return 1;
  return (cropW * width) / (cropH * height);
}
