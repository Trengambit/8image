import { CheckCircle2, Pencil, Sparkles } from "lucide-react";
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
  submitLabel = "Submit to public gallery",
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
            <Button
              type="button"
              variant="outline"
              onClick={onSubmitToGallery}
              className="min-h-11"
            >
              <Sparkles className="h-4 w-4" />
              {submitLabel}
            </Button>
          )}
          {onEdit && (
            <Button
              type="button"
              variant="outline"
              onClick={onEdit}
              className="min-h-11"
            >
              <Pencil className="h-4 w-4" />
              {editLabel}
            </Button>
          )}
          <Button type="button" onClick={onClose} className="min-h-11">
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default DownloadSuccessModal;
