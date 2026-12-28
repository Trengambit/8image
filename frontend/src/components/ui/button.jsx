import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        default:
          "bg-secondary text-secondary-foreground hover:bg-orange-400 shadow-[0_0_24px_rgba(249,115,22,0.25)]",
        outline:
          "border border-border bg-card/60 text-foreground hover:border-orange-500/50 hover:bg-card",
        ghost: "text-muted-foreground hover:text-foreground hover:bg-white/5",
        destructive:
          "border border-red-500/40 text-red-400 hover:bg-red-500/10",
      },
      size: {
        default: "h-11 px-5 py-2 sm:h-10",
        sm: "h-10 rounded-lg px-3.5 text-xs sm:h-9",
        lg: "h-12 rounded-xl px-7 text-base",
        icon: "h-11 w-11 sm:h-10 sm:w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

const Button = React.forwardRef(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
