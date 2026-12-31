import { useEffect, useRef } from "react";

/**
 * Shared focus-trap / dialog-stack helpers.
 *
 * Modal and the handful of custom full-screen dialogs (History and Admin image
 * previews, the Generator lightbox) all register here so that:
 *  - only the topmost dialog handles Escape and Tab,
 *  - body scroll is locked exactly once while any dialog is open,
 *  - focus moves into a dialog on open and returns to the trigger on close.
 */

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Visible, enabled, tabbable elements inside `container`. */
export function getFocusable(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest("[hidden]")) return false;
    // getClientRects() is empty for display:none / visually collapsed nodes.
    return el.getClientRects().length > 0 || el === document.activeElement;
  });
}

const dialogStack = [];
let bodyLockCount = 0;
let savedBodyOverflow = "";

export function isTopDialog(id) {
  return dialogStack[dialogStack.length - 1] === id;
}

export function hasOpenDialogs() {
  return dialogStack.length > 0;
}

/**
 * Reference-counted body scroll lock shared by Modal, custom dialogs and the
 * fullscreen before/after viewer. Keeping one lock (instead of each component
 * writing body.style.overflow directly) prevents a layered viewer + prompt
 * from restoring "hidden" after both close.
 */
export function lockBodyScroll() {
  if (bodyLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  bodyLockCount += 1;
}

export function unlockBodyScroll() {
  bodyLockCount = Math.max(0, bodyLockCount - 1);
  if (bodyLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow;
    savedBodyOverflow = "";
  }
}

/** Register an open dialog and lock body scroll (reference counted). */
export function registerDialog(id) {
  dialogStack.push(id);
  lockBodyScroll();
}

/** Unregister a closed dialog and release the scroll lock when none remain. */
export function unregisterDialog(id) {
  const index = dialogStack.lastIndexOf(id);
  if (index >= 0) dialogStack.splice(index, 1);
  unlockBodyScroll();
}

export function focusElement(el) {
  if (!el || typeof el.focus !== "function") return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

export function restoreFocus(el) {
  if (el && typeof el.focus === "function" && document.contains(el)) {
    focusElement(el);
  }
}

/**
 * Focus trap + focus restore + Escape handler for a custom dialog.
 *
 * The dialog root must have `tabIndex={-1}` so it can receive fallback focus.
 * `dialogRef` points at that root; `initialFocusRef` (optional) is focused on
 * open instead (e.g. a close button). The same keydown chain as `Modal` is
 * used: Escape closes, Tab wraps inside the dialog, and only the topmost
 * registered dialog responds.
 */
export function useDialogA11y({ open, onClose, dialogRef, initialFocusRef = null }) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dialogIdRef = useRef(null);
  if (dialogIdRef.current === null) {
    dialogIdRef.current = Symbol("8image-dialog");
  }

  useEffect(() => {
    if (!open) return undefined;
    const id = dialogIdRef.current;
    registerDialog(id);
    const previousFocus = document.activeElement;
    const root = dialogRef.current;
    const preferred = initialFocusRef?.current;
    if (root) {
      if (preferred && root.contains(preferred)) {
        focusElement(preferred);
      } else if (!root.contains(document.activeElement)) {
        focusElement(root);
      }
    }

    const onKeyDown = (event) => {
      if (!isTopDialog(id)) return;
      if (event.key === "Escape") {
        if (typeof onCloseRef.current === "function") {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (event.key !== "Tab") return;
      const currentRoot = dialogRef.current;
      if (!currentRoot) return;
      const focusable = getFocusable(currentRoot);
      if (focusable.length === 0) {
        event.preventDefault();
        focusElement(currentRoot);
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!currentRoot.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (active === first || active === currentRoot)) {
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
      unregisterDialog(id);
      if (!hasOpenDialogs()) restoreFocus(previousFocus);
    };
  }, [open, dialogRef, initialFocusRef]);
}
