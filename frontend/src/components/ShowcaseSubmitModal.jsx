import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Sparkles,
} from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { api, formatDateTime, formatDuration } from "@/lib/api";
import { communityMessage } from "@/lib/community";
import { cn } from "@/lib/utils";

const CONSENT_TEXT =
  "By sharing this image with the 8image Community, you agree that the original photo, the enhanced 8K result before edits, and your final edited version (without any branding or watermark) become public: anyone can view, download all three full-resolution files, share, modify and use them for any purpose, including commercially, with no attribution, permanently — even if you delete your account. Only submit photos you own or have the rights to. Removal via support stops future listing but cannot undo copies already downloaded. Your 0.25 Community credit is awarded only if an admin approves your post.";

const UPDATE_CONSENT_TEXT =
  "By updating this Community post, you agree that the original photo, the enhanced 8K result before edits, and your new final edited version (without any branding or watermark) become public: anyone can view, download all three full-resolution files, share, modify and use them for any purpose, including commercially, with no attribution, permanently — even if you delete your account. Only submit photos you own or have the rights to. Customer updates go back through admin review before the post is published again; admin updates go live immediately. Removal via support stops future listing but cannot undo copies already downloaded.";

const AUTO_CLOSE_MS = 2200;

function modeCopy(update) {
  if (update) {
    return {
      modalTitle: "Update Community post",
      modalSubtitle:
        "Replace the edit and details on this Community post.",
      previewBadge: "Your updated final edit",
      previewAlt: "Your updated final edit preview",
      previewNote:
        "The updated post will show your saved edit without branding alongside the original photo and enhanced 8K.",
      expiresNote:
        "You can update this post until then.",
      consentHeading: "Community post update — read before submitting",
      consentText: UPDATE_CONSENT_TEXT,
      consentLabel: "I own this photo and agree to the Community terms",
      submitLabel: "Update Community post",
      submittingLabel: "Updating your post…",
      submitTitle: "Update this Community post with your saved edit",
      submitTitleBlocked:
        "Tick the consent checkbox to enable updating your Community post",
    };
  }
  return {
    modalTitle: "Share with Community",
    modalSubtitle: "Share this before/after with everyone on the 8image Community.",
    previewBadge: "Your final edit",
    previewAlt: "Your final edit preview",
    previewNote:
      "Once published, anyone can download your original photo, the enhanced 8K and your saved edit without branding.",
    expiresNote:
      "You can share this photo until then.",
    consentHeading: "Share with Community — read before submitting",
    consentText: CONSENT_TEXT,
    consentLabel: "I own this photo and agree to the Community terms",
    submitLabel: "Share with Community",
    submittingLabel: "Submitting your photo…",
    submitTitle: "Share this result with the Community",
    submitTitleBlocked:
      "Tick the consent checkbox to enable submission",
  };
}

// The server prepares all files in one request. Freeze the estimate for this
// attempt so a background refresh can never make the bar move backwards.
function SubmissionProgress({ label, estimateSeconds, complete }) {
  const [estimate] = useState(() =>
    Number.isFinite(estimateSeconds) && estimateSeconds > 0 ? estimateSeconds : 30
  );
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (complete) return;
    const start = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(performance.now() - start);
    }, 100);
    return () => window.clearInterval(timer);
  }, [complete]);

  const elapsed = Math.floor(elapsedMs / 1000);
  // Ease toward 96% even if the request runs far beyond the estimate.
  const fill = complete ? 100 : 96 * (1 - Math.exp(-2 * elapsedMs / (estimate * 1000)));

  return (
    <div className={complete ? "mb-3" : "space-y-2"}>
      {!complete && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-white">{label}</p>
          <span role="timer" className="shrink-0 text-xs tabular-nums text-orange-300">
            {formatDuration(elapsed)} elapsed
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(fill)}
        aria-valuetext={complete ? "Complete" : `Estimated progress, ${formatDuration(elapsed)} elapsed`}
        className="relative h-2 w-full overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="submission-fill absolute inset-y-0 left-0 overflow-hidden rounded-full bg-gradient-to-r from-orange-500 to-orange-300"
          style={{ width: `${fill}%` }}
        />
      </div>
      {!complete && (
        <p role="status" className="text-xs leading-relaxed text-muted-foreground">
          {elapsed < estimate
            ? `We estimate about ${formatDuration(estimate)} to prepare your full-resolution photo.`
            : "This is taking longer than estimated. We’re still waiting for confirmation."}
          {" "}Keep this window open.
        </p>
      )}
    </div>
  );
}

function SubmitForm({
  generation,
  update,
  initialName,
  initialCaption,
  previewSrc: initialPreviewSrc,
  onClose,
  onSubmitted,
  submitting,
  setSubmitting,
  onCloseRef,
}) {
  const [consent, setConsent] = useState(false);
  const [displayName, setDisplayName] = useState(() =>
    String(initialName || "").slice(0, 60)
  );
  const [caption, setCaption] = useState(() =>
    String(initialCaption || "").slice(0, 240)
  );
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
      setSubmitting(false);
    };
  }, [setSubmitting]);

  const copy = modeCopy(update);
  // Prefer the caller's unbranded final-edit preview (what will actually be
  // published); fall back to the generation's result media if it is missing.
  const previewCandidates = Array.from(
    new Set(
      [initialPreviewSrc, generation?.thumb_url, generation?.file_url].filter(Boolean)
    )
  );
  const previewSrc = previewCandidates[previewStage] || "";
  const expiresAt =
    generation?.showcase?.expires_at || generation?.expires_at || null;
  const entryId = generation?.showcase?.entry_id || null;
  const locked = submitting || !!result;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!consent || submitting || result || !generation?.id) return;
    setSubmitting(true);
    setError("");
    setErrorCode("");
    try {
      const body = {
        generation_id: generation.id,
        display_name: displayName.trim(),
        caption: caption.trim(),
        consent: true,
      };
      if (update) {
        body.update = true;
        if (entryId) body.entry_id = entryId;
      }
      const data = await api("/api/showcase/submissions", {
        method: "POST",
        body,
      });
      if (!data?.entry?.id) {
        throw new Error("We couldn’t confirm your submission. Check My photos before retrying.");
      }
      onSubmitted?.(data);
      if (!mountedRef.current) return;
      setResult(data);
      setSubmitting(false);
      closeTimerRef.current = setTimeout(() => {
        if (mountedRef.current) onCloseRef.current?.();
      }, AUTO_CLOSE_MS);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        communityMessage(
          err?.message,
          update
            ? "Could not update this Community post. Please try again."
            : "Could not share this image with the Community. Please try again."
        )
      );
      setErrorCode(err?.code || "");
      setSubmitting(false);
    }
  };

  const resultPublished = result?.entry?.status === "published";
  const resultTitle = resultPublished
    ? update ? "Community post updated." : "Your photo is live in the Community."
    : update ? "Update submitted for review." : "Photo submitted for review.";
  const resultNote = resultPublished
    ? "Anyone can now view and download it."
    : update
    ? "Your post stays hidden pending admin review."
    : "An admin will review it before it appears in the Community.";

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div aria-busy={submitting} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Compact final-edit preview + temp-file expiry */}
        <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-black/40 p-2.5">
          <div className="flex h-20 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-black/60">
            {previewSrc ? (
              <img
                src={previewSrc}
                alt={copy.previewAlt}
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
              {copy.previewBadge}
            </p>
            {expiresAt ? (
              <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />
                <span>
                  Temporary originals are kept until{" "}
                  <span className="font-medium text-foreground">
                    {formatDateTime(expiresAt)}
                  </span>
                  . {copy.expiresNote}
                </span>
              </p>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {copy.previewNote}
              </p>
            )}
          </div>
        </div>

        {/* Plain-language Community consent warning */}
        <div className="flex gap-3 rounded-xl border border-orange-500/40 bg-orange-500/[0.07] p-3.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
          <div className="min-w-0 space-y-2">
            <p className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-300">
              {copy.consentHeading}
            </p>
            <p className="text-[12.5px] leading-relaxed text-orange-50/90">
              {copy.consentText}
            </p>
            <p className="text-[11px] leading-relaxed text-orange-100/80">
              {update
                ? "Customer posts are hidden during review until the update is approved. Admin updates go live immediately."
                : "We review customer posts before publishing. Admin posts go live immediately."}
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
            data-testid="showcase-consent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            disabled={locked}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border bg-black accent-orange-500"
          />
          <span className="text-sm font-medium leading-snug text-white">
            {copy.consentLabel}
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
            data-testid="showcase-display-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value.slice(0, 60))}
            maxLength={60}
            disabled={locked}
            autoComplete="off"
            placeholder="e.g. Alex R."
            className="mt-1.5 h-10 w-full rounded-xl border border-border bg-black/50 px-3 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
          />
          <span className="mt-1 block text-[10px] text-muted-foreground/70">
            Shown as “Photo by your name” on your Community post. Leave blank to
            stay anonymous.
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
            data-testid="showcase-caption"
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
      <div className="submission-footer shrink-0 border-t border-border/70 bg-[#0b0b0c] px-5 py-4">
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
                  This result has already been shared with the Community, so there is
                  nothing else to do — you can close this window.
                </span>
              )}
              {errorCode === "edit_not_finalized" && (
                <span className="mt-1 block text-red-200/75">
                  Choose Save photo in Finish, then submit again.
                </span>
              )}
              {errorCode === "temp_expired" && (
                <span className="mt-1 block text-red-200/75">
                  The full-resolution files for this photo have expired.
                </span>
              )}
              {errorCode === "not_found" && update && (
                <span className="mt-1 block text-red-200/75">
                  This Community post could not be found. Reload My photos and try
                  again.
                </span>
              )}
            </span>
          </div>
        )}

        {locked && (
          <SubmissionProgress
            label={result ? copy.modalTitle : copy.submittingLabel}
            estimateSeconds={generation?.showcase?.submission_estimate_seconds?.[update ? "update" : "create"]}
            complete={!!result}
          />
        )}
        {result ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] px-3.5 py-3 text-sm text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{resultTitle}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-200/70">
                {resultNote} Closing…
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
        ) : !submitting && (
          <div className="submission-actions flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <div className="flex items-center">
              <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={onClose}>
                Cancel
              </Button>
              <ActionHelp label="Cancel">Close this form without submitting. Your saved photo stays in My photos.</ActionHelp>
            </div>
            <div className="flex items-center">
              <Button
                type="submit"
                size="sm"
                data-testid="showcase-submit"
                disabled={!consent || !generation?.id}
                className="h-11 flex-1 px-4 sm:h-9"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {copy.submitLabel}
              </Button>
              <ActionHelp label={copy.submitLabel}>
                {consent ? copy.submitTitle : copy.submitTitleBlocked}
              </ActionHelp>
            </div>
          </div>
        )}
      </div>
    </form>
  );
}

export default function ShowcaseSubmitModal({
  open,
  generation,
  update = false,
  initialName,
  initialCaption,
  previewSrc = "",
  onClose,
  onSubmitted,
}) {
  const [submitting, setSubmitting] = useState(false);
  const onCloseRef = useRef(onClose);
  const copy = modeCopy(update);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const isOpen = !!open && !!generation;
  // Prefer explicit props; fall back to the existing entry's details exposed
  // on generation.showcase (present for owner updates) so the form can prefill.
  const resolvedName =
    initialName !== undefined
      ? initialName
      : generation?.showcase?.display_name || "";
  const resolvedCaption =
    initialCaption !== undefined
      ? initialCaption
      : generation?.showcase?.caption || "";

  return (
    <Modal
      open={isOpen}
      onClose={submitting ? undefined : onClose}
      title={copy.modalTitle}
      subtitle={copy.modalSubtitle}
      className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col"
      bodyClassName="flex min-h-0 flex-1 flex-col p-0"
    >
      {isOpen ? (
        <SubmitForm
          key={`${generation.id}:${update ? "update" : "create"}`}
          generation={generation}
          update={update}
          initialName={resolvedName}
          initialCaption={resolvedCaption}
          previewSrc={previewSrc}
          onClose={onClose}
          onSubmitted={onSubmitted}
          submitting={submitting}
          setSubmitting={setSubmitting}
          onCloseRef={onCloseRef}
        />
      ) : null}
    </Modal>
  );
}
