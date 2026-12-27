import { useCallback, useEffect, useState } from "react";
import {
  Download,
  Loader2,
  AlertCircle,
  RefreshCw,
  Stamp,
  X,
  Maximize2,
  Image as ImageIcon,
  History as HistoryIcon,
  Sparkles,
  ShieldCheck,
  Gift,
  Coins,
  Trash2,
  Clock,
  CheckCircle2,
  EyeOff,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ShowcaseSubmitModal from "@/components/ShowcaseSubmitModal";
import ShowcaseCreditBadge from "@/components/ShowcaseCreditBadge";
import { api, navigate, formatDateTime, formatDuration } from "@/lib/api";
import { renderEditedCanvas } from "@/lib/editor";
import {
  canvasToBlob,
  downloadBlob,
  editorEditFromSaved,
  fetchGenerationBytes,
  loadImageFromBlob,
} from "@/lib/media";
import { cn } from "@/lib/utils";

function modeMeta(mode) {
  if (mode === "free") {
    return { label: "Free trial", icon: Gift, className: "border-orange-500/30 bg-orange-500/10 text-orange-300" };
  }
  if (mode === "paid") {
    return { label: "Paid token", icon: Coins, className: "border-border bg-black/40 text-foreground" };
  }
  return { label: "Admin", icon: ShieldCheck, className: "border-border bg-black/40 text-foreground" };
}

function showcasePillMeta(status) {
  if (status === "pending") {
    return {
      label: "Showcase: pending review",
      icon: Clock,
      className: "border-amber-500/35 bg-amber-500/10 text-amber-300",
    };
  }
  if (status === "published") {
    return {
      label: "Showcase: published",
      icon: CheckCircle2,
      className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (status === "unpublished") {
    return {
      label: "Showcase: unpublished",
      icon: EyeOff,
      className: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300",
    };
  }
  return null;
}

function StatusPlaceholder({ item, failedToLoad = false }) {
  if (item.status === "processing") {
    return (
      <div className="flex flex-col items-center gap-2.5 px-4 text-center text-xs text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
        Rendering 8K result…
      </div>
    );
  }
  if (item.status === "failed") {
    return (
      <div className="flex flex-col items-center gap-2 px-5 text-center text-xs text-red-300">
        <AlertCircle className="h-6 w-6" />
        <span>Generation failed</span>
      </div>
    );
  }
  if (item.status === "success" && (failedToLoad || item.file_expired)) {
    return (
      <div className="flex flex-col items-center gap-2 px-5 text-center text-xs text-muted-foreground">
        <ImageIcon className="h-6 w-6 opacity-60" />
        {item.file_expired
          ? "Expired — images are kept for 14 days"
          : "No longer available at Kie.ai"}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-2 px-5 text-center text-xs text-muted-foreground">
      <ImageIcon className="h-6 w-6 opacity-60" />
      {"Image unavailable"}
    </div>
  );
}

function SavedEditRow({ item, edit, thumbUrl, onDeleted, onError }) {
  const [preview, setPreview] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!thumbUrl) return undefined;
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = renderEditedCanvas(img, editorEditFromSaved(edit), 240);
        setPreview(canvas.toDataURL("image/jpeg", 0.82));
      } catch {
        setPreview(null);
      }
    };
    img.onerror = () => {
      if (!cancelled) setPreview(null);
    };
    img.src = thumbUrl;
    return () => {
      cancelled = true;
    };
  }, [thumbUrl, edit]);

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const bytes = await fetchGenerationBytes(item);
      const img = await loadImageFromBlob(bytes);
      const canvas = renderEditedCanvas(img, editorEditFromSaved(edit), null);
      const blob = await canvasToBlob(canvas, "image/png");
      const base = (item.original_filename || "image").replace(/\.[^.]+$/, "");
      downloadBlob(
        blob,
        `${base}-8image-${edit.preset_id || "edit"}-${edit.out_w}x${edit.out_h}.png`
      );
    } catch (err) {
      onError(err.message || "Could not download this saved edit.");
    } finally {
      setDownloading(false);
    }
  };

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await api(`/api/generations/${item.id}/edits/${edit.id}`, { method: "DELETE" });
      onDeleted(edit.id);
    } catch (err) {
      onError(err.message || "Could not delete this saved edit.");
      setDeleting(false);
    }
  };

  return (
    <div className="flex items-center gap-2 rounded-xl border border-border/50 bg-black/30 p-1.5">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black/60">
        {preview ? (
          <img src={preview} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImageIcon className="h-4 w-4 text-muted-foreground/50" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-medium text-foreground">{edit.label}</p>
        <p className="text-[10px] text-muted-foreground">
          {edit.out_w}×{edit.out_h} px
          {edit.rotation ? ` · ${Math.round(edit.rotation)}°` : ""}
        </p>
      </div>
      <button
        type="button"
        onClick={download}
        disabled={downloading || deleting}
        title={`Download ${edit.label}`}
        aria-label={`Download ${edit.label}`}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-black/40 text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-orange-400 disabled:opacity-50"
      >
        {downloading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Download className="h-3.5 w-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={remove}
        disabled={downloading || deleting}
        title={`Delete ${edit.label}`}
        aria-label={`Delete ${edit.label}`}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-black/40 text-muted-foreground transition-colors hover:border-red-500/50 hover:text-red-400 disabled:opacity-50"
      >
        {deleting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Trash2 className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}

export default function HistoryPage({ config, user, refreshUser }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState(null);
  const [brokenIds, setBrokenIds] = useState({});
  const [thumbRetries, setThumbRetries] = useState({});
  const [downloadingId, setDownloadingId] = useState(null);
  const [showcaseTarget, setShowcaseTarget] = useState(null);
  const [fetchedUser, setFetchedUser] = useState(null);
  const [userOverride, setUserOverride] = useState(null);

  const showcaseUser = userOverride || user || fetchedUser;

  // The parent normally passes `user`; fall back to fetching it once when the
  // page is rendered without that prop (backward compatible).
  useEffect(() => {
    if (user !== undefined) return undefined;
    let cancelled = false;
    api("/api/auth/me")
      .then((data) => {
        if (!cancelled) setFetchedUser(data?.user || null);
      })
      .catch(() => {
        // Credit banner simply stays hidden if the user payload is unavailable.
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once the parent supplies a fresh user prop, drop the local override.
  useEffect(() => {
    setUserOverride(null);
  }, [user]);

  const load = async (offset = 0, append = false, { silent = false } = {}) => {
    if (!silent) {
      if (append) setLoadingMore(true);
      else setLoading(true);
    }
    try {
      const data = await api(`/api/history?limit=24&offset=${offset}`);
      setItems((prev) => (append ? [...prev, ...data.items] : data.items));
      if (!append) {
        setBrokenIds({});
        setThumbRetries({});
      }
      setTotal(data.total);
      setHasMore(data.has_more);
      setError("");
    } catch (err) {
      if (!silent) setError(err.message || "Could not load your history.");
    } finally {
      if (!silent) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasProcessing = items.some((i) => i.status === "processing");
  useEffect(() => {
    if (!hasProcessing) return undefined;
    const id = setInterval(() => load(0, false, { silent: true }), 4000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasProcessing]);

  useEffect(() => {
    if (!lightbox) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setLightbox(null);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [lightbox]);

  const retentionDays = config?.historyRetentionDays ?? 14;

  const previewSrc = (item) => {
    if (!item) return "";
    if (item.thumb_url) {
      return thumbRetries[item.id] ? `${item.thumb_url}?generate=1` : item.thumb_url;
    }
    return item.file_url || "";
  };

  const reportError = (message) => {
    setError(message || "Something went wrong.");
    if (/expired|no longer available/i.test(message || "")) load(0);
  };

  const handleThumbError = (item) => {
    if (item.thumb_url && !thumbRetries[item.id]) {
      setThumbRetries((prev) => ({ ...prev, [item.id]: true }));
      return;
    }
    setBrokenIds((prev) => ({ ...prev, [item.id]: true }));
  };

  const handleEditDeleted = (genId, editId) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === genId
          ? { ...item, edits: (item.edits || []).filter((edit) => edit.id !== editId) }
          : item
      )
    );
  };

  const openShowcaseModal = (item) => {
    if (!item?.showcase?.eligible) return;
    setLightbox(null);
    setShowcaseTarget(item);
  };

  const closeShowcaseModal = useCallback(() => setShowcaseTarget(null), []);

  const handleShowcaseSubmitted = (data) => {
    const entry = data?.entry;
    const entryId = entry?.id || null;
    const status = entry?.status || "pending";
    const genId = entry?.generation_id || showcaseTarget?.id || null;
    const applyShowcaseUpdate = (item) =>
      item && item.id === genId
        ? {
            ...item,
            showcase: {
              ...(item.showcase || {}),
              eligible: false,
              status,
              entry_id: entryId || item.showcase?.entry_id || null,
              reason: "already_submitted",
            },
          }
        : item;
    if (genId) {
      setItems((prev) => prev.map(applyShowcaseUpdate));
      setLightbox((prev) => (prev ? applyShowcaseUpdate(prev) : prev));
    }
    if (data?.user) {
      setUserOverride(data.user);
      if (typeof refreshUser === "function") {
        Promise.resolve(refreshUser(data.user)).catch(() => {});
      }
    }
  };

  const lightboxShowcase = lightbox ? showcasePillMeta(lightbox.showcase?.status) : null;
  const LightboxShowcaseIcon = lightboxShowcase?.icon;

  const downloadItem = async (item) => {
    if (!item?.download_url || downloadingId) return;
    setDownloadingId(item.id);
    try {
      // Use the direct-CDN helper; for watermarked results this proxies
      // through /file and applies the watermark on the fly.
      const blob = await fetchGenerationBytes(item);
      const base = (item.original_filename || "8image").replace(/\.[^.]+$/, "");
      downloadBlob(blob, `${base}-8image-${item.id.slice(0, 8)}.png`);
    } catch (err) {
      reportError(err.message || "Could not download this image.");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeading
        eyebrow="Library"
        title="Your history"
        description={
          <>
            {total > 0
              ? `${total} generation${total === 1 ? "" : "s"} in your library.`
              : "Every enhancement you create lands here."}{" "}
            Paid and admin results keep the full-resolution original and 8K PNG on 8image for{" "}
            {retentionDays} days (free trial results are not stored at full resolution).
            Submit an eligible paid result to the public showcase while its files are still
            available — approved entries are kept permanently. Saved edits store crop/rotation
            settings so you can export them again. Download anything you want to keep within{" "}
            {retentionDays} days.
          </>
        }
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => load(0)}
            disabled={loading}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      <ShowcaseCreditBadge user={showcaseUser} />

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => load(0)}>
            Retry
          </Button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-2xl border border-border bg-card/60"
            >
              <div className="aspect-[4/3] animate-pulse bg-white/[0.04]" />
              <div className="space-y-2 p-3.5">
                <div className="h-3 w-24 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-3 w-32 animate-pulse rounded bg-white/[0.04]" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 && !loading ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
            <HistoryIcon className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-white">
            No enhancements yet
          </h2>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            Upload a phone photo and enhance it to 8K. Results appear here for {retentionDays}{" "}
            days so you can view and download them — save anything you want to keep.
          </p>
          <Button type="button" className="mt-5" onClick={() => navigate("/")}>
            <Sparkles className="h-4 w-4" />
            Enhance a photo
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => {
              const meta = modeMeta(item.mode);
              const ModeIcon = meta.icon;
              const showcaseStatus = showcasePillMeta(item.showcase?.status);
              const ShowcaseStatusIcon = showcaseStatus?.icon;
              return (
                <Card
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-2xl"
                >
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-black/60">
                    {item.file_available && !brokenIds[item.id] && previewSrc(item) ? (
                      <>
                        <img
                          src={previewSrc(item)}
                          alt="Enhanced 8K result preview"
                          loading="lazy"
                          onError={() => handleThumbError(item)}
                          onClick={() => setLightbox(item)}
                          className="h-full w-full cursor-zoom-in object-contain"
                        />
                        {thumbRetries[item.id] && !brokenIds[item.id] && (
                          <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] text-muted-foreground">
                            <Loader2 className="h-3 w-3 animate-spin" /> Building preview
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setLightbox(item)}
                          aria-label="Maximize image"
                          title="Maximize"
                          className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-orange-500/60 hover:text-orange-400"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                        <span
                          className={cn(
                            "absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm",
                            item.watermark
                              ? "border-orange-500/40 bg-black/70 text-orange-300"
                              : "border-emerald-500/30 bg-black/70 text-emerald-300"
                          )}
                        >
                          {item.watermark ? (
                            <>
                              <Stamp className="h-3 w-3" /> Watermarked
                            </>
                          ) : (
                            "No watermark"
                          )}
                        </span>
                      </>
                    ) : (
                      <StatusPlaceholder item={item} failedToLoad={!!brokenIds[item.id]} />
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                          meta.className
                        )}
                      >
                        <ModeIcon className="h-3 w-3" />
                        {meta.label}
                      </span>
                      {item.status === "success" && item.duration_seconds != null && (
                        <span className="text-[10px] text-muted-foreground">
                          {formatDuration(item.duration_seconds)}
                        </span>
                      )}
                      {item.status === "success" && item.expires_at && item.file_available && (
                        <span
                          className="text-[10px] text-muted-foreground"
                          title={`Available until ${formatDateTime(item.expires_at)}`}
                        >
                          expires {formatDateTime(item.expires_at)}
                        </span>
                      )}
                      {item.refunded && (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/5 px-2 py-0.5 text-[10px] text-emerald-300">
                          {item.mode === "free" ? "Free credit restored" : "Token refunded"}
                        </span>
                      )}
                      {showcaseStatus && ShowcaseStatusIcon && (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                            showcaseStatus.className
                          )}
                        >
                          <ShowcaseStatusIcon className="h-3 w-3" />
                          {showcaseStatus.label}
                        </span>
                      )}
                    </div>

                    {item.status === "failed" && item.error && (
                      <p className="line-clamp-3 text-[11px] leading-relaxed text-red-300/85">
                        {item.error}
                      </p>
                    )}
                    {item.status === "success" && item.original_filename && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.original_filename}
                      </p>
                    )}

                    {item.edits?.length > 0 && (
                      <div className="space-y-1.5 border-t border-border/50 pt-2">
                        <p className="font-display text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Saved edits ({item.edits.length})
                        </p>
                        {item.edits.map((edit) => (
                          <SavedEditRow
                            key={edit.id}
                            item={item}
                            edit={edit}
                            thumbUrl={previewSrc(item)}
                            onDeleted={(editId) => handleEditDeleted(item.id, editId)}
                            onError={reportError}
                          />
                        ))}
                      </div>
                    )}

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-muted-foreground">
                        {formatDateTime(item.created_at)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.showcase?.eligible && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openShowcaseModal(item);
                            }}
                            title="Submit this result to the public showcase"
                            className="border-orange-500/40 bg-orange-500/10 text-orange-300 hover:border-orange-400 hover:bg-orange-500/20 hover:text-orange-200"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Add to showcase
                          </Button>
                        )}
                        {item.file_available ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => downloadItem(item)}
                            disabled={downloadingId === item.id}
                          >
                            {downloadingId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            {downloadingId === item.id ? "Preparing…" : "Download PNG"}
                          </Button>
                        ) : (
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60">
                            {item.status === "processing"
                              ? "In progress"
                              : item.file_expired
                              ? "Expired"
                              : "No file"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => load(items.length, true)}
                disabled={loadingMore}
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                Load more
              </Button>
            </div>
          )}
        </>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close image preview"
            className="absolute right-3 top-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white transition-colors hover:border-orange-500/60 hover:text-orange-400 sm:right-5 sm:top-5"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            className="flex max-h-full w-full max-w-5xl flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={previewSrc(lightbox)}
              alt="Enhanced 8K result preview"
              onError={() => handleThumbError(lightbox)}
              className="max-h-[80vh] w-auto max-w-full rounded-lg object-contain shadow-2xl"
            />
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Stamp className="h-3.5 w-3.5 text-orange-400" />
                {lightbox.watermark ? "Watermarked" : "No watermark"}
              </span>
              {lightboxShowcase && LightboxShowcaseIcon && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium",
                    lightboxShowcase.className
                  )}
                >
                  <LightboxShowcaseIcon className="h-3 w-3" />
                  {lightboxShowcase.label}
                </span>
              )}
              <span>{formatDateTime(lightbox.created_at)}</span>
              <span className="text-[10px] text-muted-foreground/70">
                Preview — download for the full-resolution PNG
              </span>
              {lightbox.showcase?.eligible && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openShowcaseModal(lightbox);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 font-medium text-orange-300 transition-colors hover:bg-orange-500/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Add to showcase
                </button>
              )}
              <button
                type="button"
                onClick={() => downloadItem(lightbox)}
                disabled={downloadingId === lightbox.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 font-medium text-orange-300 transition-colors hover:bg-orange-500/20"
              >
                {downloadingId === lightbox.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {downloadingId === lightbox.id ? "Preparing…" : "Download PNG"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShowcaseSubmitModal
        open={!!showcaseTarget}
        generation={showcaseTarget}
        onClose={closeShowcaseModal}
        onSubmitted={handleShowcaseSubmitted}
      />
    </div>
  );
}
