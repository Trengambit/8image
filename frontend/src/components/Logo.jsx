import { motion } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * 8image mark — AI-generated orange infinity / aperture / photo logo on black.
 * Source artwork lives in assets/logo.png and is copied to frontend/public/logo.png.
 */
export function Logo({ size = 40, animated = true, className }) {
  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      {animated && (
        <motion.div
          className="absolute inset-0 rounded-[24%] bg-orange-500/30 blur-lg"
          animate={{ scale: [1, 1.25, 1], opacity: [0.35, 0.7, 0.35] }}
          transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
        />
      )}
      <img
        src="/logo.png"
        width={size}
        height={size}
        alt="8image — infinity camera logo"
        draggable={false}
        className={cn(
          "relative z-10 h-full w-full rounded-[24%] object-cover ring-1 ring-white/10 shadow-[0_0_18px_rgba(249,115,22,0.22)]",
          className
        )}
      />
    </div>
  );
}

export function BrandLockup({ size = 40, subtitle = true }) {
  return (
    <div className="flex items-center gap-2.5 sm:gap-3">
      <Logo size={size} />
      <div className="flex flex-col">
        <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-white leading-none">
          8<span className="text-orange-500">image</span>
        </span>
        {subtitle && (
          <span className="font-display text-[9px] sm:text-[10px] uppercase tracking-[0.2em] text-muted-foreground mt-1 whitespace-nowrap">
            Infinite Camera Quality
          </span>
        )}
      </div>
    </div>
  );
}
