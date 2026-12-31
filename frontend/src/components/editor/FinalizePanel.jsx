import {
  Check,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Link2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatAngle } from "@/components/editor/AdjustControls";
import { cn } from "@/lib/utils";

function formatDims(w, h) {
  const width = Number.isFinite(Number(w)) ? Math.round(Number(w)) : 0;
  const height = Number.isFinite(Number(h)) ? Math.round(Number(h)) : 0;
  return `${width.toLocaleString()} × ${height.toLocaleString()} px`;
}

function SummaryRow({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-3 border-t border-border/50 py-1.5 first:border-t-0 first:pt-0">
      <dt className="shrink-0 text-[11px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-[11px] font-medium text-foreground">{children}</dd>
    </div>
  );
}

/**
 * Finalize step: summary + final preview (with branding) + the Finalize gate.
 * The final actions (download, Community share/update, Original/Raw 8K links)
 * are rendered only while `finalized` is true; any later edit clears it in
 * ImageEditor and brings the Finalize button back.
 */
export function FinalizePanel({
  label,
  targetW,
  targetH,
  rotation,
  zoom,
  tilt,
  tiltSide,
  brandEnabled,
  previewUrl,
  finalized,
  finalizedAt,
  finalizing,
  downloading,
  busy,
  canApply,
  onFinalize,
  onDownload,
  onSuccessSubmit,
  successSubmitLabel,
  originalDownloadUrl,
  rawDownloadUrl,
  onDone,
  onKeepEditing,
  draftState = "idle",
  hasDraftSave = false,
}) {
  const zoomText = Number(zoom) <= 1.001 ? "Auto fill" : `${Number(zoom).toFixed(2)}×`;
  const finalizeDisabled = !canApply || busy || finalizing;
  const draftText = !hasDraftSave
    ? "Changes are saved when you press Finalize."
    : draftState === "pending" || draftState === "saving"
    ? "Saving draft…"
    : draftState === "saved"
    ? "Draft saved"
    : draftState === "error"
    ? "Draft not saved — it will retry when you edit or close"
    : "Drafts save automatically as you edit.";

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border/60 bg-black/30 p-3">
        <p className="font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
          Final preview
        </p>
        <div className="mt-2 overflow-hidden rounded-lg border border-border/60 bg-black">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Final image preview with crop, adjustments and branding applied"
              data-testid="editor-finalize-preview"
              draggable={false}
              className="mx-auto block max-h-[26vh] w-auto max-w-full object-contain"
            />
          ) : (
            <div className="flex h-28 items-center justify-center gap-2 text-[11px] text-muted-foreground">
              <ImageIcon className="h-4 w-4" aria-hidden="true" />
              <span>Preparing final preview…</span>
            </div>
          )}
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
          {brandEnabled
            ? "Branding is included in the final image."
            : "Branding is off — the final image has no overlay."}
        </p>
      </section>

      <section>
        <p className="mb-1.5 font-display text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
          Summary
        </p>
        <dl data-testid="editor-finalize-summary" className="rounded-xl border border-border/60 bg-black/30 px-3 py-2">
          <SummaryRow label="Target">
            <span data-testid="editor-finalize-target">
              {label || "Original"} · {formatDims(targetW, targetH)}
            </span>
          </SummaryRow>
          <SummaryRow label="Adjustments">
            <span className="tabular-nums">
              Tilt {formatAngle(tilt)} · Rotate {formatAngle(rotation)} · Side {formatAngle(tiltSide)} · Zoom{" "}
              {zoomText}
            </span>
          </SummaryRow>
          <SummaryRow label="Branding">
            <span>{brandEnabled ? "Included in final image" : "Off"}</span>
          </SummaryRow>
          <SummaryRow label="Status">
            <span
              data-testid="editor-finalize-state"
              className={finalized ? "text-emerald-300" : "text-orange-300"}
            >
              {finalized ? "Finalized" : "Draft — not finalized"}
            </span>
          </SummaryRow>
        </dl>
      </section>

      <section className="space-y-2">
        {!finalized && (
          <>
            <Button
              type="button"
              data-testid="editor-finalize"
              data-finalized="false"
              onClick={onFinalize}
              disabled={finalizeDisabled}
              className="min-h-11 w-full"
            >
              {finalizing ? (
                <span>Finalizing…</span>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Finalize</span>
                </>
              )}
            </Button>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Finalize saves your current edit and unlocks the final download, the Original / Raw 8K
              links and sharing with the Community. Editing anything later locks those actions
              again until you press Finalize once more.
            </p>
          </>
        )}

        {finalized && (
          <>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                data-testid="editor-finalize"
                data-finalized="true"
                onClick={onFinalize}
                disabled
                className="min-h-11 w-full"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Finalized</span>
              </Button>
            </div>
            <p
              role="status"
              data-testid="editor-finalized-status"
              tabIndex={-1}
              title={finalizedAt || undefined}
              className="flex items-start gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-[11px] leading-relaxed text-emerald-200 outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
            >
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Finalized — your final image is ready to download and share.
                {finalizedAt ? " Changes are committed." : ""}
              </span>
            </p>
          </>
        )}

        {!finalized && (
          <p data-testid="editor-draft-status" className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <span
              aria-hidden="true"
              className={cn(
                "inline-block h-1.5 w-1.5 rounded-full",
                draftState === "error" ? "bg-red-400" : draftState === "saved" ? "bg-emerald-400" : "bg-orange-400/70"
              )}
            />
            <span>{draftText}</span>
          </p>
        )}

        {finalized && (
          <div data-testid="editor-final-actions" className="space-y-2">
            {onDownload && (
              <Button
                type="button"
                data-testid="editor-download"
                data-finalized="true"
                onClick={onDownload}
                disabled={busy || downloading}
                className="min-h-11 w-full"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{downloading ? "Preparing final image…" : "Download final image"}</span>
              </Button>
            )}
            {onSuccessSubmit && (
              <Button
                type="button"
                variant="outline"
                data-testid="editor-gallery-submit"
                onClick={onSuccessSubmit}
                disabled={busy}
                className="min-h-11 w-full"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>{successSubmitLabel || "Share with Community"}</span>
              </Button>
            )}
            {(originalDownloadUrl || rawDownloadUrl) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {originalDownloadUrl && (
                  <a
                    href={originalDownloadUrl}
                    download
                    data-testid="editor-download-original"
                    title="Download original (unedited source)"
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-black/40 px-3 text-[11px] font-medium text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40"
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Original</span>
                  </a>
                )}
                {rawDownloadUrl && (
                  <a
                    href={rawDownloadUrl}
                    download
                    data-testid="editor-download-raw"
                    title="Download Raw 8K (unedited enhanced image)"
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-black/40 px-3 text-[11px] font-medium text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40"
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Raw 8K</span>
                  </a>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                data-testid="editor-done"
                onClick={onDone}
                disabled={busy}
                className="min-h-11 flex-1"
              >
                Done
              </Button>
              <Button
                type="button"
                variant="ghost"
                data-testid="editor-keep-editing"
                onClick={onKeepEditing}
                disabled={busy}
                className="min-h-11 flex-1"
              >
                Keep editing
              </Button>
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Any change hides these final actions until you press Finalize again. Keep editing takes
              you back to the other steps.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

export default FinalizePanel;
