import { Columns2, Download, Pencil } from "lucide-react";
import { ActionHelp } from "@/components/PhotoActions";
import { InlineProgress } from "@/components/ProgressBar";
import { Button } from "@/components/ui/button";
import { apiBlob } from "@/lib/api";
import { downloadBlob } from "@/lib/media";

const ACTION_IDS = {
  generator: {
    trial: "download-unedited",
    saved: "generator-download-final",
    edit: "open-editor",
    compare: "compare-button",
  },
  history: {
    trial: "history-download-8k",
    saved: "history-download-final",
    edit: "history-editing-mode",
  },
  lightbox: {
    trial: "history-lightbox-download-8k",
    saved: "history-lightbox-download-final",
    edit: "history-lightbox-edit",
  },
};

// Call after pending draft writes settle. Only the server's saved recipe
// determines what gets rendered. Downloading never commits a draft.
export async function downloadSavedPhoto(item, savedEdit) {
  if (!savedEdit?.finalized) throw new Error("Open Finish and choose Save photo first.");
  const { blob, filename } = await apiBlob(`/api/generations/${item.id}/render`, {
    method: "POST",
    body: { format: "png" },
  });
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
  saved,
  disabled,
  downloading,
  opening,
  onDownload,
  onEdit,
  onCompare,
}) {
  const ids = ACTION_IDS[surface];
  const editLabel = saved ? "Edit" : "Edit & download";
  const primaryGroup = surface === "history"
    ? "flex min-w-[148px] flex-1 items-center gap-1"
    : "flex w-full items-center gap-1 sm:w-auto";

  return (
    <>
      {(trial || saved) && (
        <div className={primaryGroup}>
          <Button
            type="button"
            size="sm"
            data-testid={trial ? ids.trial : ids.saved}
            className="min-h-11 flex-1 gap-1.5 px-2 aria-disabled:cursor-wait aria-disabled:opacity-70"
            disabled={disabled && !downloading}
            aria-disabled={downloading || undefined}
            onClick={disabled ? undefined : onDownload}
          >
            {downloading ? (
              <InlineProgress active estimateMs={trial ? 5200 : 8000} />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {downloading ? "Preparing…" : "Download"}
          </Button>
          <ActionHelp label="Download">
            {trial
              ? "Save the watermarked 8K PNG to your device. Free trial photos can’t be edited."
              : "Save a PNG with your saved edits and any branding. Downloading again costs no tokens."}
          </ActionHelp>
        </div>
      )}
      {!trial && (
        <div className={saved ? "flex items-center gap-1" : primaryGroup}>
          <Button
            type="button"
            size="sm"
            variant={saved ? "ghost" : "default"}
            data-testid={ids.edit}
            className={saved ? "min-h-11 gap-1.5 px-2" : "min-h-11 flex-1"}
            disabled={disabled}
            onClick={onEdit}
          >
            {opening ? <InlineProgress active estimateMs={2200} /> : <Pencil className="h-3.5 w-3.5" />}
            {opening ? "Opening…" : editLabel}
          </Button>
          <ActionHelp label={editLabel}>
            {saved
              ? "Change your edits or open Finish for Other versions and Community sharing. Save any changes before downloading again."
              : "Edit your photo or go straight to Finish. Choose Save photo, then Download to get your PNG."}
          </ActionHelp>
        </div>
      )}
      {onCompare && (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            data-testid={ids.compare}
            disabled={disabled}
            onClick={onCompare}
          >
            <Columns2 className="h-3.5 w-3.5" />
            Compare
          </Button>
          <ActionHelp label="Compare">
            {surface === "generator"
              ? "See your original photo and the current preview side by side."
              : "Compare your original photo with the enhanced 8K image before edits."}
          </ActionHelp>
        </div>
      )}
    </>
  );
}
