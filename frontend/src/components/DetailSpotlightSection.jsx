import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Infinity as InfinityIcon, ZoomIn } from "lucide-react";
import { DetailCropImage } from "@/components/DetailCrop";
import { LANDING_SHELL, SectionKicker } from "@/components/landing/primitives";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// Keep the full set in server order. On narrow screens the two halves of
// each crop need the full width, so use a single native, swipeable row.
export function DetailSpotlightSection() {
  const [items, setItems] = useState([]);
  const [current, setCurrent] = useState(0);
  const strip = useRef(null);
  const [loadedThrough, setLoadedThrough] = useState(
    typeof IntersectionObserver === "undefined" ? Infinity : -1
  );

  const updateIndex = () => {
    const row = strip.current;
    const second = row?.children[1];
    if (!second) return;
    const step = second.offsetLeft - row.children[0].offsetLeft;
    if (step > 0) setCurrent(Math.max(0, Math.min(items.length - 1, Math.round(row.scrollLeft / step))));
  };

  const showDetail = (index) => {
    const row = strip.current;
    const target = row?.children[index];
    if (!target) return;
    row.scrollTo({
      left: target.offsetLeft - row.children[0].offsetLeft,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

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

  // A zoomed crop contains an oversized image. Browser lazy loading alone
  // can fetch most of a horizontal row before its first pair is visible.
  // Reserve every crop's space and load one pair ahead as visitors browse.
  useEffect(() => {
    if (!strip.current || typeof IntersectionObserver === "undefined") return undefined;
    const cards = Array.from(strip.current.children);
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const next = cards.indexOf(entry.target) + 1;
        setLoadedThrough((previous) => Math.max(previous, next));
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "480px 0px" });
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [items]);

  if (!items.length) return null;

  return (
    <section id="details" className="relative scroll-mt-24">
      <div className={cn(LANDING_SHELL, "py-10 sm:py-14 lg:py-20")}>
        <SectionKicker index="02">Detail spotlight</SectionKicker>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-display text-4xl font-bold leading-[1.05] tracking-[-0.03em] text-white sm:text-5xl">
              Look closer.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-zinc-400">
              Compare the same detail before and after enhancement. Look for changes in texture, light and lettering.
            </p>
          </div>
          {items.length > 1 && (
            <div className="flex items-center gap-3 max-md:w-full md:hidden">
              <span className="mr-auto text-sm tabular-nums text-zinc-300" aria-live="polite" aria-atomic="true">
                Detail {current + 1} of {items.length}
              </span>
              <button
                type="button"
                aria-label="Previous detail"
                onClick={() => showDetail(current - 1)}
                disabled={current === 0}
                className="demo-arrow disabled:opacity-40"
              >
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next detail"
                onClick={() => showDetail(current + 1)}
                disabled={current === items.length - 1}
                className="demo-arrow disabled:opacity-40"
              >
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div
          ref={strip}
          onScroll={updateIndex}
          className="no-scrollbar relative -mx-1 mt-2 flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-contain scroll-px-1 p-1 md:mt-8 md:grid md:grid-cols-2 md:gap-y-9 md:overflow-visible xl:grid-cols-3 xl:gap-x-8"
        >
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
                className="group min-w-0 shrink-0 basis-full snap-start break-words"
              >
                <div className="relative overflow-hidden rounded-[1.4rem] bg-black ring-1 ring-white/10 transition-shadow duration-500 group-hover:ring-orange-500/35 group-hover:shadow-[0_35px_90px_-35px_rgba(0,0,0,0.9)]">
                  <div className="grid grid-cols-2 gap-px bg-white/10">
                    {panes.map((pane) => (
                      <figure key={pane.key} className="relative m-0 overflow-hidden bg-black">
                        <DetailCropImage
                          src={index <= loadedThrough ? pane.data?.src : undefined}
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

                <div className="mt-4 flex items-start gap-3">
                  <span className="mt-1 hidden font-display text-xs md:inline font-semibold tabular-nums tracking-[0.18em] text-orange-400">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-lg font-semibold leading-snug tracking-[-0.015em] text-white sm:text-xl">
                      {item.title}
                    </h3>
                    {item.description && (
                      <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                    {item.source_label && (
                      <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-zinc-400">
                        <ZoomIn className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {item.source_label} · Preview crop. Download for full 8K.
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
