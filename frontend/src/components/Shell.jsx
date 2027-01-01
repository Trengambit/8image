import { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  History,
  Users,
  ShieldCheck,
  Coins,
  Gift,
  LogOut,
  X,
  Menu as MenuIcon,
  AlertCircle,
  CheckCircle2,
  Info,
  UserRound,
  ArrowRight,
  BookOpen,
  Home as HomeIcon,
} from "lucide-react";
import { BrandLockup } from "@/components/Logo";
import { Modal } from "@/components/Modal";
import { InlineProgress } from "@/components/ProgressBar";
import { Button } from "@/components/ui/button";
import { navigate, initials } from "@/lib/api";
import { cn } from "@/lib/utils";

const APP_NAV_ITEMS = [
  { href: "/", label: "New photo", icon: Sparkles },
  { href: "/history", label: "My photos", icon: History },
  { href: "/showcase", label: "Community", icon: Users },
];

const MOBILE_NAV_ITEMS = [
  ...APP_NAV_ITEMS,
  { href: "/account", label: "Account", icon: UserRound },
];

const PUBLIC_LINKS = [
  { target: "how-it-works", label: "How it works" },
  { target: "showcase", label: "Community" },
  { target: "pricing", label: "Pricing" },
  { target: "help", label: "Help" },
];

export function Header({ user, path, onLogout }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const menuRef = useRef(null);
  const isActive = (href) => (href === "/" ? path === "/" : path.startsWith(href));
  const hasPaidCredit = user?.is_admin || (user?.token_balance ?? 0) > 0;
  const balance = user?.is_admin ? "∞" : user?.token_balance ?? 0;
  const freeLeft = user?.free_generations_remaining ?? 0;
  const freeOnly = !user?.is_admin && (user?.token_balance ?? 0) === 0 && freeLeft > 0;
  const accountLinks = [
    { href: "/account", label: "Account", icon: UserRound, testId: "account-menu-account" },
    {
      href: "/account?tab=tokens",
      label: "Tokens & billing",
      icon: Coins,
      testId: "account-menu-tokens",
    },
    { href: "/help", label: "Help & tutorials", icon: BookOpen, testId: "account-menu-help" },
    { href: "/landing", label: "Home page", icon: HomeIcon, testId: "account-menu-home" },
  ];
  if (user?.is_admin) {
    accountLinks.push({
      href: "/admin",
      label: "Admin",
      icon: ShieldCheck,
      testId: "account-menu-admin",
    });
  }

  // A route change always closes the menu (e.g. after choosing an item).
  useEffect(() => {
    setMenuOpen(false);
  }, [path]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const first = menuRef.current?.querySelector('[role="menuitem"]');
    try {
      first?.focus({ preventScroll: true });
    } catch {
      first?.focus();
    }
    const onPointerDown = (event) => {
      if (
        menuRef.current?.contains(event.target) ||
        menuButtonRef.current?.contains(event.target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const handleMenuKeyDown = (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(
      menuRef.current?.querySelectorAll('[role="menuitem"]') || []
    );
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    let next = current;
    if (event.key === "ArrowDown") next = (current + 1 + items.length) % items.length;
    else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else next = items.length - 1;
    items[next]?.focus();
  };

  const chooseAccountLink = (href) => {
    setMenuOpen(false);
    navigate(href);
  };

  const signOut = () => {
    setMenuOpen(false);
    onLogout?.();
  };

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-border/60 bg-black/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="flex h-14 w-full items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => navigate("/")}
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
          {APP_NAV_ITEMS.map((item) => {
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
                : freeOnly
                ? `Free trial: ${freeLeft} free ${freeLeft === 1 ? "enhancement" : "enhancements"} left — open Tokens & billing`
                : `Token balance: ${user?.token_balance ?? 0} tokens${
                    freeLeft > 0 ? `, ${freeLeft} free trial left` : ""
                  } — open Tokens & billing`
            }
            title={
              user?.is_admin
                ? "Admin account · unlimited tokens"
                : freeOnly
                ? `${freeLeft} free ${freeLeft === 1 ? "enhancement" : "enhancements"} left · then 1 token per image`
                : `${user?.token_balance ?? 0} tokens · ${user?.free_generations_remaining ?? 0} free trial generations left`
            }
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:h-10 sm:px-3",
              hasPaidCredit
                ? "border-border bg-card/70 text-foreground hover:border-orange-500/50"
                : "border-orange-500/50 bg-orange-500/10 text-orange-300 hover:bg-orange-500/15"
            )}
          >
            {freeOnly ? (
              <>
                <Gift className="h-3.5 w-3.5 text-orange-500" />
                <span className="font-display font-semibold tabular-nums">{freeLeft}</span>
                <span className="text-[11px] text-muted-foreground">
                  <span className="hidden sm:inline">
                    free {freeLeft === 1 ? "enhancement" : "enhancements"}
                  </span>
                  <span className="sm:hidden">free</span>
                </span>
              </>
            ) : (
              <>
                <Coins className="h-3.5 w-3.5 text-orange-500" />
                <span className="font-display font-semibold tabular-nums">{balance}</span>
                <span className="text-[11px] text-muted-foreground">
                  {user?.is_admin
                    ? "unlimited"
                    : (user?.token_balance ?? 0) === 1
                    ? "token"
                    : "tokens"}
                </span>
                {!user?.is_admin && freeLeft > 0 && (
                  <span className="ml-0.5 hidden border-l border-border pl-1.5 text-[10px] text-muted-foreground lg:inline">
                    {freeLeft} free
                  </span>
                )}
              </>
            )}
          </button>

          <div className="relative">
            <button
              ref={menuButtonRef}
              type="button"
              data-testid="account-menu-button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label="Open account menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls="account-menu"
              title={`${user?.name || "Account"} · ${user?.email || ""}`}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 font-display text-[11px] font-semibold text-orange-300 transition-colors hover:border-orange-400/60 hover:bg-orange-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:h-10 sm:w-10"
            >
              {initials(user?.name, user?.email)}
            </button>
            {menuOpen && (
              <div
                ref={menuRef}
                id="account-menu"
                data-testid="account-menu"
                role="menu"
                aria-label="Account menu"
                onKeyDown={handleMenuKeyDown}
                className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 overflow-hidden rounded-2xl border border-border bg-[#0b0b0c] shadow-[0_24px_70px_rgba(0,0,0,0.7)]"
              >
                <div className="border-b border-border/60 px-3.5 py-3">
                  <p className="truncate font-display text-sm font-semibold text-white">
                    {user?.name || "8image user"}
                  </p>
                  {user?.email && (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {user.email}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-0.5 p-1.5">
                  {accountLinks.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.href}
                        type="button"
                        role="menuitem"
                        data-testid={item.testId}
                        onClick={() => chooseAccountLink(item.href)}
                        className="inline-flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                      >
                        <Icon className="h-4 w-4 text-orange-400" aria-hidden="true" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <div className="border-t border-border/60 p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="account-menu-signout"
                    onClick={signOut}
                    className="inline-flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

    </header>
      {/* Mobile bottom navigation: stable, reachable tabs instead of a clipped horizontal strip. */}
      <nav
        aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border/70 bg-black/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto flex max-w-lg items-stretch gap-0.5 px-1.5 pt-1">
          {MOBILE_NAV_ITEMS.map((item) => {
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

export function PublicHeader({ signedIn = false, onSection, hasFree = true }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const onHelp = pathname === "/help";
  const onCommunity = pathname === "/showcase" || pathname === "/testimonials";
  const onLanding = !!onSection;
  const landingPath = signedIn ? "/landing" : "/";
  const goHome = () => {
    if (onLanding) onSection("");
    else navigate(landingPath);
  };

  const goSection = (event, target) => {
    event?.preventDefault();
    if (!onLanding) {
      navigate(`${landingPath}#${target}`);
      return;
    }
    onSection(target);
  };

  const goCommunity = (event) => {
    event?.preventDefault();
    if (onLanding) onSection("showcase");
    else navigate("/showcase");
  };

  const goHelp = (event) => {
    event?.preventDefault();
    navigate("/help");
  };

  const openFromMenu = (target) => {
    setMenuOpen(false);
    if (target === "help") {
      navigate("/help");
      return;
    }
    if (target === "showcase" && !onLanding) {
      navigate("/showcase");
      return;
    }
    if (!onLanding) {
      navigate(`${landingPath}#${target}`);
      return;
    }
    // Let the dialog close and unlock body scroll before scrolling.
    window.requestAnimationFrame(() => onSection(target));
  };

  const onNavClick = (event, target) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (target === "help") return goHelp(event);
    if (target === "showcase") return goCommunity(event);
    return goSection(event, target);
  };

  return (
    <>
    <header className="public-header sticky top-0 z-40 border-b border-border/60 bg-black/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="flex h-14 w-full items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={goHome}
          onMouseDown={(e) => e.preventDefault()}
          className="inline-flex min-h-11 cursor-pointer select-none items-center rounded-xl text-left outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          aria-label="8image home"
        >
          <BrandLockup size={32} className="public-brand" subtitleClassName="public-tagline hidden sm:block" />
        </button>
        <nav
          aria-label="Public navigation"
          className="hidden items-center gap-4 font-display text-xs font-medium text-muted-foreground lg:flex xl:gap-6"
        >
          {PUBLIC_LINKS.map((link) => {
            const current =
              (link.target === "help" && onHelp) ||
              (link.target === "showcase" && onCommunity);
            return (
              <a
                key={link.target}
                href={
                  link.target === "help"
                    ? "/help"
                    : link.target === "showcase"
                    ? onLanding && !onCommunity
                      ? "#showcase"
                      : "/showcase"
                    : onLanding
                    ? `#${link.target}`
                    : `${landingPath}#${link.target}`
                }
                aria-current={current ? "page" : undefined}
                onClick={(e) => onNavClick(e, link.target)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-1.5 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  current && "text-orange-400"
                )}
              >
                {link.target === "help" && (
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {link.label}
              </a>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            aria-controls="public-mobile-menu"
            className="public-menu-trigger inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/60 text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 lg:hidden"
          >
            <MenuIcon className="h-4 w-4" />
          </button>
          {signedIn ? (
            <>
              <button
                type="button"
                onClick={() => navigate("/history")}
                className="public-photos hidden h-11 items-center rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:inline-flex sm:h-10 sm:px-3"
              >
                Your photos
              </button>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate("/")}
                className="public-primary h-11 rounded-full px-3 text-xs sm:h-10 sm:px-4"
              >
                Enhance a photo
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate("/login")}
                className="public-sign-in hidden h-11 items-center rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 min-[360px]:inline-flex sm:h-10 sm:px-3"
              >
                Sign in
              </button>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate("/signup")}
                className="public-primary h-11 rounded-full px-3 text-xs sm:h-10 sm:px-4"
              >
                {hasFree ? "Try it free" : "Get started"}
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
        <nav aria-label="Public sections" className="flex flex-col gap-1">
          {PUBLIC_LINKS.map((item) => (
            <button
              key={item.target}
              type="button"
              onClick={() => openFromMenu(item.target)}
              aria-current={
                (item.target === "help" && onHelp) ||
                (item.target === "showcase" && onCommunity)
                  ? "page"
                  : undefined
              }
              className={cn(
                "inline-flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-left font-display text-sm font-medium transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                ((item.target === "help" && onHelp) ||
                  (item.target === "showcase" && onCommunity)) &&
                  "text-orange-400"
              )}
            >
              <span className="inline-flex items-center gap-2">
                {item.target === "help" && (
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                )}
                {item.label}
              </span>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </button>
          ))}
        </nav>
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
                Your photos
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
                Enhance a photo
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
                {hasFree ? "Try it free" : "Get started"}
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
          ["/showcase", "Community"],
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

export function PageHeading({ eyebrow, title, description, actions, inlineActions = false }) {
  return (
    <div className={cn(
      "gap-3 sm:flex sm:flex-row sm:items-end sm:justify-between",
      inlineActions ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-0" : "flex flex-col"
    )}>
      <div className={cn("min-w-0", inlineActions && "max-sm:contents")}>
        <div>
          {eyebrow && (
            <p className="mb-1.5 font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
              {eyebrow}
            </p>
          )}
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {title}
          </h1>
        </div>
        {description && (
          <p className="col-span-2 mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="col-start-2 row-start-1 flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
