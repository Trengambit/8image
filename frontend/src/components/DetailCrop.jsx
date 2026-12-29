import { LoadingImage } from "@/components/LoadingImage";
import { cn } from "@/lib/utils";

function clampCrop(crop) {
  const x = Math.max(0, Math.min(0.999, Number(crop?.x) || 0));
  const y = Math.max(0, Math.min(0.999, Number(crop?.y) || 0));
  const w = Math.max(0.01, Math.min(1 - x, Number(crop?.w) || 0.35));
  const h = Math.max(0.01, Math.min(1 - y, Number(crop?.h) || 0.35));
  return { x, y, w, h };
}

/**
 * Shows the normalized `crop` region of an image, filling the container.
 * When `targetAspect` is provided (e.g. matching both free-mode spotlight
 * panes), the crop is trimmed centrally to that display aspect so the two
 * images stay aligned without distortion.
 */
export function DetailCropImage({
  src,
  alt = "",
  crop,
  width = 0,
  height = 0,
  targetAspect = 0,
  className,
  loading,
  eager = false,
  showLoader = true,
}) {
  let safe = clampCrop(crop);
  const safeWidth = Number(width) > 0 ? Number(width) : 4;
  const safeHeight = Number(height) > 0 ? Number(height) : 3;
  const nativeAspect = (safe.w * safeWidth) / (safe.h * safeHeight);
  const desiredAspect = Number(targetAspect);
  const aspectRatio =
    Number.isFinite(desiredAspect) && desiredAspect > 0 ? desiredAspect : nativeAspect;
  if (Math.abs(aspectRatio - nativeAspect) > 0.0001) {
    if (nativeAspect > aspectRatio) {
      const nextW = Math.min(
        safe.w,
        Math.max(0.001, (aspectRatio * safe.h * safeHeight) / safeWidth)
      );
      const cx = safe.x + safe.w / 2;
      safe = {
        ...safe,
        x: Math.max(0, Math.min(1 - nextW, cx - nextW / 2)),
        w: nextW,
      };
    } else {
      const nextH = Math.min(
        safe.h,
        Math.max(0.001, (safe.w * safeWidth) / (aspectRatio * safeHeight))
      );
      const cy = safe.y + safe.h / 2;
      safe = {
        ...safe,
        y: Math.max(0, Math.min(1 - nextH, cy - nextH / 2)),
        h: nextH,
      };
    }
  }
  return (
    <div
      className={cn("relative w-full overflow-hidden bg-black", className)}
      style={{ aspectRatio }}
    >
      <LoadingImage
        src={src}
        alt={alt}
        loading={loading}
        eager={eager}
        showLoader={showLoader}
        className="absolute inset-0 h-full w-full"
        imgClassName="absolute max-w-none select-none"
        imgStyle={{
          width: `${100 / safe.w}%`,
          height: `${100 / safe.h}%`,
          left: `-${(safe.x / safe.w) * 100}%`,
          top: `-${(safe.y / safe.h) * 100}%`,
          maxWidth: "none",
        }}
      />
    </div>
  );
}

export default DetailCropImage;
