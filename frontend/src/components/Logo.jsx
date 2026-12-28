import { cn } from "@/lib/utils";

/**
 * Clean flat 8image mark — transparent orange infinity / aperture / photo
 * artwork, with no glow, outline, ring, shadow or tile. Source artwork lives
 * in assets/logo.png and is copied to frontend/public/logo.png.
 */
export function Logo({ size = 40, animated = false, className }) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <img
        src="/logo.png"
        width={size}
        height={size}
        alt="8image"
        draggable={false}
        className={cn("h-full w-full object-contain", className)}
      />
    </span>
  );
}

export function BrandLockup({ size = 40, subtitle = true, className, subtitleClassName }) {
  return (
    <span
      className={cn(
        "flex select-none items-center gap-2.5 caret-transparent sm:gap-3",
        className
      )}
    >
      <Logo size={size} />
      <span className="flex flex-col">
        <span className="font-display text-lg font-bold leading-none tracking-tight text-white sm:text-xl">
          8<span className="text-orange-500">image</span>
        </span>
        {subtitle && (
          <span
            className={cn(
              "mt-1 whitespace-nowrap font-display text-[9px] font-medium uppercase leading-none tracking-[0.2em] text-white/55 sm:text-[10px]",
              subtitleClassName
            )}
          >
            Infinite Camera Quality
          </span>
        )}
      </span>
    </span>
  );
}
