import { CheckCircle2, Image as ImageIcon, Sparkles } from "lucide-react";
import { ActionHelp, PhotoDownloads, ShareHelp } from "@/components/PhotoActions";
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

// Finish confirms the saved recipe. Editing again returns it to a draft.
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
  draftState = "idle",
  hasDraftSave = false,
}) {
  const adjustments = [
    Number(tilt) && `Tilt ${formatAngle(tilt)}`,
    Number(rotation) && `Rotate ${formatAngle(rotation)}`,
    Number(tiltSide) && `Side ${formatAngle(tiltSide)}`,
    Number(zoom) > 1.001 && `Zoom ${Number(zoom).toFixed(2)}×`,
  ].filter(Boolean);
  const finalizeDisabled = !canApply || busy || finalizing;
  const draftText = !hasDraftSave
    ? "Choose Save photo to keep these edits."
    : draftState === "pending" || draftState === "saving"
    ? "Saving draft…"
    : draftState === "saved"
    ? "Changes saved automatically"
    : draftState === "error"
    ? "Draft not saved — it will retry when you edit or close"
    : "Changes save automatically.";

  return (
    <div className="flex flex-col gap-3">
      <section className="hidden rounded-xl border border-border/60 bg-black/30 p-3 lg:block">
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
      </section>
      <section className="order-last lg:order-none">
        <dl data-testid="editor-finalize-summary" className="rounded-xl border border-border/60 bg-black/30 px-3 py-2">
          <SummaryRow label="Target">
            <span data-testid="editor-finalize-target">
              {label || "Original"} · {formatDims(targetW, targetH)}
            </span>
          </SummaryRow>
          <SummaryRow label="Adjustments">
            <span className="tabular-nums">{adjustments.join(" · ") || "None"}</span>
          </SummaryRow>
          <SummaryRow label="Branding">
            <span>{brandEnabled ? "Included in final image" : "Off"}</span>
          </SummaryRow>
        </dl>
      </section>

      <section className="space-y-2">
        <div
          role="status"
          data-testid={finalized ? "editor-finalized-status" : "editor-draft-status"}
          tabIndex={-1}
          title={finalized ? finalizedAt || undefined : undefined}
          className="flex items-center gap-2 text-xs text-zinc-400 outline-none"
        >
          <span
            data-testid="editor-finalize-state"
            className={cn(
              "inline-flex shrink-0 items-center gap-1 font-medium",
              finalized ? "text-emerald-300" : "text-orange-300"
            )}
          >
            {finalized && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {finalized ? "Saved" : "Draft"}
          </span>
          <span>{finalized ? "Ready to download" : draftText}</span>
        </div>

        {!finalized ? (
          <>
            <div className="flex items-center gap-0.5">
              <Button
                type="button"
                data-testid="editor-finalize"
                data-finalized="false"
                onClick={onFinalize}
                disabled={finalizeDisabled}
                className="min-h-11 flex-1"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {finalizing ? "Saving…" : "Save photo"}
              </Button>
              <ActionHelp label="Save photo">
                Keep this version in My photos so you can download it or share it later. Your original stays unchanged.
              </ActionHelp>
            </div>
            <p className="text-xs leading-relaxed text-zinc-400">
              Save to download or share. You can still edit later.
            </p>
          </>
        ) : (
          <div data-testid="editor-final-actions" className="space-y-1">
            <PhotoDownloads
              original={originalDownloadUrl}
              raw={rawDownloadUrl}
              onDownload={onDownload}
              brandEnabled={brandEnabled}
              busy={busy}
              downloading={downloading}
              testIds={{ original: "editor-download-original", raw: "editor-download-raw" }}
            />
            {onSuccessSubmit && (
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="editor-gallery-submit"
                  onClick={onSuccessSubmit}
                  disabled={busy}
                  className="min-h-11 flex-1 px-2 text-xs sm:text-sm"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {successSubmitLabel || "Share with Community"}
                </Button>
                <ShareHelp label={successSubmitLabel || "Share with Community"} />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default FinalizePanel;
