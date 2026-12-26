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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { ImageEditor } from "@/components/ImageEditor";
import { CaptchaWidget } from "@/components/CaptchaWidget";
import { api, navigate, sleep } from "@/lib/api";
import { getDeviceToken } from "@/lib/device";
import { canvasToBlob, downloadBlob, fetchGenerationBytes } from "@/lib/media";
import {
  ORIGINAL_PRESET,
  defaultEdit,
  normalizeAngle,
  renderEditedCanvas,
} from "@/lib/editor";
import { cn } from "@/lib/utils";

function clientLog(level, message) {
  fetch("/client-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ level, message }),
    keepalive: true,
  }).catch(() => {});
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
  throw new Error(
    "This is taking longer than expected. Check History in a moment — your result will appear there."
  );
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
  const [status, setStatus] = useState({ type: "", message: "" });
  const [lightbox, setLightbox] = useState(null);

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
  // Free trial generations always carry a watermark; paid/admin generations
  // default to watermark off (the user can still switch it on).
  const [watermarkOn, setWatermarkOn] = useState(quotaMode === "free");

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    setWatermarkOn(quotaMode === "free");
  }, [quotaMode]);

  useEffect(() => {
    setFreeBlocked(false);
  }, [user?.id]);

  useEffect(() => {
    if (!lightbox) return;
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
      setEdit(defaultEdit(img.naturalWidth, img.naturalHeight));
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

  // Edited preview (rotation auto-zoom + crop) at the exact target aspect.
  useEffect(() => {
    if (!baseImage || !edit) {
      setEditedPreviewUrl(null);
      setEditedDims(null);
      return;
    }
    const canvas = renderEditedCanvas(baseImage, edit, 1400);
    setEditedPreviewUrl(canvas.toDataURL("image/jpeg", 0.92));
    setEditedDims({
      w: Math.max(1, Math.round(edit.outW)),
      h: Math.max(1, Math.round(edit.outH)),
    });
  }, [baseImage, edit]);

  const resetOutput = () => {
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    setOutputUrl(null);
    setOutputBlob(null);
  };

  const handleFile = async (file) => {
    if (!file) return;
    const name = (file.name || "").toLowerCase();
    const isHeic =
      /\.(heic|heif)$/.test(name) ||
      file.type === "image/heic" ||
      file.type === "image/heif";
    const isKnownImage = file.type.startsWith("image/") || isHeic;
    if (!isKnownImage) {
      setStatus({
        type: "error",
        message: "Please choose a JPEG, PNG, WebP, or HEIC image.",
      });
      return;
    }
    if (file.size > maxUploadMb * 1024 * 1024) {
      setStatus({
        type: "error",
        message: `That image is too large. Maximum size is ${maxUploadMb} MB.`,
      });
      return;
    }

    let readyFile = file;
    if (isHeic) {
      setIsConverting(true);
      setStatus({ type: "loading", message: "Converting HEIC photo to JPEG…" });
      try {
        const { default: heic2any } = await import("heic2any");
        const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
        const blob = Array.isArray(converted) ? converted[0] : converted;
        const baseName = (file.name || "photo").replace(/\.(heic|heif)$/i, "");
        readyFile = new File([blob], `${baseName}.jpg`, {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
      } catch (err) {
        console.error(err);
        clientLog("error", `heic conversion failed: ${err?.message || err}`);
        setStatus({
          type: "error",
          message:
            "Could not convert that HEIC photo. Try exporting it as JPEG from your phone or Photos app.",
        });
        setIsConverting(false);
        return;
      }
      setIsConverting(false);
    }
    if (readyFile.size > maxUploadMb * 1024 * 1024) {
      setStatus({
        type: "error",
        message: `That image is too large after conversion. Maximum size is ${maxUploadMb} MB.`,
      });
      return;
    }
    if (originalUrl) URL.revokeObjectURL(originalUrl);
    setSelectedFile(readyFile);
    setOriginalUrl(URL.createObjectURL(readyFile));
    setLightbox(null);
    resetOutput();
    setCurrentGeneration(null);
    setStatus({ type: "", message: "" });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const runEnhance = async () => {
    if (!selectedFile || isProcessing) return;
    if (freeUnavailable) return;
    if (quotaMode === "none") {
      setStatus({
        type: "error",
        message: "You are out of credits. Top up tokens to keep enhancing.",
      });
      return;
    }
    if (freeCaptchaRequired && !captchaToken) {
      setStatus({
        type: "error",
        message: "Please complete the quick human check below before using the free trial.",
      });
      return;
    }

    setIsProcessing(true);
    setLightbox(null);
    resetOutput();
    setCurrentGeneration(null);
    setStatus({ type: "loading", message: "Uploading and queueing your image…" });

    const formData = new FormData();
    formData.append("image", selectedFile);
    formData.append("watermark", watermarkOn ? "on" : "off");
    const deviceToken = await getDeviceToken();
    if (deviceToken) formData.append("device_token", deviceToken);
    if (freeCaptchaRequired) formData.append("captcha_token", captchaToken);

    try {
      const data = await api("/api/enhance", { method: "POST", body: formData });
      if (freeCaptchaRequired) {
        setCaptchaToken("");
        setCaptchaKey((k) => k + 1);
      }
      if (data.user) refreshUser(data.user);
      if (!aliveRef.current) return;

      setStatus({
        type: "loading",
        message: "Rendering 8K PNG result… this usually takes 30–90 seconds.",
      });
      const gen = await waitForGeneration(data.generation.id, aliveRef);
      if (gen.status !== "success") {
        throw new Error(gen.error || "Generation failed.");
      }
      if (!aliveRef.current) return;

      setCurrentGeneration(gen);
      setStatus({ type: "loading", message: "Fetching your 8K result from Kie.ai…" });
      const blob = await fetchGenerationBytes(gen);
      if (!aliveRef.current) return;

      setOutputBlob(blob);
      setOutputUrl(URL.createObjectURL(blob));
      const retentionDays = config?.historyRetentionDays ?? 14;
      setStatus({
        type: "success",
        message: `Enhanced at 8K. Compare, edit, crop, or download — in History for ${retentionDays} days.`,
      });
      refreshUser();
    } catch (err) {
      if (freeCaptchaRequired) {
        setCaptchaToken("");
        setCaptchaKey((k) => k + 1);
      }
      if (err.message === "__cancelled__") return;
      console.error(err);
      clientLog("error", `enhance failed: ${err.message || err}`);
      if (err.code === "free_trial_unavailable") setFreeBlocked(true);
      refreshUser();
      if (!aliveRef.current) return;
      setStatus({
        type: "error",
        message: err.message || "Enhancement failed.",
      });
    } finally {
      if (aliveRef.current) setIsProcessing(false);
    }
  };

  const rotateBy = (delta) => {
    setEdit((prev) =>
      prev ? { ...prev, rotation: normalizeAngle(prev.rotation + delta) } : prev
    );
  };

  const openEditor = () => {
    if (baseImage && edit) setEditorOpen(true);
  };

  const applyEditor = (next) => {
    setEdit(next);
    setEditorOpen(false);
  };

  const closeEditor = () => setEditorOpen(false);

  const resetEdits = () => {
    if (baseImage) {
      setEdit(defaultEdit(baseImage.naturalWidth, baseImage.naturalHeight));
    }
  };

  const handleDownload = async () => {
    if (!baseImage || !edit || !outputBlob || isExporting) return;
    setIsExporting(true);
    try {
      const canvas = renderEditedCanvas(baseImage, edit, null);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Could not build PNG."))),
          "image/png"
        );
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const base = (selectedFile?.name || "image").replace(/\.[^.]+$/, "");
      a.href = url;
      const outW = Math.max(1, Math.round(edit.outW));
      const outH = Math.max(1, Math.round(edit.outH));
      const suffix =
        edit.presetId === ORIGINAL_PRESET ? "8k" : `${edit.presetId}-${outW}x${outH}`;
      a.download = `${base}-8image-${suffix}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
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
              "Your browser couldn't render the edit at full resolution (common on mobile), so the full-resolution image was downloaded instead. Save the edit and re-export on desktop if needed.",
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
    if (originalUrl) URL.revokeObjectURL(originalUrl);
    setLightbox(null);
    resetOutput();
    setCurrentGeneration(null);
    setSelectedFile(null);
    setOriginalUrl(null);
    setStatus({ type: "", message: "" });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const saveEdit = async () => {
    if (!currentGeneration?.id || !baseImage || !edit || savingEdit) return;
    setSavingEdit(true);
    try {
      const data = await api(`/api/generations/${currentGeneration.id}/edits`, {
        method: "POST",
        body: {
          label: edit.label || "Edited",
          preset_id: edit.presetId || "custom",
          rotation: Number(edit.rotation || 0),
          crop: edit.crop,
          out_w: Math.max(1, Math.round(edit.outW)),
          out_h: Math.max(1, Math.round(edit.outH)),
        },
      });
      setStatus({
        type: "success",
        message: `Saved “${data.edit.label}” (${data.edit.out_w}×${data.edit.out_h} px) to History. You can download it there anytime before the 14-day expiry.`,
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
  const hasEdits = !!edit && !!baseImage && (
    edit.rotation !== 0 ||
    edit.presetId !== ORIGINAL_PRESET ||
    edit.crop.x !== 0 ||
    edit.crop.y !== 0 ||
    edit.crop.w !== 1 ||
    edit.crop.h !== 1 ||
    edit.outW !== baseImage.naturalWidth ||
    edit.outH !== baseImage.naturalHeight
  );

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
          aria-label="Upload a photo"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            "relative cursor-pointer rounded-2xl border border-dashed p-6 sm:p-10 text-center transition-all duration-200",
            "bg-card/40 hover:bg-card/70",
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
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <motion.div
            animate={{ y: isDragging ? -4 : 0, scale: isDragging ? 1.04 : 1 }}
            className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-orange-500/10 border border-orange-500/30 text-orange-500"
          >
            <Upload className="h-5 w-5" />
          </motion.div>
          <p className="text-sm text-foreground font-medium">
            Click to upload{" "}
            <span className="text-muted-foreground font-normal">
              or drag & drop a phone photo
            </span>
          </p>
          <p className="text-xs text-muted-foreground mt-1.5">
            JPEG, PNG, WebP, or HEIC · up to {maxUploadMb} MB
          </p>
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
          <div className="leading-relaxed">
            {quotaMode === "free" && !freeBlocked && (
              <p>
                <strong className="font-semibold text-orange-200">Free trial</strong> —{" "}
                {freeLeft} of {freePerAccount} enhancements left. Watermark is required on
                free enhancements; top up to remove it.
              </p>
            )}
            {quotaMode === "free" && freeBlocked && (
              <p>
                <strong className="font-semibold text-amber-200">
                  Free trial unavailable
                </strong>{" "}
                — the free trial isn&apos;t available for this account or network. You can still
                enhance images from $1 per 2 images.
              </p>
            )}
            {quotaMode === "paid" && (
              <p>
                <strong className="font-semibold text-foreground">
                  {tokenBalance} token{tokenBalance === 1 ? "" : "s"}
                </strong>{" "}
                available · 1 token per image · Watermark off by default.
              </p>
            )}
            {quotaMode === "admin" && (
              <p>
                <strong className="font-semibold text-foreground">Admin account</strong> —
                unlimited tokens. Watermark off by default.
              </p>
            )}
            {quotaMode === "none" && (
              <p>
                <strong className="font-semibold text-red-200">You&apos;re out of credits.</strong>{" "}
                Top up from $1 to keep enhancing — 1 token per image.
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
              ? "Top up tokens"
              : quotaMode === "free" && freeBlocked
              ? "Top up from $1"
              : quotaMode === "free"
              ? "Remove watermark"
              : "Add tokens"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {freeCaptchaRequired && (
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card/40 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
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

      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
        <Button
          onClick={runEnhance}
          disabled={
            !selectedFile || isProcessing || isConverting || quotaMode === "none" || freeUnavailable
          }
          size="lg"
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
          {isProcessing ? "Enhancing…" : "Enhance to 8K"}
        </Button>

        <Button
          variant="outline"
          onClick={runEnhance}
          disabled={
            !selectedFile || isProcessing || isConverting || quotaMode === "none" || freeUnavailable
          }
          className="w-full sm:w-auto"
        >
          <RefreshCw className={cn("h-4 w-4", isProcessing && "animate-spin")} />
          Retry Same Image
        </Button>

        <Button
          variant="outline"
          onClick={handleDownload}
          disabled={!baseImage || isProcessing || isExporting}
          className="w-full sm:w-auto"
        >
          {isExporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          {isExporting ? "Exporting…" : "Download PNG"}
        </Button>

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
          title={
            hasEdits
              ? "Save this crop/rotation so you can download it again from History"
              : "Crop or rotate the image first"
          }
        >
          {savingEdit ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          {savingEdit ? "Saving…" : "Save edit to History"}
        </Button>

        <Button
          variant="destructive"
          onClick={handleReset}
          disabled={isProcessing || isExporting}
          className="w-full sm:w-auto"
        >
          <RotateCcw className="h-4 w-4" />
          Reset
        </Button>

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
          disabled={isProcessing || quotaMode === "free" || quotaMode === "none"}
          title={
            quotaMode === "free"
              ? "Free trial images always include the 8thfloorhq watermark. Top up to turn it off."
              : quotaMode === "none"
              ? "Top up tokens to generate images without a watermark."
              : "Watermark is off by default on paid generations. Switch it on if you want it."
          }
          className={cn(
            "inline-flex h-10 w-full sm:w-auto items-center justify-between sm:justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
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
      </div>

      <AnimatePresence mode="wait">
        {status.message && (
          <motion.div
            key={status.message}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={cn(
              "flex items-center gap-2 text-sm rounded-xl px-3 sm:px-4 py-2.5 border",
              status.type === "error" &&
                "border-red-500/30 bg-red-500/5 text-red-400",
              status.type === "success" &&
                "border-orange-500/30 bg-orange-500/5 text-orange-400",
              status.type === "loading" &&
                "border-border bg-card/60 text-muted-foreground"
            )}
          >
            {status.type === "loading" && (
              <Loader2 className="h-4 w-4 animate-spin text-orange-500 shrink-0" />
            )}
            {status.type === "success" && (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {status.type === "error" && (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span className="break-words">{status.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {(originalUrl || outputUrl) && (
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="h-3.5 w-3.5" /> Original
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">
                {selectedFile
                  ? `${(selectedFile.size / 1024).toFixed(0)} KB`
                  : "—"}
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
                className="h-7 w-7 p-0"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="min-h-[260px] flex items-center justify-center bg-black/40 rounded-b-2xl">
            {originalUrl ? (
              <motion.img
                key={originalUrl}
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                src={originalUrl}
                alt="Original"
                onClick={() =>
                  setLightbox({
                    mode: "single",
                    src: originalUrl,
                    label: "Original",
                  })
                }
                className="max-h-[420px] max-w-full w-auto rounded-lg object-contain cursor-zoom-in"
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                No image selected yet
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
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
                className="h-7 w-7 p-0"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 rounded-b-2xl">
            <div className="min-h-[260px] flex items-center justify-center bg-black/40 rounded-xl overflow-hidden">
              <AnimatePresence mode="wait">
                {isProcessing ? (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center gap-3 py-12"
                  >
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{
                        duration: 2.5,
                        repeat: Infinity,
                        ease: "linear",
                      }}
                      className="h-9 w-9 rounded-full border-2 border-border border-t-orange-500"
                    />
                    <span className="text-xs text-muted-foreground">
                      Processing 8K output…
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
                    className="max-h-[420px] max-w-full w-auto rounded-lg object-contain cursor-zoom-in"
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

            {!isProcessing && baseImage && edit && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateBy(-90)}
                  disabled={isExporting}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Rotate Left
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateBy(90)}
                  disabled={isExporting}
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
                >
                  <Crop className="h-3.5 w-3.5" /> Crop &amp; Rotate
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetEdits}
                  disabled={isExporting || !hasEdits}
                >
                  <Undo2 className="h-3.5 w-3.5" /> Reset Edits
                </Button>
                {editedDims && (
                  <span className="ml-auto text-[11px] font-display text-muted-foreground tabular-nums">
                    {edit.label || "Original"} · {editedDims.w} × {editedDims.h} px
                    {edit.rotation ? ` · ${Math.round(edit.rotation)}°` : ""}
                  </span>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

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
        open={editorOpen}
        image={baseImage}
        value={edit}
        onApply={applyEditor}
        onCancel={closeEditor}
      />
    </div>
  );
}
