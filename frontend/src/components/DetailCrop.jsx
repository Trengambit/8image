import { LoadingImage } from "@/components/LoadingImage";
import { cn } from "@/lib/utils";

function clampCrop(crop) {
  const x = Math.max(0, Math.min(0.999, Number(crop?.x) || 0));
  const y = Math.max(0, Math.min(0.999, Number(crop?.y) || 0));
  const w = Math.max(0.01, Math.min(1 - x, Number(crop?.w) || 0.35));
  const h = Math.max(0.01, Math.min(1 - y, Number(crop?.h) || 0.35));
  return { x, y, w, h };
}

/** Shows the normalized `crop` region of an image, filling the container. */
export function DetailCropImage({
  src,
  alt = "",
  crop,
  width = 0,
  height = 0,
  className,
  loading,
  eager = false,
  showLoader = true,
}) {
  const safe = clampCrop(crop);
  const safeWidth = Number(width) > 0 ? Number(width) : 4;
  const safeHeight = Number(height) > 0 ? Number(height) : 3;
  const aspectRatio = (safe.w * safeWidth) / (safe.h * safeHeight);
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
