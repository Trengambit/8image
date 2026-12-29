import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

const modalStack = [];
let bodyLockCount = 0;
let savedBodyOverflow = "";

function getFocusable(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest("[hidden]")) return false;
    // getClientRects() is empty for display:none / visually collapsed nodes.
    return el.getClientRects().length > 0 || el === document.activeElement;
  });
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  className,
  bodyClassName,
  ariaLabelledBy,
  ariaDescribedBy,
  ariaLabel,
  fullscreen = false,
  zClass = "z-[80]",
}) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const modalIdRef = useRef(null);
  onCloseRef.current = onClose;
  if (modalIdRef.current === null) {
    modalIdRef.current = Symbol("8image-modal");
  }

  useEffect(() => {
    if (!open) return undefined;
    const id = modalIdRef.current;
    modalStack.push(id);
    if (bodyLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    bodyLockCount += 1;

    const previousFocus = document.activeElement;
    const panel = panelRef.current;
    if (panel) {
      // Respect React's autoFocus on an inner control (e.g. the delete-account
      // password field); otherwise move focus into the dialog itself.
      if (!panel.contains(document.activeElement)) {
        try {
          panel.focus({ preventScroll: true });
        } catch {
          panel.focus();
        }
      }
    }

    const onKeyDown = (event) => {
      // Only the topmost dialog handles keyboard input.
      if (modalStack[modalStack.length - 1] !== id) return;
      if (event.key === "Escape") {
        if (typeof onCloseRef.current === "function") {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (event.key !== "Tab") return;
      const currentPanel = panelRef.current;
      if (!currentPanel) return;
      const focusable = getFocusable(currentPanel);
      if (focusable.length === 0) {
        event.preventDefault();
        try {
          currentPanel.focus({ preventScroll: true });
        } catch {
          currentPanel.focus();
        }
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!currentPanel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (active === first || active === currentPanel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const index = modalStack.lastIndexOf(id);
      if (index >= 0) modalStack.splice(index, 1);
      bodyLockCount = Math.max(0, bodyLockCount - 1);
      if (bodyLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
        savedBodyOverflow = "";
      }
      // Restore focus to the trigger unless another dialog is now on top.
      if (
        modalStack.length === 0 &&
        previousFocus &&
        typeof previousFocus.focus === "function" &&
        document.contains(previousFocus)
      ) {
        try {
          previousFocus.focus({ preventScroll: true });
        } catch {
          previousFocus.focus();
        }
      }
    };
  }, [open]);

  if (!open) return null;

  const labelledBy = ariaLabelledBy || (title ? titleId : undefined);
  const describedBy = ariaDescribedBy || (subtitle ? subtitleId : undefined);

  return (
    <div
      className={cn(
        "fixed inset-0 flex justify-center bg-black/80 backdrop-blur-sm",
        zClass,
        fullscreen
          ? "items-stretch overflow-hidden p-0 sm:items-center sm:p-4"
          : "items-end overflow-y-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
      )}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-label={!labelledBy ? ariaLabel || "Dialog" : undefined}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          fullscreen
            ? "flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col overflow-hidden border-0 bg-[#0b0b0c] shadow-[0_30px_80px_rgba(0,0,0,0.7)] outline-none sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:border sm:border-border"
            : "flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-[#0b0b0c] shadow-[0_30px_80px_rgba(0,0,0,0.7)] outline-none sm:max-h-[calc(100dvh-2rem)]",
          className
        )}
      >
        {(title || onClose) && (
          <div
            className={cn(
              "flex shrink-0 items-start justify-between gap-3 border-b border-border/70",
              fullscreen
                ? "px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-5 sm:py-4 sm:pt-4"
                : "px-4 py-3.5 sm:px-5 sm:py-4"
            )}
          >
            <div className="min-w-0">
              {title && (
                <h2
                  id={titleId}
                  className="truncate font-display text-base font-semibold text-white"
                >
                  {title}
                </h2>
              )}
              {subtitle && (
                <p
                  id={subtitleId}
                  className={cn(
                    "mt-1 text-xs text-muted-foreground",
                    fullscreen && "hidden sm:block"
                  )}
                >
                  {subtitle}
                </p>
              )}
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
        <div className={cn("min-h-0 flex-1 overflow-y-auto p-5", bodyClassName)}>{children}</div>
      </div>
    </div>
  );
}

export default Modal;
