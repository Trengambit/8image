import { useState } from "react";
import {
  Sparkles,
  History,
  ShieldCheck,
  Coins,
  LogOut,
  X,
  Menu as MenuIcon,
  AlertCircle,
  CheckCircle2,
  Info,
  UserRound,
  ArrowRight,
  Image as ImageIcon,
  BookOpen,
} from "lucide-react";
import { BrandLockup } from "@/components/Logo";
import { Modal } from "@/components/Modal";
import { InlineProgress } from "@/components/ProgressBar";
import { Button } from "@/components/ui/button";
import { navigate, initials } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Enhance", icon: Sparkles },
  { href: "/history", label: "History", icon: History },
  { href: "/showcase", label: "Public gallery", icon: ImageIcon },
  { href: "/account", label: "Account", icon: UserRound },
];

const LANDING_ANCHORS = [
  { id: "samples", label: "Before / after" },
  { id: "details", label: "Details", wideOnly: true },
  { id: "how-it-works", label: "How it works" },
  { id: "showcase", label: "Public gallery" },
  { id: "pricing", label: "Pricing" },
  { id: "faq", label: "FAQ" },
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
    <>
    <header className="sticky top-0 z-40 border-b border-border/60 bg-black/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="flex h-14 w-full items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => navigate("/landing")}
          onMouseDown={(e) => e.preventDefault()}
          className="inline-flex min-h-11 cursor-pointer select-none items-center rounded-xl text-left outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          aria-label="8image home"
        >
          <BrandLockup size={32} subtitleClassName="hidden sm:block" />
        </button>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 rounded-full border border-border/70 bg-card/50 p-1 lg:flex"
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <button
                key={item.href}
                type="button"
                onClick={() => navigate(item.href)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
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

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => navigate("/account?tab=tokens")}
            aria-label={
              user?.is_admin
                ? "Admin account — unlimited tokens — open Tokens & billing"
                : `Token balance: ${user?.token_balance ?? 0} tokens${
                    (user?.free_generations_remaining ?? 0) > 0
                      ? `, ${user.free_generations_remaining} free trial left`
                      : ""
                  } — open Tokens & billing`
            }
            title={
              user?.is_admin
                ? "Admin account · unlimited tokens"
                : `${user?.token_balance ?? 0} tokens · ${user?.free_generations_remaining ?? 0} free trial generations left`
            }
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:h-10 sm:px-3",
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

          <button
            type="button"
            onClick={() => navigate("/account")}
            aria-label="Account settings"
            title={`${user?.name || "Account"} · ${user?.email || ""} — account settings`}
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 font-display text-[11px] font-semibold text-orange-300 transition-colors hover:border-orange-400/60 hover:bg-orange-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:inline-flex"
          >
            {initials(user?.name, user?.email)}
          </button>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition-colors hover:border-red-500/40 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:h-10 sm:w-10"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

    </header>
      {/* Mobile bottom navigation: stable, reachable tabs instead of a clipped horizontal strip. */}
      <nav
        aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border/70 bg-black/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto flex max-w-lg items-stretch gap-0.5 px-1.5 pt-1">
          {items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <button
                key={item.href}
                type="button"
                onClick={() => navigate(item.href)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[52px] min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-[10px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  active
                    ? "bg-orange-500/10 text-orange-400"
                    : "text-muted-foreground active:bg-white/5"
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.4 : 2} />
                <span className="max-w-full truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}

export function PublicHeader({ showAnchors = false, signedIn = false }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const onHelp = typeof window !== "undefined" && window.location.pathname === "/help";
  const isOnLandingPage = () =>
    window.location.pathname === "/" || window.location.pathname === "/landing";
  const landingPath = signedIn ? "/landing" : "/";
  const goHome = () => {
    if (isOnLandingPage()) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    navigate(landingPath);
  };

  const scrollToAnchor = (event, id) => {
    if (!isOnLandingPage()) {
      navigate(`${landingPath}#${id}`);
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

  const scrollToAnchorFromMenu = (id) => {
    setMenuOpen(false);
    if (!isOnLandingPage()) {
      navigate(`${landingPath}#${id}`);
      return;
    }
    // Let the dialog close and unlock body scroll before scrolling.
    window.setTimeout(() => {
      const target = document.getElementById(id);
      if (target) {
        const top = target.getBoundingClientRect().top + window.scrollY - 84;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      }
      window.history.replaceState(null, "", `#${id}`);
    }, 80);
  };

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-border/60 bg-black/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="flex h-14 w-full items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={goHome}
          onMouseDown={(e) => e.preventDefault()}
          className="inline-flex min-h-11 cursor-pointer select-none items-center rounded-xl text-left outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          aria-label="8image home"
        >
          <BrandLockup size={32} subtitleClassName="hidden sm:block" />
        </button>
        <nav
          aria-label="Public navigation"
          className="hidden items-center gap-4 font-display text-xs font-medium text-muted-foreground lg:flex xl:gap-6"
        >
          {showAnchors &&
            LANDING_ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                onClick={(e) => scrollToAnchor(e, anchor.id)}
                className={cn(
                  "min-h-10 items-center transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  anchor.wideOnly ? "hidden xl:inline-flex" : "inline-flex"
                )}
              >
                {anchor.label}
              </a>
            ))}
          <a
            href="/help"
            aria-current={onHelp ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate("/help");
            }}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
              onHelp && "text-orange-400"
            )}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Help
          </a>
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            aria-controls="public-mobile-menu"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 lg:hidden"
          >
            <MenuIcon className="h-4 w-4" />
          </button>
          {signedIn ? (
            <>
              <button
                type="button"
                onClick={() => navigate("/history")}
                className="hidden h-11 items-center rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 min-[360px]:inline-flex sm:h-10 sm:px-3"
              >
                History
              </button>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate("/")}
                className="h-11 rounded-full px-3 text-xs sm:h-10 sm:px-4"
              >
                Open app
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate("/login")}
                className="hidden h-11 items-center rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 min-[360px]:inline-flex sm:h-10 sm:px-3"
              >
                Sign in
              </button>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate("/signup")}
                className="h-11 rounded-full px-3 text-xs sm:h-10 sm:px-4"
              >
                Start free
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
    <Modal
      open={menuOpen}
      onClose={() => setMenuOpen(false)}
      title="Menu"
      className="max-w-xs"
      bodyClassName="p-3"
    >
      <div id="public-mobile-menu">
        {showAnchors && (
          <nav aria-label="Landing page sections" className="flex flex-col gap-1">
            {LANDING_ANCHORS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToAnchorFromMenu(item.id)}
                className="inline-flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-left font-display text-sm font-medium text-foreground transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
              >
                <span>{item.label}</span>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </button>
            ))}
          </nav>
        )}
        <div
          className={cn(
            "grid grid-cols-1",
            showAnchors && "mt-3 border-t border-border/60 pt-3"
          )}
        >
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              navigate("/help");
            }}
            aria-current={onHelp ? "page" : undefined}
            className={cn(
              "inline-flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-left font-display text-sm font-medium transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
              onHelp ? "text-orange-400" : "text-foreground"
            )}
          >
            <span className="inline-flex items-center gap-2">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              Help &amp; tutorials
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-border/60 pt-3">
            {signedIn ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate("/history");
                  }}
                >
                  Your history
                </Button>
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate("/");
                  }}
                >
                  Open app
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate("/login");
                  }}
                >
                  Sign in
                </Button>
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate("/signup");
                  }}
                >
                  Start free
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </>
            )}
        </div>
      </div>
    </Modal>
    </>
  );
}

export function Footer() {
  return (
    <footer className="mt-auto w-full space-y-1 px-4 pb-8 pt-10 text-center font-display text-[11px] text-muted-foreground/70 sm:px-6 lg:px-8">
      <p>8image · ∞ quality · non-destructive photography enhancement</p>
      <nav className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0 py-1 text-[11px]">
        {[
          ["/showcase", "Public gallery"],
          ["/help", "Help & tutorials"],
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
            className="inline-flex min-h-11 items-center px-1.5 text-muted-foreground/80 underline-offset-4 transition-colors hover:text-orange-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          >
            {label}
          </a>
        ))}
      </nav>
      <p className="flex flex-wrap items-center justify-center gap-x-1.5">
        <span>
          Powered by{" "}
          <a
            href="https://8thfloorhq.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center px-1 text-orange-400/80 underline-offset-4 transition-colors hover:text-orange-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          >
            8thfloorhq.com
          </a>
        </span>
        <span aria-hidden="true" className="text-muted-foreground/40">
          ·
        </span>
        <a
          href="https://github.com/Trengambit/8image"
          target="_blank"
          rel="noopener noreferrer"
          title="8image source code on GitHub — AGPL-3.0"
          className="inline-flex min-h-11 items-center px-1 text-orange-400/80 underline-offset-4 transition-colors hover:text-orange-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
        >
          Source code (AGPL-3.0)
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
    icon: Info,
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
          "pointer-events-auto flex max-w-[calc(100vw-1.5rem)] items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-2xl backdrop-blur-xl sm:max-w-xl",
          style.className
        )}
      >
        {notice.type === "loading" ? (
          <span className="mt-0.5 shrink-0">
            <InlineProgress active estimateMs={2200} showPercent />
          </span>
        ) : (
          <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <span className="break-words leading-snug">{notice.message}</span>
        {onDismiss && notice.type !== "loading" && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="-my-1 -mr-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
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
