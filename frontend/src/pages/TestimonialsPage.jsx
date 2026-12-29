import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Download,
  Flag,
  Image as ImageIcon,
  Info,
  Maximize2,
  Pencil,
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
  beforeAfterItemFromEntry,
} from "@/components/BeforeAfterViewer";
import { ImageEditor } from "@/components/ImageEditor";
import { LoadingImage } from "@/components/LoadingImage";
import { InlineProgress } from "@/components/ProgressBar";
import { api, apiBlob, formatBytes, navigate } from "@/lib/api";
import { defaultEdit } from "@/lib/editor";
import { loadImageFromBlob } from "@/lib/media";
import {
  brandingPrefillFromUser,
  defaultBrandingConfig,
} from "@/lib/branding";
import {
  normalizeWatermarkConfig,
} from "@/lib/watermark";
import { cn } from "@/lib/utils";

const PUBLIC_LABEL = "Customer result";
const PAGE_SIZE = 24;
const REPORT_REASONS = [
  { value: "copyright", label: "Copyright or trademark" },
  { value: "privacy", label: "Privacy or personal safety" },
  { value: "other", label: "Other concern" },
];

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
  onEditingMode,
  editingBusy = false,
}) {
  const before = entry.before || {};
  const after = entry.after || {};
  // Larger display derivatives for the bigger gallery cards.
  const afterThumb = after.display_url || after.thumb_url || "";
  const beforeThumb = before.display_url || before.thumb_url || "";
  const name = (entry.display_name || "").trim();
  const caption = (entry.caption || "").trim();
  const title = name || PUBLIC_LABEL;

  const dimensionMeta = (media) => {
    const parts = [];
    if (media.width && media.height) parts.push(`${media.width}×${media.height}`);
    if (media.bytes) parts.push(formatBytes(media.bytes));
    return parts.join(" · ");
  };
  const originalMeta = dimensionMeta(before);
  const afterMeta = dimensionMeta(after);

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
              alt={`After preview: ${title}`}
              loading="lazy"
              className="absolute inset-0 h-full w-full"
              imgClassName="h-full w-full object-contain group-hover:scale-[1.02]"
              onError={(e) => fallbackImage(e, after.thumb_url)}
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
            After · preview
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
          {name && (
            <p className="truncate font-display text-sm font-semibold text-white">
              {name}
            </p>
          )}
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
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          <a
            href={before.download_url}
            download
            onClick={(e) => e.stopPropagation()}
            title={
              originalMeta
                ? `Download the original photo · ${originalMeta}`
                : "Download the original photo"
            }
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-black/40 px-2.5 text-[11px] font-medium text-foreground transition-colors hover:border-orange-500/50 hover:text-orange-300 sm:h-9"
          >
            <Download className="h-3.5 w-3.5" />
            Download Original
          </a>
          <a
            href={after.download_url}
            download
            onClick={(e) => e.stopPropagation()}
            title={
              afterMeta
                ? `Download the full-resolution 8K PNG · ${afterMeta}`
                : "Download the full-resolution 8K PNG"
            }
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-orange-500 px-2.5 text-[11px] font-semibold text-black transition-colors hover:bg-orange-400 sm:h-9"
          >
            <Download className="h-3.5 w-3.5" />
            Download 8K
          </a>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEditingMode?.(entry);
            }}
            disabled={editingBusy}
            title="Open editing mode — crop, adjust and brand this public gallery image"
            className="col-span-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-black/40 px-2.5 text-[11px] font-medium text-foreground transition-colors hover:border-orange-500/50 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 disabled:cursor-wait disabled:opacity-60 sm:col-span-1 sm:h-9"
          >
            {editingBusy ? (
              <InlineProgress active estimateMs={2200} />
            ) : (
              <Pencil className="h-3.5 w-3.5" />
            )}
            Editing mode
          </button>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReport?.(entry);
          }}
          aria-label={`Report public gallery image: ${title}`}
          className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-lg px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50 sm:min-h-8"
        >
          <Flag className="h-3.5 w-3.5" />
          Report
        </button>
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
            <span className="sr-only">Loading public gallery entries…</span>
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

export default function TestimonialsPage({ user, auth, refreshUser } = {}) {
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
  const [editingTarget, setEditingTarget] = useState(null);
  const [editingOpeningId, setEditingOpeningId] = useState(null);
  const [editingApplying, setEditingApplying] = useState(false);
  const [editingProgress, setEditingProgress] = useState(null);
  const [editingError, setEditingError] = useState("");
  const [editingOpenError, setEditingOpenError] = useState("");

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
        setError(err?.message || "Could not load the public gallery.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // Keep the tab title / meta description relevant while on the public gallery page.
  useEffect(() => {
    const prevTitle = document.title;
    const meta = document.querySelector('meta[name="description"]');
    const prevDescription = meta?.getAttribute("content");
    document.title = "Public gallery — Real 8image before & after results";
    meta?.setAttribute(
      "content",
      "Browse real before-and-after results generated with 8image. Every public gallery entry is public: download the original photo and the full-resolution 8K PNG free, or edit and brand your own copy, no login, use commercially with no attribution."
    );
    return () => {
      document.title = prevTitle;
      if (meta && prevDescription !== null) {
        meta.setAttribute("content", prevDescription);
      }
    };
  }, []);

  const viewerEntries = useMemo(
    () => items.map(beforeAfterItemFromEntry).filter(Boolean),
    [items]
  );
  const closeViewer = useCallback(() => setSelectedIndex(null), []);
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
      setError(err?.message || "Could not load more public gallery entries.");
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

  const currentUser = user || auth?.user || null;
  const signedIn = !!currentUser;

  const openEditingMode = async (entry) => {
    if (!entry || editingOpeningId) return;
    setEditingOpeningId(entry.id);
    setEditingOpenError("");
    try {
      // Use the fast display derivative for interactive previews, but keep the
      // true full-resolution 8K dimensions. The server always renders the
      // download from the clean 8K master, so the public gallery stays untouched.
      const src = entry.after?.display_url || entry.after?.download_url || "";
      if (!src) throw new Error("This public gallery image is unavailable.");
      const response = await fetch(src, {
        credentials: "same-origin",
        headers: { Accept: "image/*" },
      });
      if (!response.ok) throw new Error("Could not load this public gallery image.");
      const blob = await response.blob();
      const image = await loadImageFromBlob(blob);
      const fullWidth = Math.max(
        1,
        Math.round(Number(entry.after?.width) || image.naturalWidth)
      );
      const fullHeight = Math.max(
        1,
        Math.round(Number(entry.after?.height) || image.naturalHeight)
      );
      const base = defaultEdit(fullWidth, fullHeight);
      // Editing mode on the public gallery always starts fresh for this image;
      // branding settings are prefilled from the signed-in user's last profile
      // (or image.8thfloorhq.com defaults) but only added when they choose to.
      const wm = currentUser
        ? brandingPrefillFromUser(currentUser, { enabled: false })
        : defaultBrandingConfig();
      setEditingTarget({
        entry,
        image,
        sourceWidth: fullWidth,
        sourceHeight: fullHeight,
        value: {
          ...base,
          watermark: wm,
        },
      });
      setEditingError("");
    } catch (err) {
      setEditingOpenError(err?.message || "Could not load this public gallery image.");
    } finally {
      setEditingOpeningId(null);
    }
  };

  const downloadPublicEdit = async (nextEdit) => {
    if (!editingTarget?.entry || editingApplying) return;
    const startedAt = Date.now();
    setEditingApplying(true);
    setEditingError("");
    setEditingProgress({
      phase: "preparing",
      loaded: 0,
      total: 0,
      startedAt,
      estimateMs: 7500,
    });
    try {
      const cfg = normalizeWatermarkConfig({
        ...(nextEdit?.watermark || {}),
        case: "original",
        logo: !!(nextEdit?.watermark?.logo && nextEdit?.watermark?.enabled),
        enabled: !!nextEdit?.watermark?.enabled,
        crop: null,
      });
      const edit = {
        crop: nextEdit?.crop,
        rotation: Number(nextEdit?.rotation || 0),
        zoom: Math.max(1, Number(nextEdit?.zoom || 1)),
        tilt: Number(nextEdit?.tilt || 0),
        out_w: Math.max(1, Math.round(nextEdit?.outW || editingTarget.sourceWidth)),
        out_h: Math.max(1, Math.round(nextEdit?.outH || editingTarget.sourceHeight)),
        preset_id: nextEdit?.presetId || "original",
        export_mode: nextEdit?.exportMode || "max",
        label: nextEdit?.label || "Edited",
        watermark: cfg,
      };
      const body = {
        config: cfg,
        edit,
        format: "png",
      };
      if (nextEdit?.logoPngBase64) body.logo_png_base64 = nextEdit.logoPngBase64;
      const { blob, filename } = await apiBlob(
        `/api/showcase/${editingTarget.entry.id}/marketing-copy`,
        {
          method: "POST",
          body,
          onProgress: ({ loaded, total }) => {
            setEditingProgress((prev) => ({
              phase: "downloading",
              loaded: Number(loaded) || 0,
              total: Number(total) || 0,
              startedAt: prev?.startedAt || startedAt,
            }));
          },
        }
      );
      setEditingProgress((prev) => ({
        phase: "finishing",
        loaded: Number(prev?.loaded) || blob.size || 0,
        total: Number(prev?.total) || blob.size || 0,
        startedAt: prev?.startedAt || startedAt,
      }));
      const finalName =
        filename || `8image-edited-${String(editingTarget.entry.id).slice(0, 8)}.png`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = finalName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      return {
        filename: finalName,
        size: blob.size,
        width: edit.out_w,
        height: edit.out_h,
      };
    } catch (err) {
      throw new Error(
        err?.message || "Could not create the edited image. Please try again."
      );
    } finally {
      setEditingApplying(false);
      setEditingProgress(null);
    }
  };

  const openViewerEditingMode = () => {
    if (selectedIndex === null) return;
    const entry = items[selectedIndex];
    closeViewer();
    if (entry) openEditingMode(entry);
  };

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeading
        eyebrow="Public gallery"
        title="Public gallery — real before & after results"
        description="Before-and-after enhancements created with 8image and shared publicly by their owners. Every entry is public — anyone can download the original and full-resolution 8K free, or open Editing mode to crop, adjust and brand their own copy, with no login, and use it commercially with no attribution."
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
          Images on this page are downscaled previews for fast loading — full 8K resolution is
          download-only.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Public by design: every public gallery entry is visible to everyone.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <Download className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Both full-resolution files are free to download — no login needed.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <Stamp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Open Editing mode on any entry to crop, adjust and brand your own copy — free, no login.
        </span>
        <span className="inline-flex items-start gap-1.5 sm:items-center">
          <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400 sm:mt-0" />
          Use them for any purpose, including commercially, with no attribution.
        </span>
        <span className="text-orange-100/65">
          See the <InlineLink href="/terms">Terms</InlineLink> and{" "}
          <InlineLink href="/privacy">Privacy Policy</InlineLink>.
        </span>
      </div>

      {editingOpenError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{editingOpenError}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setEditingOpenError("")}
          >
            Dismiss
          </Button>
        </div>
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
          Couldn&apos;t load the public gallery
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
            No public gallery entries yet — be the first
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
            Enhance a photo with 8image, then choose “Submit to public gallery” on an
            eligible result in your History. Once an admin approves it, your
            before/after appears here for everyone to view and download.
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
                  Go to History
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
              Public gallery entries
            </h2>
            <p className="text-xs text-muted-foreground">
              {total > items.length
                ? `Showing ${items.length} of ${total} public gallery ${
                    total === 1 ? "entry" : "entries"
                  }`
                : `${total || items.length} public gallery ${
                    (total || items.length) === 1 ? "entry" : "entries"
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
                onEditingMode={openEditingMode}
                editingBusy={editingOpeningId === entry.id}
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
                {loadingMore ? "Loading more…" : "Load more results"}
              </Button>
            </div>
          )}

          <section className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card/50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Have an 8image result you want to share?
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                Open History and choose{" "}
                <span className="font-medium text-orange-300">
                  Submit to public gallery
                </span>{" "}
                on any eligible paid result. Every approved submission earns
                0.25 public gallery credit — four approvals add 1 free token. Only
                submit photos you own or have the rights to; public gallery entries
                are public and anyone can download and reuse them permanently.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => navigate(signedIn ? "/history" : "/signup")}
            >
              {signedIn ? "Go to History" : "Start free"}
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
                  onEditingMode={openViewerEditingMode}
        />
      )}

      {editingTarget && (
        <ImageEditor
          open={!!editingTarget}
          image={editingTarget.image}
          value={editingTarget.value}
          sourceWidth={editingTarget.sourceWidth}
          sourceHeight={editingTarget.sourceHeight}
          allowBranding
          user={currentUser}
          signedIn={signedIn}
          onUserUpdated={refreshUser}
          title="Editing mode"
          subtitle={`Edit ${
            editingTarget.entry.display_name || "this public gallery image"
          } — full-resolution 8K (${editingTarget.sourceWidth} × ${editingTarget.sourceHeight} px). The preview is downscaled for speed; the downloaded PNG is rendered from the full-resolution 8K image and never changes the public gallery.`}
          applyingLabel="Downloading edited PNG…"
          applyingProgressLabel="Preparing edited 8K PNG"
          applyingProgress={editingProgress}
          onDownload={downloadPublicEdit}
          onCancel={() => {
            if (editingApplying) return;
            setEditingTarget(null);
            setEditingError("");
          }}
          applying={editingApplying}
          errorMessage={editingError}
        />
      )}

      <Modal
        open={!!reportTarget}
        onClose={reportSubmitting ? undefined : closeReport}
        title="Report this public gallery image"
        subtitle={
          reportTarget
            ? `Tell us what's wrong with ${reportTarget.display_name || reportTarget.label || "this image"}. Reports are reviewed by a moderator.`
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
