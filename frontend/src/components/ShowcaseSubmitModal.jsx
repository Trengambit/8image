import { useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Sparkles,
  X,
} from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatDuration } from "@/lib/api";
import { cn } from "@/lib/utils";

const CONSENT_TEXT =
  "By sharing this image with the 8image Community, you agree that the original photo, the enhanced 8K result before edits, and your final edited version (without any branding or watermark) become public: anyone can view, download all three full-resolution files, share, modify and use them for any purpose, including commercially, with no attribution, permanently — even if you delete your account. Only submit photos you own or have the rights to. Removal via support stops future listing but cannot undo copies already downloaded. Your 0.25 Community credit is awarded only if an admin approves your post.";

const UPDATE_CONSENT_TEXT =
  "By updating this Community post, you agree that the original photo, the enhanced 8K result before edits, and your new final edited version (without any branding or watermark) become public: anyone can view, download all three full-resolution files, share, modify and use them for any purpose, including commercially, with no attribution, permanently — even if you delete your account. Only submit photos you own or have the rights to. Customer updates go back through admin review before the post is published again; admin updates go live immediately. Removal via support stops future listing but cannot undo copies already downloaded.";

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

function SubmitForm({ job, onClose, onSubmit }) {
  const { generation, update, edit, previewSrc } = job;
  const initialName = job.displayName ?? (update ? generation.showcase?.display_name : "");
  const initialCaption = job.caption ?? (update ? generation.showcase?.caption : "");
  const [consent, setConsent] = useState(false);
  const [displayName, setDisplayName] = useState(() =>
    String(initialName || "").slice(0, 60)
  );
  const [caption, setCaption] = useState(() =>
    String(initialCaption || "").slice(0, 240)
  );
  const [previewFailed, setPreviewFailed] = useState(false);
  const copy = modeCopy(update);
  const expiresAt = generation.showcase?.expires_at || generation.expires_at;
  const label = edit?.finalized ? copy.submitLabel : update ? "Save & update" : "Save & share";

  function handleSubmit(event) {
    event.preventDefault();
    if (consent && generation.id) {
      onSubmit({ displayName: displayName.trim(), caption: caption.trim() });
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Compact final-edit preview + temp-file expiry */}
        <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-black/40 p-2.5">
          <div className="flex h-20 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-black/60">
            {previewSrc && !previewFailed ? (
              <img
                src={previewSrc}
                alt={copy.previewAlt}
                loading="lazy"
                onError={() => setPreviewFailed(true)}
                className="h-full w-full object-contain"
              />
            ) : (
              <ImageIcon className="h-5 w-5 text-muted-foreground/50" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-400">
              {edit ? copy.previewBadge : "Your enhanced photo"}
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

        {!edit?.finalized && (
          <p className="text-sm leading-relaxed text-zinc-300">
            {edit
              ? "Submitting also saves this draft in My photos. Your personal branding stays private."
              : "Submitting saves this 8K photo as it is. You can still edit it later."}
          </p>
        )}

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
            "cursor-pointer"
          )}
        >
          <input
            id="showcase-consent"
            type="checkbox"
            data-testid="showcase-consent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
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
            placeholder="Tell viewers what this photo is or what changed."
            className="mt-1.5 w-full resize-none rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
          />
        </label>
      </div>

      <div className="submission-footer shrink-0 border-t border-border/70 bg-[#0b0b0c] px-5 py-4">
        <div className="submission-actions flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <div className="flex items-center">
            <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <ActionHelp label="Cancel">Close this form without submitting or changing your photo.</ActionHelp>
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
              {label}
            </Button>
            <ActionHelp label={label}>
              {!consent ? copy.submitTitleBlocked : edit?.finalized
                ? copy.submitTitle
                : "Save the current version and send it to Community. Keep this tab open while it processes."}
            </ActionHelp>
          </div>
        </div>
      </div>
    </form>
  );
}

function SubmissionProgress({ job, label }) {
  const complete = job.phase === "complete";
  const [now, setNow] = useState(() => job.startedAt);
  useEffect(() => {
    if (complete) return;
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [complete]);
  const elapsed = Math.max(0, (now - job.startedAt) / 1000);
  const estimates = job.generation.showcase?.submission_estimate_seconds;
  const estimate = Number(estimates?.[job.update ? "update" : "create"]) || 30;
  const percent = complete ? 100 : 96 * (1 - Math.exp(-2 * elapsed / estimate));

  return (
    <div className="min-w-0 flex-1">
      {!complete && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-white">{label}</span>
          <span role="timer" className="shrink-0 tabular-nums text-orange-300">
            {formatDuration(Math.floor(elapsed))} elapsed
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(percent)}
        aria-valuetext={complete ? "Complete" : `Estimated progress, ${formatDuration(Math.floor(elapsed))} elapsed`}
        className="relative my-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="submission-fill absolute inset-y-0 left-0 overflow-hidden rounded-full bg-gradient-to-r from-orange-500 to-orange-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      {!complete && (
        <p className="text-xs leading-relaxed text-zinc-300">
          {elapsed < estimate
            ? `About ${formatDuration(estimate)}. Keep this tab open. You can keep using 8image.`
            : "This is taking longer than estimated. Keep this tab open while we wait for confirmation."}
        </p>
      )}
    </div>
  );
}

export default function ShowcaseSubmitModal({ sharing, onCheck }) {
  const { job, open, submit, dismiss } = sharing;
  if (!job) return null;
  const { update, phase, entry } = job;
  const copy = modeCopy(update);
  if (phase === "confirm") {
    return (
      <Modal
        open
        onClose={dismiss}
        title={copy.modalTitle}
        subtitle={copy.modalSubtitle}
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col"
        bodyClassName="flex min-h-0 flex-1 flex-col p-0"
      >
        <SubmitForm job={job} onClose={dismiss} onSubmit={submit} />
      </Modal>
    );
  }

  const complete = phase === "complete";
  const failed = phase === "error";
  const published = entry?.status === "published";
  const title = published
    ? update ? "Community post updated." : "Your photo is live in the Community."
    : update ? "Update submitted for review." : "Photo submitted for review.";

  return (
    <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 px-3 pt-1.5 sm:top-[calc(4rem+env(safe-area-inset-top))] sm:px-6">
      <div
        data-testid="community-submission"
        role={failed ? "alert" : "status"}
        className={cn(
          "mx-auto flex max-w-xl items-center gap-2 rounded-xl border bg-zinc-950 px-3 py-2 shadow-lg",
          failed ? "border-red-500/45 text-red-100" : complete
            ? "border-emerald-500/35 text-emerald-200"
            : "border-orange-500/35"
        )}
      >
        {failed ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <p className="min-w-[140px] flex-1 break-words text-xs">{job.message}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 shrink-0 px-3"
              data-testid="community-retry"
              onClick={() => job.needsRefresh ? onCheck() : open(job)}
            >
              {job.needsRefresh ? "Check My photos" : "Review & retry"}
            </Button>
          </div>
        ) : (
          <>
            {complete && <CheckCircle2 className="h-4 w-4 shrink-0" />}
            <div className="min-w-0 flex-1">
              {complete && <p className="text-sm font-medium">{title}</p>}
              <SubmissionProgress job={job} label={complete ? copy.modalTitle : copy.submittingLabel} />
            </div>
          </>
        )}
        {(complete || failed) && (
          <button type="button" aria-label="Dismiss Community message" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10" onClick={dismiss}>
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
