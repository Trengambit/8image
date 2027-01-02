import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, CircleHelp, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Keep help separate from the action. In particular, tapping ? on a phone
// must never start a download, submit a form or open the photo underneath.
export function ActionHelp({ label, children, className }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const tip = useRef(null);
  const pinned = useRef(false);
  const timer = useRef(null);
  const id = useId();

  const hide = () => {
    clearTimeout(timer.current);
    pinned.current = false;
    setOpen(false);
  };
  const show = () => {
    clearTimeout(timer.current);
    if (!open) document.dispatchEvent(new Event("8image:action-help"));
    setOpen(true);
  };
  const leave = () => {
    if (!pinned.current && !trigger.current?.matches(":focus-visible")) {
      timer.current = setTimeout(hide, 125);
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const position = () => {
      if (!trigger.current || !tip.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const bounds = trigger.current.closest(".edit-controls")?.getBoundingClientRect();
      const top = viewport?.offsetTop || 0;
      const bottom = top + (viewport?.height || window.innerHeight);
      const start = viewport?.offsetLeft || 0;
      const end = start + (viewport?.width || window.innerWidth);
      if (anchor.bottom <= Math.max(top, bounds?.top ?? top) ||
          anchor.top >= Math.min(bottom, bounds?.bottom ?? bottom) ||
          anchor.right <= start || anchor.left >= end) {
        hide();
        return;
      }
      const node = tip.current;
      const { width, height } = node.getBoundingClientRect();
      const center = anchor.left + anchor.width / 2;
      const left = Math.max(start + 10, Math.min(center - width / 2, end - width - 10));
      const above = anchor.top - top >= height + 12;
      const y = above ? anchor.top - height - 4 : anchor.bottom + 4;
      node.style.left = left + "px";
      node.style.top = Math.max(top + 6, Math.min(y, bottom - height - 6)) + "px";
      node.style.setProperty("--arrow-x", (center - left) + "px");
      node.dataset.side = above ? "top" : "bottom";
    };
    const outside = (e) => {
      if (!trigger.current.contains(e.target) && !tip.current.contains(e.target)) hide();
    };
    const escape = (e) => {
      if (e.key !== "Escape") return;
      // Dismiss help before the enclosing lightbox or editor.
      e.preventDefault();
      e.stopPropagation();
      hide();
    };
    position();
    window.addEventListener("resize", position);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    // Browsers can scroll a focused help button into view after opening it.
    window.addEventListener("scroll", position, true);
    window.addEventListener("keydown", escape, true);
    document.addEventListener("8image:action-help", hide);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("8image:action-help", hide);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        ref={trigger}
        data-action-help=""
        aria-label={`Help for ${label}`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        className={cn(
          "inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 aria-expanded:text-orange-300",
          className
        )}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") show(); }}
        onPointerLeave={leave}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => {
          e.stopPropagation();
          if (pinned.current) hide();
          else {
            pinned.current = true;
            show();
          }
        }}
      >
        <CircleHelp className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && createPortal(
        <span
          ref={tip}
          id={id}
          role="tooltip"
          onPointerEnter={show}
          onPointerLeave={leave}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[200] w-max max-w-[min(16rem,calc(100vw-20px))] rounded-xl border border-white/15 bg-zinc-800 px-3.5 py-2.5 text-left text-xs leading-relaxed text-zinc-100 shadow-xl shadow-black/50"
        >
          <span aria-hidden="true" className="photo-tip-arrow" />
          {children}
        </span>,
        document.body
      )}
    </>
  );
}

export function ShareHelp({ label }) {
  return (
    <ActionHelp label={label}>
      {label?.startsWith("Update")
        ? "Review the new version before replacing your Community post. Your branding stays private."
        : "Review what will be public before you share. Your original, enhanced photo and final edit are shared without added branding."}
    </ActionHelp>
  );
}

// The same two alternatives appear in the editor and every public viewer.
// Keep links in the dialog's tab order and use a disclosure, not a select:
// choosing a file downloads it without changing the saved version.
export function PhotoDownloads({
  original, raw, edited, onDownload, onChoose, testIds = {}, meta = {},
  busy = false, downloading = false, downloadBlocked = false, brandEnabled = false, viewer = false,
}) {
  const [expanded, setExpanded] = useState(false);
  const group = useRef(null);
  const toggle = useRef(null);
  const options = useRef(null);
  const id = useId();
  const editor = !!onDownload;
  const prefix = editor ? "editor" : "showcase";
  const versions = [
    { key: "original", url: original, label: "Original photo", hint: "Before enhancement", help: "Download the original photo before any enhancements or edits." },
    { key: "raw", url: raw, label: "Enhanced 8K", hint: "Before cropping or branding", help: "Download the full 8K enhancement, without cropping, adjustments or branding." },
  ].filter((v) => v.url);

  // Arrow keys can switch photos while the viewer's file picker has focus.
  // Close the old choices without losing the keyboard's place in the viewer.
  useLayoutEffect(() => {
    if (options.current?.contains(document.activeElement)) {
      toggle.current.focus({ preventScroll: true });
    }
    setExpanded(false);
  }, [edited]);

  useLayoutEffect(() => {
    if (expanded) options.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const closeOutside = (event) => {
      // Inline options in Finish move the buttons below them. Keep those
      // options open until selection so an outside tap cannot miss its target.
      if (!editor && !group.current.contains(event.target) && !event.target.closest?.('[role="tooltip"]')) {
        setExpanded(false);
      }
    };
    const escape = (event) => {
      if (event.key !== "Escape" || document.querySelector('[data-action-help][aria-expanded="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
      toggle.current.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [expanded, editor]);

  const choose = (variant) => {
    if (expanded) {
      setExpanded(false);
      if (variant !== "edited") toggle.current.focus({ preventScroll: true });
    }
    onChoose?.(variant);
  };
  const primaryHelp = editor
    ? brandEnabled
      ? "Save the finished photo to your device with your edits and branding."
      : "Save the finished photo to your device with your edits."
    : "Download the creator’s final edit at full resolution, without added branding.";

  return (
    <div className={cn("photo-downloads min-w-0", viewer && "w-full sm:w-[23rem]")}>
      <div className={cn("relative flex items-center gap-x-1", editor && "flex-col")}>
        {(editor || edited) && (
          <div className="flex w-full min-w-0 flex-1 items-center gap-0.5">
            {editor ? (
              <Button
                type="button"
                data-testid="editor-download"
                data-finalized="true"
                onClick={onDownload}
                disabled={busy || downloading || downloadBlocked}
                className="min-h-11 flex-1 px-2"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {downloading ? "Preparing…" : "Download"}
              </Button>
            ) : (
              <a
                href={edited}
                download
                data-testid={testIds.edited}
                onClick={() => choose("edited")}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-2 font-display text-[13px] font-semibold text-black transition-colors hover:bg-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download
              </a>
            )}
            <ActionHelp label="Download">{primaryHelp} {meta.edited}</ActionHelp>
          </div>
        )}
        {versions.length > 0 && (
          <div ref={group} className={cn("flex items-center", editor && "w-full flex-wrap")}>
            <button
              type="button"
              ref={toggle}
              data-testid={`${prefix}-versions-toggle`}
              aria-expanded={expanded}
              aria-controls={id}
              disabled={busy}
              onClick={() => setExpanded(!expanded)}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-xs font-medium text-zinc-300 hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-40"
            >
              Other versions
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
            </button>
            <ActionHelp label="Other versions">
              Choose the original photo or the 8K enhancement. This won’t change the finished photo.
            </ActionHelp>
            <div
              id={id}
              ref={options}
              hidden={!expanded}
              role="group"
              aria-label="Other versions"
              className={cn(
                "mb-1 w-full rounded-xl border border-white/15 bg-[#19191b] p-1.5 text-white",
                !editor && "absolute bottom-full right-0 z-30 max-w-[17rem] scroll-mt-20 shadow-xl shadow-black/60"
              )}
            >
              {versions.map(({ key, url, label, hint, help }) => (
                <div key={key} className="flex items-center gap-1">
                  <a
                    href={url}
                    download
                    aria-label={label}
                    data-testid={testIds[key]}
                    onClick={() => choose(key)}
                    className="flex min-h-12 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                  >
                    <Download className="h-4 w-4 shrink-0 text-orange-300" aria-hidden="true" />
                    <span className="text-xs font-medium">
                      {label}
                      <span className="mt-0.5 block text-[11px] font-normal text-zinc-400">{hint}</span>
                    </span>
                  </a>
                  <ActionHelp label={label}>{help} {meta[key]}</ActionHelp>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
