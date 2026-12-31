import { useCallback, useEffect, useRef, useState } from "react";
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
  Columns2,
  Download,
} from "lucide-react";
import { PageHeading } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BeforeAfterViewer } from "@/components/BeforeAfterViewer";
import { ImageEditor } from "@/components/ImageEditor";
import { DownloadSuccessModal } from "@/components/DownloadSuccessModal";
import { BusyProgress, InlineProgress } from "@/components/ProgressBar";
import { RenderProgress, readAverageRenderSeconds } from "@/components/RenderProgress";
import ShowcaseSubmitModal from "@/components/ShowcaseSubmitModal";
import ShowcaseCreditBadge from "@/components/ShowcaseCreditBadge";
import { api, apiBlob, formatBytes, formatDateTime, formatDuration, navigate } from "@/lib/api";
import { communityMessage, communityPostNotice } from "@/lib/community";
import { defaultEdit, renderEditedCanvas } from "@/lib/editor";
import { ensureWatermarkFont, normalizeWatermarkConfig } from "@/lib/watermark";
import { loadImageFromUrl, profileLogoUrl } from "@/lib/branding";
import { useDialogA11y } from "@/lib/dialogA11y";
import {
  editorEditFromSaved,
  downloadBlob,
  fetchGenerationBytes,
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

/**
 * Paid/admin results can be shared with the Community from the editor's
 * Finalize step. Existing Community posts (entry_id + can_update) use update
 * mode; otherwise an eligible upscale can be shared for the first time.
 */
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

function buildEditPayload(next) {
  return {
    label: `${next.label || "Edited"}${next.watermark?.enabled ? " + branding" : ""}`,
    preset_id: next.presetId || "custom",
    rotation: Number(next.rotation || 0),
    zoom: Math.max(1, Number(next.zoom || 1)),
    tilt: Number(next.tilt || 0),
    tilt_side: Number(next.tiltSide || 0),
    crop: next.crop,
    export_mode: next.exportMode || "max",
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
    exportMode: next.exportMode || "max",
    watermark: next.watermark ? normalizeWatermarkConfig(next.watermark) : null,
    finalized: !!next.finalized,
    finalizedAt: next.finalizedAt || next.finalized_at || null,
  };
}

function StatusPlaceholder({ item, failedToLoad = false, retentionDays = 14 }) {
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

/** Card preview that shows the current non-destructive edit on top of the thumb. */
function HistoryPreview({ src, edit, logoImage, alt, onError, onClick }) {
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
      className="h-full w-full cursor-zoom-in object-contain"
    />
  );
}

export default function HistoryPage({ config, user, refreshUser }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState(null);
  const [brokenIds, setBrokenIds] = useState({});
  const [thumbRetries, setThumbRetries] = useState({});
  const [activeDownload, setActiveDownload] = useState(null);
  const [showcaseTarget, setShowcaseTarget] = useState(null);
  const [showcaseUpdate, setShowcaseUpdate] = useState(false);
  // Unbranded final-edit preview from the editor (data URL) for the submit
  // modal, so the confirmation shows exactly what becomes public.
  const [showcasePreview, setShowcasePreview] = useState("");
  const [fetchedUser, setFetchedUser] = useState(null);
  const [userOverride, setUserOverride] = useState(null);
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
  const pollingRef = useRef(false);
  // Serializes draft/finalize requests so a debounced draft save can never
  // land after a later finalize (which would clear finalized_at server-side).
  const editQueueRef = useRef(Promise.resolve());
  // Latest API edit per generation, readable synchronously after queue waits.
  const savedEditsRef = useRef({});
  const lightboxCloseRef = useRef(null);
  const lightboxDialogRef = useRef(null);
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;

  const showcaseUser = userOverride || user || fetchedUser;
  const isAdminUser = !!(user?.is_admin || showcaseUser?.is_admin);

  useEffect(() => {
    availableRef.current = true;
    return () => {
      availableRef.current = false;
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
    setUserOverride(null);
  }, [user]);

  const load = async (offset = 0, append = false, { silent = false } = {}) => {
    if (!silent) {
      if (append) setLoadingMore(true);
      else setLoading(true);
    }
    try {
      const data = await api(`/api/history?limit=24&offset=${offset}`);
      if (!availableRef.current) return;
      const incoming = Array.isArray(data?.items) ? data.items : [];
      setItems((prev) => {
        if (!append) return incoming;
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...incoming.filter((item) => !seen.has(item.id))];
      });
      if (!append) {
        setBrokenIds({});
        setThumbRetries({});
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
    } catch (err) {
      if (!availableRef.current) return;
      if (!silent) setError(err.message || "Could not load your photos.");
    } finally {
      if (!silent && availableRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll in-flight generations and merge their updates into existing cards.
  const processingKey = items
    .filter((item) => item.status === "processing")
    .map((item) => item.id)
    .join(",");
  useEffect(() => {
    if (!processingKey) return undefined;
    const ids = processingKey.split(",").filter(Boolean);
    let cancelled = false;
    let timer = null;
    let finished = false;
    const mergeGeneration = (gen) => {
      if (!gen?.id) return;
      if (Array.isArray(gen.edits) && gen.edits.length > 0) {
        savedEditsRef.current[gen.id] = gen.edits[gen.edits.length - 1];
      }
      const mergeItem = (item) => {
        if (item.id !== gen.id) return item;
        const incomingEdits =
          Array.isArray(gen.edits) && gen.edits.length > 0 ? gen.edits : item.edits || [];
        return { ...item, ...gen, edits: incomingEdits };
      };
      setItems((prev) => prev.map(mergeItem));
      setLightbox((prev) => (prev && prev.id === gen.id ? mergeItem(prev) : prev));
    };
    const poll = async () => {
      if (cancelled || document.hidden || pollingRef.current) return;
      pollingRef.current = true;
      try {
        for (const id of ids) {
          if (cancelled) break;
          try {
            const data = await api(`/api/generations/${id}`);
            if (cancelled) break;
            const gen = data?.generation;
            if (!gen) continue;
            mergeGeneration(gen);
            if (gen.status !== "processing") finished = true;
          } catch (err) {
            if (err?.status === 401) break;
          }
        }
      } finally {
        pollingRef.current = false;
      }
      if (finished && !cancelled) {
        finished = false;
        if (typeof refreshUserRef.current === "function") {
          Promise.resolve(refreshUserRef.current()).catch(() => {});
        }
      }
    };
    const start = () => {
      if (cancelled || document.hidden) return;
      if (!timer) timer = setInterval(poll, 3000);
      poll();
    };
    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };
    start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", start);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", start);
    };
  }, [processingKey]);

  const lightboxOpen = !!lightbox;
  useDialogA11y({
    open: lightboxOpen,
    onClose: () => setLightbox(null),
    dialogRef: lightboxDialogRef,
    initialFocusRef: lightboxCloseRef,
  });

  const retentionDays = config?.historyRetentionDays ?? 14;

  const previewSrc = (item) => {
    if (!item) return "";
    if (item.thumb_url) {
      return thumbRetries[item.id] ? `${item.thumb_url}?generate=1` : item.thumb_url;
    }
    return item.file_url || "";
  };

  const compareEntries = items
    .filter((item) => item.file_available && item.original_url)
    .map((item) => ({
      id: item.id,
      title: item.original_filename || "Enhanced photo",
      note: formatDateTime(item.created_at),
      label: "My photos",
      beforeSrc: item.original_url,
      afterSrc: item.thumb_url || item.file_url || previewSrc(item),
      beforeThumb: item.original_url,
      afterThumb: previewSrc(item),
      // No download links here: paid/admin downloads only go through
      // Edit & finalize -> Finalize, and free-trial cards keep their own
      // direct watermarked download buttons.
    }));
  const compareIndex = compareId
    ? compareEntries.findIndex((entry) => entry.id === compareId)
    : -1;

  const reportError = (message) => {
    setError(message || "Something went wrong.");
    if (/expired|no longer available/i.test(message || "")) load(0);
  };

  const retryLoad = () => {
    if (loading || loadingMore) return;
    if (items.length > 0 && hasMore) load(nextOffset, true);
    else load(0);
  };

  const handleThumbError = (item) => {
    if (item.thumb_url && !thumbRetries[item.id]) {
      setThumbRetries((prev) => ({ ...prev, [item.id]: true }));
      return;
    }
    setBrokenIds((prev) => ({ ...prev, [item.id]: true }));
  };

  const openCompare = (item) => {
    if (!item?.file_available || !item?.original_url) return;
    setLightbox(null);
    setCompareId(item.id);
  };

  const updateItemEdit = (genId, savedEdit) => {
    if (!genId || !savedEdit) return;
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
    if (!item?.file_available || editorLoadingId || item.mode === "free") return;
    setEditorLoadingId(item.id);
    setSavedNotice("");
    setShowcasePreview("");
    try {
      // Let a draft save that was flushed while closing the editor settle
      // before restoring the saved recipe.
      await editQueueRef.current;
      const bytes = await fetchGenerationPreviewBytes(item);
      const image = await loadImageFromBlob(bytes);
      const outW = Number(item.result_width) || image.naturalWidth;
      const outH = Number(item.result_height) || image.naturalHeight;
      const current = savedEditsRef.current[item.id] || latestEdit(item);
      const editValue = current
        ? editorEditFromSaved(current)
        : { ...defaultEdit(outW, outH), exportMode: "max" };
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
    return enqueueEditTask(async () => {
      const data = await api(`/api/generations/${genId}/edits`, {
        method: "POST",
        body,
      });
      const saved = data?.edit || null;
      if (saved) {
        updateItemEdit(genId, saved);
        // A draft is no longer finalized — drop any stale "finalized" notice.
        setSavedNotice("");
      }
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
        const data = await api(`/api/generations/${genId}/finalize`, {
          method: "POST",
          body,
        });
        const saved = data?.edit
          ? {
              ...data.edit,
              finalized: data.edit.finalized ?? data?.finalized ?? true,
            }
          : null;
        if (saved) updateItemEdit(genId, saved);
        setSavedNotice(
          `Edit finalized (${local.outW}×${local.outH} px) — download the final image or share it with the Community from the Finalize step.`
        );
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
    if (!editorTarget?.item || editorApplying) return;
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
    try {
      const { blob, filename } = await apiBlob(`/api/generations/${item.id}/render`, {
        method: "POST",
        body: { ...buildEditPayload(local), format: "png" },
        onProgress: ({ loaded, total }) => {
          setEditorProgress((prev) => ({
            phase: "downloading",
            loaded: Number(loaded) || 0,
            total: Number(total) || 0,
            startedAt: prev?.startedAt || Date.now(),
          }));
        },
      });
      setEditorProgress((prev) => ({
        phase: "finishing",
        loaded: blob.size,
        total: blob.size,
        startedAt: prev?.startedAt || Date.now(),
      }));
      const base = (item.original_filename || "image").replace(/\.[^.]+$/, "");
      const finalName = filename || `${base}-8image-edited.png`;
      downloadBlob(blob, finalName);
      setSavedNotice("Final image saved and downloaded.");
      return {
        filename: finalName,
        size: blob.size,
        width: local.outW,
        height: local.outH,
      };
    } finally {
      setEditorApplying(false);
      setEditorProgress(null);
    }
  };

  // Community share/update is only reachable from the editor's Finalize step
  // (or its post-download view). Close the editor and open the modal in create
  // or update mode depending on the generation's showcase state.
  const openShowcaseFromEditor = (payload) => {
    const baseItem = editorTarget?.item;
    if (!baseItem) return;
    const fresh = items.find((entry) => entry.id === baseItem.id) || baseItem;
    const action = showcaseActionFor(fresh);
    if (!action) return;
    // The editor passes the unbranded final-edit preview (1000px data URL);
    // tolerate a bare string too. Fall back to generation media in the modal.
    const preview = typeof payload === "string" ? payload : payload?.previewSrc;
    setShowcasePreview(typeof preview === "string" ? preview : "");
    setEditorOpen(false);
    setEditorTarget(null);
    setEditorProgress(null);
    setDownloadSuccess(null);
    setShowcaseUpdate(action.update);
    setShowcaseTarget(fresh);
  };

  const closeShowcaseModal = useCallback(() => {
    setShowcaseTarget(null);
    setShowcaseUpdate(false);
    setShowcasePreview("");
  }, []);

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
              can_update: true,
              reason: "already_submitted",
              display_name:
                entry?.display_name ?? "",
              caption: entry?.caption ?? "",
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
    if (entry) {
      setSavedNotice(communityPostNotice(entry, showcaseUpdate));
    } else if (data?.message) {
      setSavedNotice(
        communityMessage(data.message, "Shared with the Community.")
      );
    }
  };

  const downloadOriginal = async (item) => {
    const url = item?.original_download_url || item?.original_url;
    if (!url || activeDownload) return;
    const key = `${item.id}:original`;
    setActiveDownload({ key, label: "Preparing original photo", estimateMs: 3000 });
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) {
        let msg = "Could not download the original photo.";
        try {
          const data = await res.json();
          if (data?.error) msg = data.error;
        } catch {
          // keep generic
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
      const base = (item.original_filename || "image").replace(/\.[^.]+$/, "");
      const filename = `${base}-8image-original.${ext}`;
      downloadBlob(blob, filename);
      setDownloadSuccess({
        filename,
        size: blob.size,
        message: "Original photo downloaded — EXIF/GPS removed and orientation applied.",
      });
    } catch (err) {
      reportError(err.message || "Could not download the original photo.");
    } finally {
      setActiveDownload(null);
    }
  };

  // Free-trial results are read-only: the only 8K download is this direct
  // watermarked file. Paid/admin final downloads go through Edit & finalize.
  const downloadWatermarked = async (item) => {
    if (!item?.file_available || activeDownload || item.mode !== "free") return;
    const key = `${item.id}:8k`;
    setActiveDownload({ key, label: "Preparing 8K download", estimateMs: 4800 });
    try {
      const base = (item.original_filename || "image").replace(/\.[^.]+$/, "");
      const blob = await fetchGenerationBytes(item);
      const filename = `${base}-8image-8k.png`;
      downloadBlob(blob, filename);
      setDownloadSuccess({
        filename,
        size: blob.size,
        width: item.result_width,
        height: item.result_height,
        message: "Watermarked 8K PNG downloaded.",
      });
    } catch (err) {
      reportError(err.message || "Could not download this image.");
    } finally {
      setActiveDownload(null);
    }
  };

  const lightboxShowcase = lightbox ? publicGalleryPillMeta(lightbox.showcase?.status) : null;
  const LightboxShowcaseIcon = lightboxShowcase?.icon;
  const editorItem = editorTarget?.item
    ? items.find((entry) => entry.id === editorTarget.item.id) || editorTarget.item
    : null;
  const editorShowcaseAction = showcaseActionFor(editorItem);

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeading
        eyebrow="Library"
        title="My photos"
        description={
          <>
            {total > 0
              ? `${total} photo${total === 1 ? "" : "s"} saved.`
              : "Every photo you enhance lands here."}{" "}
            Paid and admin files stay editable for {retentionDays} days. Edit &amp; finalize
            restores your saved crop, rotation, tilts, zoom and branding settings — the original
            and raw 8K stay untouched. Finalize to download the final image or share it with the
            Community. Free trial results are not stored at full resolution.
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
            {loading ? (
              <InlineProgress active estimateMs={1600} />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Refresh
          </Button>
        }
      />

      <ShowcaseCreditBadge user={showcaseUser} />

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <Button type="button" variant="ghost" size="sm" onClick={retryLoad}>
            Retry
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const meta = modeMeta(item.mode);
              const ModeIcon = meta.icon;
              const showcaseStatus = publicGalleryPillMeta(item.showcase?.status);
              const ShowcaseStatusIcon = showcaseStatus?.icon;
              const readOnly = item.mode === "free";
              const currentEdit = latestEdit(item);
              const hasCurrentEdit = !!currentEdit;
              const originalSrc = item.original_url || "";
              const previewDisplay = previewSrc(item);
              const busyKey = activeDownload?.key || "";
              return (
                <Card key={item.id} className="flex flex-col overflow-hidden rounded-2xl">
                  <div className="relative w-full shrink-0 overflow-hidden bg-black/60">
                    <div aria-hidden="true" className="w-full pb-[75%]" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      {item.file_available && !brokenIds[item.id] && previewDisplay ? (
                        <>
                          <HistoryPreview
                            src={previewDisplay}
                            edit={!readOnly ? currentEdit : null}
                            logoImage={profileLogoImage}
                            alt="Enhanced 8K result preview"
                            onError={() => handleThumbError(item)}
                            onClick={() => setLightbox(item)}
                          />
                          {thumbRetries[item.id] && !brokenIds[item.id] && (
                            <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] text-muted-foreground">
                              <InlineProgress active estimateMs={1800} /> Building preview
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setLightbox(item)}
                            aria-label="Maximize image"
                            title="Maximize"
                            className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-orange-500/60 hover:text-orange-400"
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
                          {hasCurrentEdit && (
                            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-orange-500/40 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-orange-300 backdrop-blur-sm">
                              <Pencil className="h-3 w-3" /> Edited
                            </span>
                          )}
                        </>
                      ) : (
                        <StatusPlaceholder
                          item={item}
                          failedToLoad={!!brokenIds[item.id]}
                          retentionDays={retentionDays}
                        />
                      )}
                    </div>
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
                    {readOnly && item.status === "success" && item.file_available && (
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        Free trial results are read-only — editing, crop and branding are
                        available on paid or admin results.
                      </p>
                    )}

                    {item.status === "success" && item.file_available ? (
                      readOnly ? (
                        <div className="mt-auto grid grid-cols-1 gap-1.5 pt-1 min-[380px]:grid-cols-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => downloadOriginal(item)}
                            disabled={!originalSrc || !!activeDownload}
                            data-testid="history-download-original"
                            className="min-h-11"
                            title={
                              originalSrc
                                ? "Download the original uploaded photo"
                                : "The original photo is only kept for paid and admin results"
                            }
                          >
                            {busyKey === `${item.id}:original` ? (
                              <InlineProgress active estimateMs={3000} />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            Download original
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => downloadWatermarked(item)}
                            disabled={!!activeDownload}
                            data-testid="history-download-8k"
                            className="min-h-11"
                          >
                            {busyKey === `${item.id}:8k` ? (
                              <InlineProgress active estimateMs={4800} />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            Download 8K
                          </Button>
                        </div>
                      ) : (
                        <div className="mt-auto grid grid-cols-1 gap-1.5 pt-1">
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={() => openHistoryEditor(item)}
                            disabled={editorLoadingId === item.id || !!activeDownload}
                            data-testid="history-editing-mode"
                            className="min-h-11"
                            title="Edit, finalize, then download the final image or share it with the Community"
                          >
                            {editorLoadingId === item.id ? (
                              <InlineProgress active estimateMs={2200} />
                            ) : (
                              <Pencil className="h-3.5 w-3.5" />
                            )}
                            {editorLoadingId === item.id ? "Loading…" : "Edit & finalize"}
                          </Button>
                        </div>
                      )
                    ) : (
                      <div className="mt-auto pt-1 text-[10px] uppercase tracking-wider text-muted-foreground/60">
                        {item.status === "processing"
                          ? "In progress"
                          : item.file_expired
                          ? "Expired"
                          : "No file"}
                      </div>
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
            <img
              src={previewSrc(lightbox)}
              alt="Enhanced 8K result preview"
              onError={() => handleThumbError(lightbox)}
              className="max-h-[58dvh] w-auto max-w-full rounded-lg object-contain shadow-2xl sm:max-h-[70vh]"
            />
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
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
              {latestEdit(lightbox) && lightbox.mode !== "free" && (
                <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2.5 py-1 text-[10px] font-medium text-orange-300">
                  Edited
                </span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openCompare(lightbox);
                }}
                disabled={!lightbox.file_available || !lightbox.original_url}
                title={
                  lightbox.original_url
                    ? "Compare the original photo with the 8K result"
                    : "The original photo is only kept for paid and admin results"
                }
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-orange-500/60 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Columns2 className="h-3.5 w-3.5" />
                Compare
              </button>
              {lightbox.mode === "free" ? (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      downloadOriginal(lightbox);
                    }}
                    disabled={!lightbox.original_url || !!activeDownload}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-orange-500/60 hover:text-orange-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download original
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      downloadWatermarked(lightbox);
                    }}
                    disabled={!!activeDownload}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-3.5 py-2 text-xs font-medium text-orange-300 transition-colors hover:bg-orange-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download 8K
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openHistoryEditor(lightbox);
                  }}
                  disabled={editorLoadingId === lightbox.id || !!activeDownload}
                  data-testid="history-lightbox-edit"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500/10 px-3.5 py-2 text-xs font-medium text-orange-300 transition-colors hover:bg-orange-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {editorLoadingId === lightbox.id ? (
                    <InlineProgress active estimateMs={2200} />
                  ) : (
                    <Pencil className="h-3.5 w-3.5" />
                  )}
                  {editorLoadingId === lightbox.id ? "Loading…" : "Edit & finalize"}
                </button>
              )}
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
        title="Edit & finalize"
        subtitle="Size, crop, adjust and brand, then finalize to download or share. Drafts auto-save."
        onDraftSave={handleHistoryEditorDraftSave}
        onFinalize={handleHistoryEditorFinalize}
        onDownload={handleHistoryEditorDownload}
        onCancel={closeHistoryEditor}
        applying={editorApplying}
        applyingProgress={editorProgress}
        applyingLabel="Downloading final image…"
        applyingProgressLabel="Preparing final 8K PNG"
        errorMessage={editorApplying || editorSaving ? "" : error}
        onSuccessSubmit={editorShowcaseAction ? openShowcaseFromEditor : null}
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

      <ShowcaseSubmitModal
        open={!!showcaseTarget}
        generation={showcaseTarget}
        update={showcaseUpdate}
        initialName={
          showcaseUpdate ? showcaseTarget?.showcase?.display_name || "" : ""
        }
        initialCaption={
          showcaseUpdate ? showcaseTarget?.showcase?.caption || "" : ""
        }
        previewSrc={showcasePreview}
        onClose={closeShowcaseModal}
        onSubmitted={handleShowcaseSubmitted}
      />
    </div>
  );
}
