import { useEffect, useState } from "react";
import { ZoomIn } from "lucide-react";
import { DetailCropImage } from "@/components/DetailCrop";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Public landing-page section showing admin-curated zoomed detail crops of
 * real 8image results (original vs enhanced side by side).
 */
export function DetailSpotlightSection() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    let cancelled = false;
    api("/api/landing/details")
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.items) ? data.items.filter(Boolean) : [];
        setItems(list.slice(0, 6));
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
    <section id="details" className="scroll-mt-24 border-y border-border/50 bg-card/20">
      <div className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-1.5 font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
            <ZoomIn className="h-3.5 w-3.5" />
            Detail spotlight
          </p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Look closer — the small details tell the story
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
            Same shot, same objects — zoomed in on the details. Compare the original with the
            enhanced crop side by side and see the texture, lettering and light that
            Nano Banana 3 rebuilds.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-6">
          {items.map((item) => {
            const beforeCrop = item.before_crop || item.crop;
            const afterCrop = item.after_crop || beforeCrop;
            const afterAspect = cropAspect(afterCrop, item.after);
            const panes = [
              { key: "before", label: "Original", data: item.before },
              { key: "after", label: "After", data: item.after },
            ];
            return (
              <article
                key={item.id}
                className="overflow-hidden rounded-2xl border border-border/70 bg-black/45 shadow-[0_18px_50px_rgba(0,0,0,0.35)] transition-colors hover:border-orange-500/35"
              >
                <div className="grid grid-cols-2 gap-px bg-border/60">
                  {panes.map((pane) => (
                    <figure key={pane.key} className="relative m-0 bg-black">
                      <DetailCropImage
                        src={pane.data?.src}
                        alt={`${pane.label}: ${item.title}`}
                        crop={pane.key === "before" ? beforeCrop : afterCrop}
                        width={pane.data?.width}
                        height={pane.data?.height}
                        targetAspect={afterAspect}
                        loading="lazy"
                      />
                      <figcaption
                        className={cn(
                          "pointer-events-none absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider shadow-lg",
                          pane.key === "after"
                            ? "bg-orange-500 text-black"
                            : "border border-white/15 bg-black/75 text-white backdrop-blur"
                        )}
                      >
                        {pane.label}
                      </figcaption>
                    </figure>
                  ))}
                </div>
                <div className="flex flex-col gap-1.5 p-4 sm:p-5">
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-0.5 font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-300">
                    <ZoomIn className="h-3 w-3" />
                    Detail zoom
                  </span>
                  <h3 className="font-display text-base font-semibold text-white sm:text-lg">
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
                      {item.description}
                    </p>
                  )}
                  {item.source_label && (
                    <p className="mt-1 text-[11px] text-muted-foreground/70">
                      Source: {item.source_label} · cropped from downscaled previews; full 8K is
                      download-only
                    </p>
                  )}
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
