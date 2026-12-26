import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Sparkles,
  Upload,
  Download,
  Crop,
  ShieldCheck,
  Clock,
  Infinity as InfinityIcon,
  Zap,
  Gift,
  Lock,
  MoveHorizontal,
  Camera,
  Layers,
  ChevronDown,
} from "lucide-react";
import { PublicHeader, Footer } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { navigate } from "@/lib/api";
import { formatUnitPrice } from "@/lib/editor";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const SAMPLES = [
  {
    id: "street",
    label: "City street",
    note: "Recovered contrast, cleaner color and sharper detail in the shadows.",
    before: "/samples/street-before.jpg",
    after: "/samples/street-after.jpg",
  },
  {
    id: "mountain",
    label: "Alpine sunrise",
    note: "Richer tonal separation between the peaks, clouds and warm sky.",
    before: "/samples/mountain-before.jpg",
    after: "/samples/mountain-after.jpg",
  },
  {
    id: "coffee",
    label: "Coffee with friends",
    note: "More natural warmth and texture while every hand stays exactly in place.",
    before: "/samples/coffee-before.jpg",
    after: "/samples/coffee-after.jpg",
  },
];

const FALLBACK_PACKS = [
  { id: "pack_1", label: "Trial", amount_usd: 1, tokens: 2, unit_price_usd: 0.5, savings_pct: 0, badge: null },
  { id: "pack_5", label: "Starter", amount_usd: 5, tokens: 15, unit_price_usd: 0.3333, savings_pct: 33, badge: null },
  { id: "pack_10", label: "Creator", amount_usd: 10, tokens: 40, unit_price_usd: 0.25, savings_pct: 50, badge: null },
  { id: "pack_20", label: "Growth", amount_usd: 20, tokens: 90, unit_price_usd: 0.2222, savings_pct: 56, badge: null },
  { id: "pack_50", label: "Pro", amount_usd: 50, tokens: 250, unit_price_usd: 0.2, savings_pct: 60, badge: "Most popular" },
  { id: "pack_200", label: "Studio", amount_usd: 200, tokens: 1200, unit_price_usd: 0.1667, savings_pct: 67, badge: "Lowest per image" },
];

const STEPS = [
  {
    icon: Upload,
    title: "Upload any photo",
    body: "A phone snap, a screenshot crop, a photo from your camera roll — JPEG, PNG, WebP, HEIC up to 50 MB.",
  },
  {
    icon: Sparkles,
    title: "Nano Banana 3 rebuilds it",
    body: "Lighting, color, clarity and texture are rebalanced like a full-frame camera shot. Faces and objects stay untouched.",
  },
  {
    icon: Download,
    title: "Crop and download 8K",
    body: "Rotate and crop for Instagram, YouTube, Shorts or print, then save an 8K PNG (free trial results carry a watermark). Results stay in History for 14 days.",
  },
];

const FEATURES = [
  {
    icon: Camera,
    title: "Nothing moved or replaced",
    body: "The prompt is locked to global enhancement only — same face, same objects, same composition. No generative rearranging.",
  },
  {
    icon: InfinityIcon,
    title: "True 8K PNG output",
    body: "Full-resolution results, not compressed previews. Clean paid downloads carry no watermark.",
  },
  {
    icon: Crop,
    title: "Crop for every platform",
    body: "One-click presets for Instagram, YouTube, Shorts, stories and more — with rotation and saved edit recipes.",
  },
  {
    icon: Zap,
    title: "Pay per image, not per month",
    body: "No subscription or lock-in. Prepaid token packs never expire, and failed generations are refunded automatically.",
  },
  {
    icon: Clock,
    title: "History for 14 days",
    body: "Revisit results, re-crop and download again from any device. Preview thumbnails load instantly.",
  },
  {
    icon: ShieldCheck,
    title: "Private by design",
    body: "We never keep your full-resolution uploads or results. Only small previews and edit recipes stay in our database.",
  },
];

const FAQS = [
  {
    q: "What does 8image do?",
    a: "8image enhances a photo you upload with Nano Banana 3 so it looks like it was shot on a high-end full-frame camera, then delivers a true 8K PNG. Faces, objects and composition stay the same.",
  },
  {
    q: "How much does it cost?",
    a: "You get 2 free enhancements to start, with no credit card required. After that, each successful image costs 1 token. Prepaid packs start at $1 for 2 images, with lower per-image prices in larger packs. There is no subscription.",
  },
  {
    q: "Do the free trial images have a watermark?",
    a: "Yes. Free trial results include an 8thfloorhq watermark. Paid generations default to clean, unwatermarked 8K PNGs.",
  },
  {
    q: "Is the free trial limited?",
    a: "Yes. Free trial enhancements are limited per account, device and network to prevent abuse. If the free trial isn't available for your account, you can still enhance images from $1. Contact support if you think this is a mistake.",
  },
  {
    q: "What resolution and file format do I get?",
    a: "Paid generations are delivered as 8K PNG files. You can crop and rotate them for Instagram, YouTube, Shorts, stories and other formats before downloading.",
  },
  {
    q: "Will 8image change my face or the scene?",
    a: "No. The enhancement prompt is constrained to lighting, color, clarity and texture while preserving identity, objects, text and composition. AI output can still be imperfect, so always check your result before using it.",
  },
  {
    q: "How long are my images kept?",
    a: "Full-resolution images are hosted by Kie.ai for 14 days; 8image stores only small preview thumbnails and your crop recipes. Download anything you want to keep within 14 days.",
  },
  {
    q: "Is 8image private?",
    a: "8image never stores your full-resolution uploads or results. Files are sent to Kie.ai for processing, and we use first-party, cookie-less analytics. Read the Privacy Policy for details.",
  },
];

function BeforeAfter({ sample, position, onPosition }) {
  const clamp = Math.max(0, Math.min(100, position));
  return (
    <div className="group relative aspect-[4/3] w-full select-none overflow-hidden rounded-2xl border border-border bg-black shadow-[0_30px_80px_rgba(0,0,0,0.55)]">
      <img
        src={sample.after}
        alt={`After 8image enhancement: ${sample.label}`}
        width={1600}
        height={1067}
        draggable={false}
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - clamp}% 0 0)` }}
      >
        <img
          src={sample.before}
          alt={`Before: ${sample.label}`}
          width={1600}
          height={1067}
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
      </div>
      <div
        className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white shadow-[0_0_18px_rgba(0,0,0,0.65)]"
        style={{ left: `${clamp}%` }}
      />
      <div
        className="pointer-events-none absolute z-20 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-white text-black shadow-xl"
        style={{ left: `${clamp}%`, top: "50%" }}
      >
        <MoveHorizontal className="h-4 w-4" />
      </div>
      <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
        Before
      </span>
      <span className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-black">
        After 8K
      </span>
      <input
        type="range"
        min="0"
        max="100"
        step="0.1"
        value={clamp}
        onChange={(e) => onPosition(Number(e.target.value))}
        aria-label={`Reveal before and after for ${sample.label}`}
        className="absolute inset-0 z-30 h-full w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
}

export default function LandingPage({ auth }) {
  const [sampleId, setSampleId] = useState("street");
  const [position, setPosition] = useState(52);
  const [openFaq, setOpenFaq] = useState(0);
  const trackedPricing = useRef(false);
  const sample = SAMPLES.find((s) => s.id === sampleId) || SAMPLES[0];

  const packs = [...(auth?.tokenPacks?.length ? auth.tokenPacks : FALLBACK_PACKS)].sort(
    (a, b) => a.amount_usd - b.amount_usd
  );
  const freeCount = auth?.freeGenerations ?? 2;
  const bestNumeric = Math.min(
    ...packs.map((p) => Number(p.unit_price_usd) || Infinity)
  );
  const bestPrice = formatUnitPrice(auth?.bestUnitPriceUsd || bestNumeric);
  const entryPack = packs[0];
  const popularPack =
    packs.find((p) => p.badge === "Most popular") || packs[Math.floor(packs.length / 2)] || entryPack;

  useEffect(() => {
    if (window.location.hash) {
      const id = window.location.hash.slice(1);
      const timer = setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, []);

  const goSignup = (location) => {
    track("cta_click", { path: "/", meta: { location, label: "start_free" } });
    navigate("/signup");
  };

  const goPricing = (pack) => {
    track("cta_click", {
      path: "/",
      meta: { location: "pricing", label: "choose_pack", pack_id: pack?.id || "" },
    });
    try {
      if (pack?.id) window.sessionStorage.setItem("8image_intent_pack", pack.id);
    } catch {
      // Ignore storage errors.
    }
    navigate(pack?.id ? `/signup?pack=${encodeURIComponent(pack.id)}` : "/signup");
  };

  const scrollToPricing = () => {
    document.getElementById("pricing")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute left-1/2 top-[-20rem] h-[38rem] w-[38rem] -translate-x-1/2 rounded-full bg-orange-500/15 blur-[130px]" />
        <div className="absolute right-[-12rem] top-[42rem] h-[32rem] w-[32rem] rounded-full bg-orange-600/10 blur-[140px]" />
        <div
          className="absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
            maskImage: "radial-gradient(ellipse at 50% 10%, black, transparent 68%)",
            WebkitMaskImage: "radial-gradient(ellipse at 50% 10%, black, transparent 68%)",
          }}
        />
      </div>

      <PublicHeader showAnchors />

      <main>
        {/* ── Hero ─────────────────────────────────────────────── */}
        <section id="samples" className="scroll-mt-20">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12 lg:pb-20 lg:pt-20">
            <div>
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-orange-500/25 bg-orange-500/10 px-3 py-1 font-display text-[10px] uppercase tracking-[0.2em] text-orange-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
                Nano Banana 3 · True 8K PNG
              </div>
              <h1 className="font-display text-4xl font-bold leading-[1.04] tracking-tight text-white sm:text-5xl xl:text-[3.6rem]">
                Your phone photos,
                <br />
                rebuilt at <span className="text-orange-500">8K.</span>
              </h1>
              <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted-foreground sm:text-base">
                Upload an everyday shot and get DSLR-quality lighting, color and detail —
                with every face, object and detail exactly where you left it. Clean 8K PNG
                downloads on paid packs, no subscription.
              </p>

              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  size="lg"
                  onClick={() => goSignup("hero")}
                  className="h-12 rounded-xl px-6 text-sm shadow-[0_0_35px_rgba(249,115,22,0.25)]"
                >
                  Try {freeCount} free enhancements
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => {
                    track("pricing_view", { path: "/", meta: { location: "hero" } });
                    scrollToPricing();
                  }}
                  className="h-12 rounded-xl px-6 text-sm"
                >
                  See pricing
                </Button>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                No credit card required · {freeCount} free images · then{" "}
                <span className="text-foreground">1 token per image</span> · free trial images are
                watermarked and limited per account, device and network
              </p>

              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
                {[
                  "Faces and composition preserved",
                  "True 8K PNG downloads",
                  "Usually ready in 1–2 minutes",
                ].map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-orange-400" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <BeforeAfter sample={sample} position={position} onPosition={setPosition} />
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="flex gap-2">
                  {SAMPLES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSampleId(item.id);
                        setPosition(52);
                      }}
                      aria-label={`Show ${item.label} before and after`}
                      aria-pressed={sampleId === item.id}
                      className={cn(
                        "relative h-12 w-16 overflow-hidden rounded-lg border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60",
                        sampleId === item.id
                          ? "border-orange-500 ring-2 ring-orange-500/30"
                          : "border-border opacity-60 hover:opacity-100"
                      )}
                    >
                      <img
                        src={item.after}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
                <p className="flex items-center gap-1.5 text-right text-[11px] text-muted-foreground">
                  <MoveHorizontal className="h-3.5 w-3.5 text-orange-400" />
                  Drag the slider to compare
                </p>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground/80">
                {sample.note} Real 8image output from Unsplash source photos; drag the handle
                to reveal the original.
              </p>
            </div>
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────────── */}
        <section className="border-y border-border/50 bg-card/25">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
            <div className="mx-auto max-w-2xl text-center">
              <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                How it works
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                From camera roll to 8K in three steps
              </h2>
            </div>
            <div className="mt-9 grid gap-4 md:grid-cols-3">
              {STEPS.map((step, index) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.title}
                    className="rounded-2xl border border-border/70 bg-black/40 p-5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="font-display text-xs font-semibold text-muted-foreground/60">
                        0{index + 1}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-base font-semibold text-white">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                      {step.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── Features ─────────────────────────────────────────── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
          <div className="max-w-2xl">
            <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
              Why 8image
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Enhancement, not reinvention
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              A better camera look without changing what is in your photo. Built for people
              who want the shot they took — just at its best.
            </p>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="rounded-2xl border border-border/70 bg-card/40 p-5 transition-colors hover:border-orange-500/30"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
                    <Icon className="h-4 w-4" />
                  </span>
                  <h3 className="mt-3.5 font-display text-sm font-semibold text-white">
                    {feature.title}
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                    {feature.body}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Pricing ──────────────────────────────────────────── */}
        <section id="pricing" className="scroll-mt-20 border-y border-border/50 bg-card/25">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
            <div className="mx-auto max-w-2xl text-center">
              <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                Simple pricing
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Start free. Then pay only for what you use.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {freeCount} free enhancements to try it, no card required. After that, one
                token per successful 8K image. Prepaid packs never expire — bigger packs cost
                less per image, down to{" "}
                <span className="font-medium text-foreground">{bestPrice}</span> per image.
                Free trial images are watermarked and limited per account, device and network.
              </p>
            </div>

            <div className="mt-9 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {packs.map((pack) => {
                const isPopular = pack.id === popularPack?.id;
                const isBest = pack.unit_price_usd <= bestNumeric + 0.0001 && packs.length > 2;
                const badge =
                  pack.badge || (isPopular ? "Most popular" : isBest ? "Best value" : null);
                return (
                  <div
                    key={pack.id}
                    className={cn(
                      "relative flex flex-col rounded-2xl border bg-black/40 p-4",
                      isPopular
                        ? "border-orange-500/60 shadow-[0_0_38px_rgba(249,115,22,0.12)]"
                        : isBest
                        ? "border-orange-500/40"
                        : "border-border/80"
                    )}
                  >
                    {badge && (
                      <span
                        className={cn(
                          "absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider",
                          isPopular
                            ? "bg-orange-500 text-black"
                            : "border border-orange-500/40 bg-[#1a0f06] text-orange-300"
                        )}
                      >
                        {badge}
                      </span>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                        {pack.label}
                      </span>
                      {isPopular && <Sparkles className="h-3.5 w-3.5 text-orange-400" />}
                    </div>
                    <p className="mt-2 font-display text-3xl font-bold leading-none text-white">
                      ${pack.amount_usd}
                    </p>
                    <p className="mt-2.5 font-display text-sm font-semibold text-orange-400">
                      {Number(pack.tokens).toLocaleString()} tokens
                    </p>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      <span className="font-display font-medium text-foreground">
                        {formatUnitPrice(pack.unit_price_usd)}
                      </span>{" "}
                      per image
                      {pack.savings_pct > 0 ? ` · save ${pack.savings_pct}%` : ""}
                    </p>
                    <div className="mt-auto pt-4">
                      <Button
                        type="button"
                        variant={isPopular ? "default" : "outline"}
                        size="sm"
                        className="w-full"
                        onClick={() => goPricing(pack)}
                      >
                        Choose {pack.label}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Gift className="h-3.5 w-3.5 text-orange-400" />
                {freeCount} free images first
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-orange-400" />
                One-time payment · no subscription
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-orange-400" />
                Secure checkout by Stripe
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-orange-400" />
                Failed generations refunded automatically
              </span>
            </div>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground/70">
              Prices in USD. Applicable sales tax or VAT may be added at checkout. Tokens
              never expire and are consumed only for successful generations.{" "}
              <button
                type="button"
                onClick={() => navigate("/refunds")}
                className="text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
              >
                Refund policy
              </button>
            </p>
          </div>
        </section>

        {/* ── FAQ ──────────────────────────────────────────────── */}
        <section id="faq" className="scroll-mt-20">
          <div className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6 sm:py-16">
            <div className="text-center">
              <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                FAQ
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Questions, answered
              </h2>
            </div>
            <div className="mt-7 space-y-2.5">
              {FAQS.map((item, index) => {
                const open = openFaq === index;
                return (
                  <div
                    key={item.q}
                    className={cn(
                      "rounded-xl border bg-card/40 transition-colors",
                      open ? "border-orange-500/35" : "border-border/70"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOpenFaq(open ? -1 : index);
                        if (!open) {
                          track("faq_open", { path: "/", meta: { index, question: item.q } });
                        }
                      }}
                      aria-expanded={open}
                      className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
                    >
                      <span className="font-display text-sm font-medium text-white">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                          open && "rotate-180 text-orange-400"
                        )}
                      />
                    </button>
                    {open && (
                      <p className="px-4 pb-4 text-[13px] leading-relaxed text-muted-foreground">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-5 text-center text-xs text-muted-foreground">
              Still have a question?{" "}
              <button
                type="button"
                onClick={() => {
                  track("contact_click", { path: "/", meta: { location: "faq" } });
                  navigate("/contact");
                }}
                className="text-orange-400 underline-offset-4 hover:underline"
              >
                Contact support
              </button>
            </p>
          </div>
        </section>

        {/* ── Final CTA ────────────────────────────────────────── */}
        <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6 sm:pb-20">
          <div className="relative overflow-hidden rounded-3xl border border-orange-500/25 bg-gradient-to-br from-orange-500/[0.12] via-card/70 to-black px-6 py-10 text-center sm:px-10 sm:py-12">
            <div className="pointer-events-none absolute left-1/2 top-0 h-40 w-72 -translate-x-1/2 rounded-full bg-orange-500/20 blur-3xl" />
            <h2 className="relative font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Your next photo could look like this.
            </h2>
            <p className="relative mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
              Upload a shot and see the difference in about a minute. Start with{" "}
              {freeCount} free watermarked enhancements — no card, no subscription.
            </p>
            <div className="relative mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
              <Button
                type="button"
                size="lg"
                onClick={() => goSignup("footer")}
                className="h-12 rounded-xl px-6 text-sm"
              >
                Start free
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={() => navigate("/login")}
                className="h-12 rounded-xl px-6 text-sm"
              >
                Already have an account? Sign in
              </Button>
            </div>
            <p className="relative mt-4 text-[11px] text-muted-foreground/80">
              By continuing you agree to our{" "}
              <button
                type="button"
                onClick={() => navigate("/terms")}
                className="text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
              >
                Terms
              </button>
              ,{" "}
              <button
                type="button"
                onClick={() => navigate("/privacy")}
                className="text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
              >
                Privacy Policy
              </button>{" "}
              and{" "}
              <button
                type="button"
                onClick={() => navigate("/refunds")}
                className="text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
              >
                Refund Policy
              </button>
              .
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
