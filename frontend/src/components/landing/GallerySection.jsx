import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BadgeCheck, Images, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  publicEntryEditedDimensions,
  publicEntryEditedUrl,
} from "@/lib/showcase";
import { CompareFrame } from "./CompareFrame";
import { DownscaleNotice, LANDING_SHELL, SectionKicker } from "./primitives";

/** Keep each tile close to the photo's natural aspect so nothing is letterboxed. */
function tileAspect(entry) {
  const { width, height } = publicEntryEditedDimensions(entry);
  if (!(width > 0) || !(height > 0)) return 4 / 3;
  const ratio = width / height;
  return Math.max(0.7, Math.min(1.7, ratio));
}

// Group by row in publication order. Phone previews use two equal columns,
// tablets use the image proportions and wide screens fit another column.
function gallerySize() {
  if (typeof window === "undefined") return "normal";
  if (window.innerWidth >= 1280) return "wide";
  return window.innerWidth < 600 ? "phone" : "normal";
}

function useGallerySize() {
  const [size, setSize] = useState(gallerySize);
  useEffect(() => {
    const update = () => setSize(gallerySize());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

function GalleryTile({ entry, small, onOpen }) {
  // Phone tiles are less than 280 CSS pixels across. The existing thumbnail
  // is large enough here. The viewer still requests the display image.
  const before = entry.before || {};
  const beforeThumb =
    (small && before.thumb_url) || before.display_url || before.thumb_url || before.displayUrl || "";
  const afterThumb = publicEntryEditedUrl(entry, small ? "thumb" : "display");
  const maker = (entry.display_name || "").trim();
  const title = maker || "Community photo";
  const rawLabel = (entry.label || "").trim();
  // The public API's generic label is "Community photo" (legacy rows used
  // "Customer result"). Only show a scene label when it adds real information.
  const sceneLabel =
    maker &&
    rawLabel &&
    !["Customer result", "Community photo", "Public gallery result", "Public gallery"].includes(
      rawLabel
    )
      ? rawLabel
      : "";
  const caption = entry.caption || "";

  return (
    <article className="group min-w-0 break-words">
      <div className="relative">
        <CompareFrame
          beforeSrc={beforeThumb}
          afterSrc={afterThumb}
          beforeAlt={`Before: ${title}`}
          afterAlt={`Final edit preview: ${title}`}
          onOpen={onOpen}
          showOpenChip={false}
          fit="cover"
          compact
          beforeLabel="Before"
          afterLabel="Final edit"
          rangeLabel={`Reveal before and after for ${title}`}
          aspectClass="aspect-square md:aspect-[var(--photo-ratio)]"
          className="rounded-xl md:rounded-[1.25rem] ring-1 ring-white/10 transition-[box-shadow,transform] duration-500 ease-out group-hover:-translate-y-0.5 group-hover:ring-orange-500/40 group-hover:shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]"
        />
      </div>

      <div className="flex items-center justify-between gap-2 md:mt-3">
        <div className="min-w-0 flex-1">
          <p className="max-md:sr-only flex flex-wrap items-center gap-x-2 gap-y-1 font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-300">
            <span className="inline-flex items-center gap-1">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Community photo
            </span>
            {sceneLabel && <span className="text-zinc-400">/ {sceneLabel}</span>}
          </p>
          <h3 className="truncate font-display text-[13px] font-semibold text-white md:mt-1 md:text-lg" title={title}>
            {title}
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open fullscreen before and after viewer for ${title}`}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full text-xs font-medium text-zinc-200 hover:text-orange-300 focus-visible:outline focus-visible:outline-orange-500 md:border md:border-white/15 lg:px-3"
        >
          <Maximize2 className="h-4 w-4 text-orange-400" aria-hidden="true" />
          <span className="hidden xl:inline">Fullscreen</span>
        </button>
      </div>
      {caption && (
        <p className="mt-1 hidden max-w-[48ch] text-sm leading-relaxed text-zinc-400 md:line-clamp-2">
          {caption}
        </p>
      )}
    </article>
  );
}

function GallerySkeleton() {
  return (
    <div
      className="mt-6 grid grid-cols-2 gap-3 md:gap-6 xl:grid-cols-3"
      aria-hidden="true"
    >
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="min-w-0">
          <div className="aspect-square animate-pulse rounded-[1.25rem] bg-white/[0.045]" />
          <div className="mt-4 h-3 w-28 animate-pulse rounded-full bg-white/[0.06]" />
        </div>
      ))}
    </div>
  );
}

export function GallerySection({
  results,
  resultsStatus,
  goAllResults,
  goSignup,
  setResultViewerIndex,
  mainCtaLabel,
}) {
  const size = useGallerySize();
  const columns = size === "wide" ? 3 : 2;
  const rows = useMemo(() => {
    const grouped = [];
    for (let index = 0; index < results.length; index += columns) {
      grouped.push(results.slice(index, index + columns));
    }
    return grouped;
  }, [results, columns]);

  return (
    <section id="showcase" className="relative scroll-mt-24 border-t border-white/10">
      <div className={cn(LANDING_SHELL, "py-10 sm:py-14 lg:py-20")}>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)] lg:items-end lg:gap-16">
          <div>
            <SectionKicker index="05">Community</SectionKicker>
            <h2 className="mt-3 max-w-[15ch] font-display text-4xl font-bold leading-[1] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.6rem]">
              Photos you can use
            </h2>
          </div>
          <div className="lg:pb-1">
            <p className="text-[15px] leading-relaxed text-muted-foreground">
              Open a photo to download the original, the 8K enhancement or the creator&apos;s
              final edit without branding. No account needed.
            </p>
            <DownscaleNotice className="mt-4" />
            {results.length > 0 && (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => goAllResults("showcase")}
                  className="min-h-11 rounded-full border-white/15 px-5 text-xs"
                >
                  Explore the Community
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>
        </div>

        {resultsStatus === "loading" ? (
          <GallerySkeleton />
        ) : results.length > 0 ? (
          <div className="mt-6 space-y-2 md:mt-10 md:space-y-8">
            <p className="pb-2 text-[13px] leading-relaxed text-zinc-300 md:hidden">
              Drag to compare the original on the left with the final edit on the right.
            </p>
            {rows.map((row, rowIndex) => (
              <div
                key={rowIndex}
                className="flex items-start gap-3 sm:gap-5 xl:gap-6"
              >
                {row.map((entry, cellIndex) => {
                  const index = rowIndex * columns + cellIndex;
                  const ratio = tileAspect(entry);
                  return (
                    <div
                      key={entry.id || `result-${index}`}
                      className="min-w-0 flex-1 md:grow-[var(--photo-ratio)]"
                      style={{ "--photo-ratio": ratio }}
                    >
                      <GalleryTile
                        entry={entry}
                        small={size === "phone"}
                        onOpen={() => setResultViewerIndex(index)}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-12 grid gap-8 border-y border-white/10 py-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-12 lg:py-14">
            <div className="max-w-2xl">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 text-orange-400">
                <Images className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
                Fresh Community posts are being curated
              </h3>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                Approved photos shared by creators will appear here, publicly viewable and
                downloadable in full resolution. In the meantime, browse the Community or try it
                on one of your own photos.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col lg:items-stretch">
              <Button
                type="button"
                variant="outline"
                onClick={() => goAllResults("results_empty")}
                className="h-11 rounded-full px-5 text-xs"
              >
                Explore the Community
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                onClick={() => goSignup("results_empty")}
                className="h-11 rounded-full px-5 text-xs"
              >
                {mainCtaLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default GallerySection;
