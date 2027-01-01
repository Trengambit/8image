import { useLayoutEffect, useState } from "react";

// Keep the dimensions used to compare layouts and the CSS that draws them
// together. The crop has 4 px of breathing room per side and 8 above/below.
const rails = 48 + 44;
const rows = 46 + 56;
const cropTools = 152;
const fold = 44;
const minRailHeight = 288;
const minSheetHeight = 108;

function chooseLayout(width, height, aspect, collapsed) {
  // Short, wide windows get a separate tools column. If the vertical buttons
  // won't fit, stack both horizontal strips inside that column instead.
  const aside = width >= 456 && width > height && height <= 660;
  const panel = aside ? Math.round(Math.min(360, Math.max(292, width * 0.4))) : 0;
  const toolsHeight = fold + (collapsed ? 0 : cropTools);
  // On a very short phone the tools scroll before the step buttons shrink.
  const railToolsLimit = Math.max(minSheetHeight, height - minRailHeight);
  const availableHeight = aside ? height : height - Math.min(toolsHeight, railToolsLimit);
  const availableWidth = aside ? width - (collapsed ? 44 : panel) : width;
  const fit = (w, h) => Math.min(w - 8, (h - 16) * aspect);
  const sideFit = fit(availableWidth - rails, availableHeight);
  const rowFit = aside && !collapsed
    ? fit(availableWidth, availableHeight)
    : fit(availableWidth, availableHeight - rows);
  const sides = availableHeight >= minRailHeight && sideFit >= rowFit - 1;
  return {
    sides,
    aside,
    style: {
      "--tools-width": panel + "px",
      "--tools-height": cropTools + "px",
      "--tools-limit": (sides ? railToolsLimit : Math.max(minSheetHeight, height - 222)) + "px",
    },
  };
}

export function useEditorLayout(rootRef, mobile, aspect, collapsed) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!mobile || !root) return;
    function measure() {
      // The root's padding accounts for the notch and home indicator.
      const style = getComputedStyle(root);
      const width = root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = root.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      setSize((prev) => prev.width === width && prev.height === height ? prev : { width, height });
    }
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [mobile, rootRef]);

  // Compare the same framing on every step. Dragging, zooming and changing
  // presets must never relocate the buttons under a finger.
  return mobile ? chooseLayout(size.width, size.height, aspect, collapsed) : {};
}
