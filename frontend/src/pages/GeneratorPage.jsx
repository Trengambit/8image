import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Upload,
  Sparkles,
  RotateCcw,
  RefreshCw,
  AlertCircle,
  Image as ImageIcon,
  Maximize2,
  X,
  Coins,
  Gift,
  ShieldCheck,
  ArrowRight,
  ImagePlus,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { ActionHelp } from "@/components/PhotoActions";
import { BusyProgress, InlineProgress, ProgressBar } from "@/components/ProgressBar";
import { CaptchaWidget } from "@/components/CaptchaWidget";
import { api, formatBytes, navigate, setCsrfToken, sleep } from "@/lib/api";
import { getDeviceToken } from "@/lib/device";
import {
  convertHeicOnServer,
  fetchJsonUpload,
  materializeUploadFile,
  optimizeImageForUpload,
  xhrUpload,
} from "@/lib/media";
import { formatUnitPrice } from "@/lib/editor";
import { useDialogA11y } from "@/lib/dialogA11y";
import { cn } from "@/lib/utils";

const XHR_TIMEOUT_MS = 180000;
const NETWORK_RETRY_DELAY_MS = 1500;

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

export default function GeneratorPage({ user, refreshUser, config, onAccepted }) {
  const fileInputRef = useRef(null);
  const aliveRef = useRef(true);
  const [selectedFile, setSelectedFile] = useState(null);
  const [originalUrl, setOriginalUrl] = useState(null);
  const [isConverting, setIsConverting] = useState(false);

  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const [freeBlocked, setFreeBlocked] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [status, setStatus] = useState({ type: "", message: "" });
  const [previewOpen, setPreviewOpen] = useState(false);
  const lightboxDialogRef = useRef(null);
  const lightboxCloseRef = useRef(null);

  // Photo pick UX, huge-photo handling and diagnostics state.
  const enhanceButtonRef = useRef(null);
  const processingRef = useRef(false);
  const filePrepRef = useRef(false);
  const selectedFileOwnedRef = useRef(false);
  const originalUrlRef = useRef(null);
  const csrfTokenRef = useRef("");
  const wakeLockRef = useRef(null);
  const wakeLockWantedRef = useRef(false);
  const diagRef = useRef(initialDiag());
  const failedNetworkKeyRef = useRef(null);
  const failedNetworkFileRef = useRef(null);
  const lastProgressLogRef = useRef(-1);
  const [photoMeta, setPhotoMeta] = useState(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const hasUploadProgress = uploadProgress > 0 && uploadProgress < 100;
  const [diag, setDiag] = useState(initialDiag);
  const [braveHelp, setBraveHelp] = useState(false);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);

  const isAdmin = !!user?.is_admin;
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
  const uploadBusy = isPhotoBusy || isProcessing;
  const showingSelection = !!(selectedFile && originalUrl && !isPhotoBusy);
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
  // Watermark policy is automatic: free trials always carry the watermark;
  // paid/admin results are always clean. There is no pre-generation switch.
  const watermarkOn = quotaMode === "free";

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (originalUrlRef.current) {
        URL.revokeObjectURL(originalUrlRef.current);
        originalUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    originalUrlRef.current = originalUrl;
  }, [originalUrl]);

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
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const data = await api("/api/auth/me", { signal: controller.signal });
      if (aliveRef.current && data?.csrf_token) {
        csrfTokenRef.current = data.csrf_token;
        setCsrfToken(data.csrf_token);
      }
    } catch {
      // Keep the cached token; the upload will surface any real failure.
    } finally {
      clearTimeout(timeout);
    }
    return csrfTokenRef.current;
  }

  useEffect(() => {
    getCsrfToken();
  }, []);

  // Keep the screen awake until the server accepts the upload.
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

  useEffect(() => {
    setFreeBlocked(false);
  }, [user?.id]);

  useDialogA11y({
    open: previewOpen,
    onClose: () => setPreviewOpen(false),
    dialogRef: lightboxDialogRef,
    initialFocusRef: lightboxCloseRef,
  });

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
        setStatus({ type: "loading", message: "Converting HEIC photo…" });
        try {
          const token = csrfTokenRef.current || (await getCsrfToken());
          readyFile = await convertHeicOnServer(ownedFile, {
            headers: { "X-CSRF-Token": token },
          });
        } catch (err) {
          console.error(err);
          clientLog("error", `heic conversion failed: ${err?.message || err}`);
          patchDiag({ stage: "idle" });
          setStatus({
            type: "error",
            message:
              err?.message ||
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
      setPreviewOpen(false);
      setUploadProgress(null);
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

      // Keep the next action within reach. Jumping straight to the large
      // preview used to leave Enhance above the sticky header on phones.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!aliveRef.current || originalUrlRef.current !== nextUrl) return;
          const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
          enhanceButtonRef.current?.scrollIntoView({
            block: "nearest",
            behavior: reduce ? "auto" : "smooth",
          });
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

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (processingRef.current || uploadBusy || filePrepRef.current) return;
    handleFile(e.dataTransfer.files?.[0]);
  };

  const runEnhance = async () => {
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

    // Keep the same key across ambiguous upload failures. A retry of an
    // accepted upload returns the original job without charging again.
    const reuseNetworkKey = !!(
      failedNetworkKeyRef.current && failedNetworkFileRef.current === selectedFile
    );
    const idemKey = reuseNetworkKey ? failedNetworkKeyRef.current : newIdempotencyKey();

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
    setPreviewOpen(false);
    setUploadProgress(0);
    setBraveHelp(false);

    const fileForRun = ownedForRun;
    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    lastProgressLogRef.current = -1;
    setStatus({ type: "loading", message: "Preparing upload…" });
    const braveBrowser = await detectBrave();
    if (!aliveRef.current) return;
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
    let accepted = null;

    try {
      const deviceToken = await getDeviceToken();
      if (!aliveRef.current) return;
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
              message: percent >= 100
                ? "Waiting for upload confirmation…"
                : attempt > 1 ? "Retrying upload…" : "Uploading photo…",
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
            bad.ambiguous = true;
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

      // A new job or a replay with an ID is a confirmed upload.
      // Keep the button locked until the history route takes over.
      accepted = data;
      if (freeCaptchaRequired) {
        setCaptchaToken("");
        setCaptchaKey((k) => k + 1);
      }
      setUploadProgress(null);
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
      setStatus({ type: "loading", message: "Opening My photos…" });
    } catch (err) {
      if (!aliveRef.current || err?.message === "__cancelled__") return;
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
      if (isNetwork || effectiveErr?.ambiguous) {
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
      releaseWakeLock();
      if (!accepted) {
        processingRef.current = false;
        if (aliveRef.current) {
          setUploadProgress(null);
          setIsProcessing(false);
        }
      }
    }

    // An accepted job belongs to My photos. Never offer an upload retry for
    // navigation problems or wait for the full-resolution image on this page.
    if (accepted && aliveRef.current) {
      if (accepted.user) refreshUser(accepted.user);
      const gen = accepted.generation;
      onAccepted(gen, gen.mode === "free" ? fileForRun : null);
    }
  };

  const handleReset = () => {
    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current);
      originalUrlRef.current = null;
    }
    setPreviewOpen(false);
    setSelectedFile(null);
    selectedFileOwnedRef.current = false;
    setOriginalUrl(null);
    setPhotoMeta(null);
    setUploadProgress(null);
    setIsDragging(false);
    setBraveHelp(false);
    failedNetworkKeyRef.current = null;
    failedNetworkFileRef.current = null;
    patchDiag(initialDiag());
    setStatus({ type: "", message: "" });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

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
    <div className="photo-generator flex w-full flex-col gap-4 sm:gap-6">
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
            AI can change small details. Compare your 8K photo with the original before using it.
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
          role={showingSelection ? "group" : "button"}
          tabIndex={showingSelection ? undefined : 0}
          aria-label={showingSelection ? "Selected photo" : "Upload a photo"}
          aria-busy={isPhotoBusy || isProcessing || undefined}
          aria-disabled={uploadBusy || undefined}
          onClick={(event) => {
            if (!showingSelection && !uploadBusy && event.target !== fileInputRef.current) {
              fileInputRef.current?.click();
            }
          }}
          onKeyDown={(e) => {
            if (showingSelection || e.target !== e.currentTarget) return;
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
            "relative rounded-2xl border bg-card/40 transition-colors duration-200 focus-visible:outline focus-visible:outline-orange-400",
            showingSelection
              ? "selected-upload p-3 text-left sm:p-5"
              : "cursor-pointer border-dashed px-4 py-5 text-center hover:bg-card/70 sm:p-10",
            uploadBusy && "cursor-wait",
            uploadBusy && "hover:border-border",
            isDragging
              ? "border-orange-500 bg-orange-500/5 shadow-[0_0_40px_rgba(249,115,22,0.15)]"
              : showingSelection ? "border-border" : "border-white/25 hover:border-orange-500/60"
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
            <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-2.5 py-2">
              <p className="text-sm font-medium text-foreground">
                {isConverting
                  ? "Converting HEIC photo…"
                  : isOptimizing
                  ? "Optimizing large photo…"
                  : "Preparing photo…"}
              </p>
              <BusyProgress
                active
                label={
                  isConverting
                    ? "Converting HEIC photo"
                    : isOptimizing
                    ? "Optimizing large photo"
                    : "Preparing photo"
                }
                estimateMs={isConverting ? 4500 : isOptimizing ? 4000 : 1600}
                size="md"
              />
              <p className="text-xs text-muted-foreground">Hang tight — this only takes a moment.</p>
            </div>
          ) : showingSelection ? (
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 min-[410px]:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-4">
              <button
                type="button"
                aria-label="View photo"
                title="View photo"
                onClick={() => setPreviewOpen(true)}
                className="relative h-16 w-16 cursor-zoom-in overflow-hidden rounded-xl border border-border focus-visible:outline focus-visible:outline-orange-400 sm:h-20 sm:w-20"
              >
                <img
                  src={originalUrl}
                  alt="Selected photo thumbnail"
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-1 right-1 rounded-full bg-black/75 p-1.5 text-white">
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                </span>
              </button>
              <div className="min-w-0" role="status" aria-live="polite">
                <span className="text-xs font-medium text-emerald-300">
                  Photo ready ✓
                </span>
                <p className="truncate text-sm font-medium text-foreground" title={selectedFile.name}>
                  {selectedFile.name}
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-[11px] leading-relaxed text-zinc-400 sm:text-xs">
                  <span>{formatBytes(selectedFile.size)}</span>
                  {photoMeta?.width && photoMeta?.height && (
                    <span className="whitespace-nowrap">{photoMeta.width} × {photoMeta.height} px</span>
                  )}
                  {photoMeta?.optimized && <span>Optimized from {formatBytes(photoMeta.originalBytes)}</span>}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadBusy}
                title={isProcessing ? "Wait for the upload to finish." : undefined}
                className="col-span-2 min-h-11 px-2.5 min-[410px]:col-span-1 sm:px-3.5"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Change photo
              </Button>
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
                  or drop a photo here
                </span>
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                JPEG, PNG, WebP, or HEIC · up to {maxUploadMb} MB
              </p>
              <p className="mx-auto mt-1.5 max-w-sm text-[11px] leading-relaxed text-muted-foreground">
                For best results, use the original photo.
              </p>
              <p className="mx-auto mt-3 flex max-w-md items-start justify-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground/90">
                <Clock className="mt-0.5 h-3 w-3 shrink-0 text-orange-400/80" />
                <span>
                  After upload, we’ll open My photos. You can leave while we enhance your photo.
                  {readyEmailEnabled && " We’ll also email you when it’s ready."}
                </span>
              </p>
            </>
          )}
        </div>
      </motion.div>

      <div
        className={cn(
          "upload-credit flex gap-2.5 rounded-2xl border px-3 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-3.5",
          quotaMode === "paid" ? "items-center justify-between" : "flex-col",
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
        <div className="flex min-w-0 items-start gap-2.5">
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
                Trial photos are watermarked and can&apos;t be edited.
                Top up for editable 8K photos without a watermark.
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
                <span className="block sm:inline"><span className="hidden sm:inline"> · </span>1 token per photo</span>
                <span className="hidden sm:inline"> · No watermark</span>
              </p>
            )}
            {quotaMode === "admin" && (
              <p>
                <strong className="font-semibold text-foreground">Admin account</strong>{" "}
                · Unlimited tokens · Crop, straighten and brand your clean 8K photo.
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
            onClick={() => navigate("/account?tab=tokens")}
            className={cn("min-h-11 shrink-0 sm:w-auto", quotaMode !== "paid" && "w-full")}
          >
            {quotaMode === "none"
              ? `Top up from ${entryPriceLabel}`
              : quotaMode === "free" && freeBlocked
              ? `Top up from ${entryPriceLabel}`
              : quotaMode === "free"
              ? "Upgrade for clean 8K"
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

      <div className="upload-actions grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
        <Button
          ref={enhanceButtonRef}
          onClick={runEnhance}
          disabled={
            !selectedFile ||
            isProcessing ||
            isPhotoBusy ||
            quotaMode === "none" ||
            freeUnavailable
          }
          size="lg"
          className="w-full scroll-mt-2 scroll-mb-1 sm:w-auto lg:scroll-mb-6"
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
            hasUploadProgress ? (
              <><Upload className="h-4 w-4" /> Uploading {uploadProgress}%</>
            ) : (
              <><InlineProgress active estimateMs={2600} /> {uploadProgress >= 100 ? "Starting…" : "Uploading…"}</>
            )
          ) : (
            <><Sparkles className="h-4 w-4" /> Enhance to 8K</>
          )}
        </Button>

        {selectedFile && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            disabled={uploadBusy}
            className="min-h-11 w-full text-red-300/80 hover:bg-red-500/10 hover:text-red-200 sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
        )}
        {showingSelection && !isProcessing && quotaMode !== "none" && !freeUnavailable && (
          <p className="text-center text-xs text-muted-foreground">
            After upload, track progress in <strong className="font-medium text-foreground">My photos</strong>.
          </p>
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
              status.type === "loading" &&
                "border-border bg-card/60 text-muted-foreground"
            )}
          >
            {isProcessing && hasUploadProgress ? (
              <ProgressBar value={uploadProgress} label="Keep this tab open until My photos opens." showPercent={false} />
            ) : (
              <div className="flex items-start gap-2">
                {status.type === "loading" && !isProcessing && (
                  <span className="mt-1 shrink-0">
                    <InlineProgress active estimateMs={2400} />
                  </span>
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
                    onClick={() => navigate("/account?tab=tokens")}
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
                    onClick={runEnhance}
                    disabled={isProcessing || quotaMode === "none" || freeUnavailable}
                    className="shrink-0 border-red-500/30 bg-transparent text-red-300 hover:border-red-400/60 hover:bg-red-500/10 hover:text-red-200"
                  >
                    {isProcessing ? (
                      <InlineProgress active estimateMs={1800} />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Retry
                  </Button>
                )}
              </div>
            )}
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

      {selectedFile && originalUrl && (
        <Card>
          <CardHeader className="flex-wrap gap-1">
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="h-3.5 w-3.5" /> Original
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">{formatBytes(selectedFile.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPreviewOpen(true)}
                aria-label="Maximize original image"
                title="Maximize"
                className="h-11 w-11 p-0"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
              <ActionHelp label="Maximize original image">Open a larger preview of the photo you selected.</ActionHelp>
            </div>
          </CardHeader>
          <CardContent className="flex min-h-[200px] items-center justify-center rounded-b-2xl bg-black/40 sm:min-h-[260px]">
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
              onClick={() => setPreviewOpen(true)}
              className="max-h-[48vh] w-auto max-w-full cursor-zoom-in rounded-lg object-contain sm:max-h-[64vh] lg:max-h-[70vh]"
            />
          </CardContent>
        </Card>
      )}

      <AnimatePresence>
        {previewOpen && originalUrl && (
          <motion.div
            key="lightbox"
            ref={lightboxDialogRef}
            tabIndex={-1}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Original preview"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3 sm:p-6 backdrop-blur-sm"
          >
            <button
              ref={lightboxCloseRef}
              type="button"
              onClick={() => setPreviewOpen(false)}
              aria-label="Close maximized image"
              className="absolute right-3 top-3 sm:right-4 sm:top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white transition-colors hover:border-orange-500/60 hover:text-orange-400"
            >
              <X className="h-5 w-5" />
            </button>

            <motion.img
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.18 }}
              src={originalUrl}
              alt="Original"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[92vh] max-w-[96vw] w-auto h-auto rounded-lg object-contain shadow-2xl"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
