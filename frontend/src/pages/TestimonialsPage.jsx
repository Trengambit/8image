import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Download,
  Flag,
  Image as ImageIcon,
  Images,
  Info,
  Maximize2,
  MessageSquareText,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Stamp,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  BeforeAfterViewer,
  CopyCreditButton,
  beforeAfterItemFromEntry,
} from "@/components/BeforeAfterViewer";
import CommunityUsePrompt from "@/components/CommunityUsePrompt";
import { LoadingImage } from "@/components/LoadingImage";
import { InlineProgress } from "@/components/ProgressBar";
import { api, formatBytes, formatDateTime, navigate } from "@/lib/api";
import { useTypeLabel } from "@/lib/community";
import { publicEntryEdited, publicEntryEditedUrl } from "@/lib/showcase";
import { cn } from "@/lib/utils";

const PUBLIC_LABEL = "Community photo";
const PAGE_SIZE = 24;
const REPORT_REASONS = [
  { value: "copyright", label: "Copyright or trademark" },
  { value: "privacy", label: "Privacy or personal safety" },
  { value: "other", label: "Other concern" },
];

function countLabel(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function InlineLink({ href, children }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        navigate(href);
      }}
      className="inline-flex min-h-9 min-w-9 items-center justify-center px-1 font-medium text-orange-300 underline underline-offset-4 transition-colors hover:text-orange-200"
    >
      {children}
    </a>
  );
}

function fallbackImage(event, fallback) {
  const img = event.currentTarget;
  if (
    fallback &&
    img.dataset.fallbackApplied !== "1" &&
    img.getAttribute("src") !== fallback
  ) {
    img.dataset.fallbackApplied = "1";
    img.src = fallback;
  }
}

function ShowcaseCard({
  entry,
  index,
  onOpen,
  onReport,
  onDownload,
}) {
  const before = entry.before || {};
  const raw = entry.after || {};
  // The public "after" is always the creator's final edit (unbranded); the raw
  // 8K stays available as its own download. Larger display derivatives are
  // used for the bigger gallery cards.
  const finalEdit = publicEntryEdited(entry) || {};
  const afterThumb = publicEntryEditedUrl(entry, "display");
  const afterThumbFallback = finalEdit.thumb_url || raw.thumb_url || "";
  const beforeThumb = before.display_url || before.thumb_url || "";
  const name = (entry.display_name || "").trim();
  const caption = (entry.caption || "").trim();
  const title = name || PUBLIC_LABEL;
  const downloadCount = Math.max(0, Number(entry.download_count) || 0);

  const dimensionMeta = (media) => {
    const parts = [];
    if (media.width && media.height) parts.push(`${media.width}×${media.height}`);
    if (media.bytes) parts.push(formatBytes(media.bytes));
    return parts.join(" · ");
  };
  const originalMeta = dimensionMeta(before);
  const rawMeta = dimensionMeta(raw);
  const finalMeta = dimensionMeta(finalEdit);

  return (
    <Card className="group flex flex-col overflow-hidden rounded-2xl transition-colors hover:border-orange-500/40">
      <button
        type="button"
        onClick={() => onOpen(index)}
        aria-label={`Open fullscreen before and after viewer: ${title}`}
        className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/60"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-black/60">
          {afterThumb ? (
            <LoadingImage
              src={afterThumb}
              alt={`Final edit preview: ${title}`}
              loading="lazy"
              className="absolute inset-0 h-full w-full"
              imgClassName="h-full w-full object-contain group-hover:scale-[1.02]"
              onError={(e) => fallbackImage(e, afterThumbFallback)}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
              <ImageIcon className="h-8 w-8" />
            </div>
          )}
          {beforeThumb && (
            <LoadingImage
              src={beforeThumb}
              alt={`Before: ${title}`}
              loading="lazy"
              showLoader={false}
              className="pointer-events-none absolute inset-0 h-full w-full opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
              imgClassName="h-full w-full object-contain"
              onError={(e) => fallbackImage(e, before.thumb_url)}
            />
          )}
          <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-black transition-opacity duration-200 group-hover:opacity-0 group-focus-visible:opacity-0">
            Final edit · preview
          </span>
          <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white opacity-0 backdrop-blur transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
            Before
          </span>
          <span className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur transition-colors group-hover:border-orange-500/70 group-hover:text-orange-300">
            <Maximize2 className="h-3 w-3" />
            Compare
          </span>
        </div>

        <div className="flex flex-col gap-1.5 px-3.5 pt-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/35 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">
              <BadgeCheck className="h-3 w-3" />
              {PUBLIC_LABEL}
            </span>
          </div>
          <p
            className={cn(
              "font-display text-sm font-semibold",
              name ? "truncate text-white" : "text-white/85"
            )}
          >
            {name ? `Photo by ${name}` : "Shared with the 8image Community"}
          </p>
          {caption ? (
            <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {caption}
            </p>
          ) : !name ? (
            <p className="text-xs leading-relaxed text-muted-foreground/70">
              Before and after, generated with 8image. Click to compare.
            </p>
          ) : null}
        </div>
      </button>

      <div className="mt-auto flex flex-col gap-1.5 px-3.5 pb-3.5 pt-3">
        {downloadCount > 0 && (
          <p
            data-testid="showcase-download-count"
            title="Total file downloads — Original, Raw 8K and Final edit each count."
            className="inline-flex items-center gap-1 self-start text-[10px] text-muted-foreground"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            Downloaded {downloadCount} {downloadCount === 1 ? "time" : "times"}
          </p>
        )}
        <div className="grid grid-cols-3 gap-1.5">
          <a
            href={before.download_url}
            download
            data-testid="showcase-download-original"
            onClick={(e) => {
              e.stopPropagation();
              onDownload?.(entry);
            }}
            title={
              originalMeta
                ? `Download the original photo · ${originalMeta}`
                : "Download the original photo"
            }
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-black/40 px-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-orange-500/50 hover:text-orange-300 sm:h-9 sm:px-2.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            Original
          </a>
          <a
            href={raw.download_url}
            download
            data-testid="showcase-download-raw"
            onClick={(e) => {
              e.stopPropagation();
              onDownload?.(entry);
            }}
            title={
              rawMeta
                ? `Download the raw, unedited full-resolution 8K result · ${rawMeta}`
                : "Download the raw, unedited full-resolution 8K result"
            }
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-black/40 px-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-orange-500/50 hover:text-orange-300 sm:h-9 sm:px-2.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            Raw 8K
          </a>
          <a
            href={finalEdit.download_url}
            download
            data-testid="showcase-download-edited"
            onClick={(e) => {
              e.stopPropagation();
              onDownload?.(entry);
            }}
            title={
              finalMeta
                ? `Download the creator's final edit (without branding) · ${finalMeta}`
                : "Download the creator's final edit (without branding)"
            }
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-orange-500 px-1.5 text-[11px] font-semibold text-black transition-colors hover:bg-orange-400 sm:h-9 sm:px-2.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            Final edit
          </a>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <CopyCreditButton
            displayName={name}
            testId="community-card-copy-credit"
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReport?.(entry);
            }}
            aria-label={`Report Community image: ${title}`}
            className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-lg px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50 sm:min-h-8"
          >
            <Flag className="h-3.5 w-3.5" />
            Report
          </button>
        </div>
      </div>
    </Card>
  );
}

function SkeletonGrid() {
  return (
    <div
      className="grid grid-cols-1 gap-5 md:grid-cols-2"
      role="status"
      aria-live="polite"
    >
            <span className="sr-only">Loading Community photos…</span>
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="overflow-hidden rounded-2xl border border-border bg-card/60"
        >
          <div className="aspect-[4/3] animate-pulse bg-white/[0.04]" />
          <div className="space-y-2 p-3.5">
            <div className="h-4 w-28 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="h-3 w-40 animate-pulse rounded bg-white/[0.04]" />
            <div className="flex gap-2 pt-1">
              <div className="h-8 flex-1 animate-pulse rounded-lg bg-white/[0.05]" />
              <div className="h-8 flex-1 animate-pulse rounded-lg bg-white/[0.05]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function YourCommunityPosts({ summary, onOpen }) {
  return (
    <section
      data-testid="your-community-posts"
      className="flex flex-col gap-3 rounded-2xl border border-orange-500/25 bg-card/50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
          <Images className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-white">
            Your Community posts
          </h2>
          <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">
            {countLabel(summary.photos, "photo", "photos")} shared ·{" "}
            {countLabel(summary.downloads, "download", "downloads")} ·{" "}
            {countLabel(summary.useNotes, "use note", "use notes")}
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground/70">
            Receipts stay here after photos leave My photos.
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="community-receipts-open"
        onClick={onOpen}
        className="shrink-0 self-start sm:self-auto"
      >
        <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
        View receipts
      </Button>
    </section>
  );
}

function CommunityReceipts({ posts, onClose }) {
  return (
    <div data-testid="community-receipts-modal" className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Download counts include all three files — Original, Raw 8K and Final edit each
        count as a download. Use notes are optional messages from people who downloaded
        your photo.
      </p>
      {posts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-black/30 px-4 py-6 text-center text-xs text-muted-foreground">
          No Community posts to show yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {posts.map((post) => {
            const name = (post.display_name || "").trim();
            const caption = (post.caption || "").trim();
            const reports = Array.isArray(post.use_reports)
              ? post.use_reports.filter(Boolean)
              : [];
            const totalNotes = Math.max(
              reports.length,
              Number(post.use_report_count) || 0
            );
            const downloads = Math.max(0, Number(post.download_count) || 0);
            const publishedAt = post.published_at || post.created_at || null;
            return (
              <li
                key={post.id}
                className="rounded-xl border border-border/70 bg-black/30 p-3.5"
              >
                <p className="truncate font-display text-sm font-semibold text-white">
                  {name ? `Photo by ${name}` : "Shared with the 8image Community"}
                </p>
                {caption && (
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                    {caption}
                  </p>
                )}
                <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground/80">
                  {publishedAt && <span>Published {formatDateTime(publishedAt)}</span>}
                  <span className="inline-flex items-center gap-1">
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Downloaded {downloads} {downloads === 1 ? "time" : "times"}
                  </span>
                </p>
                <div className="mt-3 border-t border-border/50 pt-2.5">
                  {reports.length > 0 ? (
                    <>
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        <MessageSquareText className="h-3 w-3" aria-hidden="true" />
                        {countLabel(totalNotes, "use note", "use notes")}
                        {totalNotes > reports.length && (
                          <span className="normal-case tracking-normal text-muted-foreground/70">
                            · showing the newest {reports.length}
                          </span>
                        )}
                      </p>
                      <ul className="mt-2 space-y-2">
                        {reports.map((report, reportIndex) => {
                          const label =
                            useTypeLabel(report?.use_type) || "Something else";
                          const note =
                            typeof report?.note === "string" ? report.note.trim() : "";
                          return (
                            <li
                              key={`${post.id}-${reportIndex}`}
                              className="rounded-lg border border-border/60 bg-black/30 px-3 py-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="inline-flex items-center rounded-full border border-orange-500/35 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">
                                  {label}
                                </span>
                                <span className="text-[10px] text-muted-foreground/70">
                                  {formatDateTime(report?.created_at)}
                                </span>
                              </div>
                              {note && (
                                <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/85">
                                  {note}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  ) : (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      No one has told you how they&apos;re using it yet.
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-end">
        <Button type="button" onClick={onClose} className="min-h-11 sm:min-h-9">
          Close
        </Button>
      </div>
    </div>
  );
}

export default function TestimonialsPage({ user, auth } = {}) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState("copyright");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportDone, setReportDone] = useState(false);
  const [usePromptEntry, setUsePromptEntry] = useState(null);
  const [myPosts, setMyPosts] = useState([]);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  // At most one optional "Using this photo?" prompt per entry per page visit.
  const promptedIdsRef = useRef(new Set());
  const currentUser = user || auth?.user || null;
  const signedIn = !!currentUser;
  const currentUserId = currentUser?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadingMore(false);
    setError("");
    api(`/api/showcase?limit=${PAGE_SIZE}&offset=0`)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.items)
          ? data.items.filter(Boolean)
          : [];
        const nextTotal = Number.isFinite(Number(data?.total))
          ? Number(data.total)
          : list.length;
        setItems(list);
        setTotal(nextTotal);
        setHasMore(
          typeof data?.has_more === "boolean"
            ? data.has_more
            : list.length < nextTotal
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || "Could not load Community photos.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // Creator receipts ("Your Community posts") are persisted server-side and
  // live on the Community page, so they survive the 14-day My photos window.
  // A failure or a not-yet-deployed endpoint stays silent: the public wall is
  // unaffected and the owner-only panel is simply hidden.
  useEffect(() => {
    if (!signedIn) {
      setMyPosts([]);
      setReceiptsOpen(false);
      return undefined;
    }
    let cancelled = false;
    api("/api/showcase/mine")
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.items)
          ? data.items.filter((entry) => entry && entry.id)
          : [];
        setMyPosts(list);
      })
      .catch(() => {
        if (!cancelled) setMyPosts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, currentUserId, reloadTick]);

  const myPostsSummary = useMemo(() => {
    let downloads = 0;
    let useNotes = 0;
    for (const post of myPosts) {
      downloads += Math.max(0, Number(post.download_count) || 0);
      const reportCount = Number(post.use_report_count);
      useNotes += Number.isFinite(reportCount)
        ? Math.max(0, reportCount)
        : Array.isArray(post.use_reports)
        ? post.use_reports.length
        : 0;
    }
    return { photos: myPosts.length, downloads, useNotes };
  }, [myPosts]);

  const viewerEntries = useMemo(
    () => items.map(beforeAfterItemFromEntry).filter(Boolean),
    [items]
  );
  const closeViewer = useCallback(() => setSelectedIndex(null), []);
  const closeUsePrompt = useCallback(() => setUsePromptEntry(null), []);
  // Open the optional "Using this photo?" prompt for a download (never blocks
  // the download itself). Each entry triggers it at most once per visit.
  const openUsePrompt = useCallback((entry) => {
    const id = entry?.id;
    if (!id) return;
    if (promptedIdsRef.current.has(id)) return;
    promptedIdsRef.current.add(id);
    setUsePromptEntry({
      id,
      display_name: entry.display_name || "",
      caption: entry.caption || "",
    });
  }, []);
  const handleViewerDownload = useCallback(
    (item) => {
      if (!item?.id) return;
      const source = items.find((entry) => entry.id === item.id);
      openUsePrompt(
        source || {
          id: item.id,
          display_name: item.creditName || "",
          caption: item.note || "",
        }
      );
    },
    [items, openUsePrompt]
  );
  const retry = () => setReloadTick((n) => n + 1);
  const loadMore = async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const data = await api(
        `/api/showcase?limit=${PAGE_SIZE}&offset=${items.length}`
      );
      const next = Array.isArray(data?.items) ? data.items.filter(Boolean) : [];
      if (!next.length) {
        setHasMore(false);
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((entry) => entry.id));
        const merged = [...prev];
        for (const entry of next) {
          if (entry && !seen.has(entry.id)) {
            seen.add(entry.id);
            merged.push(entry);
          }
        }
        return merged;
      });
      const nextTotal = Number.isFinite(Number(data?.total))
        ? Number(data.total)
        : items.length + next.length;
      setTotal(nextTotal);
      setHasMore(
        typeof data?.has_more === "boolean"
          ? data.has_more
          : items.length + next.length < nextTotal
      );
    } catch (err) {
      setError(err?.message || "Could not load more Community photos.");
    } finally {
      setLoadingMore(false);
    }
  };

  const openReport = (entry) => {
    setReportTarget(entry);
    setReportReason("copyright");
    setReportDetails("");
    setReportError("");
    setReportDone(false);
  };

  const closeReport = () => {
    if (reportSubmitting) return;
    setReportTarget(null);
  };

  const submitReport = async (event) => {
    event?.preventDefault?.();
    if (!reportTarget || reportSubmitting) return;
    setReportSubmitting(true);
    setReportError("");
    try {
      await api(`/api/showcase/${reportTarget.id}/report`, {
        method: "POST",
        body: {
          reason: reportReason,
          details: reportDetails.trim(),
        },
      });
      setReportDone(true);
    } catch (err) {
      setReportError(err?.message || "Could not submit this report. Please try again.");
    } finally {
      setReportSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeading
        eyebrow="Community"
        title="Community — real before & after results"
        description="Real photos shared by their makers, free to use. Every photo is public by design: the before is the original photo and the after is the creator's final edit, shown with branding stripped. Download the Original, Raw 8K or Final edit free — no login, commercial use allowed, no credit required."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigate(signedIn ? "/" : "/signup")}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {signedIn ? "Enhance a photo" : "Create yours free"}
          </Button>
        }
      />

      <div className="flex flex-col gap-2.5 rounded-2xl border border-orange-500/25 bg-orange-500/[0.06] px-4 py-3.5 text-xs leading-relaxed text-orange-50/85 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2">
        <span className="inline-flex items-start gap-1.5 font-medium text-orange-100 sm:items-center">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Images on this page are downscaled previews for fast loading — full-resolution files
          are download-only.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Public by design: every Community photo is visible to everyone.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <Download className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Original, Raw 8K and Final edit are all free to download — no login needed.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <Stamp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Every after image is the creator&apos;s own final edit, cropped and adjusted as they
          chose — shown without any branding.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Free to use for any purpose, including commercially — with no credit or
          attribution required.
        </span>
        <span className="text-orange-100/65">
          See the <InlineLink href="/terms">Terms</InlineLink> and{" "}
          <InlineLink href="/privacy">Privacy Policy</InlineLink>.
        </span>
      </div>

      {signedIn && myPosts.length > 0 && (
        <YourCommunityPosts
          summary={myPostsSummary}
          onOpen={() => setReceiptsOpen(true)}
        />
      )}

      {loading && items.length === 0 ? (
        <SkeletonGrid />
      ) : error && items.length === 0 ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center rounded-2xl border border-red-500/25 bg-red-500/[0.04] px-6 py-14 text-center"
        >
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-white">
          Couldn&apos;t load Community photos
          </h2>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{error}</p>
          <Button type="button" className="mt-5" onClick={retry} disabled={loading}>
            <RefreshCw className="h-4 w-4" />
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
            <ImageIcon className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-white">
            No Community photos yet — be the first
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
            Enhance a photo with 8image, press Finalize in the editor, then choose “Share
            with Community” on an eligible result. Once an admin approves it, your before,
            raw 8K and final edit appear here for everyone to view and download.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {signedIn ? (
              <>
                <Button type="button" onClick={() => navigate("/")}>
                  <Sparkles className="h-4 w-4" />
                  Enhance a photo
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate("/history")}
                >
                  Go to My photos
                </Button>
              </>
            ) : (
              <>
                <Button type="button" onClick={() => navigate("/signup")}>
                  Sign up free
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate("/login")}
                >
                  Sign in
                </Button>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={retry}
                disabled={loading}
              >
                Retry
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="font-display text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Community photos
            </h2>
            <p className="text-xs text-muted-foreground">
              {total > items.length
                ? `Showing ${items.length} of ${total} Community ${
                    total === 1 ? "photo" : "photos"
                  }`
                : `${total || items.length} Community ${
                    (total || items.length) === 1 ? "photo" : "photos"
                  }`}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 2xl:grid-cols-3">
            {items.map((entry, index) => (
              <ShowcaseCard
                key={entry.id || index}
                entry={entry}
                index={index}
                onOpen={setSelectedIndex}
                onReport={openReport}
                onDownload={openUsePrompt}
              />
            ))}
          </div>

          {hasMore && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={loadMore}
                disabled={loadingMore || loading}
                className="min-h-11 px-5"
              >
                {loadingMore ? (
                  <InlineProgress active estimateMs={1800} />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                {loadingMore ? "Loading more…" : "Load more photos"}
              </Button>
            </div>
          )}

          <section className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card/50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Have an 8image result you want to share with the Community?
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                Press{" "}
                <span className="font-medium text-orange-300">
                  Finalize
                </span>{" "}
                in the editor, then choose “Share with Community” on any eligible paid
                result. Every approved submission earns
                0.25 Community credit — four approvals add 1 free token. Only submit
                photos you own or have the rights to; Community posts are public and
                anyone can download and reuse them permanently.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => navigate(signedIn ? "/history" : "/signup")}
            >
              {signedIn ? "Go to My photos" : "Start free"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </section>
        </>
      )}

      {selectedIndex !== null && viewerEntries[selectedIndex] && (
        <BeforeAfterViewer
          entries={viewerEntries}
          index={selectedIndex}
          onIndexChange={setSelectedIndex}
          onClose={closeViewer}
          showDownloads
          onDownloadClick={handleViewerDownload}
          downloadTestIds={{
            original: "showcase-download-original",
            raw: "showcase-download-raw",
            edited: "showcase-download-edited",
          }}
        />
      )}

      <CommunityUsePrompt entry={usePromptEntry} onClose={closeUsePrompt} />

      <Modal
        open={receiptsOpen}
        onClose={() => setReceiptsOpen(false)}
        title="Your Community receipts"
        subtitle="Download counts and optional use notes from your Community posts."
        className="w-full max-w-2xl"
        bodyClassName="space-y-4"
      >
        <CommunityReceipts
          posts={myPosts}
          onClose={() => setReceiptsOpen(false)}
        />
      </Modal>

      <Modal
        open={!!reportTarget}
        onClose={reportSubmitting ? undefined : closeReport}
        title="Report this Community image"
        subtitle={
          reportTarget
            ? `Tell us what's wrong with ${
                (reportTarget.display_name || "").trim() || "this image"
              }. Reports are reviewed by a moderator.`
            : ""
        }
      >
        {reportTarget && reportDone ? (
          <div className="space-y-4">
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] px-3.5 py-3 text-sm text-emerald-200"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="font-medium">Report submitted</p>
                <p className="mt-0.5 text-xs leading-relaxed text-emerald-200/75">
                  Thanks — our team will review this image. You can close this window.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="button" onClick={closeReport} className="min-h-11 sm:min-h-9">
                Close
              </Button>
            </div>
          </div>
        ) : reportTarget ? (
          <form onSubmit={submitReport} className="space-y-4">
            {reportError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{reportError}</span>
              </div>
            )}
            <fieldset>
              <legend className="text-xs font-medium text-muted-foreground">
                Reason
              </legend>
              <div className="mt-2 space-y-1.5">
                {REPORT_REASONS.map((option) => (
                  <label
                    key={option.value}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors",
                      reportReason === option.value
                        ? "border-orange-500/60 bg-orange-500/10 text-white"
                        : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40"
                    )}
                  >
                    <input
                      type="radio"
                      name="showcase-report-reason"
                      value={option.value}
                      checked={reportReason === option.value}
                      onChange={(e) => setReportReason(e.target.value)}
                      disabled={reportSubmitting}
                      className="h-4 w-4 accent-orange-500"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>
                  Details{" "}
                  <span className="font-normal text-muted-foreground/60">(optional)</span>
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground/70">
                  {reportDetails.length}/500
                </span>
              </span>
              <textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value.slice(0, 500))}
                maxLength={500}
                rows={4}
                disabled={reportSubmitting}
                placeholder="Add any details that help us review this report."
                className="mt-1.5 w-full resize-y rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
              />
            </label>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={closeReport}
                disabled={reportSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={reportSubmitting} className="min-h-11 sm:min-h-9">
                {reportSubmitting ? (
                  <InlineProgress active estimateMs={1800} />
                ) : (
                  <Flag className="h-4 w-4" />
                )}
                {reportSubmitting ? "Submitting…" : "Submit report"}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
