import { useEffect, useRef, useState } from "react";
import {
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
  Clock,
  CheckCircle2,
  EyeOff,
  Pencil,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BeforeAfterViewer } from "@/components/BeforeAfterViewer";
import { ImageEditor } from "@/components/ImageEditor";
import { ActionHelp } from "@/components/PhotoActions";
import { downloadSavedPhoto, PrivatePhotoActions } from "@/components/PrivatePhotoActions";
import { DownloadSuccessModal } from "@/components/DownloadSuccessModal";
import { BusyProgress, InlineProgress } from "@/components/ProgressBar";
import { RenderProgress, readAverageRenderSeconds } from "@/components/RenderProgress";
import { Modal } from "@/components/Modal";
import { useRenderStatus, readPhotoData } from "@/lib/useRenderStatus";
import { saveCurrentPhoto } from "@/lib/useCommunitySubmission";
import ShowcaseCreditBadge from "@/components/ShowcaseCreditBadge";
import { api, withRequestTimeout, formatBytes, formatDateTime, formatDuration, navigate } from "@/lib/api";
import { defaultEdit, renderEditedCanvas } from "@/lib/editor";
import { ensureWatermarkFont, normalizeWatermarkConfig } from "@/lib/watermark";
import { loadImageFromUrl, profileLogoUrl } from "@/lib/branding";
import { useDialogA11y } from "@/lib/dialogA11y";
import {
  editorEditFromSaved,
  downloadBlob,
  fetchGenerationBytes,
  generationPreviewUrl,
  fetchGenerationPreviewBytes,
  loadImageFromBlob,
} from "@/lib/media";
import { cn } from "@/lib/utils";

function modeMeta(mode) {
  if (mode === "free") {
    return {
      label: "Free trial",
      icon: Gift,
      className: "border-orange-500/30 bg-orange-500/10 text-orange-300",
    };
  }
  if (mode === "paid") {
    return {
      label: "Paid token",
      icon: Coins,
      className: "border-border bg-black/40 text-foreground",
    };
  }
  return {
    label: "Admin",
    icon: ShieldCheck,
    className: "border-border bg-black/40 text-foreground",
  };
}

function publicGalleryPillMeta(status) {
  if (status === "pending") {
    return {
      label: "Community: pending review",
      icon: Clock,
      className: "border-amber-500/35 bg-amber-500/10 text-amber-300",
    };
  }
  if (status === "published") {
    return {
      label: "Community: published",
      icon: CheckCircle2,
      className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (status === "unpublished") {
    return {
      label: "Community: unpublished",
      icon: EyeOff,
      className: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300",
    };
  }
  return null;
}

function latestEdit(item) {
  if (!Array.isArray(item?.edits) || !item.edits.length) return null;
  return item.edits[item.edits.length - 1];
}

// Eligibility and update rights come from the server. An unsaved version can
// enter the consent screen but isn't finalized until the owner confirms.
function showcaseActionFor(item) {
  if (!item || item.mode === "free") return null;
  const info = item.showcase || {};
  if (info.entry_id && info.can_update) {
    return { update: true, label: "Update Community post" };
  }
  if (info.eligible && !info.status) {
    return { update: false, label: "Share with Community" };
  }
  return null;
}

function mergeSubmission(item, job) {
  if (!job || job.generation.id !== item.id) return item;
  const entry = job.entry;
  const version = latestEdit(item);
  const oldVersion = latestEdit(job.generation);
  const applyEdit = job.saved && (!version || version.revision === oldVersion?.revision);
  if (!entry && !applyEdit) return item;
  return {
    ...item,
    ...(applyEdit ? { edits: [job.edit] } : {}),
    ...(entry && {
      showcase: {
        ...item.showcase,
        eligible: false,
        status: entry.status,
        entry_id: entry.id,
        can_update: true,
        reason: "already_submitted",
        display_name: entry.submitted_name ?? job.displayName,
        caption: entry.submitted_caption ?? job.caption,
      },
    }),
  };
}

function buildEditPayload(next) {
  return {
    label: `${next.label || "Edited"}${next.watermark?.enabled ? " + branding" : ""}`,
    preset_id: next.presetId || "custom",
    rotation: Number(next.rotation || 0),
    zoom: Math.max(1, Number(next.zoom || 1)),
    pan_x: Number(next.panX || 0),
    pan_y: Number(next.panY || 0),
    tilt: Number(next.tilt || 0),
    tilt_side: Number(next.tiltSide || 0),
    crop: next.crop,
    export_mode: "max",
    out_w: Math.max(1, Math.round(next.outW)),
    out_h: Math.max(1, Math.round(next.outH)),
    watermark:
      next.watermark?.enabled ? normalizeWatermarkConfig(next.watermark) : null,
  };
}

function normalizeLocalEdit(next) {
  return {
    ...next,
    rotation: Number(next.rotation || 0),
    zoom: Math.max(1, Number(next.zoom || 1)),
    tilt: Number(next.tilt || 0),
    tiltSide: Number(next.tiltSide || 0),
    exportMode: "max",
    watermark: next.watermark ? normalizeWatermarkConfig(next.watermark) : null,
    finalized: !!next.finalized,
    finalizedAt: next.finalizedAt || next.finalized_at || null,
  };
}

function StatusPlaceholder({ item, failedToLoad = false, retentionDays = 14, onRetry }) {
  if (item.status === "processing") {
    return (
      <div className="w-full max-w-[240px] px-4">
        <RenderProgress
          compact
          startedAt={item.created_at || item.created_ts || null}
          averageSeconds={readAverageRenderSeconds()}
          label="Rendering 8K result"
        />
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
          ? `Expired — images are kept for ${retentionDays} days`
          : "Preview couldn’t load."}
        {!item.file_expired && (
          <Button type="button" className="min-h-11" size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry preview
          </Button>
        )}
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

/** Show the same edit on the card and in the larger preview. */
function HistoryPreview({ src, edit, logoImage, alt, onError, onClick, className }) {
  const [rendered, setRendered] = useState("");
  useEffect(() => {
    if (!src || !edit) {
      setRendered("");
      return undefined;
    }
    let cancelled = false;
    const saved = editorEditFromSaved(edit);
    const img = new window.Image();
    img.onload = async () => {
      if (cancelled) return;
      try {
        if (saved.watermark?.enabled) {
          await ensureWatermarkFont(saved.watermark.font, saved.watermark.weight);
        }
        if (cancelled) return;
        const canvas = renderEditedCanvas(
          img,
          saved,
          1100,
          saved.watermark?.enabled ? saved.watermark : null,
          { logoImage: saved.watermark?.logo ? logoImage : null }
        );
        setRendered(canvas.toDataURL("image/jpeg", 0.86));
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        if (!cancelled) setRendered("");
      }
    };
    img.onerror = () => {
      if (!cancelled) setRendered("");
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, edit, logoImage]);
  return (
    <img
      src={rendered || src}
      alt={alt}
      loading="lazy"
      onError={onError}
      onClick={onClick}
      className={className || "h-full w-full cursor-zoom-in object-contain"}
    />
  );
}

export default function HistoryPage({ config, user, refreshUser, accepted, sharing }) {
  // A replay of an already-completed upload may have edits. Load the server's
  // authoritative recipe before exposing any shortcuts for that photo.
  const [items, setItems] = useState(() => accepted?.generation.status === "processing"
    ? [accepted.generation] : []);
  const [trialOriginal, setTrialOriginal] = useState("");
  const [draftDownload, setDraftDownload] = useState(null);
  const [openingShare, setOpeningShare] = useState(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState(null);
  const [brokenIds, setBrokenIds] = useState({});
  const [activeDownload, setActiveDownload] = useState(null);
  const [failedDownloadId, setFailedDownloadId] = useState(null);
  const [appendFailed, setAppendFailed] = useState(false);
  const alertRef = useRef(null);
  const [fetchedUser, setFetchedUser] = useState(null);
  const [compareId, setCompareId] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState(null);
  const [editorLoadingId, setEditorLoadingId] = useState(null);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorApplying, setEditorApplying] = useState(false);
  const [editorProgress, setEditorProgress] = useState(null);
  const [savedNotice, setSavedNotice] = useState("");
  const [downloadSuccess, setDownloadSuccess] = useState(null);
  const [profileLogoImage, setProfileLogoImage] = useState(null);
  const availableRef = useRef(true);
  const listRequest = useRef(null);
  const mediaRequest = useRef(null);
  // Keep receipts for the lifetime of a list request, even if the user
  // dismisses the confirmation before the older response arrives.
  const submissionsDuringRead = useRef(null);
  const observedSubmission = useRef(sharing.job);
  // Serializes draft/finalize requests so a debounced draft save can never
  // land after a later finalize (which would clear finalized_at server-side).
  const editQueueRef = useRef(Promise.resolve());
  // Latest API edit per generation, readable synchronously after queue waits.
  const savedEditsRef = useRef({});
  const lightboxCloseRef = useRef(null);
  const lightboxDialogRef = useRef(null);
  const showcaseUser = user || fetchedUser;
  const isAdminUser = !!(user?.is_admin || showcaseUser?.is_admin);

  useEffect(() => {
    availableRef.current = true;
    return () => {
      availableRef.current = false;
      listRequest.current?.abort();
      mediaRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    const url = profileLogoUrl(user || fetchedUser);
    if (!url) {
      setProfileLogoImage(null);
      return undefined;
    }
    let cancelled = false;
    loadImageFromUrl(url)
      .then((img) => {
        if (!cancelled) setProfileLogoImage(img);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, fetchedUser]);

  useEffect(() => {
    if (user !== undefined) return undefined;
    let cancelled = false;
    api("/api/auth/me")
      .then((data) => {
        if (!cancelled) setFetchedUser(data?.user || null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!accepted?.trialFile) return;
    const url = URL.createObjectURL(accepted.trialFile);
    setTrialOriginal(url);
    return () => URL.revokeObjectURL(url);
  }, [accepted]);

  const load = async (offset = 0, append = false, { silent = false } = {}) => {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    const receipts = new Map();
    submissionsDuringRead.current = receipts;
    if (!silent) {
      if (append) setLoadingMore(true);
      else setLoading(true);
    }
    try {
      const data = await readPhotoData(`/api/history?limit=24&offset=${offset}`, request);
      if (!availableRef.current || listRequest.current !== request) return;
      if (!Array.isArray(data?.items)) throw new Error("Couldn’t load your photos. Please try again.");
      const incoming = data.items.map((item) => mergeSubmission(item, receipts.get(item.id)));
      setItems((prev) => {
        if (append) {
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...incoming.filter((item) => !seen.has(item.id))];
        }
        // A slow first-page response can be older than a completed poll or share.
        const existing = new Map(prev.map((item) => [item.id, item]));
        const photos = incoming.map((item) => {
          const known = existing.get(item.id);
          if (item.status === "processing" && known && known.status !== "processing") return known;
          return item;
        });
        const id = accepted?.generation.id;
        const index = photos.findIndex((photo) => photo.id === id);
        if (index > 0) photos.unshift(...photos.splice(index, 1));
        if (index < 0 && existing.get(id)?.status === "processing") photos.unshift(existing.get(id));
        return photos;
      });
      if (!append) {
        setBrokenIds({});
        savedEditsRef.current = {};
      }
      const offsetUsed = Number.isFinite(Number(data?.offset)) ? Number(data.offset) : offset;
      const totalCount = Number.isFinite(Number(data?.total)) ? Number(data.total) : null;
      setNextOffset(offsetUsed + incoming.length);
      setTotal(totalCount ?? 0);
      setHasMore(
        typeof data?.has_more === "boolean"
          ? data.has_more
          : totalCount !== null
          ? offsetUsed + incoming.length < totalCount
          : incoming.length >= 24
      );
      setError("");
      setAppendFailed(false);
    } catch (err) {
      if (!availableRef.current || listRequest.current !== request) return;
      if (!silent) {
        setAppendFailed(append);
        setFailedDownloadId(null);
        setError(err.message || "Could not load your photos.");
      }
    } finally {
      if (submissionsDuringRead.current === receipts) submissionsDuringRead.current = null;
      if (!silent && availableRef.current && listRequest.current === request) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const delayed = useRenderStatus(items, (generation) => {
    const merge = (item) => item.id === generation.id ? { ...item, ...generation } : item;
    setItems((prev) => prev.map(merge));
  }, refreshUser);

  useEffect(() => {
    const job = sharing.job;
    // On mount a receipt may already be older than a moderation decision.
    // The list is authoritative until a new save or submission finishes here.
    if (observedSubmission.current === job) return;
    observedSubmission.current = job;
    if (!job || job.phase === "confirm") return;
    const id = job.generation.id;
    if (job.entry || job.saved) submissionsDuringRead.current?.set(id, job);
    const cached = savedEditsRef.current[id];
    if (job.saved && (!cached || cached.revision === latestEdit(job.generation)?.revision)) {
      savedEditsRef.current[id] = job.edit;
    }
    setItems((prev) => prev.map((item) => mergeSubmission(item, job)));
    setLightbox((item) => item && mergeSubmission(item, job));
  }, [sharing.job]);

  useEffect(() => {
    if (error && !editorOpen && !lightbox) {
      alertRef.current?.scrollIntoView({ block: "center" });
    }
  }, [error, editorOpen, lightbox]);

  const lightboxOpen = !!lightbox;
  useDialogA11y({
    open: lightboxOpen,
    onClose: () => setLightbox(null),
    dialogRef: lightboxDialogRef,
    initialFocusRef: lightboxCloseRef,
  });

  const retentionDays = config?.historyRetentionDays ?? 14;
  const readyEmail = config?.emailEnabled && user?.email &&
    !String(user.email).toLowerCase().endsWith("@oauth.local");

  const previewSrc = (item) => generationPreviewUrl(item) || item?.file_url || "";
  const originalSrc = (item) => item.mode === "free"
    ? (item.id === accepted?.generation.id ? trialOriginal : "")
    : item.original_url;

  const compareEntries = items
    .filter((item) => item.file_available && originalSrc(item))
    .map((item) => ({
      id: item.id,
      title: item.original_filename || "Enhanced photo",
      note: formatDateTime(item.created_at),
      label: "My photos",
      beforeSrc: originalSrc(item),
      afterSrc: previewSrc(item),
      beforeThumb: originalSrc(item),
      afterThumb: previewSrc(item),
    }));
  const compareIndex = compareId
    ? compareEntries.findIndex((entry) => entry.id === compareId)
    : -1;

  const reportError = (message, downloadId = null) => {
    setAppendFailed(false);
    setFailedDownloadId(downloadId);
    setError(message || "Something went wrong.");
    if (/expired|no longer available/i.test(message || "")) load(0);
  };

  const retryLoad = () => {
    if (loading || loadingMore) return;
    if (appendFailed) load(nextOffset, true);
    else load(0);
  };

  const handleThumbError = (item) => {
    setBrokenIds((prev) => ({ ...prev, [item.id]: true }));
  };

  const openCompare = (item) => {
    if (!item?.file_available || !originalSrc(item)) return;
    setLightbox(null);
    setCompareId(item.id);
  };

  const updateItemEdit = (genId, savedEdit) => {
    if (!genId || !savedEdit) return;
    if (sharing.job?.phase === "error" && sharing.job.generation.id === genId) sharing.dismiss();
    savedEditsRef.current[genId] = savedEdit;
    const apply = (entry) =>
      entry && entry.id === genId ? { ...entry, edits: [savedEdit] } : entry;
    setItems((prev) => prev.map(apply));
    setLightbox((prev) => (prev ? apply(prev) : prev));
  };

  // Run edit API calls one at a time. Draft autosaves are enqueued before any
  // finalize the editor requests, so they always settle first; a stale draft
  // can never arrive after /finalize set finalized_at.
  const enqueueEditTask = (task) => {
    const run = editQueueRef.current.then(task, task);
    editQueueRef.current = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const openHistoryEditor = async (item) => {
    if (!item?.file_available || editorLoadingId || activeDownload || item.mode === "free") return;
    setEditorLoadingId(item.id);
    setSavedNotice("");
    const request = new AbortController();
    mediaRequest.current = request;
    try {
      // Let a draft save that was flushed while closing the editor settle
      // before restoring the saved recipe.
      await editQueueRef.current;
      // Older results can lack dimensions. Never mistake the thumbnail
      // dimensions for the enhanced photo when saving an Original crop.
      const hasSize = Number(item.result_width) > 0 && Number(item.result_height) > 0;
      const readImage = hasSize ? fetchGenerationPreviewBytes : fetchGenerationBytes;
      const bytes = await readImage(item, { signal: request.signal });
      const image = await loadImageFromBlob(bytes);
      if (!availableRef.current) return;
      const outW = hasSize ? Number(item.result_width) : image.naturalWidth;
      const outH = hasSize ? Number(item.result_height) : image.naturalHeight;
      const current = savedEditsRef.current[item.id] || latestEdit(item);
      const editValue = current
        ? editorEditFromSaved(current)
        : defaultEdit(outW, outH);
      setLightbox(null);
      setEditorTarget({
        item,
        image,
        sourceWidth: outW,
        sourceHeight: outH,
        edit: editValue,
      });
      setEditorOpen(true);
      setError("");
    } catch (err) {
      reportError(err.message || "Could not load this image for editing.");
    } finally {
      setEditorLoadingId(null);
    }
  };

  const closeHistoryEditor = () => {
    if (editorSaving || editorApplying) return;
    setEditorOpen(false);
    setEditorTarget(null);
    setEditorProgress(null);
  };

  // Debounced by the editor (~600ms). Draft autosaves never close the editor
  // and never show a success toast; errors propagate so the editor can keep
  // them non-blocking.
  const handleHistoryEditorDraftSave = (nextEdit) => {
    const item = editorTarget?.item;
    if (!item?.id) return Promise.resolve(null);
    const genId = item.id;
    const local = normalizeLocalEdit(nextEdit);
    const body = buildEditPayload(local);
    // Closing flushes asynchronously. Show the draft immediately. Shortcuts
    // wait for its persisted revision before rendering or publishing.
    updateItemEdit(genId, { ...body, watermark_config: body.watermark, finalized: false });
    setSavedNotice("");
    return enqueueEditTask(async () => {
      const data = await withRequestTimeout(null, 30000, (signal) =>
        api(`/api/generations/${genId}/edits`, { method: "POST", body, signal })
      );
      const saved = data?.edit || null;
      if (saved) updateItemEdit(genId, saved);
      return saved;
    });
  };

  // Finalize commits the edit and unlocks the editor's final download and
  // public gallery actions. Keeps the editor open; returns the saved edit.
  const handleHistoryEditorFinalize = async (nextEdit) => {
    const item = editorTarget?.item;
    if (!item?.id) {
      throw new Error("This image is no longer available for editing.");
    }
    const genId = item.id;
    const local = normalizeLocalEdit(nextEdit);
    const body = buildEditPayload(local);
    setEditorSaving(true);
    try {
      return await enqueueEditTask(async () => {
        const data = await withRequestTimeout(null, 30000, (signal) =>
          api(`/api/generations/${genId}/finalize`, { method: "POST", body, signal })
        );
        const saved = data?.edit
          ? {
              ...data.edit,
              finalized: data.edit.finalized ?? data?.finalized ?? true,
            }
          : null;
        if (saved) updateItemEdit(genId, saved);
        setSavedNotice(`Photo saved · ${local.outW} × ${local.outH} px. You can download it here anytime before it expires.`);
        return saved || { ...local, finalized: true };
      });
    } finally {
      setEditorSaving(false);
    }
  };

  // Only called by the editor after the edit is finalized. Deliberately does
  // NOT re-save: POST /edits would clear finalized_at. /render requires the
  // latest saved edit to already be finalized.
  const handleHistoryEditorDownload = async (nextEdit) => {
    if (!editorTarget?.item || editorApplying || sharing.busy) return;
    const item = editorTarget.item;
    const local = normalizeLocalEdit(nextEdit);
    setEditorApplying(true);
    setEditorProgress({
      phase: "preparing",
      loaded: 0,
      total: 0,
      startedAt: Date.now(),
      estimateMs: 8000,
    });
    const request = new AbortController();
    mediaRequest.current = request;
    try {
      const current = savedEditsRef.current[item.id] || latestEdit(item);
      const result = await downloadSavedPhoto(item, current, {
        signal: request.signal,
        payload: buildEditPayload(local),
        onProgress: ({ loaded, total }) => {
          setEditorProgress((prev) => ({
            phase: "downloading",
            loaded: Number(loaded) || 0,
            total: Number(total) || 0,
            startedAt: prev?.startedAt || Date.now(),
          }));
        },
      });
      setSavedNotice("Final image saved and downloaded.");
      return result;
    } finally {
      setEditorApplying(false);
      setEditorProgress(null);
    }
  };

  // Editor and card actions lead to the same explicit consent form. The
  // preview uses the same geometry as the private edit, without branding.
  const openCommunity = async (item, captured = "") => {
    const action = showcaseActionFor(item);
    if (!action || sharing.busy || openingShare || activeDownload) return;
    setOpeningShare(item.id);
    setSavedNotice("");
    setError("");
    const request = new AbortController();
    mediaRequest.current = request;
    try {
      await editQueueRef.current;
      if (!availableRef.current) return;
      const edit = savedEditsRef.current[item.id] || latestEdit(item);
      let preview = captured;
      if (edit && !preview) {
        const bytes = await fetchGenerationPreviewBytes(item, { signal: request.signal });
        const image = await loadImageFromBlob(bytes);
        if (!availableRef.current) return;
        const canvas = renderEditedCanvas(image, editorEditFromSaved(edit), 1000, null);
        preview = canvas.toDataURL("image/jpeg", 0.86);
        canvas.width = canvas.height = 0;
      }
      setEditorOpen(false);
      setEditorTarget(null);
      setEditorProgress(null);
      setDownloadSuccess(null);
      setLightbox(null);
      sharing.open({
        generation: item,
        edit,
        previewSrc: preview || previewSrc(item),
        update: action.update,
      });
    } catch (err) {
      setLightbox(null);
      reportError(err.message || "Couldn’t open this photo for sharing. Please try again.");
    } finally {
      setOpeningShare(null);
    }
  };

  const downloadPhoto = async (item, confirmDraft = false) => {
    if (!item?.file_available || activeDownload || editorLoadingId || openingShare || editorApplying || editorSaving) return;
    const trial = item.mode === "free";
    const current = trial ? null : savedEditsRef.current[item.id] || latestEdit(item);
    if (current && !current.finalized && !confirmDraft) {
      setLightbox(null);
      setDraftDownload({ item, edit: current });
      return;
    }
    setDraftDownload(null);
    setError("");
    setSavedNotice("");
    setFailedDownloadId(null);
    setActiveDownload({
      id: item.id,
      label: trial ? "Preparing your watermarked 8K photo" : "Preparing your photo",
      estimateMs: current ? 8000 : 4800,
    });
    const request = new AbortController();
    mediaRequest.current = request;
    try {
      await editQueueRef.current;
      if (!availableRef.current) return;
      let saved = trial ? null : savedEditsRef.current[item.id] || latestEdit(item);
      if (saved && !saved.finalized) {
        if (!confirmDraft) {
          setLightbox(null);
          setDraftDownload({ item, edit: saved });
          return;
        }
        saved = await saveCurrentPhoto(item, saved, request.signal);
        if (!availableRef.current) return;
        updateItemEdit(item.id, saved);
      }
      if (saved) {
        const result = await downloadSavedPhoto(item, saved, { signal: request.signal });
        setLightbox(null);
        setDownloadSuccess(result);
        return;
      }
      // An untouched result is already the full PNG. There is no edit to
      // bake or finalize, and the authenticated /file route has the master.
      const base = (item.original_filename || "image").replace(/\.[^.]+$/, "");
      const blob = await fetchGenerationBytes(
        item.result_width ? { ...item, direct_available: false } : item,
        { signal: request.signal }
      );
      if (!availableRef.current) return;
      const filename = `${base}-8image-8k.png`;
      downloadBlob(blob, filename);
      setLightbox(null);
      setDownloadSuccess({
        filename,
        size: blob.size,
        width: item.result_width,
        height: item.result_height,
        message: trial ? "Watermarked 8K PNG downloaded." : "Your enhanced 8K PNG was downloaded.",
      });
    } catch (err) {
      if (!availableRef.current) return;
      setLightbox(null);
      if (err.code === "edit_not_finalized" || err.code === "edit_changed") {
        await load(0);
        setError("This photo changed. Review the latest version before downloading.");
      } else {
        reportError(err.message || "Could not download your photo.", item.id);
      }
    } finally {
      setActiveDownload(null);
    }
  };

  const photoActions = (item, surface) => (
    <PrivatePhotoActions
      surface={surface}
      trial={item.mode === "free"}
      edit={latestEdit(item)}
      share={showcaseActionFor(item)}
      submitting={sharing.busy}
      targetBusy={sharing.busy && sharing.job.generation.id === item.id}
      disabled={!!activeDownload || !!editorLoadingId || !!openingShare || editorSaving || editorApplying || loading}
      downloading={activeDownload?.id === item.id}
      opening={editorLoadingId === item.id ? "edit" : openingShare === item.id ? "share" : null}
      onDownload={() => downloadPhoto(item)}
      onEdit={() => openHistoryEditor(item)}
      onShare={() => openCommunity(item)}
      onCompare={surface === "lightbox" && originalSrc(item) ? () => openCompare(item) : null}
    />
  );

  const failedDownload = failedDownloadId && items.find((item) => item.id === failedDownloadId);
  const lightboxEdit = lightbox?.mode === "free" ? null : latestEdit(lightbox);
  const lightboxShowcase = lightbox ? publicGalleryPillMeta(lightbox.showcase?.status) : null;
  const LightboxShowcaseIcon = lightboxShowcase?.icon;
  const editorItem = editorTarget?.item
    ? items.find((entry) => entry.id === editorTarget.item.id) || editorTarget.item
    : null;
  const editorShowcaseAction = showcaseActionFor(editorItem);

  return (
    <div className="photo-library flex flex-col gap-2.5 sm:gap-4">
      <div className="photo-topline flex flex-col gap-2.5 sm:gap-4">
        <PageHeading
          inlineActions
          title="My photos"
          description={
            <>
              {total > 0 && `${total} photo${total === 1 ? "" : "s"} · `}
              Download within {retentionDays} days.
            </>
          }
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => load(0)}
                aria-label="Refresh"
                className="min-h-11 min-w-11 px-2.5 sm:px-3.5"
                disabled={loading || !!activeDownload || !!editorLoadingId}
              >
                {loading ? (
                  <InlineProgress active estimateMs={1600} />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span className="refresh-label">Refresh</span>
              </Button>
              <ActionHelp label="Refresh">Check for new photos and your most recent edits.</ActionHelp>
            </>
          }
        />

        <ShowcaseCreditBadge user={showcaseUser} />
      </div>

      {delayed && (
        <p role="status" className="text-sm text-amber-300">
          Reconnecting to check your photo. You don’t need to upload it again.
        </p>
      )}

      {error && (
        <div
          role="alert"
          ref={alertRef}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={loading || !!activeDownload}
            onClick={failedDownload ? () => downloadPhoto(failedDownload) : retryLoad}
          >
            {failedDownload ? "Retry download" : appendFailed ? "Retry loading more" : "Reload photos"}
          </Button>
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{savedNotice}</span>
        </div>
      )}

      {activeDownload && (
        <div className="rounded-xl border border-border/70 bg-card/60 px-3.5 py-3">
          <BusyProgress
            active
            label={activeDownload.label}
            estimateMs={activeDownload.estimateMs}
            size="md"
          />
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="photo-grid grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-border bg-card/60">
              <div className="w-full animate-pulse bg-white/[0.04] pb-[75%]" />
              <div className="space-y-2 p-3.5">
                <div className="h-3 w-24 animate-pulse rounded bg-white/[0.06]" />
                <div className="h-3 w-32 animate-pulse rounded bg-white/[0.04]" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 && !loading && !error ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-orange-500/30 bg-orange-500/10 text-orange-400">
            <HistoryIcon className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-white">No photos yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            Upload a phone photo and enhance it to 8K. Your photos appear here for{" "}
            {retentionDays} days so you can view and download them — save anything you
            want to keep.
          </p>
          <Button type="button" className="mt-5" onClick={() => navigate("/")}>
            <Sparkles className="h-4 w-4" />
            Enhance a photo
          </Button>
        </div>
      ) : (
        <>
          <div className="photo-grid grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const meta = modeMeta(item.mode);
              const ModeIcon = meta.icon;
              const showcaseStatus = publicGalleryPillMeta(item.showcase?.status);
              const ShowcaseStatusIcon = showcaseStatus?.icon;
              const readOnly = item.mode === "free";
              const currentEdit = readOnly ? null : latestEdit(item);
              const previewDisplay = previewSrc(item);
              return (
                <Card key={item.id} data-testid="history-card" data-generation-id={item.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl">
                  <div className="photo-preview relative w-full shrink-0 overflow-hidden bg-black/60">
                    <div aria-hidden="true" className="w-full pb-[75%]" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      {item.file_available && !brokenIds[item.id] && previewDisplay ? (
                        <>
                          <HistoryPreview
                            src={previewDisplay}
                            edit={currentEdit}
                            logoImage={profileLogoImage}
                            alt={currentEdit ? "Edited photo preview" : "Enhanced photo preview"}
                            onError={() => handleThumbError(item)}
                            onClick={() => setLightbox(item)}
                          />
                          <div className="absolute right-2 top-2 flex items-center gap-0.5 rounded-full bg-black/70 pr-1 backdrop-blur-sm">
                            <button
                              type="button"
                              onClick={() => setLightbox(item)}
                              aria-label="Maximize image"
                              title="Maximize"
                              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-orange-500/60 hover:text-orange-400"
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                            </button>
                            <ActionHelp label="Maximize image">Open a larger preview of this photo.</ActionHelp>
                          </div>
                          <span
                            className={cn(
                              "photo-watermark-badge absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm",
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
                              currentEdit?.watermark_config?.enabled ? "Branding on" : "No watermark"
                            )}
                          </span>
                          {currentEdit && (
                            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-orange-500/40 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-orange-300 backdrop-blur-sm">
                              <Pencil className="h-3 w-3" /> {currentEdit.finalized ? "Saved" : "Draft"}
                            </span>
                          )}
                        </>
                      ) : (
                        <StatusPlaceholder
                          item={item}
                          onRetry={() => setBrokenIds((prev) => ({ ...prev, [item.id]: false }))}
                          failedToLoad={!!brokenIds[item.id]}
                          retentionDays={retentionDays}
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-2 p-3 sm:p-3.5">
                    {item.status === "success" && item.file_available && (
                      <>
                        {photoActions(item, "history")}
                        {readOnly && (
                          <p className="text-xs leading-relaxed text-zinc-400">
                            Free trial photos are download only. Editing and Community sharing are available on paid photos.
                          </p>
                        )}
                      </>
                    )}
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
                      {item.status === "success" && Number(item.duration_seconds) > 0 && (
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
                    {item.original_filename && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.original_filename}
                      </p>
                    )}

                    {item.status === "processing" && (
                      <p className="text-xs leading-relaxed text-zinc-400">
                        You can leave this page.{readyEmail ? " We’ll email you when it’s ready." : " Check back here any time."}
                      </p>
                    )}
                    <span className="text-[10px] text-muted-foreground/80">
                      {formatDateTime(item.created_at)}
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex flex-col items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => load(nextOffset, true)}
                disabled={loadingMore}
                aria-label={
                  total > items.length
                    ? `Load more photos (${total - items.length} remaining)`
                    : "Load more photos"
                }
                className="min-h-11 w-full sm:w-auto"
              >
                {loadingMore && <InlineProgress active estimateMs={1600} />}
                Load more
              </Button>
              {total > items.length && (
                <span className="text-[11px] text-muted-foreground">
                  Showing {items.length} of {total}
                </span>
              )}
            </div>
          )}
        </>
      )}

      {lightbox && (
        <div
          ref={lightboxDialogRef}
          tabIndex={-1}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
        >
          <button
            ref={lightboxCloseRef}
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close image preview"
            className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white transition-colors hover:border-orange-500/60 hover:text-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:right-5 sm:top-5"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            className="flex max-h-full w-full max-w-6xl flex-col items-center gap-3 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <HistoryPreview
              src={previewSrc(lightbox)}
              edit={lightboxEdit}
              logoImage={profileLogoImage}
              alt={lightboxEdit ? "Edited photo preview" : "Enhanced photo preview"}
              onError={() => handleThumbError(lightbox)}
              className="max-h-[58dvh] w-auto max-w-full rounded-lg object-contain shadow-2xl sm:max-h-[70vh]"
            />
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Stamp className="h-3.5 w-3.5 text-orange-400" />
                {lightbox.watermark ? "Watermarked" : lightboxEdit?.watermark_config?.enabled ? "Branding on" : "No watermark"}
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
              {lightboxEdit && (
                <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2.5 py-1 text-[10px] font-medium text-orange-300">
                  {lightboxEdit.finalized ? "Saved" : "Draft"}
                </span>
              )}
            </div>
            <div className="w-full max-w-sm">
              {photoActions(lightbox, "lightbox")}
            </div>
          </div>
        </div>
      )}

      <ImageEditor
        open={editorOpen}
        image={editorTarget?.image || null}
        value={editorTarget?.edit || null}
        sourceWidth={editorTarget?.sourceWidth}
        sourceHeight={editorTarget?.sourceHeight}
        isAdmin={isAdminUser}
        allowBranding
        user={user || fetchedUser}
        signedIn={!!(user || fetchedUser)}
        onUserUpdated={refreshUser}
        title="Edit photo"
        subtitle="Drafts save automatically. Choose Finish to save your changes."
        onDraftSave={handleHistoryEditorDraftSave}
        onFinalize={handleHistoryEditorFinalize}
        onDownload={handleHistoryEditorDownload}
        communityBusy={sharing.busy}
        onCancel={closeHistoryEditor}
        applying={editorApplying}
        applyingProgress={editorProgress}
        applyingLabel="Downloading your photo…"
        applyingProgressLabel="Preparing your PNG"
        errorMessage={editorApplying || editorSaving ? "" : error}
        onSuccessSubmit={editorShowcaseAction
          ? (payload) => openCommunity(editorItem, payload?.previewSrc)
          : null}
        successSubmitLabel={editorShowcaseAction?.label || "Share with Community"}
        originalDownloadUrl={editorItem?.original_download_url || undefined}
        rawDownloadUrl={editorItem?.download_url || undefined}
      />

      {compareIndex >= 0 && compareEntries[compareIndex] && (
        <BeforeAfterViewer
          entries={compareEntries}
          index={compareIndex}
          onIndexChange={(next) => {
            const entry = compareEntries[next];
            if (entry) setCompareId(entry.id);
          }}
          onClose={() => setCompareId(null)}
          showDownloads={false}
        />
      )}

      <DownloadSuccessModal
        open={!!downloadSuccess}
        title="Download complete"
        message={downloadSuccess?.message || ""}
        filename={downloadSuccess?.filename || ""}
        meta={
          downloadSuccess
            ? [
                downloadSuccess.width && downloadSuccess.height
                  ? `${downloadSuccess.width} × ${downloadSuccess.height} px`
                  : null,
                downloadSuccess.size ? formatBytes(downloadSuccess.size) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : ""
        }
        onClose={() => setDownloadSuccess(null)}
      />

      <Modal
        open={!!draftDownload}
        title="Save this draft?"
        onClose={() => setDraftDownload(null)}
        className="max-w-sm"
      >
        {draftDownload && (
          <div className="space-y-4">
            <HistoryPreview
              src={previewSrc(draftDownload.item)}
              edit={draftDownload.edit}
              logoImage={profileLogoImage}
              alt="Draft preview"
              className="max-h-[28dvh] w-full rounded-lg bg-black object-contain"
            />
            <p className="text-sm leading-relaxed text-zinc-300">
              Save your changes in My photos and download the full-resolution PNG. You can edit it again later.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setDraftDownload(null)}>
                Cancel
              </Button>
              <Button size="sm" className="min-h-11" data-testid="save-and-download"
                onClick={() => downloadPhoto(draftDownload.item, true)}>
                Save &amp; download
              </Button>
              <ActionHelp label="Save & download">Save this draft and download it with your edits and any branding. No tokens are used.</ActionHelp>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
