import { useEffect, useRef, useState } from "react";
import { useOperationProgress } from "@/components/ProgressBar";
import { cn } from "@/lib/utils";

/**
 * Image with a conditional loading state:
 * - the image stays hidden until it is fully decoded, so progressive/half-loaded
 *   frames are never shown;
 * - fast/cached images show no loader at all (the skeleton/spinner only fades in
 *   after `delayMs` when the image is still loading);
 * - loaded images cross-fade in smoothly.
 */
export function LoadingImage({
  src,
  alt = "",
  className,
  imgClassName,
  style,
  imgStyle,
  loading,
  eager = false,
  fetchPriority,
  decoding = "async",
  draggable = false,
  showLoader = true,
  delayMs = 160,
  fadeMs = 350,
  onLoad,
  onError,
  children,
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showSpinner, setShowSpinner] = useState(false);
  const imgRef = useRef(null);
  const loadedRef = useRef(false);
  const loadMode = loading ?? (eager ? "eager" : "lazy");
  const pending = showLoader && !loaded && !failed && !!src;
  const barPercent = useOperationProgress(pending && showSpinner, {
    estimateMs: 1800,
    hold: 80,
  });

  useEffect(() => {
    loadedRef.current = false;
    setLoaded(false);
    setFailed(false);
    setShowSpinner(false);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      loadedRef.current = true;
      setLoaded(true);
    }
  }, [src]);

  useEffect(() => {
    const img = imgRef.current;
    if (!pending || !img) return undefined;

    // The browser may defer a lazy image indefinitely. Don't run a loader
    // animation or progress timer for every photo below the fold.
    let timer;
    const schedule = () => {
      if (delayMs <= 0) setShowSpinner(true);
      else timer = window.setTimeout(() => setShowSpinner(true), delayMs);
    };
    const stop = () => window.clearTimeout(timer);
    if (loadMode !== "lazy" || typeof IntersectionObserver === "undefined") {
      schedule();
      return stop;
    }
    const observer = new IntersectionObserver(([entry]) => {
      stop();
      if (entry.isIntersecting) schedule();
      else setShowSpinner(false);
    }, { rootMargin: "120px" });
    observer.observe(img);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [src, pending, loadMode, delayMs]);

  const markLoaded = () => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    setLoaded(true);
    setFailed(false);
    setShowSpinner(false);
  };

  const setImgNode = (node) => {
    imgRef.current = node;
    if (node && node.complete && node.naturalWidth > 0) {
      markLoaded();
    }
  };

  if (!src) {
    return (
      <div
        className={cn(
          "relative flex items-center justify-center overflow-hidden bg-black/50 text-[11px] text-muted-foreground/60",
          className
        )}
        style={style}
      >
        {children}
      </div>
    );
  }

  return (
    <div className={cn("relative overflow-hidden", className)} style={style}>
      {pending && showSpinner && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/35"
        >
          <div className="absolute inset-0 motion-safe:animate-pulse bg-gradient-to-br from-white/[0.03] via-white/[0.08] to-white/[0.03]" />
          <span
            role="progressbar"
            aria-label="Loading image"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={barPercent}
            className="relative h-1.5 w-28 overflow-hidden rounded-full bg-white/15"
          >
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-orange-500 to-orange-300 transition-[width] duration-150"
              style={{ width: `${Math.max(6, barPercent)}%` }}
            />
          </span>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 z-10 flex items-center justify-center px-2 text-center text-[11px] text-muted-foreground/70">
          Preview unavailable
        </div>
      )}
      <img
        ref={setImgNode}
        src={src}
        alt={alt}
        loading={loadMode}
        fetchpriority={fetchPriority}
        decoding={decoding}
        draggable={draggable}
        onLoad={(event) => {
          markLoaded();
          onLoad?.(event);
        }}
        onError={(event) => {
          setFailed(true);
          setShowSpinner(false);
          onError?.(event);
        }}
        className={cn(
          "h-full w-full motion-safe:transition-[opacity,transform] ease-out motion-reduce:!duration-0",
          loaded ? "opacity-100" : "opacity-0",
          imgClassName
        )}
        style={{ transitionDuration: `${fadeMs}ms`, ...imgStyle }}
      />
      {children}
    </div>
  );
}

export default LoadingImage;
