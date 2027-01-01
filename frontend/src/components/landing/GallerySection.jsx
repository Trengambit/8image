import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BadgeCheck, Download, Images, Maximize2 } from "lucide-react";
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

function measureColumns() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return 3;
  if (window.matchMedia("(min-width: 1280px)").matches) return 3;
  if (window.matchMedia("(min-width: 768px)").matches) return 2;
  return 1;
}

/**
 * Row-major justified gallery columns: 3 on wide desktops, 2 on tablets, 1 on
 * phones. Rows are grouped in server order, so reading the wall left-to-right,
 * top-to-bottom always follows the newest-first server sequence.
 */
function useGalleryColumns() {
  const [columns, setColumns] = useState(measureColumns);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const queries = [
      window.matchMedia("(min-width: 1280px)"),
      window.matchMedia("(min-width: 768px)"),
    ];
    const update = () => setColumns(measureColumns());
    update();
    queries.forEach((query) => {
      if (query.addEventListener) query.addEventListener("change", update);
      else if (query.addListener) query.addListener(update);
    });
    return () => {
      queries.forEach((query) => {
        if (query.removeEventListener) query.removeEventListener("change", update);
        else if (query.removeListener) query.removeListener(update);
      });
    };
  }, []);
  return columns;
}

function GalleryTile({ entry, index, onOpen }) {
  const beforeThumb =
    entry.before?.display_url || entry.before?.thumb_url || entry.before?.displayUrl || "";
  // The displayed "after" is the creator's final edit (falling back to the raw
  // 8K for legacy payloads).
  const afterThumb = publicEntryEditedUrl(entry, "display");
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
  const ratio = tileAspect(entry);

  return (
    <article className="group min-w-0">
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
          aspectStyle={{ aspectRatio: String(ratio) }}
          className="rounded-[1.25rem] ring-1 ring-white/10 transition-[box-shadow,transform] duration-500 ease-out group-hover:-translate-y-0.5 group-hover:ring-orange-500/40 group-hover:shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]"
        />
      </div>

      <div className="mt-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-display text-[10px] font-semibold uppercase tracking-[0.2em] text-orange-300">
            <span className="inline-flex items-center gap-1.5">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Community photo
            </span>
            {sceneLabel && (
              <span className="font-medium tracking-[0.16em] text-muted-foreground/60">
                / {sceneLabel}
              </span>
            )}
          </p>
          <h3 className="mt-2 font-display text-[1.3rem] font-semibold leading-snug tracking-[-0.015em] text-white transition-colors group-hover:text-orange-50 sm:text-[1.4rem]">
            {title}
          </h3>
          {caption && (
            <p className="mt-1.5 line-clamp-2 max-w-[48ch] text-sm leading-relaxed text-muted-foreground">
              {caption}
            </p>
          )}
        </div>
        <span
          aria-hidden="true"
          className="mt-0.5 shrink-0 font-display text-xs font-semibold tabular-nums tracking-[0.16em] text-white/25"
        >
          {String(index + 1).padStart(2, "0")}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/[0.07] pt-1.5">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open fullscreen before and after viewer for ${title}`}
          className="group/btn inline-flex min-h-11 items-center gap-2 rounded-md font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-white/85 underline-offset-4 transition-colors hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70"
        >
          <Maximize2 className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
          Open fullscreen
        </button>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/70">
          <Download className="h-3.5 w-3.5 text-orange-400/70" aria-hidden="true" />
          Preview downscaled · 3 downloads in viewer
        </span>
      </div>
    </article>
  );
}

function GallerySkeleton() {
  return (
    <div
      className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3"
      aria-hidden="true"
    >
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="min-w-0">
          <div className="aspect-[4/5] animate-pulse rounded-[1.25rem] bg-white/[0.045]" />
          <div className="mt-4 h-3 w-28 animate-pulse rounded-full bg-white/[0.06]" />
          <div className="mt-3 h-5 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
          <div className="mt-3 h-3 w-full animate-pulse rounded-full bg-white/[0.04]" />
        </div>
      ))}
    </div>
  );
}

/**
 * The Community spread: a justified salon wall of real approved results
 * in the server's newest-first order. Each tile keeps its photo's own aspect ratio
 * (justified rows), so portrait and landscape results sit together without
 * letterboxing or hard crops.
 */
export function GallerySection({
  results,
  resultsStatus,
  goAllResults,
  goSignup,
  setResultViewerIndex,
  mainCtaLabel,
}) {
  const columns = useGalleryColumns();
  const rows = useMemo(() => {
    const grouped = [];
    for (let index = 0; index < results.length; index += columns) {
      grouped.push(results.slice(index, index + columns));
    }
    return grouped;
  }, [results, columns]);

  return (
    <section id="showcase" className="relative scroll-mt-24 border-t border-white/10">
      <div className={cn(LANDING_SHELL, "py-20 sm:py-24 lg:py-28")}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.62fr)] lg:items-end lg:gap-16">
          <div>
            <SectionKicker index="05">Community</SectionKicker>
            <h2 className="mt-5 max-w-[15ch] font-display text-4xl font-bold leading-[1] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.6rem]">
              Real photos from the Community
            </h2>
          </div>
          <div className="lg:pb-1">
            <p className="text-[15px] leading-relaxed text-muted-foreground">
              Photographers share eligible results for review, and every entry here was approved.
              Each after image is the creator&apos;s final edit, shown without branding — anyone can
              download the original, enhanced 8K and final edit, no account needed.
            </p>
            <DownscaleNotice className="mt-4" />
            {results.length > 0 && (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => goAllResults("showcase")}
                  className="h-11 rounded-full border-white/15 px-5 text-xs"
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
          <div className="mt-12 space-y-10 sm:mt-14 sm:space-y-12">
            {rows.map((row, rowIndex) => (
              <div
                key={rowIndex}
                className="flex items-start gap-4 sm:gap-5 xl:gap-6"
              >
                {row.map((entry, cellIndex) => {
                  const index = rowIndex * columns + cellIndex;
                  const ratio = tileAspect(entry);
                  return (
                    <div
                      key={entry.id || `result-${index}`}
                      className="min-w-0"
                      style={{ flex: `${ratio} 1 0%` }}
                    >
                      <GalleryTile
                        entry={entry}
                        index={index}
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
