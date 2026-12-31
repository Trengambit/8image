import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Heart,
  Send,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";
import { InlineProgress } from "@/components/ProgressBar";
import { CopyCreditButton } from "@/components/BeforeAfterViewer";
import { api } from "@/lib/api";
import {
  COMMUNITY_USE_TYPES,
  communityCreditLine,
  useTypeLabel,
} from "@/lib/community";
import { cn } from "@/lib/utils";

const NOTE_MAX = 240;

function makerName(entry) {
  return String(entry?.display_name || "").trim();
}

function promptLead(entry) {
  const name = makerName(entry);
  return name
    ? `Tell ${name} how you're using it — it's optional.`
    : "Tell the photographer how you're using it — it's optional.";
}

function PromptBody({ entry, onClose }) {
  const name = makerName(entry);
  const [useType, setUseType] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const mountedRef = useRef(true);
  const closeRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (sent) closeRef.current?.focus?.();
  }, [sent]);

  const selectedLabel = useTypeLabel(useType);
  const trimmedNote = note.trim();
  const creditLine = communityCreditLine(name);
  const successSentence = name
    ? `Sent — ${name} will see that you're using it for ${selectedLabel}.`
    : `Sent — the photographer will see that you're using it for ${selectedLabel}.`;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!useType || submitting || sent) return;
    setSubmitting(true);
    setError("");
    try {
      const data = await api(
        `/api/showcase/${encodeURIComponent(entry.id)}/use-report`,
        {
          method: "POST",
          body: { use_type: useType, note: trimmedNote.slice(0, NOTE_MAX) },
        }
      );
      if (!data || data.ok !== true) {
        throw new Error("Could not send your note. Please try again.");
      }
      if (!mountedRef.current) return;
      setSent(true);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err?.message || "Could not send your note. Please try again.");
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        No credit required — photographers love knowing where their work ends
        up. Your note goes straight to them; no email needed.
      </p>

      {sent ? (
        <div
          data-testid="community-use-success"
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] px-3.5 py-3 text-sm text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div className="min-w-0">
            <p className="font-medium">{successSentence}</p>
            {trimmedNote && (
              <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-emerald-200/75">
                Your note: {trimmedNote}
              </p>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2.5 text-xs leading-relaxed text-red-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          <fieldset>
            <legend className="text-xs font-medium text-muted-foreground">
              What are you using it for?
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {COMMUNITY_USE_TYPES.map((type) => {
                const selected = useType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    data-testid={`community-use-type-${type.id}`}
                    aria-pressed={selected}
                    disabled={submitting}
                    onClick={() => setUseType(type.id)}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400/60 disabled:opacity-60",
                      selected
                        ? "border-orange-500/60 bg-orange-500/10 text-white"
                        : "border-border bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-white"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                        selected
                          ? "border-orange-400 bg-orange-500 text-black"
                          : "border-border"
                      )}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                    {type.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="block">
            <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
              <span>
                Add a note{" "}
                <span className="font-normal text-muted-foreground/60">
                  (optional)
                </span>
              </span>
              <span className="text-[10px] tabular-nums text-muted-foreground/70">
                {note.length}/{NOTE_MAX}
              </span>
            </span>
            <textarea
              data-testid="community-use-note"
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
              maxLength={NOTE_MAX}
              rows={3}
              disabled={submitting}
              aria-label="Optional note to the photographer (max 240 characters)"
              placeholder={
                name
                  ? `Anything you'd like ${name} to know?`
                  : "Anything you'd like the photographer to know?"
              }
              className="mt-1.5 w-full resize-y rounded-xl border border-border bg-black/50 px-3 py-2 text-sm text-white placeholder:text-muted-foreground/50 focus:border-orange-500/60 focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60"
            />
          </label>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              data-testid="community-use-skip"
              onClick={onClose}
              disabled={submitting}
            >
              No thanks
            </Button>
            <Button
              type="submit"
              data-testid="community-use-submit"
              disabled={!useType || submitting}
              title={
                useType
                  ? "Send your optional note to the photographer"
                  : "Choose what you're using it for first"
              }
              className="min-h-11 sm:min-h-9"
            >
              {submitting ? (
                <InlineProgress active estimateMs={1800} />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {submitting ? "Sending…" : "Send to photographer"}
            </Button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-border/70 bg-black/30 px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              <Heart className="h-3 w-3 text-orange-400" aria-hidden="true" />
              Optional credit
            </p>
            <p className="mt-1 break-words text-[11px] leading-relaxed text-foreground/80 [overflow-wrap:anywhere]">
              {creditLine}
            </p>
          </div>
          <CopyCreditButton
            displayName={name}
            testId="community-use-copy-credit"
            className="shrink-0"
          />
        </div>
      </div>

      {sent && (
        <div className="flex justify-end">
          <Button
            type="button"
            data-testid="community-use-close"
            ref={closeRef}
            onClick={onClose}
            className="min-h-11 sm:min-h-9"
          >
            Close
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Optional post-download prompt: asks what a Community download is being used
 * for and forwards an optional note to the photographer. `entry` is
 * `{ id, display_name, caption }` (or null when closed). Mounting a fresh
 * PromptBody whenever the entry changes resets all state.
 *
 * The modal sits above the fullscreen BeforeAfterViewer (z-[110]) so it can
 * be opened from a viewer download without closing the viewer or blocking the
 * file download.
 */
export function CommunityUsePrompt({ entry, onClose }) {
  const open = !!entry?.id;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Using this photo?"
      subtitle={entry ? promptLead(entry) : ""}
      zClass="z-[110]"
      className="w-full max-w-lg"
    >
      {open ? (
        <PromptBody key={entry.id} entry={entry} onClose={onClose} />
      ) : null}
    </Modal>
  );
}

export default CommunityUsePrompt;
