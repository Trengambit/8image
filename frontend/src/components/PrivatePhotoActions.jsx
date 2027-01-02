import { Clock, Columns2, Download, Pencil, Share2 } from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
import { InlineProgress } from "@/components/ProgressBar";
import { Button } from "@/components/ui/button";
import { apiBlob, withRequestTimeout } from "@/lib/api";
import { downloadBlob } from "@/lib/media";

// Call after pending draft writes settle. Only the server's saved recipe
// determines what gets rendered. Downloading never commits a draft.
export async function downloadSavedPhoto(item, savedEdit, { signal, onProgress, payload } = {}) {
  if (!savedEdit?.finalized) throw new Error("Open Finish and choose Save photo first.");
  const { blob, filename } = await withRequestTimeout(signal, 120000, (requestSignal, resetTimeout) =>
    apiBlob(`/api/generations/${item.id}/render`, {
      method: "POST",
      body: { ...payload, format: "png", expected_edit_revision: savedEdit.revision },
      signal: requestSignal,
      onProgress: (progress) => {
        resetTimeout();
        onProgress?.(progress);
      },
    })
  );
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  if (!blob.size || /^(text\/html|application\/json)/i.test(blob.type)) {
    throw new Error("The photo could not be downloaded. Please try again.");
  }
  const base = (item.original_filename || "image").replace(/\.[^.]+$/, "");
  const name = filename || `${base}-8image-edited.png`;
  downloadBlob(blob, name);
  return {
    filename: name,
    size: blob.size,
    width: savedEdit.out_w,
    height: savedEdit.out_h,
    message: "Your saved photo was downloaded as a PNG.",
  };
}

export function PrivatePhotoActions({
  surface,
  trial,
  edit,
  share,
  disabled,
  submitting,
  targetBusy,
  downloading,
  opening,
  onDownload,
  onEdit,
  onShare,
  onCompare,
}) {
  const full = surface === "lightbox";
  const prefix = full ? "history-lightbox" : "history";
  const draft = edit && !edit.finalized;
  const downloadHelp = trial
    ? "Save the watermarked 8K PNG. Free trial photos can’t be edited or shared with Community."
    : draft
    ? "Review and save your draft, then download your full-resolution PNG with those changes."
    : edit
    ? "Download your saved PNG with your edits and any branding. No extra tokens needed."
    : "Download the full 8K PNG as it is. You can edit it later without using another token.";

  return (
    <div
      className="private-photo-actions w-full min-w-0"
      data-testid={full ? "history-lightbox-actions" : "history-actions"}
    >
      <div className={trial ? "grid gap-1" : "photo-action-pair grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-x-1 gap-y-1"}>
        {!trial && (
          <div className="flex items-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={full ? "history-lightbox-edit" : "history-editing-mode"}
              className="min-h-11 min-w-0 flex-1 gap-1.5 px-1.5"
              disabled={disabled || targetBusy}
              onClick={onEdit}
            >
              {opening === "edit" ? <InlineProgress active estimateMs={2200} /> : <Pencil className="h-3.5 w-3.5" />}
              Edit
            </Button>
            <ActionHelp label="Edit">
              {targetBusy ? "You can edit this photo again when sharing finishes." :
                "Crop, straighten or add your branding. Changes are saved as a draft until you choose Save photo."}
            </ActionHelp>
          </div>
        )}
        <div className="flex items-center">
          <Button
            type="button"
            size="sm"
            data-testid={`${prefix}-download-${trial ? "8k" : "final"}`}
            className="min-h-11 min-w-0 flex-1 gap-1.5 px-1 aria-disabled:cursor-wait aria-disabled:opacity-70"
            disabled={(disabled && !downloading) || targetBusy || (submitting && !!edit)}
            aria-disabled={downloading || undefined}
            onClick={disabled ? undefined : onDownload}
          >
            {downloading ? <InlineProgress active estimateMs={8000} /> : <Download className="h-3.5 w-3.5" />}
            Download
          </Button>
          <ActionHelp label="Download">
            {targetBusy || (submitting && edit)
              ? "Please wait for the Community post to finish before downloading this version."
              : downloadHelp}
          </ActionHelp>
        </div>
      </div>
      {share && (
        <div className="mt-1 flex items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={`${prefix}-share`}
            className="min-h-11 min-w-0 flex-1 gap-1.5 whitespace-normal border border-orange-500/20 bg-orange-500/[0.06] px-1.5 text-orange-300 hover:bg-orange-500/10 hover:text-orange-200"
            disabled={disabled || submitting}
            onClick={onShare}
          >
            {targetBusy ? <Clock className="h-3.5 w-3.5" /> : opening === "share"
              ? <InlineProgress active estimateMs={1600} />
              : <Share2 className="h-3.5 w-3.5" />}
            {targetBusy ? (share.update ? "Updating post…" : "Sharing…") : share.label}
          </Button>
          <ActionHelp label={share.label}>
            {submitting ? "Wait for the current Community post to finish before starting another." :
              "Review what becomes public. Nothing is shared until you accept the Community terms and confirm."}
          </ActionHelp>
        </div>
      )}
      {onCompare && (
        <div className="mt-1 flex items-center">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 flex-1"
            data-testid="history-lightbox-compare"
            disabled={disabled}
            onClick={onCompare}
          >
            <Columns2 className="h-3.5 w-3.5" />
            Compare
          </Button>
          <ActionHelp label="Compare">
            Compare the original with the enhanced 8K photo before edits.
          </ActionHelp>
        </div>
      )}
    </div>
  );
}
