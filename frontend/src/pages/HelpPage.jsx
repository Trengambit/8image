import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  CreditCard,
  Crop,
  Download,
  FileText,
  Image as ImageIcon,
  Info,
  LifeBuoy,
  Magnet,
  MessageCircle,
  Monitor,
  Move,
  Palette,
  Pencil,
  Play,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Stamp,
  Zap,
} from "lucide-react";
import { navigate } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  BRANDING_RULES,
  DEFAULT_CONFIG,
  DOWNLOAD_GUIDE,
  EDITOR_TABS,
  GALLERY_GUIDE,
  HELP_UPDATED,
  LETTERS,
  MOBILE_GUIDE,
  QUICK_TASKS,
  RESULT_ACTIONS,
  SUPPORT_LINKS,
  TOC,
  WORKFLOW_STEPS,
  controlGroups,
  enhanceSteps,
  faqGroups,
  pricingNotes,
  quickFacts,
  trialRows,
} from "./help/helpContent";
import { DEMOS, formatClock } from "./help/helpMedia";
import HelpDemoCard from "./help/HelpDemoCard";
import HelpControlReference from "./help/HelpControlReference";
import HelpFaq from "./help/HelpFaq";
import "./help/help.css";

const ICONS = {
  sparkles: Sparkles,
  crop: Crop,
  stamp: Stamp,
  smartphone: Smartphone,
  lifebuoy: LifeBuoy,
  download: Download,
  pencil: Pencil,
  columns: Columns2,
  move: Move,
  magnet: Magnet,
  palette: Palette,
  clock: Clock,
  monitor: Monitor,
  image: ImageIcon,
  receipt: ReceiptText,
  shield: ShieldCheck,
  file: FileText,
  credit: CreditCard,
};

const DEMO_TOC_LABEL = {
  "enhance-desktop": "New photo → Edit & finalize",
  "editor-desktop": "Five-step editor",
  "branding-logo-edge": "Logo-only & exact edge",
  "download-history": "Finalize & download",
  "gallery-desktop": "Community: 3 downloads",
  "mobile-editor": "Phone editor & touch lock",
  "submit-gallery": "Community share & update",
};

const DEMO_EVENT = "8image:help-demo";
const DEMO_FILTERS = [
  { id: "desktop", label: "Desktop" },
  { id: "phone", label: "Phone" },
];

function readDemoHash() {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.replace(/^#/, "");
  if (!raw.startsWith("demo-")) return null;
  const id = raw.slice(5);
  return DEMOS.some((demo) => demo.id === id) ? id : null;
}

function jumpToDemo(demoId, event) {
  if (event) event.preventDefault();
  window.dispatchEvent(new CustomEvent(DEMO_EVENT, { detail: demoId }));
}

/** Fetch the capture manifest (real durations + beat captions) once. Optional:
 *  the page still works from the static metadata if it is missing. */
function useHelpManifest() {
  const [manifest, setManifest] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/help/media-manifest.json", { cache: "no-cache" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setManifest(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return manifest;
}

function useActiveSection(ids) {
  const [active, setActive] = useState(ids[0] || "quick-start");
  useEffect(() => {
    let frame = 0;
    const compute = () => {
      frame = 0;
      const desktop = window.matchMedia("(min-width: 1024px)").matches;
      const offset = desktop ? 104 : 150;
      let current = ids[0] || "quick-start";
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= offset) current = id;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(compute);
    };
    compute();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("hashchange", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("hashchange", schedule);
    };
  }, [ids]);
  return active;
}

function useSupportedConfig(auth) {
  return useMemo(() => {
    const packs =
      Array.isArray(auth?.tokenPacks) && auth.tokenPacks.length
        ? auth.tokenPacks
        : DEFAULT_CONFIG.tokenPacks;
    return {
      freeGenerations: auth?.freeGenerations ?? DEFAULT_CONFIG.freeGenerations,
      maxUploadMb: auth?.maxUploadMb ?? DEFAULT_CONFIG.maxUploadMb,
      historyRetentionDays:
        auth?.historyRetentionDays ?? DEFAULT_CONFIG.historyRetentionDays,
      tokenPacks: packs,
    };
  }, [auth]);
}

function Icon({ name, className }) {
  const Cmp = ICONS[name] || Sparkles;
  return <Cmp className={className} aria-hidden="true" />;
}

/* ────────────────────────────── shared bits ────────────────────────────── */

function SectionHeading({ id, number, title, lead }) {
  return (
    <header className="max-w-3xl">
      <div className="flex items-center gap-3">
        <span className="font-display text-[11px] font-semibold tabular-nums tracking-[0.2em] text-orange-400">
          {number}
        </span>
        <span className="help-hairline h-px min-w-8 flex-1" aria-hidden="true" />
      </div>
      <h2
        id={`${id}-heading`}
        className="mt-2.5 font-display text-[1.5rem] font-bold leading-[1.1] tracking-tight text-white sm:text-[1.85rem]"
      >
        {title}
      </h2>
      {lead && (
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
          {lead}
        </p>
      )}
    </header>
  );
}

function Chapter({ id, number, title, lead, children }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-12 border-t border-white/[0.06] pt-7 first:border-t-0 first:pt-0 sm:pt-9 lg:scroll-mt-3"
    >
      <SectionHeading id={id} number={number} title={title} lead={lead} />
      <div className="mt-5">{children}</div>
    </section>
  );
}

function InlineLink({ href, children, className, download, onClick, target, rel }) {
  return (
    <a
      href={href}
      download={download}
      target={target}
      rel={rel || (target === "_blank" ? "noopener noreferrer" : undefined)}
      onClick={onClick}
      className={cn(
        "font-medium text-orange-300 underline decoration-orange-500/40 underline-offset-4 transition-colors hover:text-orange-200 hover:decoration-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
        className
      )}
    >
      {children}
    </a>
  );
}

function Callout({ icon = "info", tone = "neutral", children, className }) {
  const tones = {
    neutral: "border-border/70 bg-black/30 text-muted-foreground",
    orange: "border-orange-500/30 bg-orange-500/[0.06] text-orange-50/85",
    green: "border-emerald-500/25 bg-emerald-500/[0.05] text-emerald-50/85",
  };
  const IconCmp =
    icon === "sparkles" ? Sparkles : icon === "shield" ? ShieldCheck : icon === "zap" ? Zap : Info;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-[12px] leading-relaxed sm:text-[12.5px]",
        tones[tone] || tones.neutral,
        className
      )}
    >
      <IconCmp
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          tone === "orange"
            ? "text-orange-400"
            : tone === "green"
            ? "text-emerald-400"
            : "text-orange-400/80"
        )}
        aria-hidden="true"
      />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function DemoJump({ demoId, children }) {
  const demo = DEMOS.find((item) => item.id === demoId);
  if (!demo) return null;
  return (
    <a
      href={`#demo-${demo.id}`}
      onClick={(event) => jumpToDemo(demo.id, event)}
      className="help-chip group inline-flex min-h-10 items-center gap-2 rounded-full border border-orange-500/35 bg-orange-500/[0.07] px-3 font-display text-[11px] font-semibold text-orange-200 transition-colors hover:border-orange-400/70 hover:bg-orange-500/[0.14] hover:text-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
    >
      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-orange-500 text-black">
        <Play className="ml-0.5 h-3 w-3" fill="currentColor" aria-hidden="true" />
      </span>
      {children || `Watch: ${demo.duration} clip`}
      <ChevronRight
        className="h-3.5 w-3.5 opacity-70 transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </a>
  );
}

function QuietJump({ href, icon, children }) {
  return (
    <a
      href={href}
      className="help-chip inline-flex min-h-10 items-center gap-2 rounded-full border border-border/80 bg-black/30 px-3 font-display text-[11px] font-semibold text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
    >
      {icon}
      {children}
      <ChevronRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
    </a>
  );
}

/* ──────────────────────────────── hero ─────────────────────────────────── */

function Hero({ signedIn, onStart, onGallery, manifest }) {
  const demoCount = DEMOS.length;
  const phoneCount = DEMOS.filter((demo) => demo.platform === "phone").length;
  const editorDemo = DEMOS.find((demo) => demo.id === "editor-desktop");
  const mobileDemo = DEMOS.find((demo) => demo.id === "mobile-editor");
  const clockFor = (demo, fallback) => {
    const seconds = manifest?.demos?.[demo?.id]?.durationSec;
    return seconds ? formatClock(seconds) : demo?.duration || fallback;
  };
  return (
    <header className="relative overflow-hidden border-b border-white/[0.06]">
      <div aria-hidden="true" className="help-hero-glow pointer-events-none absolute inset-0 -z-10" />
      <div
        aria-hidden="true"
        className="help-dot-grid pointer-events-none absolute inset-0 -z-10 opacity-70"
      />
      <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 items-center gap-10 px-4 pb-14 pt-9 sm:px-6 sm:pb-16 sm:pt-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-10 lg:px-8 lg:pb-16 lg:pt-14">
        <div className="help-rise">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-orange-500/35 bg-orange-500/[0.09] px-3 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.2em] text-orange-300">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              {LETTERS.hero.eyebrow}
            </span>
            <span className="rounded-full border border-border/70 bg-black/40 px-2.5 py-1 font-display text-[10px] text-muted-foreground">
              Updated {HELP_UPDATED}
            </span>
          </div>
          <h1 className="mt-4 font-display text-[2.5rem] font-bold leading-[1.02] tracking-[-0.035em] text-white sm:text-[3.4rem] lg:text-[3.9rem]">
            The 8image <span className="help-title-accent">field guide.</span>
          </h1>
          <p className="mt-4 max-w-xl text-[14.5px] leading-relaxed text-muted-foreground sm:text-[15px]">
            {LETTERS.hero.intro}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="lg"
              onClick={onStart}
              className="h-12 rounded-full px-5 font-display text-sm font-semibold"
            >
              {signedIn ? "Enhance a photo" : "Start free"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={onGallery}
              className="h-12 rounded-full border-border/90 bg-black/30 px-5 font-display text-sm font-semibold"
            >
              Browse the Community
            </Button>
            <a
              href="/help/8image-help-guide.txt"
              download
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-orange-300 hover:decoration-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Written guide (.txt)
            </a>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Play className="h-3 w-3 text-orange-400" aria-hidden="true" />
              <strong className="font-semibold text-foreground">{demoCount} real-UI demo clips</strong>
            </span>
            <span aria-hidden="true" className="text-muted-foreground/30">
              ·
            </span>
            <span>
              <strong className="font-semibold text-foreground">{phoneCount} phone</strong> + desktop
            </span>
            <span aria-hidden="true" className="text-muted-foreground/30">
              ·
            </span>
            <span>Every control explained</span>
            <span aria-hidden="true" className="text-muted-foreground/30">
              ·
            </span>
            <span>Searchable · transcripts included</span>
          </div>
        </div>

        <div className="help-rise help-rise-delay-2 relative">
          <div className="help-reel-main relative mx-auto w-full max-w-[440px] lg:mr-0 xl:max-w-[470px]">
            <a
              href="#demo-editor-desktop"
              onClick={(event) => jumpToDemo("editor-desktop", event)}
              aria-label="Jump to the desktop editor demo"
              className="group relative block overflow-hidden rounded-[22px] border border-white/10 bg-black shadow-[0_35px_90px_-25px_rgba(0,0,0,0.95)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
            >
              <img
                src="/help/editor-desktop-poster.jpg"
                alt=""
                width="1280"
                height="800"
                className="aspect-[16/10] w-full object-cover transition-transform duration-700 group-hover:scale-[1.025]"
                onError={(event) => {
                  if (!event.currentTarget.dataset.fallback) {
                    event.currentTarget.dataset.fallback = "1";
                    event.currentTarget.src = "/samples/street-after.webp";
                  }
                }}
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-black/30"
              />
              <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur">
                <Monitor className="h-3 w-3 text-orange-400" aria-hidden="true" />
                Desktop · Editor
              </span>
              <span className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-bold tabular-nums text-black">
                <Play className="h-2.5 w-2.5" fill="currentColor" aria-hidden="true" />
                {clockFor(editorDemo, "0:28")}
              </span>
              <span className="absolute inset-x-3 bottom-4 flex items-end justify-between gap-2 pl-[92px] sm:inset-x-4 sm:gap-3 sm:pl-[112px]">
                <span className="min-w-0">
                  <span className="block font-display text-[10px] font-semibold uppercase tracking-[0.18em] text-orange-300">
                    Watch the editor
                  </span>
                  <span className="mt-1 block font-display text-lg font-bold leading-tight text-white sm:text-xl">
                    Five steps. One final image.
                  </span>
                </span>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-orange-500 text-black shadow-[0_10px_35px_rgba(249,115,22,0.45)] transition-transform duration-200 group-hover:scale-110">
                  <Play className="ml-0.5 h-4 w-4" fill="currentColor" aria-hidden="true" />
                </span>
              </span>
            </a>

            <a
              href="#demo-mobile-editor"
              onClick={(event) => jumpToDemo("mobile-editor", event)}
              aria-label="Jump to the phone editor demo"
              className="group absolute -bottom-8 -left-1 block w-[102px] overflow-hidden rounded-[20px] border-[3px] border-[#1b1b1f] bg-black shadow-[0_28px_60px_rgba(0,0,0,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:-left-5 sm:w-[128px]"
            >
              <img
                src="/help/mobile-editor-poster.jpg"
                alt=""
                width="390"
                height="844"
                loading="lazy"
                className="aspect-[390/820] w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                onError={(event) => {
                  if (!event.currentTarget.dataset.fallback) {
                    event.currentTarget.dataset.fallback = "1";
                    event.currentTarget.src = "/samples/street-after.webp";
                  }
                }}
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-black/40"
              />
              <span className="absolute inset-x-0 bottom-0 p-2 pt-8 text-center font-display text-[9px] font-semibold uppercase tracking-[0.14em] text-orange-200">
                Phone editor · {clockFor(mobileDemo, "0:30")}
              </span>
              <span className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-orange-500 text-black shadow-lg transition-transform duration-200 group-hover:scale-110">
                <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
              </span>
            </a>

            <div className="absolute -top-11 right-0 hidden rotate-[2deg] items-center gap-2 rounded-xl border border-white/10 bg-[#111113]/95 px-3 py-2 shadow-2xl backdrop-blur sm:flex">
              <span className="help-rec-dot" aria-hidden="true" />
              <span className="font-display text-[10px] font-medium leading-tight text-white/85">
                Recorded on the real UI
                <span className="block text-[9px] font-normal text-white/50">
                  1440 × 900 &amp; 390 × 844 touch
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

function QuickTaskStrip() {
  return (
    <section aria-label="Jump to what you need" className="border-b border-white/[0.06] bg-black/30">
      <div className="mx-auto w-full max-w-[1280px] px-4 py-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {QUICK_TASKS.map((task, index) => (
            <a
              key={task.id}
              href={`#${task.id}`}
              className={cn(
                "help-chip group flex min-h-[58px] items-start gap-2 rounded-xl border border-border/70 bg-white/[0.02] p-2.5 transition-colors hover:border-orange-500/50 hover:bg-orange-500/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                index === QUICK_TASKS.length - 1 && "col-span-2 sm:col-span-1"
              )}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 text-orange-400">
                <Icon name={task.icon} className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[11.5px] font-semibold leading-snug text-foreground">
                  {task.label}
                </span>
                <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
                  {task.hint}
                </span>
              </span>
              <ArrowUpRight
                className="mt-1 hidden h-3.5 w-3.5 shrink-0 text-muted-foreground/50 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-orange-300 sm:block"
                aria-hidden="true"
              />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────────── contents ─────────────────────────────── */

function ContentsList({ items, active }) {
  return (
    <ol className="space-y-0.5">
      {items.map((item, index) => {
        const childActive = (item.children || []).find((child) => child.id === active);
        const isActive = active === item.id || Boolean(childActive);
        return (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              data-active={isActive ? "true" : "false"}
              aria-current={active === item.id ? "location" : undefined}
              className="help-toc-link flex min-h-9 items-center gap-2 rounded-lg py-1.5 pl-3 pr-2 text-[12.5px] font-medium text-muted-foreground hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
            >
              <span className="font-display text-[9px] tabular-nums text-muted-foreground/50">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 truncate">{item.label}</span>
            </a>
            {item.children && isActive && (
              <ul className="mb-1 ml-6 mt-0.5 space-y-0.5 border-l border-border/60 pl-2.5">
                {item.children.map((child) => (
                  <li key={child.id}>
                    <a
                      href={`#${child.id}`}
                      onClick={(event) => {
                        if (child.id.startsWith("demo-")) {
                          jumpToDemo(child.id.slice(5), event);
                        }
                      }}
                      data-active={active === child.id ? "true" : "false"}
                      aria-current={active === child.id ? "location" : undefined}
                      className="help-toc-link flex min-h-8 items-center rounded-md px-2 py-1 text-[11.5px] leading-snug text-muted-foreground/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                    >
                      {child.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function SidebarCard() {
  return (
    <div className="mt-4 rounded-2xl border border-orange-500/25 bg-orange-500/[0.05] p-3">
      <p className="flex items-center gap-1.5 font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-300">
        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        Take it with you
      </p>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
        Every chapter, transcript and control in one plain-text file.
      </p>
      <a
        href="/help/8image-help-guide.txt"
        download
        className="mt-2.5 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-orange-500/40 bg-black/40 px-2 font-display text-[11px] font-semibold text-orange-200 transition-colors hover:border-orange-400/70 hover:bg-orange-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        Written guide (.txt)
      </a>
      <p className="mt-3 flex items-center justify-between gap-2 text-[10px] text-muted-foreground/70">
        <span>Updated {HELP_UPDATED}</span>
        <a
          href="#top"
          className="inline-flex items-center gap-1 underline-offset-4 hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
        >
          Back to top
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </a>
      </p>
    </div>
  );
}

/* ────────────────────────────── quick start ────────────────────────────── */

function QuickStartSection({ config, signedIn, number }) {
  const facts = quickFacts(config);
  const rows = trialRows(config);
  return (
    <Chapter
      id="quick-start"
      number={number}
      title={LETTERS.quickStart.title}
      lead={LETTERS.quickStart.intro}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {WORKFLOW_STEPS.map((step) => (
          <div
            key={step.n}
            className="rounded-2xl border border-border/70 bg-white/[0.02] p-2.5 transition-colors hover:border-orange-500/35 sm:p-3"
          >
            <span className="font-display text-[10px] font-semibold tabular-nums tracking-[0.18em] text-orange-400">
              {step.n}
            </span>
            <h3 className="mt-1 font-display text-[13px] font-bold text-white">{step.title}</h3>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{step.text}</p>
          </div>
        ))}
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {facts.map((fact) => (
          <div key={fact.id} className="rounded-2xl border border-border/60 bg-black/30 px-3 py-2">
            <dt className="font-display text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80">
              {fact.label}
            </dt>
            <dd className="mt-0.5 font-display text-lg font-bold tabular-nums tracking-tight text-orange-300">
              {fact.value}
            </dd>
            <dd className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{fact.text}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
            Free trial vs paid tokens
          </h3>
          <p className="text-[10.5px] text-muted-foreground">
            No subscription. Tokens never expire. Failed renders are restored.
          </p>
        </div>
        <dl className="mt-2.5 overflow-hidden rounded-2xl border border-border/70">
          <div className="hidden bg-white/[0.035] md:grid md:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)]">
            <dt className="px-4 py-2 font-display text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Compare
            </dt>
            <dd className="border-l border-border/60 px-4 py-2 font-display text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Free trial
            </dd>
            <dd className="border-l border-border/60 bg-orange-500/[0.04] px-4 py-2 font-display text-[9px] font-semibold uppercase tracking-[0.16em] text-orange-300">
              Paid tokens
            </dd>
          </div>
          {rows.map((row, index) => (
            <div
              key={row.label}
              className={cn(
                "grid grid-cols-1 gap-y-1 px-3.5 py-2 md:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] md:py-0",
                index > 0 && "border-t border-border/60",
                index % 2 === 1 ? "bg-white/[0.015]" : ""
              )}
            >
              <dt className="font-display text-[11.5px] font-semibold text-foreground md:py-2">
                {row.label}
              </dt>
              <dd className="border-border/60 text-[12px] leading-relaxed text-muted-foreground md:border-l md:px-4 md:py-2">
                <span className="mr-1.5 font-display text-[8.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60 md:hidden">
                  Free:
                </span>
                {row.trial}
              </dd>
              <dd className="rounded-lg border border-orange-500/20 bg-orange-500/[0.045] p-2 text-[12px] leading-relaxed text-orange-50/85 md:rounded-none md:border-0 md:border-l md:border-orange-500/15 md:bg-orange-500/[0.025] md:px-4 md:py-2">
                <span className="mr-1.5 font-display text-[8.5px] font-semibold uppercase tracking-[0.14em] text-orange-300 md:hidden">
                  Paid:
                </span>
                {row.paid}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        {signedIn ? (
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3">
            <p className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              You&apos;re signed in
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
              Head to New photo to upload a photo, or jump to My photos and your account hub for
              tokens and billing.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button type="button" size="sm" className="min-h-10" onClick={() => navigate("/")}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Enhance a photo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-10"
                onClick={() => navigate("/history")}
              >
                My photos
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-10"
                onClick={() => navigate("/account")}
              >
                Account
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-10"
                onClick={() => navigate("/account?tab=tokens")}
              >
                Tokens &amp; billing
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-border/70 bg-white/[0.02] p-3">
            <p className="font-display text-sm font-bold text-white">
              First time? Create an account in a minute.
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
              Email + password, or continue with Google, GitHub, X or TikTok where shown. Verify
              your email if we ask — it unlocks free-trial credits — then you land on Enhance a
              photo.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" className="min-h-10" onClick={() => navigate("/signup")}>
                Create free account
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-10"
                onClick={() => navigate("/login")}
              >
                Sign in
              </Button>
              <InlineLink
                href="/login"
                onClick={(event) => {
                  event.preventDefault();
                  navigate("/login");
                }}
                className="inline-flex min-h-10 items-center px-1 text-xs"
              >
                Forgot password?
              </InlineLink>
            </div>
          </div>
        )}

        <details className="help-faq-item group rounded-2xl border border-border/70 bg-black/30">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3.5 text-left font-display text-[13px] font-semibold text-foreground transition-colors hover:bg-white/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 [&::-webkit-details-marker]:hidden">
            <span>What makes a good upload?</span>
            <ChevronDown
              className="h-4 w-4 shrink-0 text-orange-400/80 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <ul className="space-y-1.5 border-t border-border/60 px-4 py-3">
            {[
              "Sharp, well-lit photos work best. Avoid screenshots, heavy filters and text overlays.",
              `JPEG, PNG, WebP or HEIC/HEIF — up to ${config.maxUploadMb} MB. iPhone HEIC is converted on our server.`,
              "Very large photos are optimised before upload; the result is still a full 8K PNG.",
              "Faces, objects, text and composition stay the same; light, colour, clarity and texture improve. AI can still be imperfect — check your result.",
            ].map((line, index) => (
              <li key={index} className="flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>

      <Callout className="mt-3.5" icon="zap" tone="orange">
        <strong className="font-semibold text-orange-100">1–3 minutes, unattended.</strong> Most
        renders finish in 30–90 seconds; closing or refreshing the tab is fine — it keeps rendering
        and lands in My photos.{" "}
        <strong className="font-semibold text-orange-100">Nothing is charged for a failed render</strong>{" "}
        — the token or free-trial credit is restored automatically.
      </Callout>

      <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
        Live prices:{" "}
        <InlineLink
          href={signedIn ? "/landing#pricing" : "/#pricing"}
          onClick={(event) => {
            event.preventDefault();
            navigate(signedIn ? "/landing#pricing" : "/#pricing");
          }}
        >
          Pricing on the landing page
        </InlineLink>{" "}
        ·{" "}
        <InlineLink
          href="/account?tab=tokens"
          onClick={(event) => {
            event.preventDefault();
            navigate("/account?tab=tokens");
          }}
        >
          Tokens &amp; billing
        </InlineLink>{" "}
        · <a href="#pricing" className="text-orange-300 underline decoration-orange-500/40 underline-offset-4 hover:text-orange-200">Pricing &amp; account chapter</a>
      </p>
    </Chapter>
  );
}

/* ─────────────────────────────── demo library ───────────────────────────── */

/**
 * Single-player video hub: Desktop / Phone tabs + chapter chips select exactly
 * one clip at a time. Deep links (#demo-<id>), the hero reel and every
 * "Watch …" button select that clip through the 8image:help-demo event and
 * scroll the player into view. Steps + transcript stay one click away.
 */
function DemoLibrary({ manifest, number }) {
  const initialId = readDemoHash();
  const initialDemo =
    DEMOS.find((demo) => demo.id === initialId) ||
    DEMOS.find((demo) => demo.platform === "desktop") ||
    DEMOS[0];
  const [platform, setPlatform] = useState(initialDemo.platform);
  const [selectedId, setSelectedId] = useState(initialDemo.id);

  const selected = DEMOS.find((demo) => demo.id === selectedId) || initialDemo;
  const platformDemos = useMemo(
    () => DEMOS.filter((demo) => demo.platform === platform),
    [platform]
  );
  const counts = useMemo(
    () => ({
      desktop: DEMOS.filter((demo) => demo.platform === "desktop").length,
      phone: DEMOS.filter((demo) => demo.platform === "phone").length,
    }),
    []
  );

  const scrollToPlayer = useCallback((behavior = "smooth") => {
    window.setTimeout(() => {
      const el = document.getElementById("demo-player-anchor");
      if (!el) return;
      const desktop = window.matchMedia("(min-width: 1024px)").matches;
      const top = el.getBoundingClientRect().top + window.scrollY - (desktop ? 84 : 116);
      window.scrollTo({ top: Math.max(0, top), behavior });
    }, 50);
  }, []);

  const selectDemo = useCallback(
    (id, { scroll = true, updateHash = true } = {}) => {
      const demo = DEMOS.find((item) => item.id === id);
      if (!demo) return;
      setPlatform(demo.platform);
      setSelectedId(demo.id);
      if (updateHash) window.history.replaceState(null, "", `#demo-${demo.id}`);
      if (scroll) scrollToPlayer();
    },
    [scrollToPlayer]
  );

  useEffect(() => {
    const onEvent = (event) => {
      if (event?.detail) selectDemo(event.detail);
    };
    const onHash = () => {
      const id = readDemoHash();
      if (id) selectDemo(id);
    };
    window.addEventListener(DEMO_EVENT, onEvent);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener(DEMO_EVENT, onEvent);
      window.removeEventListener("hashchange", onHash);
    };
  }, [selectDemo]);

  // Deep link on first load (#demo-editor-desktop): the initial state already
  // selects it, so bring the player into view.
  useEffect(() => {
    if (readDemoHash()) scrollToPlayer("auto");
  }, [scrollToPlayer]);

  const selectPlatform = (next) => {
    if (next === platform) return;
    const first = DEMOS.find((demo) => demo.platform === next);
    if (!first) return;
    setPlatform(next);
    setSelectedId(first.id);
    window.history.replaceState(null, "", `#demo-${first.id}`);
  };

  const index = platformDemos.findIndex((demo) => demo.id === selected.id);
  const prevDemo = platformDemos[(index - 1 + platformDemos.length) % platformDemos.length];
  const nextDemo = platformDemos[(index + 1) % platformDemos.length];
  const totalSeconds = DEMOS.reduce(
    (sum, demo) => sum + (manifest?.demos?.[demo.id]?.durationSec || 0),
    0
  );

  return (
    <Chapter
      id="demos"
      number={number}
      title={LETTERS.demos.title}
      lead={LETTERS.demos.intro}
    >
      <div className="rounded-2xl border border-border/70 bg-black/30 p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Filter demos by device"
            className="inline-flex w-fit shrink-0 items-center rounded-full border border-border/80 bg-[#0a0a0b] p-1"
          >
            {DEMO_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={platform === option.id}
                onClick={() => selectPlatform(option.id)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-display text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  platform === option.id
                    ? "bg-orange-500 text-black"
                    : "text-muted-foreground hover:text-white"
                )}
              >
                {option.id === "desktop" ? (
                  <Monitor className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Smartphone className="h-3 w-3" aria-hidden="true" />
                )}
                {option.label}
                <span
                  className={cn(
                    "font-display text-[10px] tabular-nums",
                    platform === option.id ? "text-black/60" : "text-muted-foreground/60"
                  )}
                >
                  {counts[option.id]}
                </span>
              </button>
            ))}
          </div>
          <p role="status" aria-live="polite" className="text-[11px] text-muted-foreground">
            One clip at a time · {DEMOS.length} chapters
            {totalSeconds > 0 ? ` · ${formatClock(totalSeconds)} total` : ""} · no audio · preload off
            until you press play
          </p>
        </div>

        <div
          role="group"
          aria-label="Choose a demo chapter"
          className="mt-3 flex flex-wrap gap-1.5"
        >
          {platformDemos.map((demo) => {
            const active = demo.id === selected.id;
            return (
              <button
                key={demo.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectDemo(demo.id, { scroll: false })}
                className={cn(
                  "help-chip inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 font-display text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                  active
                    ? "border-orange-500/60 bg-orange-500/15 text-orange-200"
                    : "border-border/70 bg-black/40 text-muted-foreground hover:border-orange-500/40 hover:text-white"
                )}
              >
                <span className="font-display text-[9px] font-bold tabular-nums text-orange-400">
                  {String(DEMOS.indexOf(demo) + 1).padStart(2, "0")}
                </span>
                {DEMO_TOC_LABEL[demo.id] || demo.title}
                <span className="font-display text-[9px] tabular-nums text-muted-foreground/70">
                  {manifest?.demos?.[demo.id]?.durationSec
                    ? formatClock(manifest.demos[demo.id].durationSec)
                    : demo.duration}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground/80">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400/80" aria-hidden="true" />
          <span>
            Real recordings of the 8image UI against a local, mocked backend — no production data.
            Use the Video / GIF switch on the player; steps and the full transcript sit under the
            video. Every clip is reachable from the TOC and the “Watch …” links.
          </span>
        </p>
      </div>

      <div id="demo-player-anchor" className="mt-3 scroll-mt-12 lg:scroll-mt-3">
        <HelpDemoCard key={selected.id} demo={selected} manifest={manifest} />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => selectDemo(prevDemo.id, { scroll: false })}
          className="help-chip inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-full border border-border/80 bg-black/30 px-3 font-display text-[11px] font-medium text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
        >
          <ChevronLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            <span className="hidden sm:inline">Previous: </span>
            {DEMO_TOC_LABEL[prevDemo.id] || prevDemo.title}
          </span>
        </button>
        <button
          type="button"
          onClick={() => selectDemo(nextDemo.id, { scroll: false })}
          className="help-chip inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-full border border-border/80 bg-black/30 px-3 font-display text-[11px] font-medium text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
        >
          <span className="truncate">
            <span className="hidden sm:inline">Next: </span>
            {DEMO_TOC_LABEL[nextDemo.id] || nextDemo.title}
          </span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </Chapter>
  );
}

/* ──────────────────────────────── enhance ──────────────────────────────── */

function EnhanceSection({ config, number }) {
  const steps = enhanceSteps(config);
  return (
    <Chapter
      id="enhance"
      number={number}
      title={LETTERS.enhance.title}
      lead={LETTERS.enhance.intro}
    >
      <div className="flex flex-wrap gap-2">
        <DemoJump demoId="enhance-desktop">Watch: enhance end to end</DemoJump>
        <DemoJump demoId="submit-gallery">Watch: share &amp; update a post</DemoJump>
      </div>

      <ol className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className="flex gap-3 rounded-2xl border border-border/70 bg-white/[0.018] p-3 transition-colors hover:border-orange-500/30"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-orange-500/40 bg-orange-500/10 font-display text-[11px] font-bold tabular-nums text-orange-300">
              {index + 1}
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-[13px] font-bold text-white">{step.title}</h3>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                {step.text}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <h3 className="mt-6 font-display text-base font-bold tracking-tight text-white sm:text-lg">
        The result actions
      </h3>
      <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
        They appear under the finished result. Paid/admin results show Edit &amp; finalize and
        Compare; free-trial results show Download watermarked 8K and Compare.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
        {RESULT_ACTIONS.map((action, index) => (
          <div key={action.id} className="rounded-2xl border border-border/70 bg-black/30 p-3">
            <div className="flex items-start gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 text-orange-400">
                <Icon name={action.icon} className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <h4 className="font-display text-[13px] font-bold text-white">
                  {index + 1}. {action.label}
                </h4>
                <p className="mt-0.5 text-[11px] font-medium text-orange-200/85">
                  {action.summary}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{action.detail}</p>
          </div>
        ))}
      </div>

      <Callout className="mt-4" icon="info">
        <strong className="font-semibold text-foreground">
          No direct downloads on paid results.
        </strong>{" "}
        The result page and My photos cards no longer offer a direct Download 8K or Share with
        Community button. Open Edit &amp; finalize and press{" "}
        <strong className="font-semibold text-foreground">Finalize</strong> — the one gate that
        unlocks Download final image, Original, Raw 8K and Share with Community / Update Community
        post. Free-trial results keep their direct watermarked download. See{" "}
        <a href="#branding" className="text-orange-300 underline decoration-orange-500/40 underline-offset-4 hover:text-orange-200">
          Branding
        </a>{" "}
        and{" "}
        <a href="#download" className="text-orange-300 underline decoration-orange-500/40 underline-offset-4 hover:text-orange-200">
          Download &amp; My photos
        </a>
        .
      </Callout>

      <div className="mt-3 flex flex-wrap gap-2">
        <DemoJump demoId="download-history">Watch: Finalize &amp; download</DemoJump>
        <QuietJump href="#mobile" icon={<Smartphone className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />}>
          Doing this on your phone?
        </QuietJump>
      </div>
    </Chapter>
  );
}

/* ───────────────────────────────── editor ──────────────────────────────── */

function EditorSection({ number }) {
  return (
    <Chapter
      id="editor"
      number={number}
      title={LETTERS.editor.title}
      lead={LETTERS.editor.intro}
    >
      <div className="flex flex-wrap items-center gap-2">
        <DemoJump demoId="editor-desktop">Watch: the editor, step by step</DemoJump>
        {EDITOR_TABS.map((tab) => (
          <a
            key={tab.id}
            href={`#tab-${tab.id}`}
            className="help-chip inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-black/30 px-2.5 font-display text-[11px] font-medium text-muted-foreground transition-colors hover:border-orange-500/50 hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          >
            <span className="font-display text-[9px] font-bold tabular-nums text-orange-400">
              {tab.n}
            </span>
            {tab.label}
          </a>
        ))}
      </div>

      <Callout className="mt-3.5" icon="info">
        <strong className="font-semibold text-foreground">Two ways in:</strong>{" "}
        <strong className="font-semibold text-foreground">Edit &amp; finalize</strong> under a
        finished paid/admin result, or on a card in{" "}
        <strong className="font-semibold text-foreground">My photos</strong> / its image preview.
        Both restore your saved draft. The Community is view-and-download only now — there is
        no visitor editor on Community photos.
      </Callout>

      <div className="mt-4 space-y-2.5">
        {EDITOR_TABS.map((tab) => (
          <div
            key={tab.id}
            id={`tab-${tab.id}`}
            className="scroll-mt-12 rounded-2xl border border-border/70 bg-black/30 p-3 sm:p-4 lg:scroll-mt-3"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-500/35 bg-orange-500/10 font-display text-[13px] font-bold tabular-nums text-orange-300">
                {tab.n}
              </span>
              <h3 className="font-display text-[15px] font-bold tracking-tight text-white sm:text-base">
                {tab.label}
              </h3>
              <span className="text-[11px] font-medium text-orange-200/85">{tab.tagline}</span>
              <span className="ml-auto hidden items-center gap-1 rounded-full border border-border/70 bg-black/40 px-2 py-0.5 font-display text-[9px] font-medium uppercase tracking-[0.14em] text-muted-foreground sm:inline-flex">
                Phone: {tab.short}
              </span>
            </div>
            <ul className="mt-2.5 space-y-1.5">
              {tab.points.map((point, index) => (
                <li key={index} className="flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
                  <span
                    className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500/80"
                    aria-hidden="true"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <Callout className="mt-4" icon="shield" tone="green">
        <strong className="font-semibold text-emerald-100">Drafts save. Finalize commits.</strong>{" "}
        Edits auto-save as a draft while you work; the uploaded photo and clean 8K are never
        overwritten. Press Finalize to commit and reveal Download final image, Original, Raw 8K and
        Share with Community / Update Community post — any later change hides them again until you
        Finalize once more. There is no Save or Download in the top or bottom bar. On a focused tab, ← / → switch
        steps and Home / End jump to the ends; Esc closes the editor unless you are typing in a
        field.
      </Callout>

      <div className="mt-3 flex flex-wrap gap-2">
        <QuietJump href="#branding" icon={<Stamp className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />}>
          Branding deep dive
        </QuietJump>
        <QuietJump href="#controls-editor-shell" icon={<FileText className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />}>
          Every editor control
        </QuietJump>
      </div>
    </Chapter>
  );
}

/* ─────────────────────────────── branding ──────────────────────────────── */

function BrandingSection({ number }) {
  return (
    <Chapter
      id="branding"
      number={number}
      title={LETTERS.branding.title}
      lead={LETTERS.branding.intro}
    >
      <div className="flex flex-wrap gap-2">
        <DemoJump demoId="branding-logo-edge">Watch: logo-only &amp; exact edges</DemoJump>
        <QuietJump href="#controls-branding" icon={<FileText className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />}>
          Every branding control
        </QuietJump>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
        {BRANDING_RULES.map((rule) => (
          <div key={rule.title} className="rounded-2xl border border-border/70 bg-black/30 p-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 text-orange-400">
                <Icon name={rule.icon} className="h-3.5 w-3.5" />
              </span>
              <h3 className="font-display text-[13px] font-bold text-white sm:text-sm">
                {rule.title}
              </h3>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{rule.body}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-2xl border border-orange-500/25 bg-orange-500/[0.035] p-3 sm:p-4">
        <h3 className="font-display text-sm font-bold tracking-tight text-white sm:text-base">
          Put a logo-only mark in the exact corner — step by step
        </h3>
        <ol className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[
            "Result or My photos → Edit & finalize → Brand tab → Add branding.",
            "Logo → turn on Show logo. Content → clear the text: the infinity mark stays as a logo-only mark.",
            "Size, weight & position → drag Size (overlay width) down to about 24%, then Quick position bottom-left (about 4% inside the corner).",
            "Drag the mark into the corner: the visible ink reaches the exact edge and never goes past it.",
            "Optional: Style → Background box — the box becomes the visible block and stays fully inside the image.",
            "Finalize → Download final image to bake the branding in. Original, Raw 8K and the Community post stay unbranded (see the demo above).",
          ].map((line, index) => (
            <li
              key={index}
              className="flex gap-2 rounded-xl border border-orange-500/15 bg-black/25 p-2.5 text-[12px] leading-relaxed text-orange-50/85"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 font-display text-[10px] font-bold text-black">
                {index + 1}
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </div>

      <Callout className="mt-3.5" icon="stamp" tone="orange">
        <strong className="font-semibold text-orange-100">Your branding is remembered.</strong>{" "}
        Signed-in text, logo and style are saved to your profile when you finalize or download and
        prefilled next time; uploaded SVG logos (max 512 KB) are stored too. Branding appears in the
        Finalize preview and Download final image; it is stripped from the Community's final
        edit. The preview is downscaled for speed, but the downloaded PNG uses the same layout from
        the full-resolution 8K master.
      </Callout>
    </Chapter>
  );
}

/* ──────────────────────────────── download ─────────────────────────────── */

function DownloadSection({ number, config }) {
  const days = config.historyRetentionDays;
  return (
    <Chapter
      id="download"
      number={number}
      title={LETTERS.download.title}
      lead={LETTERS.download.intro}
    >
      <div className="flex flex-wrap gap-2">
        <DemoJump demoId="download-history">Watch: Finalize, then download</DemoJump>
        <QuietJump href="#controls-history" icon={<FileText className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />}>
          My photos controls
        </QuietJump>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-border/70">
        <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 bg-white/[0.035] px-3.5 py-2 font-display text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:grid">
          <span>If you want…</span>
          <span>Use this button</span>
        </div>
        {[
          ["Your final image — crop, tilt, rotate, zoom, Size target and branding (when on)", "Edit & finalize → Finalize → Download final image"],
          ["The clean, unedited 8K result", "Edit & finalize → Finalize → Raw 8K (or a Community viewer → Raw 8K)"],
          ["Your full-resolution source photo (EXIF/GPS stripped, orientation applied)", "Edit & finalize → Finalize → Original (or a Community viewer → Original)"],
          ["The creator's finalized edit without branding, from the Community", "Community viewer → Final edit"],
          ["The free-trial watermarked 8K (no editor or Finalize)", "Result or My photos → Download watermarked 8K"],
        ].map(([want, use], index) => (
          <div
            key={want}
            className={cn(
              "grid grid-cols-1 gap-0.5 px-3.5 py-2.5 text-[12px] leading-relaxed sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:gap-4",
              index > 0 && "border-t border-border/60",
              index % 2 === 1 ? "bg-white/[0.015]" : ""
            )}
          >
            <span className="font-medium text-foreground">{want}</span>
            <span className="text-muted-foreground">
              <span className="mr-1.5 font-display text-[8.5px] font-semibold uppercase tracking-[0.14em] text-orange-400 sm:hidden">
                Use:
              </span>
              {use}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
        {DOWNLOAD_GUIDE.map((item) => (
          <div key={item.title} className="rounded-2xl border border-border/70 bg-black/30 p-3">
            <h3 className="flex items-start gap-2 font-display text-[13px] font-bold text-white">
              <Download className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
              {item.title}
            </h3>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{item.text}</p>
          </div>
        ))}
      </div>

      <Callout className="mt-3.5" icon="clock" tone="orange">
        <strong className="font-semibold text-orange-100">
          The {days}-day clock starts when the render succeeds.
        </strong>{" "}
        After {days} days the paid/admin original, Raw 8K and saved edit recipe are deleted
        automatically and the My photos card reads “Expired”. Community posts you shared are kept
        permanently, and their download counts and use notes stay under Community → Your Community
        posts.
      </Callout>
    </Chapter>
  );
}

/* ──────────────────────────────── gallery ──────────────────────────────── */

function GallerySection({ number }) {
  return (
    <Chapter
      id="gallery"
      number={number}
      title={LETTERS.gallery.title}
      lead={GALLERY_GUIDE.intro}
    >
      <div className="flex flex-wrap gap-2">
        <DemoJump demoId="gallery-desktop">Watch: final edits &amp; three downloads</DemoJump>
        <DemoJump demoId="submit-gallery">Watch: share &amp; update a post</DemoJump>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-10 rounded-full border-border/80 bg-black/30 px-3 font-display text-[11px] font-semibold"
          onClick={() => navigate("/showcase")}
        >
          Open the Community
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>

      <ol className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2.5 md:grid-cols-2">
        {GALLERY_GUIDE.watch.map((item, index) => (
          <li key={item.title} className="flex gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-orange-500/40 bg-orange-500/10 font-display text-[10px] font-bold tabular-nums text-orange-300">
              {index + 1}
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-[13px] font-bold text-white">{item.title}</h3>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{item.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-4 rounded-2xl border border-orange-500/25 bg-orange-500/[0.035] p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-white sm:text-base">
            <Sparkles className="h-4 w-4 text-orange-400" aria-hidden="true" />
            Sharing your photo with the Community — and earning credits
          </h3>
          <span className="rounded-full border border-orange-500/30 bg-black/30 px-2 py-0.5 font-display text-[9px] font-semibold text-orange-300">
            0.25 Community credit per approved post
          </span>
        </div>
        <ol className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[
            "Finish a paid (or admin) enhancement — free-trial results are not eligible.",
            "Choose Edit & finalize, make your edits, then press Finalize while the files are within their 14-day window.",
            "Choose Share with Community — or Update Community post when the photo is already shared.",
            "Read the consent note: the original, raw 8K and final edit (without branding) become public permanently. Tick the box, then optionally add a display name (shown as “Photo by your name”) and caption.",
            "Submit. An admin reviews it; the post then shows “pending review”, then “published”. Customer updates go back to review and are hidden until approved.",
            "Once approved, a non-admin post earns 0.25 Community credit; 4 credits add 1 token automatically. The post shows your finalized edit with branding stripped, alongside Original and Raw 8K. Updates don't earn extra credit.",
          ].map((line, index) => (
            <li
              key={index}
              className="flex gap-2 rounded-xl border border-orange-500/15 bg-black/25 p-2.5 text-[12px] leading-relaxed text-orange-50/85"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 font-display text-[10px] font-bold text-black">
                {index + 1}
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-3.5 rounded-2xl border border-border/70 bg-black/30 p-3 sm:p-4">
        <h3 className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-white sm:text-base">
          <ShieldCheck className="h-4 w-4 text-orange-400" aria-hidden="true" />
          Rights, privacy and removal
        </h3>
        <ul className="mt-2 space-y-1.5">
          {GALLERY_GUIDE.rights.map((line, index) => (
            <li key={index} className="flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
          {[
            ["/terms", "Terms of Service"],
            ["/privacy", "Privacy Policy"],
            ["/report-abuse", "Report abuse"],
            ["/contact", "Ask for a removal"],
          ].map(([href, label]) => (
            <InlineLink
              key={href}
              href={href}
              onClick={(event) => {
                event.preventDefault();
                navigate(href);
              }}
            >
              {label}
            </InlineLink>
          ))}
        </div>
      </div>
    </Chapter>
  );
}

/* ───────────────────────────────── mobile ──────────────────────────────── */

function MobileSection({ number }) {
  return (
    <Chapter
      id="mobile"
      number={number}
      title={LETTERS.mobile.title}
      lead={MOBILE_GUIDE.intro}
    >
      <div className="flex flex-wrap gap-2">
        <DemoJump demoId="mobile-editor">Watch: the phone editor (touch)</DemoJump>
        <QuietJump href="#controls-adjust" icon={<FileText className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />}>
          Touch controls in the reference
        </QuietJump>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2 rounded-2xl border border-orange-500/30 bg-orange-500/[0.06] px-3.5 py-3 text-[12px] leading-relaxed text-orange-50/90">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-[0.12em] text-black">
          <Smartphone className="h-3 w-3" aria-hidden="true" />
          Touch rule
        </span>
        <span>
          Sliders are <strong className="font-semibold">locked red by default</strong> and show the
          hint <strong className="font-semibold">“Locked — tap twice to adjust”</strong>. The first
          tap changes nothing and shows the corner toast{" "}
          <strong className="font-semibold">“Press one more time to unlock”</strong>. Press again to
          unlock (“Drag to adjust now”), drag to set the value, then lift your finger to re-lock. A
          scroll started on a locked slider scrolls the page. Mouse and keyboard on desktop are
          never locked.
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
        {MOBILE_GUIDE.items.map((item, index) => (
          <div key={item.title} className="rounded-2xl border border-border/70 bg-black/30 p-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/10 font-display text-[10px] font-bold tabular-nums text-orange-300">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="font-display text-[13px] font-bold text-white">{item.title}</h3>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{item.text}</p>
          </div>
        ))}
      </div>
    </Chapter>
  );
}

/* ──────────────────────────────── pricing ──────────────────────────────── */

function PricingSection({ number, config, signedIn }) {
  const notes = pricingNotes(config);
  const packs = config.tokenPacks || [];
  return (
    <Chapter
      id="pricing"
      number={number}
      title={LETTERS.pricing.title}
      lead={LETTERS.pricing.intro}
    >
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {notes.map((note) => (
          <div key={note.title} className="rounded-2xl border border-border/70 bg-black/30 p-3">
            <h3 className="flex items-center gap-2 font-display text-[13px] font-bold text-white">
              <CreditCard className="h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
              {note.title}
            </h3>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{note.text}</p>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
            Prepaid token packs
          </h3>
          <p className="text-[10.5px] text-muted-foreground">
            {packs.length ? `${packs.length} packs · ` : ""}one-off purchases · tokens never expire
          </p>
        </div>
        <div
          className="mt-2.5 overflow-x-auto rounded-2xl border border-border/70"
          role="region"
          aria-label="Token pack prices"
          tabIndex={0}
        >
          <table className="w-full min-w-[520px] border-collapse text-left">
            <thead>
              <tr className="bg-white/[0.035] font-display text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
                <th scope="col" className="px-3.5 py-2 font-semibold">Pack</th>
                <th scope="col" className="px-3.5 py-2 font-semibold">Price</th>
                <th scope="col" className="px-3.5 py-2 font-semibold">Tokens</th>
                <th scope="col" className="px-3.5 py-2 font-semibold">≈ Per image</th>
                <th scope="col" className="px-3.5 py-2 font-semibold">Deal</th>
              </tr>
            </thead>
            <tbody>
              {packs.map((pack) => {
                const perImage = Number(pack.amount_usd) / Math.max(1, Number(pack.tokens));
                return (
                  <tr key={pack.id} className="border-t border-border/60 text-[12px]">
                    <th scope="row" className="px-3.5 py-2.5 font-display font-semibold text-foreground">
                      {pack.label || "Top-up"}
                    </th>
                    <td className="px-3.5 py-2.5 font-display tabular-nums text-white">
                      ${pack.amount_usd}
                    </td>
                    <td className="px-3.5 py-2.5 tabular-nums text-muted-foreground">
                      {Number(pack.tokens).toLocaleString()} tokens
                    </td>
                    <td className="px-3.5 py-2.5 tabular-nums text-muted-foreground">
                      ${perImage.toFixed(perImage < 0.1 ? 3 : 2)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {pack.badge ? (
                        <span className="inline-flex items-center rounded-full border border-orange-500/35 bg-orange-500/10 px-2 py-0.5 text-[9.5px] font-medium text-orange-300">
                          {pack.badge}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/40">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            className="min-h-10 rounded-full px-4"
            onClick={() => navigate("/account?tab=tokens")}
          >
            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            Tokens &amp; billing
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-10 rounded-full px-4"
            onClick={() => navigate(signedIn ? "/landing#pricing" : "/#pricing")}
          >
            See full pricing
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <span className="text-[11px] text-muted-foreground">
            Live prices on the{" "}
            <InlineLink
              href={signedIn ? "/landing#pricing" : "/#pricing"}
              onClick={(event) => {
                event.preventDefault();
                navigate(signedIn ? "/landing#pricing" : "/#pricing");
              }}
            >
              Pricing section
            </InlineLink>{" "}
            and in Account → Tokens &amp; billing are authoritative; this table shows the current
            packs.
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
        <span className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
          Quick links
        </span>
        {[
          ["/history", "My photos"],
          ["/account", "Account"],
          ["/account?tab=tokens", "Tokens & billing"],
        ].map(([href, label]) => (
          <InlineLink
            key={href}
            href={href}
            onClick={(event) => {
              event.preventDefault();
              navigate(href);
            }}
          >
            {label}
          </InlineLink>
        ))}
      </div>

      <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
        A question about tokens, billing or a charge that looks wrong? Use{" "}
        <InlineLink
          href="/contact"
          onClick={(event) => {
            event.preventDefault();
            navigate("/contact");
          }}
        >
          Contact support
        </InlineLink>{" "}
        with your account email — and read the{" "}
        <InlineLink
          href="/refunds"
          onClick={(event) => {
            event.preventDefault();
            navigate("/refunds");
          }}
        >
          Refund Policy
        </InlineLink>
        .
      </p>
    </Chapter>
  );
}

/* ─────────────────────────────── final CTA ─────────────────────────────── */

function CtaBand({ config, signedIn }) {
  return (
    <section aria-labelledby="help-cta-heading" className="relative overflow-hidden border-t border-white/[0.06]">
      <div aria-hidden="true" className="help-hero-glow pointer-events-none absolute inset-0 -z-10 opacity-80" />
      <div className="mx-auto w-full max-w-[1280px] px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
        <div className="overflow-hidden rounded-3xl border border-orange-500/25 bg-[#0b0b0d]/90 p-3.5 sm:p-6 lg:p-8">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-10">
            <div>
              <p className="font-display text-[10px] font-semibold uppercase tracking-[0.2em] text-orange-400">
                Still stuck?
              </p>
              <h2
                id="help-cta-heading"
                className="mt-1.5 font-display text-xl font-bold tracking-tight text-white sm:text-2xl"
              >
                We&apos;re humans. Ask us anything.
              </h2>
              <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed text-muted-foreground">
                If a button is not doing what this guide says, or you need a hand with billing, a
                submission or your data, send a message with your account email and the approximate
                time. Reports about Community content go through Report abuse.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="lg"
                  className="h-11 rounded-full px-5 font-display text-sm font-semibold"
                  onClick={() => navigate("/contact")}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  Contact support
                </Button>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="h-11 rounded-full border-border/90 bg-black/30 px-5 font-display text-sm font-semibold"
                  onClick={() => navigate("/report-abuse")}
                >
                  Report abuse
                </Button>
                <a
                  href="/help/8image-help-guide.txt"
                  download
                  className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-orange-300 hover:decoration-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Written guide (.txt)
                </a>
              </div>
              <p className="mt-3 text-[10.5px] leading-relaxed text-muted-foreground/70">
                This guide describes the current editor and is updated when features change. Demo
                clips are recorded against a local mocked backend with sample data and show the real
                interface.
              </p>
            </div>
            <nav
              aria-label="Policies and help links"
              className="flex flex-wrap content-start gap-x-1 gap-y-0.5 sm:gap-x-2"
            >
              {SUPPORT_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(link.href);
                  }}
                  className="help-chip inline-flex min-h-9 items-center rounded-lg border border-border/50 bg-black/25 px-2.5 font-display text-[11.5px] font-medium text-foreground transition-colors hover:border-orange-500/45 hover:bg-orange-500/[0.06] hover:text-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>
        </div>
        <p className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center font-display text-[10px] text-muted-foreground/60">
          <span>8image Help &amp; tutorials</span>
          <span aria-hidden="true">·</span>
          <span>Updated {HELP_UPDATED}</span>
          <span aria-hidden="true">·</span>
          <span>
            {signedIn
              ? `Signed in · files kept ${config.historyRetentionDays} days`
              : `Free trial: up to ${config.freeGenerations} watermarked images`}
          </span>
          <span aria-hidden="true">·</span>
          <a
            href="#top"
            className="underline-offset-4 hover:text-orange-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
          >
            Back to top ↑
          </a>
        </p>
      </div>
    </section>
  );
}

/* ───────────────────────────────── page ────────────────────────────────── */

export default function HelpPage({ auth, signedIn = false }) {
  const manifest = useHelpManifest();
  const config = useSupportedConfig(auth);

  const tocItems = useMemo(
    () =>
      TOC.map((item) => {
        if (item.id === "demos") {
          return {
            ...item,
            children: DEMOS.map((demo) => ({
              id: `demo-${demo.id}`,
              label: DEMO_TOC_LABEL[demo.id] || demo.title,
            })),
          };
        }
        if (item.id === "editor") {
          return {
            ...item,
            children: EDITOR_TABS.map((tab) => ({
              id: `tab-${tab.id}`,
              label: tab.label,
            })),
          };
        }
        return item;
      }),
    []
  );

  const scrollIds = useMemo(
    () => tocItems.flatMap((item) => [item.id, ...(item.children || []).map((child) => child.id)]),
    [tocItems]
  );
  const active = useActiveSection(scrollIds);

  // Deep links like /help#branding or /help#demo-mobile-editor: the page is
  // rendered client-side after the server shell, so scroll once it exists.
  useEffect(() => {
    const raw = window.location.hash.slice(1);
    if (!raw) return undefined;
    const id = decodeURIComponent(raw);
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ block: "start", behavior: "auto" });
    }, 220);
    return () => window.clearTimeout(timer);
  }, []);

  const activeTop = useMemo(() => {
    const owner = tocItems.find(
      (item) => item.id === active || (item.children || []).some((child) => child.id === active)
    );
    return owner?.id || active;
  }, [active, tocItems]);

  const groups = useMemo(() => controlGroups(config), [config]);
  const controlCount = useMemo(
    () => groups.reduce((sum, group) => sum + group.rows.length, 0),
    [groups]
  );
  const faqs = useMemo(() => faqGroups(config), [config]);
  const faqCount = useMemo(
    () => faqs.reduce((sum, group) => sum + group.items.length, 0),
    [faqs]
  );

  const number = (id) => String(TOC.findIndex((item) => item.id === id) + 1).padStart(2, "0");

  return (
    <div id="top" className="help-page min-h-[60vh]">
      <Hero
        signedIn={signedIn}
        onStart={() => navigate(signedIn ? "/" : "/signup")}
        onGallery={() => navigate("/showcase")}
        manifest={manifest}
      />
      <QuickTaskStrip />

      <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* Phone / tablet: sticky horizontal jump bar under the public header. */}
        <div className="help-no-print sticky top-14 z-30 -mx-4 border-b border-white/[0.07] bg-black/85 backdrop-blur-xl sm:top-16 sm:-mx-6 lg:hidden">
          <nav
            aria-label="On this page"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6"
          >
            {tocItems.map((item) => {
              const isCurrent = activeTop === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  aria-current={isCurrent ? "location" : undefined}
                  data-active={isCurrent ? "true" : "false"}
                  className={cn(
                    "help-chip inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 font-display text-[11px] font-medium",
                    isCurrent
                      ? "border-orange-500/60 bg-orange-500/15 text-orange-200"
                      : "border-border/70 bg-black/40 text-muted-foreground hover:text-white"
                  )}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>

        <div className="grid grid-cols-1 gap-8 pb-10 pt-7 sm:pb-12 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:pt-10 xl:grid-cols-[232px_minmax(0,1fr)] xl:gap-14">
          <aside className="help-no-print hidden lg:block">
            <div className="help-toc-scroll sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6 pr-1">
              <nav aria-label="On this page">
                <p className="flex items-center gap-2 px-2 pb-2 pt-1 font-display text-[10px] font-semibold uppercase tracking-[0.2em] text-orange-400">
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  On this page
                </p>
                <ContentsList items={tocItems} active={active} />
              </nav>
              <SidebarCard />
            </div>
          </aside>

          <main id="help-content" className="min-w-0">
            <div className="space-y-8 sm:space-y-10">
              <QuickStartSection config={config} signedIn={signedIn} number={number("quick-start")} />
              <DemoLibrary manifest={manifest} number={number("demos")} />
              <EnhanceSection config={config} number={number("enhance")} />
              <EditorSection number={number("editor")} />
              <BrandingSection number={number("branding")} />
              <DownloadSection number={number("download")} config={config} />
              <GallerySection number={number("gallery")} />
              <MobileSection number={number("mobile")} />
              <PricingSection number={number("pricing")} config={config} signedIn={signedIn} />
              <Chapter
                id="reference"
                number={number("reference")}
                title={LETTERS.reference.title}
                lead={LETTERS.reference.intro}
              >
                <p className="-mt-1 mb-3 inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border/70 bg-black/30 px-3 py-1.5 font-display text-[10px] font-medium text-muted-foreground">
                  <FileText className="h-3 w-3 text-orange-400" aria-hidden="true" />
                  {controlCount} controls · {groups.length} collapsible groups · searchable &amp;
                  filterable
                </p>
                <HelpControlReference groups={groups} />
              </Chapter>
              <Chapter
                id="troubleshooting"
                number={number("troubleshooting")}
                title={LETTERS.troubleshooting.title}
                lead={LETTERS.troubleshooting.intro}
              >
                <HelpFaq groups={faqs} />
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-black/30 p-3 text-[12px] leading-relaxed text-muted-foreground">
                  <LifeBuoy className="h-4 w-4 shrink-0 text-orange-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    Didn&apos;t find it?{" "}
                    <InlineLink
                      href="/contact"
                      onClick={(event) => {
                        event.preventDefault();
                        navigate("/contact");
                      }}
                    >
                      Contact support
                    </InlineLink>{" "}
                    — include your account email and what you were doing.
                  </span>
                  <span className="font-display text-[10px] tabular-nums text-muted-foreground/60">
                    {faqCount} answers
                  </span>
                </div>
              </Chapter>
            </div>
          </main>
        </div>
      </div>

      <CtaBand config={config} signedIn={signedIn} />
    </div>
  );
}
