import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Upload,
  Sparkles,
  RotateCcw,
  RotateCw,
  Crop,
  Undo2,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  Maximize2,
  Columns2,
  X,
  Stamp,
  Coins,
  Gift,
  ShieldCheck,
  ArrowRight,
  Lock,
  Save,
  Eye,
  ImagePlus,
  Star,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { ImageEditor } from "@/components/ImageEditor";
import { PromoWatermarkModal } from "@/components/PromoWatermarkModal";
import {
  RenderProgress,
  readAverageRenderSeconds,
  recordRenderSeconds,
} from "@/components/RenderProgress";
import { CaptchaWidget } from "@/components/CaptchaWidget";
import ShowcaseSubmitModal from "@/components/ShowcaseSubmitModal";
import { api, formatBytes, navigate, setCsrfToken, sleep } from "@/lib/api";
import { getDeviceToken } from "@/lib/device";
import {
  canvasToBlob,
  downloadBlob,
  fetchJsonUpload,
  fetchGenerationBytes,
  materializeUploadFile,
  optimizeImageForUpload,
  xhrUpload,
} from "@/lib/media";
import {
  ORIGINAL_PRESET,
  defaultEdit,
  formatUnitPrice,
  normalizeAngle,
  renderEditedCanvas,
} from "@/lib/editor";
import {
  WATERMARK_DEFAULTS,
  ensureWatermarkFont,
  normalizeWatermarkConfig,
} from "@/lib/watermark";
import { cn } from "@/lib/utils";

const XHR_TIMEOUT_MS = 180000;
const NETWORK_RETRY_DELAY_MS = 1500;
const PHOTO_NOTICE_MS = 9000;
const PREVIEW_HIGHLIGHT_MS = 1800;

function clientLog(level, message) {
  fetch("/client-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level, message }),
    keepalive: true,
  }).catch(() => {});
}

function newIdempotencyKey() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // crypto.randomUUID is unavailable in some non-secure contexts.
  }
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `k-${Date.now().toString(36)}-${rand()}-${rand()}`;
}

const INITIAL_DIAG = {
  stage: "idle",
  attempt: 0,
  transport: "",
  key: "",
  fileName: "",
  fileSize: 0,
  width: null,
  height: null,
  startedAt: 0,
  elapsed: 0,
  online: true,
  error: null,
};

const MAX_BASE64_UPLOAD_BYTES = 25 * 1024 * 1024;
const SAMPLE_PHOTO_URL = "/samples/street-before.webp";

const EXPORT_FORMATS = {
  png: {
    id: "png",
    label: "PNG",
    mime: "image/png",
    ext: "png",
    quality: undefined,
    note: "Lossless · largest file",
  },
  jpg: {
    id: "jpg",
    label: "JPG",
    mime: "image/jpeg",
    ext: "jpg",
    quality: 0.92,
    note: "Smaller file · great for sharing",
  },
  webp: {
    id: "webp",
    label: "WebP",
    mime: "image/webp",
    ext: "webp",
    quality: 0.92,
    note: "Smallest file · modern browsers",
  },
};

function formatUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "$1";
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}

async function fileToBase64(file) {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  } catch (cause) {
    const err = new Error("Could not read that photo — please pick it again.");
    err.name = "FileReadError";
    err.code = "base64_encode_failed";
    err.cause = cause;
    throw err;
  }
}

async function detectBrave() {
  try {
    if (typeof navigator === "undefined" || !navigator.brave) return false;
    if (typeof navigator.brave.isBrave === "function") {
      return !!(await navigator.brave.isBrave());
    }
    return true;
  } catch {
    return false;
  }
}

function initialDiag() {
  return {
    ...INITIAL_DIAG,
    online: typeof navigator !== "undefined" ? navigator.onLine : true,
  };
}

function showcaseStatusLabel(status) {
  switch (status) {
    case "pending":
      return "Pending review";
    case "approved":
      return "Approved";
    case "published":
      return "Published";
    case "rejected":
      return "Not selected";
    case "unpublished":
      return "Unpublished";
    default:
      return status || "";
  }
}

async function waitForGeneration(id, aliveRef) {
  const deadline = Date.now() + 9 * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(2000);
    if (!aliveRef.current) throw new Error("__cancelled__");
    const data = await api(`/api/generations/${id}`);
    const gen = data.generation;
    if (gen.status === "success" || gen.status === "failed") return gen;
  }
  const timeoutErr = new Error(
    "This is taking longer than expected. Check History in a moment — your result will appear there."
  );
  timeoutErr.name = "PollTimeoutError";
  timeoutErr.code = "poll_timeout";
  // Ambiguous: the generation may still be running server-side, so retries
  // keep the same idempotency key to resume polling instead of re-generating.
  timeoutErr.ambiguous = true;
  throw timeoutErr;
}

export default function GeneratorPage({ user, refreshUser, config }) {
  const fileInputRef = useRef(null);
  const aliveRef = useRef(true);
  const [selectedFile, setSelectedFile] = useState(null);
  const [originalUrl, setOriginalUrl] = useState(null);
  const [outputBlob, setOutputBlob] = useState(null);
  const [outputUrl, setOutputUrl] = useState(null);
  const [isConverting, setIsConverting] = useState(false);

  // Editor state (applied to the final generated image)
  const [baseImage, setBaseImage] = useState(null);
  const [edit, setEdit] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editedPreviewUrl, setEditedPreviewUrl] = useState(null);
  const [editedDims, setEditedDims] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [currentGeneration, setCurrentGeneration] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const [freeBlocked, setFreeBlocked] = useState(false);
  const uploadedThumbRef = useRef(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStartedAt, setProcessingStartedAt] = useState(null);
  const [renderAverage, setRenderAverage] = useState(() => readAverageRenderSeconds());
  const [status, setStatus] = useState({ type: "", message: "" });
  const [lightbox, setLightbox] = useState(null);

  // Photo pick UX, huge-photo handling and diagnostics state.
  const previewCardRef = useRef(null);
  const enhancedCardRef = useRef(null);
  const photoNoticeTimerRef = useRef(null);
  const highlightTimerRef = useRef(null);
  const processingRef = useRef(false);
  const filePrepRef = useRef(false);
  const selectedFileOwnedRef = useRef(false);
  const originalUrlRef = useRef(null);
  const outputUrlRef = useRef(null);
  const csrfTokenRef = useRef("");
  const wakeLockRef = useRef(null);
  const wakeLockWantedRef = useRef(false);
  const diagRef = useRef(initialDiag());
  const failedNetworkKeyRef = useRef(null);
  const failedNetworkFileRef = useRef(null);
  const lastProgressLogRef = useRef(-1);
  const [photoNotice, setPhotoNotice] = useState(null);
  const [previewHighlight, setPreviewHighlight] = useState(false);
  const [photoMeta, setPhotoMeta] = useState(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [diag, setDiag] = useState(initialDiag);
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [braveHelp, setBraveHelp] = useState(false);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [exportFormat, setExportFormat] = useState("png");

  const isAdmin = !!user?.is_admin;
  const promoLabel = isAdmin ? "Promo watermark" : "Marketing watermark";
  const tokenBalance = user?.token_balance ?? 0;
  const freeLeft = user?.free_generations_remaining ?? 0;
  const quotaMode = isAdmin
    ? "admin"
    : tokenBalance > 0
    ? "paid"
    : freeLeft > 0
    ? "free"
    : "none";
  const maxUploadMb = config?.maxUploadMb ?? 50;
  const freePerAccount = config?.freeGenerations ?? 2;
  const captcha = config?.captcha || {};
  const freeUnavailable = quotaMode === "free" && freeBlocked;
  const freeCaptchaRequired =
    quotaMode === "free" && !freeBlocked && !!captcha.enabled && !!captcha.site_key;
  const isPhotoBusy = isConverting || isOptimizing || isPreparingPhoto;
  const uploadBusy = isPhotoBusy || isProcessing || isExporting || sampleLoading;
  const tokenPacks = Array.isArray(config?.tokenPacks) ? config.tokenPacks : [];
  const entryPack = tokenPacks.reduce((best, pack) => {
    if (!pack || !Number.isFinite(Number(pack.amount_usd))) return best;
    if (!best || Number(pack.amount_usd) < Number(best.amount_usd)) return pack;
    return best;
  }, null);
  const entryPriceLabel = entryPack ? formatUsd(entryPack.amount_usd) : "$1";
  const entryPackLabel = entryPack
    ? `${formatUsd(entryPack.amount_usd)} for ${entryPack.tokens} image${entryPack.tokens === 1 ? "" : "s"}`
    : "from $1 for 2 images";
  const bestUnitPrice = Number(config?.bestUnitPriceUsd);
  const bestPerImage = Number.isFinite(bestUnitPrice) && bestUnitPrice > 0
    ? formatUnitPrice(bestUnitPrice)
    : null;
  const emailVerificationPending = !!(config?.emailEnabled && user?.email_verified === false);
  const readyEmailEnabled = !!(
    config?.emailEnabled &&
    user?.email &&
    !String(user.email).toLowerCase().endsWith("@oauth.local")
  );
  // Free trial generations always carry a watermark; paid/admin generations
  // default to watermark off (the user can still switch it on).
  const [watermarkOn, setWatermarkOn] = useState(quotaMode === "free");
  // Marketing/promo watermark applied client-side during preview/export.
  // Available on clean paid/admin results; free-trial results stay locked.
  const [promoWatermark, setPromoWatermark] = useState(() =>
    normalizeWatermarkConfig({ ...WATERMARK_DEFAULTS, enabled: false })
  );
  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [promoPreviewSrc, setPromoPreviewSrc] = useState("");
  const promoActive = !!promoWatermark.enabled;
  // Free-trial results are watermarked and must not be cropped/rotated
  // client-side (which could crop the watermark away). Paid and admin results
  // remain fully editable. Fall back to the watermark flag when mode is
  // missing on older payloads.
  const freeTrialResult = !!currentGeneration && !isAdmin && (
    currentGeneration.mode === "free" ||
    ((!currentGeneration.mode || currentGeneration.mode === "free") &&
      !!currentGeneration.watermark)
  );
  const exportSpec = EXPORT_FORMATS[exportFormat] || EXPORT_FORMATS.png;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (originalUrlRef.current) {
        URL.revokeObjectURL(originalUrlRef.current);
        originalUrlRef.current = null;
      }
      if (outputUrlRef.current) {
        URL.revokeObjectURL(outputUrlRef.current);
        outputUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    originalUrlRef.current = originalUrl;
  }, [originalUrl]);

  useEffect(() => {
    outputUrlRef.current = outputUrl;
  }, [outputUrl]);

  // ── Diagnostics helpers ──────────────────────────────────────────────
  const patchDiag = (patch) => {
    diagRef.current = { ...diagRef.current, ...patch };
    setDiag(diagRef.current);
  };

  const describeDiag = (extra = "") => {
    const d = diagRef.current;
    const parts = [
      d.stage ? `stage=${d.stage}` : null,
      d.attempt ? `attempt=${d.attempt}` : null,
      d.key ? `key=${String(d.key).slice(0, 8)}` : null,
      d.fileName ? `file="${d.fileName}"` : null,
      d.fileSize ? `size=${d.fileSize}` : null,
      d.width && d.height ? `dims=${d.width}x${d.height}` : null,
      `online=${d.online ? 1 : 0}`,
      d.startedAt ? `elapsed=${((Date.now() - d.startedAt) / 1000).toFixed(1)}s` : null,
      d.error
        ? `error=${d.error.name || "Error"}: ${d.error.message || ""} (status=${
            d.error.status ?? "?"
          }, code=${d.error.code || "-"})`
        : null,
      extra || null,
    ].filter(Boolean);
    return parts.join(" ");
  };

  const enhanceLog = (level, label, extra = "", { includeUa = false } = {}) => {
    const ua =
      includeUa && typeof navigator !== "undefined"
        ? ` ua="${String(navigator.userAgent || "").slice(0, 160)}"`
        : "";
    clientLog(level, `enhance ${label} ${describeDiag(extra)}${ua}`);
  };

  // ── CSRF token for the XHR upload ────────────────────────────────────
  // lib/api.js keeps its token module-private, so read it from /api/auth/me
  // and cache it here (and mirror it into api.js for the other calls).
  async function getCsrfToken({ force = false } = {}) {
    if (!force && csrfTokenRef.current) return csrfTokenRef.current;
    try {
      const data = await api("/api/auth/me");
      if (data?.csrf_token) {
        csrfTokenRef.current = data.csrf_token;
        setCsrfToken(data.csrf_token);
      }
    } catch {
      // Keep the cached token; the upload will surface any real failure.
    }
    return csrfTokenRef.current;
  }

  useEffect(() => {
    getCsrfToken();
  }, []);

  // ── Screen Wake Lock while enhancing ─────────────────────────────────
  async function acquireWakeLock() {
    wakeLockWantedRef.current = true;
    if (typeof navigator === "undefined" || !navigator.wakeLock?.request) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (wakeLockRef.current) return;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!wakeLockWantedRef.current) {
        try {
          await sentinel.release?.();
        } catch {
          // ignore
        }
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener?.("release", () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
      });
    } catch (err) {
      clientLog(
        "warn",
        `wake lock unavailable: ${err?.name || "Error"} ${err?.message || ""}`.trim()
      );
    }
  }

  function releaseWakeLock() {
    wakeLockWantedRef.current = false;
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (!sentinel) return;
    try {
      const pending = sentinel.release?.();
      if (pending && typeof pending.catch === "function") pending.catch(() => {});
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        wakeLockWantedRef.current &&
        !wakeLockRef.current
      ) {
        acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      releaseWakeLock();
    };
  }, []);

  useEffect(() => {
    const onConnectivity = () => {
      patchDiag({ online: typeof navigator !== "undefined" ? navigator.onLine : true });
    };
    window.addEventListener("online", onConnectivity);
    window.addEventListener("offline", onConnectivity);
    return () => {
      window.removeEventListener("online", onConnectivity);
      window.removeEventListener("offline", onConnectivity);
    };
  }, []);

  useEffect(
    () => () => {
      if (photoNoticeTimerRef.current) clearTimeout(photoNoticeTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    },
    []
  );

  // ── Photo notice + preview scroll/highlight ──────────────────────────
  const dismissPhotoNotice = () => {
    if (photoNoticeTimerRef.current) {
      clearTimeout(photoNoticeTimerRef.current);
      photoNoticeTimerRef.current = null;
    }
    setPhotoNotice(null);
  };

  const scrollToPreview = ({ highlight = true } = {}) => {
    const el = previewCardRef.current;
    if (!el) return;
    try {
      const header =
        document.querySelector("header.sticky") || document.querySelector("header");
      const headerH = header ? Math.round(header.getBoundingClientRect().height) : 64;
      el.style.scrollMarginTop = `${headerH + 12}px`;
      const reduceMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      el.focus?.({ preventScroll: true });
    } catch {
      // Older browsers may not support scrollIntoView options.
    }
    if (highlight) {
      setPreviewHighlight(true);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        highlightTimerRef.current = null;
        setPreviewHighlight(false);
      }, PREVIEW_HIGHLIGHT_MS);
    }
  };

  const scrollToEnhanced = () => {
    const el = enhancedCardRef.current;
    if (!el) return;
    try {
      const reduceMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    } catch {
      // Older browsers may not support scrollIntoView options.
    }
  };

  useEffect(() => {
    setWatermarkOn(quotaMode === "free");
  }, [quotaMode]);

  useEffect(() => {
    setFreeBlocked(false);
  }, [user?.id]);

  useEffect(() => {
    if (!lightbox) return;
    dismissPhotoNotice();
    const onKeyDown = (e) => {
      if (e.key === "Escape") setLightbox(null);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightbox]);

  // Load the generated image for editing.
  useEffect(() => {
    if (!outputUrl) {
      setBaseImage(null);
      setEdit(null);
      setEditorOpen(false);
      setEditedPreviewUrl(null);
      setEditedDims(null);
      return;
    }

    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (cancelled) return;
      setBaseImage(img);
      setEdit({
        ...defaultEdit(img.naturalWidth, img.naturalHeight),
        exportMode: "max",
      });
      setEditorOpen(false);
    };
    img.onerror = () => {
      if (cancelled) return;
      setStatus({
        type: "error",
        message: "Could not load the enhanced image for editing.",
      });
    };
    img.src = outputUrl;
    return () => {
      cancelled = true;
    };
  }, [outputUrl]);

  // Store a small preview thumbnail for History so the grid never has to
  // download the full 8K PNG from Kie.ai.
  useEffect(() => {
    if (!baseImage || !currentGeneration?.id) return;
    // Watermarked results get a server-generated preview that already has the
    // watermark baked in; never accept a client-made thumbnail for them.
    if (currentGeneration.watermark) return;
    const genId = currentGeneration.id;
    if (uploadedThumbRef.current === genId) return;
    const canvas = renderEditedCanvas(
      baseImage,
      defaultEdit(baseImage.naturalWidth, baseImage.naturalHeight),
      1280
    );
    canvasToBlob(canvas, "image/jpeg", 0.82)
      .then((blob) =>
        api(`/api/generations/${genId}/thumb`, {
          method: "POST",
          body: blob,
          headers: { "Content-Type": "image/jpeg" },
        })
      )
      .then(() => {
        uploadedThumbRef.current = genId;
      })
      .catch((err) => {
        clientLog("warn", `thumbnail upload failed: ${err?.message || err}`);
      });
  }, [baseImage, currentGeneration]);

  // Edited preview (rotation auto-zoom + crop + optional promo watermark).
  useEffect(() => {
    if (!baseImage || !edit) {
      setEditedPreviewUrl(null);
      setEditedDims(null);
      return;
    }
    if (freeTrialResult) {
      // Never re-render a free-trial result: show the full watermarked PNG
      // exactly as served so the user cannot produce an edited/clean preview.
      setEditedPreviewUrl(null);
      setEditedDims({
        w: Math.max(1, baseImage.naturalWidth),
        h: Math.max(1, baseImage.naturalHeight),
      });
      return undefined;
    }
    let cancelled = false;
    const render = async () => {
      if (promoActive) {
        await ensureWatermarkFont(promoWatermark.font, promoWatermark.weight);
      }
      if (cancelled) return;
      const canvas = renderEditedCanvas(
        baseImage,
        edit,
        1400,
        promoActive ? promoWatermark : null
      );
      setEditedPreviewUrl(canvas.toDataURL("image/jpeg", 0.92));
      setEditedDims({
        w: Math.max(1, Math.round(edit.outW)),
        h: Math.max(1, Math.round(edit.outH)),
      });
    };
    render();
    return () => {
      cancelled = true;
    };
  }, [baseImage, edit, promoActive, promoWatermark, freeTrialResult]);

  const resetOutput = () => {
    if (outputUrlRef.current) {
      URL.revokeObjectURL(outputUrlRef.current);
      outputUrlRef.current = null;
    }
    setOutputUrl(null);
    setOutputBlob(null);
  };

  const handleFile = async (file) => {
    if (!file) return;
    if (processingRef.current || filePrepRef.current) return;
    patchDiag({
      stage: "selecting",
      attempt: 0,
      key: "",
      startedAt: 0,
      elapsed: 0,
      error: null,
      online: typeof navigator !== "undefined" ? navigator.onLine : true,
      fileName: file.name || "photo",
      fileSize: file.size || 0,
      width: null,
      height: null,
    });
    const name = (file.name || "").toLowerCase();
    const isHeic =
      /\.(heic|heif)$/.test(name) ||
      file.type === "image/heic" ||
      file.type === "image/heif";
    const isKnownImage =
      (file.type || "").startsWith("image/") || isHeic || /\.(jpe?g|png|webp)$/.test(name);
    if (!isKnownImage) {
      patchDiag({ stage: "idle" });
      setStatus({
        type: "error",
        message: "Please choose a JPEG, PNG, WebP, or HEIC image.",
      });
      return;
    }
    if (file.size > maxUploadMb * 1024 * 1024) {
      patchDiag({ stage: "idle" });
      setStatus({
        type: "error",
        message: `That image is too large. Maximum size is ${maxUploadMb} MB.`,
      });
      return;
    }

    dismissPhotoNotice();
    filePrepRef.current = true;
    setIsPreparingPhoto(true);
    setStatus({ type: "loading", message: "Preparing photo…" });
    try {
      // Android Chrome/Brave can hand out a content-URI File whose read
      // permission expires when the tab is backgrounded or the picker is
      // reclaimed. Read the bytes once now and use the owned in-memory File
      // for preview, HEIC conversion, optimisation and every upload transport.
      let ownedFile;
      try {
        ownedFile = await materializeUploadFile(file);
      } catch (readErr) {
        if (!aliveRef.current) return;
        const errInfo = {
          name: readErr?.name || "FileReadError",
          message:
            readErr?.message || "Could not read that photo — please pick it again.",
          status: null,
          code: readErr?.code || "file_read_failed",
        };
        patchDiag({ stage: "failed", error: errInfo });
        enhanceLog(
          "error",
          "photo read failed",
          `during=read file="${file.name || "photo"}" size=${file.size || 0}`
        );
        setStatus({
          type: "error",
          message: errInfo.message,
          reselect: true,
          retry: false,
          diag: true,
        });
        return;
      }
      if (!aliveRef.current) return;

      let readyFile = ownedFile;
      if (isHeic) {
        setIsConverting(true);
        setStatus({ type: "loading", message: "Converting HEIC photo to JPEG…" });
        try {
          const { default: heic2any } = await import("heic2any");
          const converted = await heic2any({
            blob: ownedFile,
            toType: "image/jpeg",
            quality: 0.92,
          });
          const blob = Array.isArray(converted) ? converted[0] : converted;
          const baseName = (ownedFile.name || "photo").replace(/\.(heic|heif)$/i, "");
          readyFile = new File([blob], `${baseName}.jpg`, {
            type: "image/jpeg",
            lastModified: Date.now(),
          });
        } catch (err) {
          console.error(err);
          clientLog("error", `heic conversion failed: ${err?.message || err}`);
          patchDiag({ stage: "idle" });
          setStatus({
            type: "error",
            message:
              "Could not convert that HEIC photo. Try exporting it as JPEG from your phone or Photos app.",
            reselect: true,
            retry: false,
          });
          return;
        } finally {
          if (aliveRef.current) setIsConverting(false);
        }
        if (!aliveRef.current) return;
      }

      // Downscale only genuinely huge photos: longest edge > 4096 px or > 8 MB.
      let meta = {
        width: null,
        height: null,
        optimized: false,
        originalBytes: ownedFile.size,
        originalWidth: null,
        originalHeight: null,
      };
      patchDiag({
        stage: "optimizing",
        fileName: readyFile.name || "photo",
        fileSize: readyFile.size,
      });
      try {
        const result = await optimizeImageForUpload(readyFile, {
          onOptimizing: ({ width, height, originalBytes }) => {
            if (!aliveRef.current) return;
            setIsOptimizing(true);
            clientLog(
              "info",
              `photo optimizing "${ownedFile.name || "photo"}": ${width}x${height} size=${originalBytes}`
            );
            setStatus({ type: "loading", message: "Optimizing large photo…" });
          },
        });
        if (!aliveRef.current) return;
        readyFile = result.file;
        meta = result;
        if (result.optimized) {
          clientLog(
            "info",
            `photo optimized "${ownedFile.name || "photo"}": ${result.originalWidth}x${result.originalHeight} ` +
              `${result.originalBytes}B -> ${result.width}x${result.height} ${readyFile.size}B`
          );
        }
      } catch (err) {
        // optimizeImageForUpload already falls back to the original; keep going.
        clientLog("warn", `photo optimize failed: ${err?.message || err}`);
      } finally {
        if (aliveRef.current) setIsOptimizing(false);
      }
      if (!aliveRef.current) return;

      if (readyFile.size > maxUploadMb * 1024 * 1024) {
        patchDiag({ stage: "idle" });
        setStatus({
          type: "error",
          message: `That image is too large after conversion. Maximum size is ${maxUploadMb} MB.`,
        });
        return;
      }

      const nextUrl = URL.createObjectURL(readyFile);
      if (originalUrlRef.current) URL.revokeObjectURL(originalUrlRef.current);
      originalUrlRef.current = nextUrl;
      selectedFileOwnedRef.current = true;
      setSelectedFile(readyFile);
      setOriginalUrl(nextUrl);
      setPhotoMeta(meta);
      setLightbox(null);
      resetOutput();
      setCurrentGeneration(null);
      setShowcaseOpen(false);
      setUploadProgress(null);
      setExportFormat("png");
      failedNetworkKeyRef.current = null;
      failedNetworkFileRef.current = null;
      setStatus({ type: "", message: "" });
      patchDiag({
        stage: "ready",
        attempt: 0,
        key: "",
        startedAt: 0,
        elapsed: 0,
        error: null,
        fileName: readyFile.name || "photo",
        fileSize: readyFile.size,
        width: meta.width || null,
        height: meta.height || null,
      });

      // Toast + "View photo" action; auto-scroll the preview card into view only
      // after the file is fully prepared (never for rejected files).
      setPhotoNotice({
        fileName: readyFile.name || "photo",
        fileSize: readyFile.size,
      });
      if (photoNoticeTimerRef.current) clearTimeout(photoNoticeTimerRef.current);
      photoNoticeTimerRef.current = setTimeout(() => {
        photoNoticeTimerRef.current = null;
        setPhotoNotice(null);
      }, PHOTO_NOTICE_MS);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (aliveRef.current) scrollToPreview({ highlight: true });
        });
      });
    } finally {
      filePrepRef.current = false;
      if (aliveRef.current) {
        setIsPreparingPhoto(false);
        setIsConverting(false);
        setIsOptimizing(false);
      }
    }
  };

  const loadSamplePhoto = async () => {
    if (processingRef.current || uploadBusy) return;
    if (filePrepRef.current) return;
    setSampleLoading(true);
    try {
      const res = await fetch(SAMPLE_PHOTO_URL, { cache: "force-cache" });
      if (!res.ok) throw new Error("Could not load the sample photo. Please upload your own instead.");
      const blob = await res.blob();
      if (!aliveRef.current) return;
      const file = new File([blob], "sample-photo.webp", {
        type: blob.type || "image/webp",
        lastModified: Date.now(),
      });
      await handleFile(file);
    } catch (err) {
      if (!aliveRef.current) return;
      setStatus({
        type: "error",
        message: err?.message || "Could not load the sample photo. Please upload your own instead.",
      });
    } finally {
      if (aliveRef.current) setSampleLoading(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (processingRef.current || uploadBusy || filePrepRef.current) return;
    handleFile(e.dataTransfer.files?.[0]);
  };

  const runEnhance = async (options = {}) => {
    if (processingRef.current) return;
    if (!selectedFile) return;
    if (freeUnavailable) return;
    if (quotaMode === "none") {
      setStatus({
        type: "error",
        message: "You are out of credits. Top up tokens to keep enhancing.",
      });
      return;
    }

    // Idempotency key: one fresh key per user-initiated enhance attempt. After
    // an ambiguous network failure (or a polling dropout) the same key is kept
    // for the automatic retry and for a manual retry, so a request that actually
    // reached the server is never generated/charged twice. Definitive failures
    // (HTTP errors, generation failed) get a new key on the next attempt.
    const reuseNetworkKey = !!(
      failedNetworkKeyRef.current && failedNetworkFileRef.current === selectedFile
    );
    const idemKey =
      options.idemKey || (reuseNetworkKey ? failedNetworkKeyRef.current : newIdempotencyKey());

    // A network retry replays the same key, which the server dedupes before the
    // single-use captcha check, so it doesn't need a fresh captcha token.
    if (freeCaptchaRequired && !captchaToken && !reuseNetworkKey) {
      setStatus({
        type: "error",
        message: "Please complete the quick human check below before using the free trial.",
      });
      return;
    }

    // Defensive fallback for pre-existing state created before owned-file
    // materialisation existed: read the bytes again before uploading so a
    // picker content URI cannot expire mid-flight.
    let ownedForRun = selectedFile;
    if (!selectedFileOwnedRef.current) {
      try {
        ownedForRun = await materializeUploadFile(selectedFile);
        selectedFileOwnedRef.current = true;
        if (!aliveRef.current) return;
        setSelectedFile(ownedForRun);
      } catch (readErr) {
        if (!aliveRef.current) return;
        const errInfo = {
          name: readErr?.name || "FileReadError",
          message:
            readErr?.message || "Could not read that photo — please pick it again.",
          status: null,
          code: readErr?.code || "file_read_failed",
        };
        patchDiag({ stage: "failed", error: errInfo });
        enhanceLog("error", "photo read failed", "during=preflight");
        setStatus({
          type: "error",
          message: errInfo.message,
          reselect: true,
          retry: false,
          diag: true,
        });
        return;
      }
    }

    processingRef.current = true;
    setIsProcessing(true);
    setProcessingStartedAt(Date.now());
    setLightbox(null);
    resetOutput();
    setCurrentGeneration(null);
    setShowcaseOpen(false);
    setUploadProgress(0);
    setBraveHelp(false);

    const fileForRun = ownedForRun;
    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    lastProgressLogRef.current = -1;
    setStatus({ type: "loading", message: "Preparing upload…" });
    let braveBrowser = false;
    try {
      braveBrowser = await detectBrave();
    } catch {
      braveBrowser = false;
    }
    const mobileUa =
      typeof navigator !== "undefined" &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    patchDiag({
      stage: "uploading",
      attempt: 1,
      key: idemKey,
      fileName: fileForRun.name || "photo",
      fileSize: fileForRun.size,
      width: photoMeta?.width || null,
      height: photoMeta?.height || null,
      startedAt: Date.now(),
      elapsed: 0,
      online,
      error: null,
    });
    enhanceLog(
      "info",
      "start",
      `mode=${quotaMode} watermark=${watermarkOn ? "on" : "off"} captcha=${
        freeCaptchaRequired ? "on" : "off"
      } reuseKey=${reuseNetworkKey ? 1 : 0} brave=${braveBrowser ? 1 : 0}`,
      { includeUa: true }
    );
    acquireWakeLock();
    let fileReadError = null;

    try {
      const deviceToken = await getDeviceToken();
      // Refresh the CSRF token right before uploading (falls back to cache).
      await getCsrfToken({ force: true });
      if (!aliveRef.current) throw new Error("__cancelled__");

      const buildFormData = () => {
        const formData = new FormData();
        formData.append("image", fileForRun);
        formData.append("watermark", watermarkOn ? "on" : "off");
        formData.append("idempotency_key", idemKey);
        if (deviceToken) formData.append("device_token", deviceToken);
        if (freeCaptchaRequired) formData.append("captcha_token", captchaToken);
        return formData;
      };

      // Binary uploads can be blocked by mobile Brave Shields before they
      // leave the device. Normal browsers try raw first, then multipart, then
      // JSON base64 (text-only); mobile Brave tries base64 first (see below).
      const allTransports =
        fileForRun.size <= MAX_BASE64_UPLOAD_BYTES
          ? ["raw", "multipart", "base64"]
          : ["raw", "multipart"];
      // Brave on Android has been observed cancelling binary uploads before
      // they reach the server. Try text-only JSON base64 first there (it uses
      // fetch, like /client-log which Shields allows), then the binary
      // transports as a fallback.
      const transports =
        braveBrowser && mobileUa && allTransports.includes("base64")
          ? ["base64", "raw", "multipart"]
          : allTransports;
      const MAX_ATTEMPTS = transports.length;
      let data = null;
      let uploadHttpStatus = 0;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        if (!aliveRef.current) throw new Error("__cancelled__");
        const transport = transports[attempt - 1];
        patchDiag({ stage: "uploading", attempt, transport, error: null });
        const attemptStarted = Date.now();
        lastProgressLogRef.current = -1;
        try {
          const headers = { "X-Idempotency-Key": idemKey };
          if (csrfTokenRef.current) headers["X-CSRF-Token"] = csrfTokenRef.current;
          let requestBody;
          let requestUrl = "/api/enhance";
          if (transport === "raw") {
            requestUrl = `/api/enhance?filename=${encodeURIComponent(
              fileForRun.name || "photo.jpg"
            )}`;
            headers["Content-Type"] = fileForRun.type || "application/octet-stream";
            headers["X-Watermark"] = watermarkOn ? "on" : "off";
            if (deviceToken) headers["X-Device-Token"] = deviceToken;
            if (freeCaptchaRequired) headers["X-Captcha-Token"] = captchaToken;
            requestBody = fileForRun;
          } else if (transport === "base64") {
            headers["Content-Type"] = "application/json";
            requestBody = JSON.stringify({
              image_base64: await fileToBase64(fileForRun),
              filename: fileForRun.name || "photo.jpg",
              watermark: watermarkOn ? "on" : "off",
              idempotency_key: idemKey,
              device_token: deviceToken || "",
              captcha_token: freeCaptchaRequired ? captchaToken : "",
            });
            setStatus({
              type: "loading",
              message: attempt > 1 ? "Retrying upload…" : "Uploading…",
            });
          } else {
            requestBody = buildFormData();
          }
          enhanceLog(
            "info",
            "upload transport",
            `transport=${transport} attempt=${attempt}`
          );
          const onProgress = (percent) => {
            if (!aliveRef.current) return;
            setUploadProgress(percent);
            setStatus({
              type: "loading",
              message:
                attempt > 1 ? `Retrying upload — ${percent}%…` : `Uploading ${percent}%…`,
            });
            // Throttle progress diagnostics to 25% milestones (plus 100%).
            const milestone = Math.floor(percent / 25) * 25;
            if (percent >= 100 || milestone > lastProgressLogRef.current) {
              lastProgressLogRef.current = milestone;
              enhanceLog("info", "upload progress", `percent=${percent}%`);
            }
          };
          const result =
            transport === "base64"
              ? await fetchJsonUpload("/api/enhance", requestBody, {
                  headers,
                  timeoutMs: XHR_TIMEOUT_MS,
                  onProgress,
                })
              : await xhrUpload(requestUrl, requestBody, {
                  headers,
                  timeoutMs: XHR_TIMEOUT_MS,
                  onProgress,
                });
          data = result.data;
          uploadHttpStatus = result.status;
          if (!data?.generation?.id) {
            const bad = new Error("The server returned an unexpected response. Please try again.");
            bad.name = "ApiError";
            bad.status = result.status;
            bad.code = "bad_response";
            throw bad;
          }
          break;
        } catch (err) {
          const isNetwork = !!err?.isNetworkError || err?.status === 0;
          const base64EncodeFailed =
            transport === "base64" && err?.code === "base64_encode_failed";
          if (base64EncodeFailed) fileReadError = err;
          if (base64EncodeFailed && attempt < MAX_ATTEMPTS && aliveRef.current) {
            patchDiag({
              attempt,
              transport,
              error: {
                name: err.name || "Error",
                message: err.message || "Could not read that photo.",
                status: null,
                code: err.code,
              },
            });
            enhanceLog(
              "warn",
              "base64 encode failed",
              `transport=${transport} after=${((Date.now() - attemptStarted) / 1000).toFixed(1)}s message="${err.message || "Could not read that photo."}"`
            );
            patchDiag({ stage: "retrying", error: null });
            await sleep(300);
            if (!aliveRef.current) throw err;
            continue;
          }
          if (!isNetwork) throw err;
          // Whether the server received this upload is unknown: keep the key.
          patchDiag({
            attempt,
            transport,
            online: typeof navigator !== "undefined" ? navigator.onLine : true,
            error: {
              name: err.name || "NetworkError",
              message: err.message || "Network error",
              status: 0,
              code: err.code || "network_error",
            },
          });
          enhanceLog(
            "warn",
            "network error",
            `transport=${transport} after=${((Date.now() - attemptStarted) / 1000).toFixed(1)}s`
          );
          if (attempt < MAX_ATTEMPTS && aliveRef.current) {
            patchDiag({ stage: "retrying", error: null });
            enhanceLog(
              "info",
              "retry",
              `in=${NETWORK_RETRY_DELAY_MS / 1000}s sameKey=1 attempt=${attempt + 1}`
            );
            setUploadProgress(0);
            setStatus({ type: "loading", message: "Connection dropped — retrying safely…" });
            await sleep(NETWORK_RETRY_DELAY_MS);
            if (!aliveRef.current) throw new Error("__cancelled__");
            continue;
          }
          throw err;
        }
      }
      if (!aliveRef.current) throw new Error("__cancelled__");

      // HTTP 202: the photo is stored and the background worker renders it.
      // A free-trial captcha token is single-use, so reset it now.
      if (freeCaptchaRequired) {
        setCaptchaToken("");
        setCaptchaKey((k) => k + 1);
      }
      setUploadProgress(null);
      if (data.user) refreshUser(data.user);
      failedNetworkKeyRef.current = null;
      failedNetworkFileRef.current = null;

      patchDiag({ stage: "queued", error: null });
      enhanceLog(
        "info",
        "queued",
        `gen=${data.generation.id} http=${uploadHttpStatus} replay=${
          data.idempotent_replay ? 1 : 0
        }`
      );
      patchDiag({ stage: "polling" });
      const readyHint = readyEmailEnabled
        ? "We'll email you when it's ready."
        : "Your result will appear in History.";
      setStatus({
        type: "loading",
        message:
          "Queued — rendering 8K PNG… this usually takes 30–90 seconds. " +
          `You can close or refresh this tab; rendering continues on our servers. ${readyHint}`,
      });

      const gen = await waitForGeneration(data.generation.id, aliveRef);
      if (!aliveRef.current) throw new Error("__cancelled__");
      if (gen.status !== "success") {
        const genErr = new Error(gen.error || "Generation failed.");
        genErr.name = "GenerationError";
        genErr.code = "generation_failed";
        throw genErr;
      }

      patchDiag({ stage: "fetching" });
      enhanceLog(
        "info",
        "rendered",
        `gen=${gen.id} duration=${gen.duration_seconds ?? "?"}s watermark=${
          gen.watermark ? 1 : 0
        }`
      );
      setCurrentGeneration(gen);
      setStatus({ type: "loading", message: "Fetching your 8K result…" });
      let blob;
      try {
        blob = await fetchGenerationBytes(gen);
      } catch (fetchErr) {
        // The generation already succeeded and was charged: keep the key so a
        // manual Retry replays this generation and only re-fetches the bytes.
        if (fetchErr && typeof fetchErr === "object") fetchErr.keepKey = true;
        throw fetchErr;
      }
      if (!aliveRef.current) throw new Error("__cancelled__");

      setOutputBlob(blob);
      const nextOutputUrl = URL.createObjectURL(blob);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
      outputUrlRef.current = nextOutputUrl;
      setOutputUrl(nextOutputUrl);
      const retentionDays = config?.historyRetentionDays ?? 14;
      const doneElapsed = diagRef.current.startedAt
        ? (Date.now() - diagRef.current.startedAt) / 1000
        : 0;
      patchDiag({ stage: "done", elapsed: doneElapsed, error: null });
      enhanceLog("info", "success", `gen=${gen.id} bytes=${blob.size}`);
      recordRenderSeconds(Number(gen.duration_seconds) || doneElapsed);
      setRenderAverage(readAverageRenderSeconds());
      const freeRun =
        !isAdmin && (gen.mode === "free" || (!gen.mode && !!gen.watermark));
      setStatus({
        type: "success",
        message: freeRun
          ? `Enhanced at 8K with the free-trial watermark. Download your PNG — it stays in History for ${retentionDays} days.`
          : `Enhanced at 8K. Compare, edit, crop, or download — in History for ${retentionDays} days.`,
      });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (aliveRef.current) scrollToEnhanced();
        });
      });
      refreshUser();
    } catch (err) {
      if (err?.message === "__cancelled__") return;
      if (freeCaptchaRequired) {
        setCaptchaToken("");
        setCaptchaKey((k) => k + 1);
      }
      console.error(err);
      const rawIsNetwork = !!err?.isNetworkError || err?.status === 0;
      const fileReadFailed =
        !!fileReadError &&
        (rawIsNetwork || err?.code === "base64_encode_failed");
      const effectiveErr = fileReadFailed
        ? Object.assign(new Error("Could not read that photo — please pick it again."), {
            name: "FileReadError",
            code: "file_read_failed",
            status: null,
            isNetworkError: false,
          })
        : err;
      const isNetwork =
        !fileReadFailed &&
        (!!effectiveErr?.isNetworkError || effectiveErr?.status === 0);
      if (isNetwork && braveBrowser) setBraveHelp(true);
      // Network errors, poll timeouts and post-generation fetch failures are
      // ambiguous: the server may already have (or still be) processing this
      // attempt, so keep the key. Definitive failures get a fresh key next time.
      if (isNetwork || effectiveErr?.ambiguous || effectiveErr?.keepKey) {
        // Keep the key so manual Retry replays the same server-side attempt.
        failedNetworkKeyRef.current = idemKey;
        failedNetworkFileRef.current = fileForRun;
      } else {
        failedNetworkKeyRef.current = null;
        failedNetworkFileRef.current = null;
      }
      if (effectiveErr?.code === "free_trial_unavailable") setFreeBlocked(true);
      const failedStage = diagRef.current.stage;
      const elapsed = diagRef.current.startedAt
        ? (Date.now() - diagRef.current.startedAt) / 1000
        : 0;
      patchDiag({
        stage: "failed",
        elapsed,
        online: typeof navigator !== "undefined" ? navigator.onLine : true,
        error: {
          name: effectiveErr?.name || "Error",
          message: effectiveErr?.message || "Enhancement failed.",
          status:
            typeof effectiveErr?.status === "number" ? effectiveErr.status : null,
          code: effectiveErr?.code || null,
          stage: failedStage,
        },
      });
      if (fileReadFailed) {
        enhanceLog(
          "error",
          "photo read failed",
          `during=upload file="${fileForRun.name || "photo"}"`
        );
      }
      enhanceLog("error", "failed", `during=${failedStage}`, { includeUa: true });
      refreshUser();
      if (!aliveRef.current) return;
      const reselect = effectiveErr?.code === "file_read_failed";
      const topup = effectiveErr?.code === "free_trial_unavailable";
      setStatus({
        type: "error",
        message: effectiveErr?.message || "Enhancement failed.",
        diag: true,
        retry: !reselect && !topup,
        reselect,
        topup,
      });
    } finally {
      processingRef.current = false;
      releaseWakeLock();
      if (aliveRef.current) {
        setUploadProgress(null);
        setIsProcessing(false);
        setProcessingStartedAt(null);
      }
    }
  };

  const rotateBy = (delta) => {
    if (freeTrialResult) return;
    setEdit((prev) =>
      prev ? { ...prev, rotation: normalizeAngle(prev.rotation + delta) } : prev
    );
  };

  const openEditor = () => {
    if (freeTrialResult) return;
    if (baseImage && edit) {
      dismissPhotoNotice();
      setEditorOpen(true);
      patchDiag({ stage: "editing" });
    }
  };

  const openPromoEditor = () => {
    if (!baseImage || !edit) return;
    dismissPhotoNotice();
    const clean = renderEditedCanvas(baseImage, edit, 1400);
    setPromoPreviewSrc(clean.toDataURL("image/jpeg", 0.92));
    setPromoModalOpen(true);
  };

  const applyPromoWatermark = (nextCfg) => {
    const normalized = normalizeWatermarkConfig({
      ...promoWatermark,
      ...(nextCfg || {}),
    });
    setPromoWatermark(normalized);
    setPromoModalOpen(false);
    setStatus({
      type: "success",
      message: normalized.enabled
        ? `${promoLabel} applied — Download PNG now includes it.`
        : `${promoLabel} removed from the preview and export.`,
    });
  };

  const applyEditor = (next) => {
    if (freeTrialResult) return;
    const { watermark: nextWatermark, ...nextEdit } = next || {};
    setPromoWatermark((prev) =>
      normalizeWatermarkConfig({
        ...prev,
        ...(nextWatermark || {}),
        enabled: !!nextWatermark?.enabled,
      })
    );
    if (nextWatermark?.enabled) setPromoModalOpen(false);
    setEdit({
      ...nextEdit,
      exportMode: nextEdit?.exportMode || "max",
    });
    setEditorOpen(false);
    patchDiag({ stage: "done" });
  };

  const closeEditor = () => {
    setEditorOpen(false);
    if (diagRef.current.stage === "editing") patchDiag({ stage: "done" });
  };

  const resetEdits = () => {
    if (freeTrialResult) return;
    if (baseImage) {
      setEdit({
        ...defaultEdit(baseImage.naturalWidth, baseImage.naturalHeight),
        exportMode: "max",
      });
    }
    setPromoWatermark((prev) => ({ ...prev, enabled: false }));
  };

  const handleDownload = async () => {
    if (!baseImage || !edit || isExporting) return;
    setIsExporting(true);
    try {
      if (freeTrialResult) {
        // Free-trial results are served pre-watermarked. Download the exact
        // server bytes without re-rendering so nothing can drop the watermark.
        const blob =
          outputBlob ||
          (currentGeneration ? await fetchGenerationBytes(currentGeneration) : null);
        if (!blob) throw new Error("The watermarked image is not available yet. Try again in a moment.");
        const base = (selectedFile?.name || "image").replace(/\.[^.]+$/, "");
        downloadBlob(blob, `${base}-8image-watermarked.png`);
        setStatus({
          type: "success",
          message: `Watermarked 8K PNG downloaded (${formatBytes(blob.size)}).`,
        });
        return;
      }
      if (promoActive) {
        await ensureWatermarkFont(promoWatermark.font, promoWatermark.weight);
      }
      const canvas = renderEditedCanvas(
        baseImage,
        edit,
        null,
        promoActive ? promoWatermark : null
      );
      let blob;
      try {
        blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (b) =>
              b
                ? resolve(b)
                : reject(new Error(`Could not build the ${exportSpec.label} file.`)),
            exportSpec.mime,
            exportSpec.quality
          );
        });
      } finally {
        // Release the full-resolution canvas backing store promptly (mobile).
        canvas.width = 0;
        canvas.height = 0;
      }
      const actualMime = (blob.type || exportSpec.mime).toLowerCase();
      const actualExt =
        actualMime === "image/jpeg" ? "jpg" : actualMime === "image/webp" ? "webp" : "png";
      const actualLabel =
        actualExt === "jpg" ? "JPG" : actualExt === "webp" ? "WebP" : "PNG";
      const fellBack = actualExt !== exportSpec.ext;
      const base = (selectedFile?.name || "image").replace(/\.[^.]+$/, "");
      const outW = Math.max(1, Math.round(edit.outW));
      const outH = Math.max(1, Math.round(edit.outH));
      const suffix =
        edit.presetId === ORIGINAL_PRESET ? "8k" : `${edit.presetId}-${outW}x${outH}`;
      downloadBlob(
        blob,
        `${base}-8image-${suffix}${promoActive ? (isAdmin ? "-promo" : "-marketing") : ""}.${actualExt}`
      );
      setStatus({
        type: "success",
        message:
          `Downloaded ${actualLabel} · ${formatBytes(blob.size)} · ${outW}×${outH} px` +
          `${promoActive ? ` · ${promoLabel.toLowerCase()}` : ""}.` +
          (fellBack
            ? ` This browser can't encode ${exportSpec.label}, so PNG was used instead.`
            : ""),
      });
    } catch (err) {
      console.error(err);
      clientLog("warn", `canvas export failed: ${err.message || err}`);
      // Full-resolution 8K canvas export can exceed mobile browser limits.
      // Fall back to the untouched full-resolution result so the user still
      // gets their image.
      if (currentGeneration) {
        try {
          const original = await fetchGenerationBytes(currentGeneration);
          const base = (selectedFile?.name || "image").replace(/\.[^.]+$/, "");
          downloadBlob(original, `${base}-8image-original.png`);
          setStatus({
            type: "success",
            message:
              "Your browser couldn't render the edit at full resolution (common on mobile), so the full-resolution image was downloaded instead. Save the edit and re-export on desktop if needed." +
              (promoActive
                ? ` ${promoLabel} was not included in this fallback download.`
                : "") +
              (exportSpec.id !== "png" ? " The requested format was not applied." : ""),
          });
          return;
        } catch (fallbackErr) {
          console.error(fallbackErr);
        }
      }
      setStatus({
        type: "error",
        message: err.message || "Could not export the edited image.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleReset = () => {
    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current);
      originalUrlRef.current = null;
    }
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    dismissPhotoNotice();
    setPreviewHighlight(false);
    setLightbox(null);
    resetOutput();
    setCurrentGeneration(null);
    setShowcaseOpen(false);
    setPromoModalOpen(false);
    setPromoPreviewSrc("");
    setPromoWatermark((prev) => ({ ...prev, enabled: false }));
    setSelectedFile(null);
    selectedFileOwnedRef.current = false;
    setOriginalUrl(null);
    setPhotoMeta(null);
    setUploadProgress(null);
    setIsDragging(false);
    setBraveHelp(false);
    setExportFormat("png");
    failedNetworkKeyRef.current = null;
    failedNetworkFileRef.current = null;
    patchDiag(initialDiag());
    setStatus({ type: "", message: "" });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const saveEdit = async () => {
    if (freeTrialResult) return;
    if (!currentGeneration?.id || !baseImage || !edit || savingEdit) return;
    setSavingEdit(true);
    try {
      const data = await api(`/api/generations/${currentGeneration.id}/edits`, {
        method: "POST",
        body: {
          label: `${edit.label || "Edited"}${promoActive ? (isAdmin ? " + promo" : " + marketing") : ""}`,
          preset_id: edit.presetId || "custom",
          rotation: Number(edit.rotation || 0),
          crop: edit.crop,
          export_mode: edit.exportMode || "max",
          out_w: Math.max(1, Math.round(edit.outW)),
          out_h: Math.max(1, Math.round(edit.outH)),
          watermark: promoActive ? promoWatermark : null,
        },
      });
      const retentionDays = config?.historyRetentionDays ?? 14;
      setStatus({
        type: "success",
        message: `Saved “${data.edit.label}” (${data.edit.out_w}×${data.edit.out_h} px) to History. You can download it there anytime before the ${retentionDays}-day expiry.`,
      });
    } catch (err) {
      setStatus({
        type: "error",
        message: err.message || "Could not save this edit to History.",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const enhancedSrc = editedPreviewUrl || outputUrl;
  const hasEdits = !freeTrialResult && !!edit && !!baseImage && (
    edit.rotation !== 0 ||
    edit.presetId !== ORIGINAL_PRESET ||
    edit.crop.x !== 0 ||
    edit.crop.y !== 0 ||
    edit.crop.w !== 1 ||
    edit.crop.h !== 1 ||
    edit.outW !== baseImage.naturalWidth ||
    edit.outH !== baseImage.naturalHeight ||
    promoActive
  );
  const showcaseInfo = currentGeneration?.showcase || null;
  const showcaseSubmitted = !!showcaseInfo?.status;
  const showShowcase =
    !!currentGeneration &&
    !isProcessing &&
    !!outputUrl &&
    !!(showcaseInfo?.eligible || showcaseInfo?.status);
  const diagStageLabel =
    diag.error?.stage && diag.error.stage !== diag.stage
      ? `${diag.error.stage} → ${diag.stage}`
      : diag.stage;
  const diagSummary = [
    `stage: ${diagStageLabel}`,
    diag.attempt ? `attempt ${diag.attempt}` : null,
    diag.transport ? `via ${diag.transport}` : null,
    diag.startedAt || diag.elapsed ? `${Math.max(0, Math.round(diag.elapsed || 0))}s` : null,
    diag.online ? "online" : "offline",
    diag.error?.status !== null && diag.error?.status !== undefined
      ? diag.error.status === 0
        ? "HTTP 0 (network)"
        : `HTTP ${diag.error.status}`
      : null,
    diag.error?.code || diag.error?.name || null,
  ]
    .filter(Boolean)
    .join(" · ");
  const diagFileSummary = [
    diag.fileName || null,
    diag.fileSize ? formatBytes(diag.fileSize) : null,
    diag.width && diag.height ? `${diag.width}×${diag.height}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex w-full flex-col gap-5 sm:gap-6">
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="flex flex-wrap items-end justify-between gap-3"
      >
        <div>
          <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
            Nano Banana 3 · 8K · PNG
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Enhance a photo
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Upload a phone photo and get a DSLR-quality 8K PNG — same composition, better
            light, color and detail.
          </p>
        </div>
        <div className="hidden items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 font-display text-[11px] text-muted-foreground sm:flex">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
          1 token = 1 image
        </div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.08 }}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={selectedFile ? "Change photo" : "Upload a photo"}
          aria-busy={isPhotoBusy || isProcessing || sampleLoading || undefined}
          aria-disabled={uploadBusy || undefined}
          onClick={() => {
            if (!uploadBusy) fileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (!uploadBusy) fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploadBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            "relative cursor-pointer rounded-2xl border border-dashed transition-all duration-200",
            selectedFile && originalUrl
              ? "p-3 text-left sm:p-6"
              : "p-6 text-center sm:p-10",
            "bg-card/40 hover:bg-card/70",
            uploadBusy && "cursor-wait",
            uploadBusy && "hover:border-border",
            isDragging
              ? "border-orange-500 bg-orange-500/5 shadow-[0_0_40px_rgba(249,115,22,0.15)]"
              : "border-border hover:border-orange-500/50"
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            className="hidden"
            disabled={uploadBusy}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              // Allow picking the same file again after a failure/reset.
              e.target.value = "";
              if (uploadBusy || processingRef.current) return;
              handleFile(picked);
            }}
          />
          {isPhotoBusy ? (
            <div className="flex flex-col items-center gap-2.5 py-2">
              <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
              <p className="text-sm font-medium text-foreground">
                {isConverting
                  ? "Converting HEIC photo…"
                  : isOptimizing
                  ? "Optimizing large photo…"
                  : "Preparing photo…"}
              </p>
              <p className="text-xs text-muted-foreground">Hang tight — this only takes a moment.</p>
            </div>
          ) : selectedFile && originalUrl ? (
            <div className="flex items-center justify-between gap-2 text-left sm:gap-4">
              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <img
                  src={originalUrl}
                  alt="Selected photo thumbnail"
                  className="h-12 w-12 shrink-0 rounded-xl border border-border object-cover sm:h-14 sm:w-14"
                />
                <div className="min-w-0 max-w-full">
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    Photo ready ✓
                  </span>
                  <p
                    className="mt-1 max-w-[116px] truncate text-sm font-medium text-foreground sm:max-w-xs"
                    title={selectedFile.name}
                  >
                    {selectedFile.name}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground sm:text-xs">
                    {formatBytes(selectedFile.size)}
                    {photoMeta?.optimized
                      ? ` · optimized${photoMeta.width && photoMeta.height ? ` to ${photoMeta.width}×${photoMeta.height}` : ""} from ${formatBytes(photoMeta.originalBytes)}`
                      : photoMeta?.width && photoMeta?.height
                      ? ` · ${photoMeta.width}×${photoMeta.height}`
                      : ""}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!uploadBusy) fileInputRef.current?.click();
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  disabled={uploadBusy}
                  title={
                    isProcessing
                      ? "Wait for the current enhancement to finish before changing the photo."
                      : undefined
                  }
                  className="px-2.5 sm:px-3.5"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Change photo
                </Button>
                <span className="hidden text-[11px] text-muted-foreground sm:inline">
                  {isProcessing ? "Wait for this enhancement to finish" : "or drop a new photo here"}
                </span>
              </div>
            </div>
          ) : (
            <>
              <motion.div
                animate={{ y: isDragging ? -4 : 0, scale: isDragging ? 1.04 : 1 }}
                className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-orange-500/10 border border-orange-500/30 text-orange-500"
              >
                <Upload className="h-5 w-5" />
              </motion.div>
              <p className="text-sm font-medium text-foreground">
                <span className="sm:hidden">Tap to upload a photo</span>
                <span className="hidden sm:inline">Click to upload </span>
                <span className="hidden font-normal text-muted-foreground sm:inline">
                  or drag &amp; drop a phone photo
                </span>
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                JPEG, PNG, WebP, or HEIC · up to {maxUploadMb} MB
              </p>
              <p className="mx-auto mt-1.5 max-w-sm text-[11px] leading-relaxed text-muted-foreground">
                Sharp, well-lit photos work best · avoid screenshots
              </p>
              <div className="mt-3 flex flex-col items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="try-sample-photo"
                  onClick={(e) => {
                    e.stopPropagation();
                    loadSamplePhoto();
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  disabled={uploadBusy}
                  className="min-h-11 px-4"
                >
                  {sampleLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="h-3.5 w-3.5" />
                  )}
                  {sampleLoading ? "Loading sample…" : "Try a sample photo"}
                </Button>
                <span className="text-[10px] text-muted-foreground/80">
                  No photo handy? Start with a real sample.
                </span>
              </div>
              <p className="mx-auto mt-3 flex max-w-md items-start justify-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground/90">
                <Clock className="mt-0.5 h-3 w-3 shrink-0 text-orange-400/80" />
                <span>
                  Rendering continues if you close or refresh this tab —{" "}
                  {readyEmailEnabled
                    ? "we'll email you when your result is ready, and it will also appear in History."
                    : "your result will appear in History."}
                </span>
              </p>
            </>
          )}
        </div>
      </motion.div>

      <div
        className={cn(
          "flex flex-col gap-2.5 rounded-2xl border px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between",
          quotaMode === "free" &&
            !freeBlocked &&
            "border-orange-500/30 bg-orange-500/[0.06] text-orange-100",
          quotaMode === "free" &&
            freeBlocked &&
            "border-amber-500/30 bg-amber-500/[0.06] text-amber-100",
          quotaMode === "paid" && "border-border bg-card/60 text-muted-foreground",
          quotaMode === "admin" && "border-border bg-card/60 text-muted-foreground",
          quotaMode === "none" && "border-red-500/30 bg-red-500/[0.06] text-red-200"
        )}
      >
        <div className="flex items-start gap-2.5">
          <span
            className={cn(
              "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border",
              quotaMode === "free" &&
                !freeBlocked &&
                "border-orange-500/30 bg-orange-500/10 text-orange-400",
              quotaMode === "free" &&
                freeBlocked &&
                "border-amber-500/30 bg-amber-500/10 text-amber-400",
              quotaMode === "paid" && "border-border bg-black/40 text-orange-400",
              quotaMode === "admin" && "border-border bg-black/40 text-orange-400",
              quotaMode === "none" && "border-red-500/30 bg-red-500/10 text-red-400"
            )}
          >
            {quotaMode === "free" && !freeBlocked && <Gift className="h-3.5 w-3.5" />}
            {quotaMode === "free" && freeBlocked && <AlertCircle className="h-3.5 w-3.5" />}
            {quotaMode === "paid" && <Coins className="h-3.5 w-3.5" />}
            {quotaMode === "admin" && <ShieldCheck className="h-3.5 w-3.5" />}
            {quotaMode === "none" && <AlertCircle className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1 leading-relaxed">
            {quotaMode === "free" && !freeBlocked && (
              <p>
                <strong className="font-semibold text-orange-200">Free trial</strong> —{" "}
                {freeLeft} of {freePerAccount} enhancements left.{" "}
                {emailVerificationPending
                  ? "Verify your email address to unlock them. "
                  : ""}
                Free trial images include a watermark and can&apos;t be cropped or rotated;
                top up for clean 8K images you can crop and resize.
              </p>
            )}
            {quotaMode === "free" && freeBlocked && (
              <p>
                <strong className="font-semibold text-amber-200">
                  Free trial unavailable
                </strong>{" "}
                — the free-trial limit was reached for this account, device, or network. You
                can still enhance photos with prepaid tokens: {entryPackLabel}
                {bestPerImage ? `, down to ${bestPerImage}/image` : ""}. No subscription.
              </p>
            )}
            {quotaMode === "paid" && (
              <p>
                <strong className="font-semibold text-foreground">
                  {tokenBalance} token{tokenBalance === 1 ? "" : "s"}
                </strong>{" "}
                available · 1 token per image · Watermark off by default. Add a{" "}
                <span className="text-foreground">Marketing watermark</span> after enhancement
                to brand exports for Instagram and marketing.
              </p>
            )}
            {quotaMode === "admin" && (
              <p>
                <strong className="font-semibold text-foreground">Admin account</strong> —
                unlimited tokens. Use{" "}
                <span className="text-foreground">Promo watermark</span> after enhancement to
                brand exports for Instagram and marketing.
              </p>
            )}
            {quotaMode === "none" && (
              <p>
                <strong className="font-semibold text-red-200">You&apos;re out of credits.</strong>{" "}
                Your free trial has been used or isn&apos;t available for this account, device,
                or network. Top up to keep enhancing: {entryPackLabel}
                {bestPerImage ? `, down to ${bestPerImage}/image` : ""}. No subscription.
              </p>
            )}
          </div>
        </div>
        {quotaMode !== "admin" && (
          <Button
            type="button"
            variant={
              quotaMode === "none" || (quotaMode === "free" && freeBlocked)
                ? "default"
                : "outline"
            }
            size="sm"
            onClick={() => navigate("/billing")}
            className="w-full shrink-0 sm:w-auto"
          >
            {quotaMode === "none"
              ? `Top up from ${entryPriceLabel}`
              : quotaMode === "free" && freeBlocked
              ? `Top up from ${entryPriceLabel}`
              : quotaMode === "free"
              ? "Remove watermark"
              : "Add tokens"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {freeCaptchaRequired && (
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card/40 px-0 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-3.5">
          <div className="px-3 sm:px-0">
            <p className="text-xs font-medium text-foreground">Quick human check</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
              Free trial enhancements are protected from bots. Paid generations never ask for this.
            </p>
          </div>
          <CaptchaWidget
            siteKey={captcha.site_key}
            onToken={setCaptchaToken}
            resetKey={captchaKey}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
        {baseImage && (
          <Button
            onClick={handleDownload}
            disabled={!baseImage || isProcessing || isExporting}
            size="lg"
            className="w-full sm:w-auto"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {isExporting
              ? "Exporting…"
              : `Download ${freeTrialResult ? "PNG" : exportSpec.label}`}
          </Button>
        )}

        {baseImage && !freeTrialResult && (
          <div className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-card/60 px-3 sm:h-10 sm:w-auto">
            <label
              htmlFor="export-format"
              className="font-display text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
            >
              Format
            </label>
            <select
              id="export-format"
              data-testid="export-format"
              aria-label="Download format"
              value={exportFormat}
              disabled={isProcessing || isExporting}
              onChange={(e) => setExportFormat(e.target.value)}
              title={exportSpec.note}
              className="bg-transparent text-xs font-medium text-foreground outline-none disabled:opacity-50"
            >
              {Object.values(EXPORT_FORMATS).map((format) => (
                <option key={format.id} value={format.id} className="bg-[#0b0b0c]">
                  {format.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <Button
          onClick={() => runEnhance()}
          disabled={
            !selectedFile ||
            isProcessing ||
            isPhotoBusy ||
            isExporting ||
            quotaMode === "none" ||
            freeUnavailable
          }
          size="lg"
          variant={baseImage ? "outline" : "default"}
          className="w-full sm:w-auto"
          title={
            freeUnavailable
              ? "Top up to keep enhancing"
              : quotaMode === "free"
              ? "Uses 1 free trial enhancement (watermarked)"
              : quotaMode === "paid"
              ? "Uses 1 token"
              : quotaMode === "admin"
              ? "Admin generation — no token used"
              : "Top up tokens to continue"
          }
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {isProcessing
            ? uploadProgress !== null && uploadProgress > 0 && uploadProgress < 100
              ? `Enhancing ${uploadProgress}%…`
              : "Enhancing…"
            : baseImage
            ? quotaMode === "paid"
              ? "Enhance again — 1 token"
              : quotaMode === "free"
              ? "Enhance again — 1 free credit"
              : "Enhance again"
            : "Enhance to 8K"}
        </Button>

        {baseImage && !freeTrialResult && (hasEdits || savingEdit) && (
          <Button
            variant="outline"
            onClick={saveEdit}
            disabled={
              !baseImage ||
              !currentGeneration ||
              !hasEdits ||
              isProcessing ||
              isExporting ||
              savingEdit
            }
            className="w-full sm:w-auto"
            title="Save this crop/rotation so you can download it again from History"
          >
            {savingEdit ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {savingEdit ? "Saving…" : "Save edit to History"}
          </Button>
        )}

        {(selectedFile || baseImage) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            disabled={uploadBusy || isExporting}
            className="w-full text-red-300/80 hover:bg-red-500/10 hover:text-red-200 sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
        )}

        {quotaMode !== "admin" && (selectedFile || baseImage) && (
        <button
          type="button"
          role="switch"
          aria-checked={watermarkOn}
          aria-label="Toggle watermark"
          onClick={() => {
            if (quotaMode !== "free" && quotaMode !== "none") {
              setWatermarkOn((v) => !v);
            }
          }}
          disabled={isProcessing || isExporting || quotaMode === "free" || quotaMode === "none"}
          title={
            quotaMode === "free"
              ? "Free trial images always include the image.8thfloorhq.com watermark. Top up to turn it off."
              : quotaMode === "none"
              ? "Top up tokens to generate images without a watermark."
              : "Watermark is off by default on paid generations. Switch it on if you want it."
          }
          className={cn(
            "inline-flex h-11 w-full items-center justify-between gap-2 rounded-xl border px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:h-10 sm:w-auto sm:justify-center",
            watermarkOn
              ? "border-orange-500/50 bg-orange-500/10 text-orange-400"
              : "border-border bg-card/60 text-muted-foreground hover:border-orange-500/40 hover:text-foreground"
          )}
        >
          <span className="inline-flex items-center gap-2">
            <Stamp className="h-4 w-4" />
            <span className="font-display">
              Watermark: {watermarkOn ? "On" : "Off"}
            </span>
            {(quotaMode === "free" || quotaMode === "none") && (
              <Lock className="h-3 w-3 opacity-70" />
            )}
          </span>
          <span
            className={cn(
              "relative inline-flex h-4 w-7 items-center rounded-full transition-colors",
              watermarkOn ? "bg-orange-500" : "bg-muted"
            )}
          >
            <span
              className={cn(
                "h-3 w-3 rounded-full bg-white transition-transform",
                watermarkOn ? "translate-x-3.5" : "translate-x-0.5"
              )}
            />
          </span>
        </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {status.message && (
          <motion.div
            key={status.type || "status"}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            role={status.type === "error" ? "alert" : "status"}
            aria-live="polite"
            className={cn(
              "flex flex-col gap-2 text-sm rounded-xl px-3 sm:px-4 py-2.5 border",
              status.type === "error" &&
                "border-red-500/30 bg-red-500/5 text-red-400",
              status.type === "success" &&
                "border-orange-500/30 bg-orange-500/5 text-orange-400",
              status.type === "loading" &&
                "border-border bg-card/60 text-muted-foreground"
            )}
          >
            <div className="flex items-start gap-2">
              {status.type === "loading" && (
                <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-orange-500 shrink-0" />
              )}
              {status.type === "success" && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              {status.type === "error" && (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className="min-w-0 flex-1 break-words">{status.message}</span>
              {status.type === "error" && status.topup && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => navigate("/billing")}
                  className="shrink-0 border-red-500/30 bg-transparent text-red-300 hover:border-red-400/60 hover:bg-red-500/10 hover:text-red-200"
                >
                  Top up tokens
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              )}
              {status.type === "error" && status.reselect && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadBusy}
                  className="shrink-0 border-red-500/30 bg-transparent text-red-300 hover:border-red-400/60 hover:bg-red-500/10 hover:text-red-200"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Pick another photo
                </Button>
              )}
              {status.type === "error" &&
                status.retry &&
                selectedFile &&
                !status.topup &&
                !status.reselect && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => runEnhance({ manualRetry: true })}
                  disabled={isProcessing || quotaMode === "none" || freeUnavailable}
                  className="shrink-0 border-red-500/30 bg-transparent text-red-300 hover:border-red-400/60 hover:bg-red-500/10 hover:text-red-200"
                >
                  {isProcessing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Retry
                </Button>
              )}
            </div>
            {status.type === "error" && status.diag && (
              <div className="select-all rounded-lg border border-red-500/20 bg-black/30 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-red-200/80">
                <p className="break-words">{diagSummary}</p>
                {diagFileSummary && (
                  <p className="break-words opacity-80">{diagFileSummary}</p>
                )}
              </div>
            )}
            {status.type === "error" && braveHelp && (
              <div className="rounded-lg border border-orange-500/30 bg-orange-500/10 px-3 py-2 text-xs leading-relaxed text-orange-100">
                <span className="font-semibold">Using Brave on your phone?</span>{" "}
                Brave Shields can block uploads before they reach us. Tap the Brave
                lion icon in the address bar, turn <span className="font-semibold">Shields off</span>{" "}
                for image.8thfloorhq.com, or open this page in Chrome or Firefox, then
                press Retry.
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {showShowcase && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col gap-2.5 rounded-2xl border border-orange-500/25 bg-orange-500/[0.04] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 text-orange-400">
              <Star className="h-3.5 w-3.5" />
            </span>
            <div className="text-xs leading-relaxed">
              {showcaseSubmitted ? (
                <>
                  <p className="font-semibold text-orange-100">
                    {showcaseInfo.status === "pending"
                      ? "Submitted to the showcase — pending review"
                      : showcaseInfo.status === "published"
                      ? "Published in the public showcase"
                      : showcaseInfo.status === "rejected"
                      ? "Not selected for the showcase this time"
                      : showcaseInfo.status === "unpublished"
                      ? "Removed from the public showcase"
                      : "Submitted to the showcase"}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {showcaseInfo.status === "pending"
                      ? "Our team reviews submissions before they go live. Approved results count toward free tokens."
                      : showcaseInfo.status === "published"
                      ? "Anyone can now view and download this before/after on the showcase page."
                      : "You can submit another eligible result anytime."}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-orange-100">
                    Love this result? Add it to the showcase.
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    Share the before/after publicly — approved submissions count toward free tokens.
                  </p>
                </>
              )}
            </div>
          </div>
          {showcaseInfo.eligible && !showcaseSubmitted ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                dismissPhotoNotice();
                setShowcaseOpen(true);
              }}
              disabled={isExporting}
              className="w-full shrink-0 sm:w-auto"
            >
              <Star className="h-3.5 w-3.5" />
              Add to showcase
            </Button>
          ) : (
            <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 text-[11px] font-medium text-orange-300">
              <Clock className="h-3 w-3" />
              {showcaseStatusLabel(showcaseInfo.status) || "Submitted"}
            </span>
          )}
        </motion.div>
      )}

      {enhancedSrc && (
        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setLightbox({ mode: "compare" })}
            disabled={!originalUrl || !enhancedSrc || isProcessing}
            className="w-full sm:w-auto"
            title="Maximize both images side by side"
          >
            <Columns2 className="h-3.5 w-3.5" />
            Maximize Both
          </Button>
        </div>
      )}

      {selectedFile && (
      <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
        <Card
          ref={previewCardRef}
          tabIndex={-1}
          style={{ scrollMarginTop: "88px" }}
          className={cn(
            "outline-none transition-shadow duration-300",
            previewHighlight &&
              "ring-2 ring-orange-500/70 ring-offset-2 ring-offset-black shadow-[0_0_45px_rgba(249,115,22,0.22)]"
          )}
        >
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="h-3.5 w-3.5" /> Original
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">
                {selectedFile ? formatBytes(selectedFile.size) : "—"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  originalUrl &&
                  setLightbox({
                    mode: "single",
                    src: originalUrl,
                    label: "Original",
                  })
                }
                disabled={!originalUrl}
                aria-label="Maximize original image"
                title="Maximize"
                className="h-10 w-10 p-0 sm:h-9 sm:w-9"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex min-h-[200px] items-center justify-center rounded-b-2xl bg-black/40 sm:min-h-[260px]">
            {originalUrl ? (
              <motion.img
                key={originalUrl}
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                src={originalUrl}
                alt="Original"
                onLoad={(e) => {
                  const w = e.currentTarget.naturalWidth;
                  const h = e.currentTarget.naturalHeight;
                  if (!w || !h) return;
                  setPhotoMeta((prev) =>
                    prev && (!prev.width || !prev.height) ? { ...prev, width: w, height: h } : prev
                  );
                }}
                onClick={() =>
                  setLightbox({
                    mode: "single",
                    src: originalUrl,
                    label: "Original",
                  })
                }
                className="max-h-[320px] w-auto max-w-full cursor-zoom-in rounded-lg object-contain sm:max-h-[420px]"
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                No image selected yet
              </p>
            )}
          </CardContent>
        </Card>

        <Card ref={enhancedCardRef} style={{ scrollMarginTop: "72px" }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-orange-500" /> Enhanced
              (8K PNG)
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">
                {editedDims
                  ? `${editedDims.w}×${editedDims.h}`
                  : outputBlob
                  ? `${(outputBlob.size / 1024).toFixed(0)} KB`
                  : "—"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleDownload}
                disabled={!baseImage || isProcessing || isExporting}
                aria-label="Download enhanced image"
                title={`Download ${freeTrialResult ? "PNG" : exportSpec.label}`}
                className="h-10 w-10 p-0 sm:h-9 sm:w-9"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  enhancedSrc &&
                  setLightbox({
                    mode: "single",
                    src: enhancedSrc,
                    label: "Enhanced",
                  })
                }
                disabled={!enhancedSrc || isProcessing}
                aria-label="Maximize enhanced image"
                title="Maximize"
                className="h-10 w-10 p-0 sm:h-9 sm:w-9"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 rounded-b-2xl">
            <div className="flex min-h-[200px] items-center justify-center overflow-hidden rounded-xl bg-black/40 sm:min-h-[260px]">
              <AnimatePresence mode="wait">
                {isProcessing ? (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex w-full flex-col items-center gap-3 px-4 py-10"
                  >
                    <RenderProgress
                      startedAt={processingStartedAt}
                      averageSeconds={renderAverage}
                      uploadProgress={uploadProgress}
                    />
                    <span className="max-w-[260px] px-4 text-center text-xs text-muted-foreground">
                      {status.type === "loading" && status.message
                        ? status.message
                        : "Processing 8K output…"}
                    </span>
                    <span className="max-w-[280px] px-4 text-center text-[11px] leading-relaxed text-muted-foreground/80">
                      You can close or refresh this tab — rendering continues on our servers.
                      {readyEmailEnabled
                        ? " We'll email you when it's ready."
                        : " Your result will appear in History."}
                    </span>
                  </motion.div>
                ) : outputUrl ? (
                  <motion.img
                    key={enhancedSrc || outputUrl}
                    initial={{ opacity: 0, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.35 }}
                    src={enhancedSrc || outputUrl}
                    alt="Enhanced"
                    onClick={() =>
                      setLightbox({
                        mode: "single",
                        src: enhancedSrc || outputUrl,
                        label: "Enhanced",
                      })
                    }
                    className="max-h-[320px] w-auto max-w-full cursor-zoom-in rounded-lg object-contain sm:max-h-[420px]"
                  />
                ) : (
                  <motion.p
                    key="empty"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="text-sm text-muted-foreground"
                  >
                    Enhanced image will appear here
                  </motion.p>
                )}
              </AnimatePresence>
            </div>

            {!isProcessing && baseImage && edit && freeTrialResult && (
              <div className="flex flex-col gap-2.5 rounded-xl border border-orange-500/30 bg-orange-500/[0.06] p-3 text-xs leading-relaxed text-orange-100 sm:flex-row sm:items-center sm:justify-between">
                <p className="min-w-0 flex-1">
                  <span className="font-semibold text-orange-200">
                    Free trial images are watermarked and can&apos;t be cropped or rotated.
                  </span>{" "}
                  Upgrade for clean 8K images you can crop and resize.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => navigate("/billing")}
                  disabled={isExporting}
                  className="w-full shrink-0 sm:w-auto"
                >
                  Upgrade for clean 8K
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
            {!isProcessing && baseImage && edit && !freeTrialResult && (
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateBy(-90)}
                  disabled={isExporting}
                  className="w-full sm:w-auto"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Rotate Left
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateBy(90)}
                  disabled={isExporting}
                  className="w-full sm:w-auto"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Rotate Right
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={openEditor}
                  disabled={isExporting}
                  data-testid="open-editor"
                  className="w-full sm:w-auto"
                >
                  <Crop className="h-3.5 w-3.5" /> Crop &amp; Rotate
                </Button>
                <Button
                  type="button"
                  variant={promoActive ? "default" : "outline"}
                  size="sm"
                  onClick={openPromoEditor}
                  disabled={isExporting}
                  data-testid="open-promo-watermark"
                  title={`Add the ∞ powered by image.8thfloorhq.com ${promoLabel.toLowerCase()} to the preview and Download PNG`}
                  className="w-full sm:w-auto"
                >
                  <Stamp className="h-3.5 w-3.5" />
                  {promoLabel}
                  {promoActive ? " · On" : ""}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetEdits}
                  disabled={isExporting || !hasEdits}
                  className="w-full sm:w-auto"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Reset Edits
                </Button>
                {editedDims && (
                  <span className="col-span-2 w-full text-center font-display text-[11px] tabular-nums text-muted-foreground sm:ml-auto sm:w-auto sm:text-left">
                    {edit.label || "Original"} · {editedDims.w} × {editedDims.h} px
                    {edit.rotation ? ` · ${Math.round(edit.rotation)}°` : ""}
                    {promoActive ? ` · ${promoLabel.toLowerCase()}` : ""}
                    {!freeTrialResult ? ` · ${exportSpec.label}` : ""}
                  </span>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      )}

      <AnimatePresence>
        {lightbox && (
          <motion.div
            key="lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3 sm:p-6 backdrop-blur-sm"
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              aria-label="Close maximized image"
              className="absolute right-3 top-3 sm:right-4 sm:top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white transition-colors hover:border-orange-500/60 hover:text-orange-400"
            >
              <X className="h-5 w-5" />
            </button>

            {lightbox.mode === "compare" ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => e.stopPropagation()}
                className="flex h-full w-full flex-col md:flex-row items-center justify-center gap-3 md:gap-4 pt-8 md:pt-0"
              >
                <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col items-center justify-center gap-1.5">
                  <span className="font-display text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Original
                  </span>
                  <img
                    src={originalUrl}
                    alt="Original"
                    className="max-h-[40vh] md:max-h-[86vh] w-auto max-w-full object-contain rounded-lg shadow-2xl"
                  />
                </div>
                <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col items-center justify-center gap-1.5">
                  <span className="font-display text-[10px] uppercase tracking-[0.2em] text-orange-400">
                    Enhanced
                  </span>
                  <img
                    src={enhancedSrc}
                    alt="Enhanced"
                    className="max-h-[40vh] md:max-h-[86vh] w-auto max-w-full object-contain rounded-lg shadow-2xl"
                  />
                </div>
              </motion.div>
            ) : (
              <motion.img
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.18 }}
                src={lightbox.src}
                alt={lightbox.label}
                onClick={(e) => e.stopPropagation()}
                className="max-h-[92vh] max-w-[96vw] w-auto h-auto rounded-lg object-contain shadow-2xl"
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <ImageEditor
        open={editorOpen && !freeTrialResult}
        image={baseImage}
        value={edit}
        isAdmin={isAdmin}
        allowWatermark
        promoConfig={promoActive ? promoWatermark : null}
        onApply={applyEditor}
        onCancel={closeEditor}
      />

      <PromoWatermarkModal
        open={promoModalOpen}
        imageSrc={promoPreviewSrc}
        title={promoLabel}
        subtitle={
          isAdmin
            ? "Admin export watermark — applied to the preview and Download PNG"
            : "Marketing watermark — applied to the preview and Download PNG"
        }
        config={{ ...promoWatermark, enabled: true }}
        onClose={() => setPromoModalOpen(false)}
        onApply={applyPromoWatermark}
        onRemove={(next) => applyPromoWatermark({ ...next, enabled: false })}
        showRemove={promoActive}
        applyLabel="Apply to image"
        removeLabel="Remove watermark"
        previewNote="The watermark is drawn on top of the current crop/rotation and included in Download PNG. Use “Save edit to History” to keep it with a saved edit."
      />

      <ShowcaseSubmitModal
        open={showcaseOpen}
        generation={currentGeneration}
        onClose={() => setShowcaseOpen(false)}
        onSubmitted={(data) => {
          if (data?.user) refreshUser(data.user);
          const entry = data?.entry;
          if (entry?.status) {
            setCurrentGeneration((prev) =>
              prev
                ? {
                    ...prev,
                    showcase: {
                      ...(prev.showcase || {}),
                      eligible: false,
                      status: entry.status,
                      entry_id: entry.id ?? prev.showcase?.entry_id ?? null,
                      reason: "already_submitted",
                    },
                  }
                : prev
            );
          }
          if (data?.message) {
            setStatus({ type: "success", message: data.message });
          }
        }}
      />

      <AnimatePresence>
        {photoNotice && (
          <motion.div
            key="photo-notice"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[90] flex justify-center px-4 md:bottom-4"
          >
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto flex w-full max-w-md items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-[#07130d]/95 px-3.5 py-2.5 text-sm text-emerald-200 shadow-2xl backdrop-blur-xl"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="font-medium">Photo added — ready to enhance</span>
                <span className="mt-0.5 block truncate text-[11px] text-emerald-200/70">
                  {photoNotice.fileName} · {formatBytes(photoNotice.fileSize)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  dismissPhotoNotice();
                  scrollToPreview({ highlight: true });
                }}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/20"
              >
                <Eye className="h-3.5 w-3.5" />
                View photo
              </button>
              <button
                type="button"
                onClick={dismissPhotoNotice}
                aria-label="Dismiss notification"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-emerald-200/70 transition-colors hover:text-emerald-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
