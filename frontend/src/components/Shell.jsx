import {
  Sparkles,
  History,
  CreditCard,
  ShieldCheck,
  Coins,
  LogOut,
  X,
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  UserRound,
  ArrowRight,
  Image as ImageIcon,
} from "lucide-react";
import { BrandLockup } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { navigate, initials } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Enhance", icon: Sparkles },
  { href: "/history", label: "History", icon: History },
  { href: "/testimonials", label: "Results", icon: ImageIcon },
  { href: "/billing", label: "Add tokens", icon: CreditCard },
  { href: "/account", label: "Account", icon: UserRound },
];

export function Header({ user, path, onLogout }) {
  const items = [...NAV_ITEMS];
  if (user?.is_admin) {
    items.push({ href: "/admin", label: "Admin", icon: ShieldCheck });
  }
  const isActive = (href) => (href === "/" ? path === "/" : path.startsWith(href));
  const hasPaidCredit = user?.is_admin || (user?.token_balance ?? 0) > 0;
  const balance = user?.is_admin ? "∞" : user?.token_balance ?? 0;

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-black/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => navigate("/")}
          onMouseDown={(e) => e.preventDefault()}
          className="cursor-pointer select-none rounded-xl text-left outline-none focus:outline-none focus-visible:outline-none"
          aria-label="8image home"
        >
          <BrandLockup size={38} />
        </button>

        <nav className="hidden items-center gap-1 rounded-full border border-border/70 bg-card/50 p-1 md:flex">
          {items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <button
                key={item.href}
                type="button"
                onClick={() => navigate(item.href)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-orange-500/15 text-orange-400"
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => navigate("/billing")}
            title={
              user?.is_admin
                ? "Admin account · unlimited tokens"
                : `${user?.token_balance ?? 0} tokens · ${user?.free_generations_remaining ?? 0} free trial generations left`
            }
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-2.5 sm:px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
              hasPaidCredit
                ? "border-border bg-card/70 text-foreground hover:border-orange-500/50"
                : "border-orange-500/50 bg-orange-500/10 text-orange-300 hover:bg-orange-500/15"
            )}
          >
            <Coins className="h-3.5 w-3.5 text-orange-500" />
            <span className="font-display font-semibold tabular-nums">{balance}</span>
            <span className="text-[11px] text-muted-foreground">
              {user?.is_admin
                ? "unlimited"
                : (user?.token_balance ?? 0) === 1
                ? "token"
                : "tokens"}
            </span>
            {!user?.is_admin && (user?.free_generations_remaining ?? 0) > 0 && (
              <span className="ml-0.5 hidden border-l border-border pl-1.5 text-[10px] text-muted-foreground lg:inline">
                {user.free_generations_remaining} free
              </span>
            )}
          </button>

          <span
            title={`${user?.name || "Account"} · ${user?.email || ""}`}
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 font-display text-[11px] font-semibold text-orange-300 sm:inline-flex"
          >
            {initials(user?.name, user?.email)}
          </span>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition-colors hover:border-red-500/40 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      <nav className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-border/50 px-3 py-2 md:hidden">
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <button
              key={item.href}
              type="button"
              onClick={() => navigate(item.href)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}

export function PublicHeader({ showAnchors = false }) {
  const scrollToAnchor = (event, id) => {
    if (window.location.pathname !== "/") {
      navigate(`/#${id}`);
      return;
    }
    event.preventDefault();
    const target = document.getElementById(id);
    if (target) {
      const top = target.getBoundingClientRect().top + window.scrollY - 84;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    window.history.replaceState(null, "", `#${id}`);
  };
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-black/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
        <button
          type="button"
          onClick={() => navigate("/")}
          onMouseDown={(e) => e.preventDefault()}
          className="cursor-pointer select-none rounded-xl text-left outline-none focus:outline-none focus-visible:outline-none"
          aria-label="8image home"
        >
          <BrandLockup size={38} />
        </button>
        {showAnchors && (
          <nav className="hidden items-center gap-6 font-display text-xs font-medium text-muted-foreground md:flex">
            <a
              href="#samples"
              onClick={(e) => scrollToAnchor(e, "samples")}
              className="transition-colors hover:text-white"
            >
              Before / after
            </a>
            <a
              href="#results"
              onClick={(e) => scrollToAnchor(e, "results")}
              className="transition-colors hover:text-white"
            >
              Results
            </a>
            <a
              href="#pricing"
              onClick={(e) => scrollToAnchor(e, "pricing")}
              className="transition-colors hover:text-white"
            >
              Pricing
            </a>
            <a
              href="#faq"
              onClick={(e) => scrollToAnchor(e, "faq")}
              className="transition-colors hover:text-white"
            >
              FAQ
            </a>
          </nav>
        )}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => navigate("/login")}
            className="inline-flex h-9 items-center rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:px-3"
          >
            Sign in
          </button>
          <Button
            type="button"
            size="sm"
            onClick={() => navigate("/signup")}
            className="h-9 rounded-full px-3 text-xs sm:px-4"
          >
            Start free
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mx-auto mt-auto w-full max-w-6xl px-4 sm:px-6 pb-8 pt-10 text-center font-display text-[11px] text-muted-foreground/70 space-y-1">
      <p>8image · ∞ quality · non-destructive photography enhancement</p>
      <nav className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 py-1 text-[11px]">
        {[
          ["/testimonials", "Results"],
          ["/terms", "Terms"],
          ["/privacy", "Privacy"],
          ["/refunds", "Refunds"],
          ["/acceptable-use", "Acceptable use"],
          ["/contact", "Contact"],
          ["/report-abuse", "Report abuse"],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            onClick={(e) => {
              e.preventDefault();
              navigate(href);
            }}
            className="text-muted-foreground/80 underline-offset-4 transition-colors hover:text-orange-400 hover:underline"
          >
            {label}
          </a>
        ))}
      </nav>
      <p>
        Powered by{" "}
        <a
          href="https://8thfloorhq.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-orange-400/80 underline-offset-4 transition-colors hover:text-orange-400 hover:underline"
        >
          8thfloorhq.com
        </a>
      </p>
    </footer>
  );
}

const NOTICE_STYLES = {
  success: {
    icon: CheckCircle2,
    className: "border-emerald-500/30 bg-[#07130d]/95 text-emerald-300",
  },
  error: {
    icon: AlertCircle,
    className: "border-red-500/40 bg-[#160808]/95 text-red-300",
  },
  info: {
    icon: Info,
    className: "border-orange-500/30 bg-[#120b05]/95 text-orange-200",
  },
  loading: {
    icon: Loader2,
    className: "border-border bg-card/95 text-foreground",
  },
};

export function Notice({ notice, onDismiss }) {
  if (!notice?.message) return null;
  const style = NOTICE_STYLES[notice.type] || NOTICE_STYLES.info;
  const Icon = style.icon;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex justify-center px-4 sm:top-4">
      <div
        role={notice.type === "error" ? "alert" : "status"}
        className={cn(
          "pointer-events-auto flex max-w-xl items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-2xl backdrop-blur-xl",
          style.className
        )}
      >
        <Icon
          className={cn(
            "mt-0.5 h-4 w-4 shrink-0",
            notice.type === "loading" && "animate-spin text-orange-400"
          )}
        />
        <span className="break-words leading-snug">{notice.message}</span>
        {onDismiss && notice.type !== "loading" && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="ml-1 rounded-md p-0.5 opacity-70 transition-opacity hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

export function PageHeading({ eyebrow, title, description, actions }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="mb-1.5 font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
            {eyebrow}
          </p>
        )}
        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
