import { CheckCircle2, Pencil, Sparkles } from "lucide-react";
import { ActionHelp, ShareHelp } from "@/components/PhotoActions";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/ui/button";

/**
 * Post-download success sheet. Shown after a clean 8K download so the user
 * clearly sees the file details and what they can do next.
 */
export function DownloadSuccessModal({
  open,
  title = "Download complete",
  message = "Your image is saved and ready to share.",
  filename = "",
  meta = "",
  onClose,
  onEdit = null,
  editLabel = "Editing mode",
  onSubmitToGallery = null,
  submitLabel = "Share with Community",
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={message}
      className="w-full max-w-lg"
    >
      <div className="space-y-4" data-testid="download-success">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] px-3.5 py-3 text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div className="min-w-0 flex-1 text-xs leading-relaxed">
            {filename && (
              <p className="truncate font-medium text-emerald-100">{filename}</p>
            )}
            {meta && <p className="mt-0.5 text-emerald-200/75">{meta}</p>}
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          {onSubmitToGallery && (
            <div className="flex items-center">
              <Button type="button" variant="outline" onClick={onSubmitToGallery} className="min-h-11 flex-1">
                <Sparkles className="h-4 w-4" />
                {submitLabel}
              </Button>
              <ShareHelp label={submitLabel} />
            </div>
          )}
          {onEdit && (
            <div className="flex items-center">
              <Button type="button" variant="outline" onClick={onEdit} className="min-h-11 flex-1">
                <Pencil className="h-4 w-4" />
                {editLabel}
              </Button>
              <ActionHelp label={editLabel}>Open this photo in the editor.</ActionHelp>
            </div>
          )}
          <div className="flex items-center">
            <Button type="button" onClick={onClose} className="min-h-11 flex-1">
              Done
            </Button>
            <ActionHelp label="Done">Close this message. Your download stays on your device.</ActionHelp>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default DownloadSuccessModal;
