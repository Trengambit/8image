import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Sparkles,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { InlineProgress } from "@/components/ProgressBar";
import { api, formatDateTime } from "@/lib/api";
import { cn } from "@/lib/utils";

const CONSENT_TEXT =
  "By submitting this image to the 8image public gallery, you agree that the original photo and the 8K result become public: anyone can view, download both full-resolution files, share, modify and use them for any purpose, including commercially, with no attribution, permanently — even if you delete your account. Only submit photos you own or have the rights to. Removal via support stops future listing but cannot undo copies already downloaded. Your quarter credit is awarded only if an admin approves your submission.";

const AUTO_CLOSE_MS = 2200;

function SubmitForm({ generation, onClose, onSubmitted, busyRef, onCloseRef }) {
  const [consent, setConsent] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [caption, setCaption] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [result, setResult] = useState(null);
  const [previewStage, setPreviewStage] = useState(0);
  const mountedRef = useRef(true);
  const closeTimerRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (busyRef) busyRef.current = false;
    };
  }, [busyRef]);

  const previewCandidates = Array.from(
    new Set([generation?.thumb_url, generation?.file_url].filter(Boolean))
  );
  const previewSrc = previewCandidates[previewStage] || "";
  const expiresAt =
    generation?.showcase?.expires_at || generation?.expires_at || null;
  const locked = submitting || !!result;

  const setBusy = (value) => {
    if (busyRef) busyRef.current = value;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!consent || submitting || result || !generation?.id) return;
    setSubmitting(true);
    setBusy(true);
    setError("");
    setErrorCode("");
    try {
      const data = await api("/api/showcase/submissions", {
        method: "POST",
        body: {
          generation_id: generation.id,
          display_name: displayName.trim(),
          caption: caption.trim(),
          consent: true,
        },
      });
      onSubmitted?.(data);
      if (!mountedRef.current) return;
      setResult(data);
      setSubmitting(false);
      setBusy(false);
      closeTimerRef.current = setTimeout(() => {
        if (mountedRef.current) onCloseRef.current?.();
      }, AUTO_CLOSE_MS);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err?.message ||
          "Could not submit this image to the public gallery. Please try again."
      );
      setErrorCode(err?.code || "");
      setSubmitting(false);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Compact result preview + temp-file expiry */}
        <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-black/40 p-2.5">
          <div className="flex h-20 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-black/60">
            {previewSrc ? (
              <img
                src={previewSrc}
                alt="Your 8K result preview"
                loading="lazy"
                onError={() => {
                  if (previewStage < previewCandidates.length) {
                    setPreviewStage((stage) => stage + 1);
                  }
                }}
                className="h-full w-full object-contain"
              />
            ) : (
              <ImageIcon className="h-5 w-5 text-muted-foreground/50" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-400">
              Your 8K result
            </p>
            {expiresAt ? (
              <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />
                <span>
                  Temporary originals are kept until{" "}
                  <span className="font-medium text-foreground">
                    {formatDateTime(expiresAt)}
                  </span>
                  . Submit before then — after that this result can no longer
                  be added to the public gallery.
                </span>
              </p>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Both the original photo and this 8K result will be copied to the
                public gallery when you submit.
              </p>
            )}
          </div>
        </div>

        {/* Plain-language public gallery consent warning */}
        <div className="flex gap-3 rounded-xl border border-orange-500/40 bg-orange-500/[0.07] p-3.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
          <div className="min-w-0 space-y-2">
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-300">
              Public gallery — read before submitting
            </p>
            <p className="text-[12.5px] leading-relaxed text-orange-50/90">
              {CONSENT_TEXT}
            </p>
            <p className="text-[11px] leading-relaxed text-orange-100/70">
              Read the{" "}
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-orange-300 underline underline-offset-4 transition-colors hover:text-orange-200"
              >
                Terms of Service
              </a>{" "}
              and{" "}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-orange-300 underline underline-offset-4 transition-colors hover:text-orange-200"
              >
                Privacy Policy
              </a>
              .
            </p>
          </div>
        </div>

        {/* Explicit unchecked consent checkbox — resets every time the modal opens */}
        <label
          htmlFor="showcase-consent"
          className={cn(
            "flex items-start gap-3 rounded-xl border p-3 transition-colors",
            consent
              ? "border-orange-500/60 bg-orange-500/10"
              : "border-border bg-black/40 hover:border-orange-500/40",
            locked ? "pointer-events-none opacity-70" : "cursor-pointer"
          )}
        >
          <input
            id="showcase-consent"
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            disabled={locked}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border bg-black accent-orange-500"
          />
          <span className="text-sm font-medium leading-snug text-white">
            I own this photo and agree to the public gallery terms
          </span>
        </label>

        {/* Optional display name */}
        <label className="block">
          <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            <span>
              Display name{" "}
              <span className="font-normal text-muted-foreground/60">
                (optional)
              </span>
            </span>
            <span className="text-[10px] tabular-nums text-muted-foreground/70">
              {displayName.length}/60
            </span>
          </span>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value.slice(0, 60))}
            maxLength={60}
            disabled={locked}
            autoComplete="off"
            placeholder="e.g. Alex R."
            className="mt-1.5 h-10 w-full rounded-xl border border-border bg-black/50 px-3 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
          />
          <span className="mt-1 block text-[10px] text-muted-foreground/70">
            Shown on the public gallery next to “Customer result”. Leave blank
            to stay anonymous.
          </span>
        </label>

        {/* Optional short caption */}
        <label className="block">
          <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            <span>
              Short caption{" "}
              <span className="font-normal text-muted-foreground/60">
                (optional)
              </span>
            </span>
            <span className="text-[10px] tabular-nums text-muted-foreground/70">
              {caption.length}/240
            </span>
          </span>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value.slice(0, 240))}
            maxLength={240}
            rows={3}
            disabled={locked}
            placeholder="Tell viewers what this photo is or what changed."
            className="mt-1.5 w-full resize-none rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
          />
        </label>
      </div>

      {/* Sticky footer with error / success state and submit action */}
      <div className="shrink-0 border-t border-border/70 bg-[#0b0b0c] px-5 py-4">
        {error && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/[0.07] px-3 py-2.5 text-xs leading-relaxed text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span className="flex-1">
              {error}
              {errorCode === "already_submitted" && (
                <span className="mt-1 block text-red-200/75">
                  This result is already in the public gallery, so there is nothing
                  else to do — you can close this window.
                </span>
              )}
              {errorCode === "temp_expired" && (
                <span className="mt-1 block text-red-200/75">
                  Full-resolution files are only kept for 14 days after a
                  generation succeeds.
                </span>
              )}
            </span>
          </div>
        )}

        {result ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] px-3.5 py-3 text-sm text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {result.message || "Submitted to the public gallery."}
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-200/70">
                {result.entry?.status === "published"
                  ? "Your result is live on the public gallery."
                  : "An admin will review it before it appears publicly."}{" "}
                Closing…
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="shrink-0 text-emerald-200 hover:bg-emerald-500/10 hover:text-white"
            >
              Close
            </Button>
          </div>
        ) : (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!consent || submitting || !generation?.id}
              title={
                consent
                  ? "Submit this result to the public gallery"
                  : "Tick the consent checkbox to enable submission"
              }
              className="h-11 px-4 sm:h-9"
            >
              {submitting ? (
                <InlineProgress active estimateMs={2000} />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {submitting ? "Submitting…" : "Submit to public gallery"}
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}

export default function ShowcaseSubmitModal({
  open,
  generation,
  onClose,
  onSubmitted,
}) {
  const busyRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const requestClose = () => {
    if (busyRef.current) return;
    onClose?.();
  };

  const isOpen = !!open && !!generation;

  return (
    <Modal
      open={isOpen}
      onClose={requestClose}
      title="Submit to the public gallery"
      subtitle="Share this before/after with everyone on the 8image public gallery."
      className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col"
      bodyClassName="flex min-h-0 flex-1 flex-col p-0"
    >
      {isOpen ? (
        <SubmitForm
          key={generation.id}
          generation={generation}
          onClose={requestClose}
          onSubmitted={onSubmitted}
          busyRef={busyRef}
          onCloseRef={onCloseRef}
        />
      ) : null}
    </Modal>
  );
}
