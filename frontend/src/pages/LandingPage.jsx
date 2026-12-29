import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Download,
  Gift,
  Images,
  Infinity as InfinityIcon,
  Info,
  Layers,
  Lock,
  Maximize2,
  MoveHorizontal,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { PublicHeader, Footer } from "@/components/Shell";
import {
  BeforeAfterSlider,
  BeforeAfterViewer,
  beforeAfterItemFromEntry,
} from "@/components/BeforeAfterViewer";
import { DetailSpotlightSection } from "@/components/DetailSpotlightSection";
import { LoadingImage } from "@/components/LoadingImage";
import { Button } from "@/components/ui/button";
import { api, navigate } from "@/lib/api";
import { formatUnitPrice } from "@/lib/editor";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const HEADER_OFFSET = 84;
const ANCHOR_IDS = ["samples", "showcase", "pricing", "faq"];
const LANDING_SHOWCASE_LIMIT = 12;

function scrollToId(id, { smooth = true } = {}) {
  const element = document.getElementById(id);
  if (!element) return;
  const top = Math.max(
    0,
    element.getBoundingClientRect().top + window.scrollY - HEADER_OFFSET
  );
  window.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
  try {
    window.history.replaceState(null, "", `#${id}`);
  } catch {
    // History updates can fail in sandboxed frames; scrolling still works.
  }
}

const makeSample = (id, label, note) => ({
  id,
  label,
  note,
  // Display derivatives are ~1280px WebP (the originals stay available at
  // /samples/* for downloads/admin); thumbnails are ~480px WebP.
  before: `/samples/display/${id}-before.webp`,
  after: `/samples/display/${id}-after.webp`,
  beforeThumb: `/samples/thumbs/${id}-before.webp`,
  afterThumb: `/samples/thumbs/${id}-after.webp`,
});

const SAMPLES = [
  makeSample(
    "street",
    "City street",
    "Recovered contrast, cleaner color and sharper detail in the shadows."
  ),
  makeSample(
    "mountain",
    "Alpine lake",
    "Richer tonal separation between the peaks, water and warm detail."
  ),
  makeSample(
    "coffee",
    "Coffee with friends",
    "More natural warmth and texture while every hand stays exactly in place."
  ),
  makeSample(
    "buddha",
    "Golden Buddha",
    "A hazy phone snap turned into a crisp, richly detailed travel photo."
  ),
  makeSample(
    "valley",
    "Misty valley",
    "Flat grey haze replaced by natural depth, color and clean foliage texture."
  ),
  makeSample(
    "garden",
    "Garden overlook",
    "Harsh midday light balanced while every leaf, pot and mountain stays put."
  ),
  makeSample(
    "architecture",
    "Museum facade",
    "Crisp geometry and cleaner light while every tile, window and cloud stays in place."
  ),
  makeSample(
    "portrait",
    "Portrait",
    "Natural skin texture and lighting without changing identity or smoothing faces."
  ),
  makeSample(
    "car",
    "Sport sedan",
    "Richer paint, clean reflections and sharper detail with the car exactly as shot."
  ),
];

const DEFAULT_PIPELINE = {
  before: { src: "/samples/display/street-before.webp", width: 1280, height: 854 },
  after: { src: "/samples/display/street-after.webp", width: 1280, height: 853 },
  custom: false,
};

// The server inlines the curated demo order into the HTML shell. Reading it
// synchronously avoids rendering the built-in fallback first (which briefly
// showed "City street" on refresh before /api/landing/demo resolved).
let cachedDemoItems = null;
let cachedBootstrapPipeline = null;

function readBootstrapDemoItems() {
  if (cachedDemoItems !== null) return cachedDemoItems;
  let items = [];
  try {
    if (typeof document !== "undefined") {
      const node = document.getElementById("landing-demo-bootstrap");
      const raw = node?.textContent?.trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        items = normalizeDemoItems(parsed?.items || parsed);
        if (parsed?.how_it_works) cachedBootstrapPipeline = parsed.how_it_works;
      }
    }
  } catch {
    items = [];
  }
  cachedDemoItems = items;
  return items;
}

function readBootstrapPipeline() {
  if (cachedBootstrapPipeline !== null) return cachedBootstrapPipeline;
  let pipeline = null;
  try {
    if (typeof document !== "undefined") {
      const raw = document
        .getElementById("landing-demo-bootstrap")
        ?.textContent?.trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.how_it_works) pipeline = parsed.how_it_works;
      }
    }
  } catch {
    pipeline = null;
  }
  cachedBootstrapPipeline = pipeline;
  return pipeline;
}

function rememberDemoItems(items) {
  cachedDemoItems = items;
}

function builtinVariantPath(url, folder) {
  if (typeof url !== "string") return url;
  const match = url.match(/^\/samples\/([A-Za-z0-9_-]+)-(before|after)\.webp$/);
  if (!match) return url;
  return `/samples/${folder}/${match[1]}-${match[2]}.webp`;
}

function normalizeDemoItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && item.id && item.before && item.after)
    .map((item) => {
      const beforeDisplay =
        item.before_display || builtinVariantPath(item.before, "display") || item.before;
      const afterDisplay =
        item.after_display || builtinVariantPath(item.after, "display") || item.after;
      const beforeThumb =
        item.before_thumb ||
        builtinVariantPath(item.before, "thumb") ||
        beforeDisplay;
      const afterThumb =
        item.after_thumb ||
        builtinVariantPath(item.after, "thumb") ||
        afterDisplay;
      return {
        id: String(item.id),
        kind: item.kind || "builtin",
        label: item.label || "Demo",
        note: item.note || "",
        before: beforeDisplay,
        after: afterDisplay,
        beforeThumb,
        afterThumb,
      };
    });
}

function PreviewDownscaleNotice({ className }) {
  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-2 rounded-xl border border-orange-500/30 bg-orange-500/[0.08] px-3.5 py-2.5 text-[11px] leading-relaxed text-orange-50/85",
        className
      )}
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" aria-hidden="true" />
      <span>
        <span className="font-semibold text-white">
          Images shown on this website are downscaled previews
        </span>{" "}
        for fast loading. Full 8K resolution is available via Download only.
      </span>
    </div>
  );
}

const FALLBACK_PACKS = [
  { id: "pack_1", label: "Trial", amount_usd: 1, tokens: 2, unit_price_usd: 0.5, savings_pct: 0, badge: null },
  { id: "pack_5", label: "Starter", amount_usd: 5, tokens: 15, unit_price_usd: 0.3333, savings_pct: 33, badge: null },
  { id: "pack_10", label: "Creator", amount_usd: 10, tokens: 40, unit_price_usd: 0.25, savings_pct: 50, badge: null },
  { id: "pack_20", label: "Growth", amount_usd: 20, tokens: 90, unit_price_usd: 0.2222, savings_pct: 56, badge: null },
  { id: "pack_50", label: "Pro", amount_usd: 50, tokens: 250, unit_price_usd: 0.2, savings_pct: 60, badge: "Most popular" },
  { id: "pack_200", label: "Studio", amount_usd: 200, tokens: 1200, unit_price_usd: 0.1667, savings_pct: 67, badge: "Lowest per image" },
];

function formatUsdAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "$1";
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function buildSteps({ maxUploadMb, pipeline }) {
  const beforeSrc = pipeline?.before?.src || DEFAULT_PIPELINE.before.src;
  const afterSrc = pipeline?.after?.src || DEFAULT_PIPELINE.after.src;
  return [
    {
      icon: Upload,
      tag: "Before",
      title: "Drop in a photo",
      body: `Phone snap, screenshot or camera file — JPEG, PNG, WebP or HEIC up to ${maxUploadMb} MB.`,
      image: beforeSrc,
      imageAlt: "Original photo before enhancement",
      imageClass: "saturate-[0.85]",
    },
    {
      icon: Sparkles,
      tag: "Relit",
      title: "Nano Banana 3 relights it",
      body: "Full-frame light, color and detail. Same face, same scene.",
      image: afterSrc,
      imageAlt: "Enhanced photo with richer light and detail",
      scan: true,
    },
    {
      icon: Download,
      tag: "8K ready",
      title: "Crop and take the 8K",
      body: "Frame it for any platform, then save a true 8K PNG. Free trials are watermarked.",
      image: afterSrc,
      imageAlt: "Enhanced photo ready to crop and download at 8K",
      crop: true,
      zoom: true,
    },
  ];
}

function buildProofStats({ retentionDays }) {
  return [
    {
      icon: InfinityIcon,
      value: "8K",
      label: "True PNG downloads",
      detail: "Not upscaled previews. Clean on paid packs.",
    },
    {
      icon: Clock,
      value: `${retentionDays}d`,
      label: "Full-res history",
      detail: "Original + 8K kept. Re-crop and re-download.",
    },
    {
      icon: Zap,
      value: "0",
      label: "Subscriptions",
      detail: "Prepaid tokens never expire. Failed renders refunded.",
    },
    {
      icon: Images,
      value: "¼",
      label: "Public gallery credit",
      detail: "Opt in. 4 approved entries add 1 token.",
    },
  ];
}

function buildFaqs({
  freeCount,
  hasFree,
  emailVerificationRequired,
  entryPrice,
  entryTokens,
  bestPrice,
  retentionDays,
}) {
  const imagesWord = freeCount === 1 ? "image" : "images";
  const verifyPhrase = emailVerificationRequired ? " after verifying your email" : "";
  const trialStart = hasFree
    ? `You get ${freeCount} free enhancement${freeCount === 1 ? "" : "s"} to start${verifyPhrase} — no credit card required — though free-trial availability is limited per account, device and network and isn't guaranteed.`
    : "Free-trial capacity is limited per account, device and network and may not be available for your account.";
  return [
    {
      q: "What does 8image do?",
      a: "8image enhances a photo you upload with Nano Banana 3 so it looks like it was shot on a high-end full-frame camera, then delivers a true 8K PNG. Faces, objects and composition stay the same.",
    },
    {
      q: "How much does it cost?",
      a: `${trialStart} After that, each successful image costs 1 token. Prepaid packs start at ${entryPrice} for ${entryTokens} ${entryTokens === 1 ? "image" : "images"}, with lower per-image prices in larger packs (down to ${bestPrice} per image). There is no subscription. Approved customer public gallery entries also earn a quarter credit each, and 4 credits add 1 token to your account.`,
    },
    {
      q: "Do the free trial images have a watermark?",
      a: "Yes. Free trial results always include an image.8thfloorhq.com watermark. Paid and admin generations are always clean, unwatermarked 8K PNGs.",
    },
    {
      q: "Is the free trial limited?",
      a: `Yes.${emailVerificationRequired ? " Email verification is required to unlock the free trial." : ""} Free trial credits belong to your account, but the free trial is still capped per account, device and network to prevent abuse, and availability isn't guaranteed. If the free trial isn't available for your account, you can still enhance images from ${entryPrice}. Contact support if you think this is a mistake.`,
    },
    {
      q: "What resolution and file format do I get?",
      a: `Paid generations are delivered as 8K PNG files, and paid/admin full-resolution files stay downloadable from your History for ${retentionDays} days. Images shown on the website (demo images and public gallery previews) are downscaled compressed previews so pages load quickly; full 8K resolution is available through Download only. Editing mode lets you crop, resize, rotate, straighten, lean and brand for Instagram, YouTube, Shorts, stories and other formats — the original and clean 8K stay untouched.`,
    },
    {
      q: "Are the images displayed on the website full resolution?",
      a: "No. Demo images and public gallery previews are downscaled so the site loads quickly — displaying full 8K files directly would be too heavy for normal browsing. Full 8K resolution is download-only: use the Download buttons in the public gallery viewer or in your History to get the original and the 8K PNG. Built-in demo images are illustrative previews; download real 8K results from the public gallery or your own History.",
    },
    {
      q: "Will 8image change my face or the scene?",
      a: "No. The enhancement prompt is constrained to lighting, color, clarity and texture while preserving identity, objects, text and composition. AI output can still be imperfect, so always check your result before using it.",
    },
    {
      q: "What is the public gallery?",
      a: "It's a gallery of real 8image results that customers chose to submit and our team approved. Successful paid or admin results can be submitted while their full-resolution files are still available; free trial results aren't eligible. Approved customer entries earn a quarter credit, and 4 credits add 1 token to your account. You can ask support to remove an entry: that stops future listing on 8image, but copies already downloaded can't be recalled.",
    },
    {
      q: "Can I use images from the public gallery?",
      a: "Yes. Approved public gallery entries are public and permanent: anyone can view, download the full-resolution original and 8K result, share, modify and use them for any purpose including commercially, with no attribution. Only submit photos you own or have the rights to use.",
    },
    {
      q: "How long are my images kept?",
      a: `Paid and admin results keep the full-resolution original and 8K PNG on 8image for ${retentionDays} days, so you can edit, re-crop and download them in that window (free trial results are not stored at full resolution). After ${retentionDays} days those files are deleted and can no longer be downloaded. Approved public gallery entries are kept permanently under the public gallery terms.`,
    },
    {
      q: "Is 8image private?",
      a: `Your images stay private unless you choose to share them. Images are sent to Kie.ai for processing. Paid and admin full-resolution files are stored temporarily on 8image for ${retentionDays} days and deleted automatically; free trial results are not stored at full resolution. Files only become public if you submit an eligible result to the public gallery and it is approved. Approved entries stay public permanently — removal via support stops future listing on 8image, but copies already downloaded can't be recalled. We use first-party, cookie-less analytics. Read the Privacy Policy for details.`,
    },
    {
      q: emailVerificationRequired
        ? "Do I need to verify my email for the free trial?"
        : "How do I get started?",
      a: emailVerificationRequired
        ? `Yes. When you create an email/password account we send a verification link; confirm it to unlock the free trial. OAuth sign-ups are treated as verified. Up to ${freeCount} free watermarked ${imagesWord} are available subject to per-account, device and network limits, and you can buy tokens or use paid credits without verifying.`
        : `Create an account, upload a photo, and run your first enhancement. Up to ${freeCount} free watermarked ${imagesWord} are available subject to per-account, device and network limits, and prepaid packs are available from ${entryPrice}.`,
    },
  ];
}

function normalizeResultEntries(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((entry) => {
      if (!entry) return false;
      const before = entry.before?.thumb_url || entry.before?.display_url;
      const after = entry.after?.thumb_url || entry.after?.display_url;
      return Boolean(before && after);
    })
    .slice(0, LANDING_SHOWCASE_LIMIT);
}

function HeroCompare({ sample, position, onPosition, onOpen }) {
  const frameRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, pointerId: null, startX: 0, startY: 0 });
  const clamp = Math.max(0, Math.min(100, position));

  const updateFromClientX = (clientX) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    onPosition(Math.max(0, Math.min(100, pct)));
  };

  const handlePointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target?.closest?.("button")) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture isn't available everywhere; dragging inside the frame still works.
    }
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      drag.moved = true;
    }
    updateFromClientX(e.clientX);
  };

  const handlePointerEnd = (e, cancelled) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    drag.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Capture may already have been released by the browser.
    }
    if (!cancelled && !drag.moved) onOpen?.();
  };

  return (
    <div
      ref={frameRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => handlePointerEnd(e, false)}
      onPointerCancel={(e) => handlePointerEnd(e, true)}
      className="group relative aspect-[4/3] w-full cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-2xl border border-border bg-black shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
    >
      <input
        type="range"
        min="0"
        max="100"
        step="0.1"
        value={clamp}
        onChange={(e) => onPosition(Number(e.target.value))}
        aria-label={`Reveal before and after for ${sample.label}`}
        className="sr-only"
      />
      <LoadingImage
        src={sample.after}
        alt={`After 8image enhancement: ${sample.label}`}
        eager
        fetchPriority="high"
        className="pointer-events-none absolute inset-0 h-full w-full"
        imgClassName="h-full w-full object-contain"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - clamp}% 0 0)` }}
      >
        <LoadingImage
          src={sample.before}
          alt={`Before: ${sample.label}`}
          eager
          fetchPriority="high"
          showLoader={false}
          className="absolute inset-0 h-full w-full"
          imgClassName="h-full w-full object-contain"
        />
      </div>
      <div
        className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-orange-500 shadow-[0_0_18px_rgba(249,115,22,0.65)]"
        style={{ left: `${clamp}%` }}
      />
      <div
        className="pointer-events-none absolute z-20 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-orange-300/70 bg-orange-500 text-black shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
        style={{ left: `${clamp}%`, top: "50%" }}
      >
        <InfinityIcon className="h-5 w-5" strokeWidth={2.6} />
      </div>
      <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
        Before
      </span>
      <span className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-wider text-black">
        After · preview
      </span>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onOpen?.();
        }}
        aria-label={`Open fullscreen before and after viewer for ${sample.label}`}
        className="absolute bottom-2.5 right-2.5 z-30 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3.5 py-2 font-display text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur transition-colors hover:border-orange-500/70 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/70 sm:bottom-3 sm:right-3"
      >
        <Maximize2 className="h-3.5 w-3.5" />
        Open fullscreen
      </button>
    </div>
  );
}

export default function LandingPage({ auth }) {
  const signedIn = !!auth?.user;
  const [initialDemoItems] = useState(() => {
    const bootstrapped = readBootstrapDemoItems();
    return bootstrapped.length ? bootstrapped : SAMPLES;
  });
  const [sampleId, setSampleId] = useState(
    () => initialDemoItems[0]?.id || SAMPLES[0].id
  );
  const [position, setPosition] = useState(52);
  // Seed with the server-inlined curated demo (or the original built-in samples
  // if the shell had no bootstrap data); the API revalidates once loaded.
  const [demoItems, setDemoItems] = useState(initialDemoItems);
  const [pipeline, setPipeline] = useState(
    () => readBootstrapPipeline() || DEFAULT_PIPELINE
  );
  const [openFaq, setOpenFaq] = useState(0);
  const [heroViewerIndex, setHeroViewerIndex] = useState(null);
  const [resultViewerIndex, setResultViewerIndex] = useState(null);
  const [results, setResults] = useState([]);
  const [resultsStatus, setResultsStatus] = useState("loading");
  const initialAnchorRef = useRef(null);
  const userScrolledRef = useRef(false);
  const userPickedSampleRef = useRef(false);
  const thumbStripRef = useRef(null);

  const foundSampleIndex = demoItems.findIndex((item) => item.id === sampleId);
  const sampleIndex = foundSampleIndex >= 0 ? foundSampleIndex : 0;
  const sample = demoItems[sampleIndex] || null;

  const packs = [...(auth?.tokenPacks?.length ? auth.tokenPacks : FALLBACK_PACKS)].sort(
    (a, b) => a.amount_usd - b.amount_usd
  );
  const freeCount = Number(auth?.freeGenerations ?? 2);
  const hasFree = freeCount > 0;
  const emailVerificationRequired = !!auth?.emailVerificationRequired;
  const maxUploadMb = Number(auth?.maxUploadMb ?? 50);
  const retentionDays = Number(
    auth?.historyRetentionDays ?? auth?.imageRetentionDays ?? 14
  );
  const bestNumeric = Math.min(
    ...packs.map((p) => Number(p.unit_price_usd) || Infinity)
  );
  const bestPrice = formatUnitPrice(auth?.bestUnitPriceUsd || bestNumeric);
  const entryPack = packs[0];
  const entryPrice = formatUsdAmount(entryPack?.amount_usd ?? 1);
  const entryTokens = Number(entryPack?.tokens ?? 2);
  const popularPack =
    packs.find((p) => p.badge === "Most popular") || packs[Math.floor(packs.length / 2)] || entryPack;
  const trialCta = hasFree
    ? `Try ${freeCount} free enhancement${freeCount === 1 ? "" : "s"}`
    : "Get started";
  const mainCtaLabel = signedIn ? "Open the app" : trialCta;
  const verifyPhrase = emailVerificationRequired ? " after email verification" : "";
  const trialHelper = hasFree
    ? `No credit card required · up to ${freeCount} free ${
        freeCount === 1 ? "image" : "images"
      }${verifyPhrase} · then 1 token per image · free trial images are watermarked and limited per account, device and network (free trial isn't guaranteed). Free trial credits stay with your account across browsers and devices.`
    : `No credit card required · 1 token per image · prepaid packs from ${entryPrice} with no subscription.`;
  const steps = useMemo(
    () => buildSteps({ maxUploadMb, pipeline }),
    [maxUploadMb, pipeline]
  );
  const proofStats = useMemo(() => buildProofStats({ retentionDays }), [retentionDays]);
  const faqs = useMemo(
    () =>
      buildFaqs({
        freeCount,
        hasFree,
        emailVerificationRequired,
        entryPrice,
        entryTokens,
        bestPrice,
        retentionDays,
      }),
    [
      freeCount,
      hasFree,
      emailVerificationRequired,
      entryPrice,
      entryTokens,
      bestPrice,
      retentionDays,
    ]
  );

  const resultViewerEntries = useMemo(
    () => results.map((entry) => beforeAfterItemFromEntry(entry)).filter(Boolean),
    [results]
  );

  const heroViewerEntries = useMemo(
    () =>
      demoItems.map((item) => ({
        id: item.id,
        label: item.label,
        note: item.note,
        title: item.label,
        beforeSrc: item.before,
        afterSrc: item.after,
        beforeThumb: item.beforeThumb || item.before,
        afterThumb: item.afterThumb || item.after,
      })),
    [demoItems]
  );

  // Load the admin-curated landing demo order. If the request fails we keep
  // the built-in fallback above rather than showing an empty hero.
  useEffect(() => {
    let cancelled = false;
    api("/api/landing/demo")
      .then((data) => {
        if (cancelled || !Array.isArray(data?.items)) return;
        if (data?.how_it_works?.before?.src && data?.how_it_works?.after?.src) {
          setPipeline(data.how_it_works);
        }
        const nextItems = normalizeDemoItems(data.items);
        if (!nextItems.length) return;
        rememberDemoItems(nextItems);
        setDemoItems(nextItems);
        // Always start on the first curated demo image on a fresh page load,
        // even if a built-in sample id such as "street" exists later in the
        // admin-ordered list. A visitor's own selection still wins.
        if (!userPickedSampleRef.current) {
          setSampleId(nextItems[0].id);
          setPosition(52);
        }
      })
      .catch(() => {
        // Keep the built-in samples if the demo endpoint is unreachable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (demoItems.length === 0) return;
    if (!demoItems.some((item) => item.id === sampleId)) {
      setSampleId(demoItems[0].id);
      setPosition(52);
    }
  }, [demoItems, sampleId]);

  // Keep the active thumbnail visible: when the visitor reaches a thumbnail
  // near either edge of the strip, smoothly advance the strip so later images
  // come into view without having to drag the scrollbar manually.
  useEffect(() => {
    const strip = thumbStripRef.current;
    if (!strip || typeof strip.scrollTo !== "function") return;
    const active = strip.querySelector('[aria-pressed="true"]');
    if (!active) return;
    const stripRect = strip.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (!stripRect.width || !strip.scrollWidth) return;
    const edgeZone = Math.min(120, Math.max(44, stripRect.width * 0.18));
    const nearLeft = activeRect.left < stripRect.left + edgeZone;
    const nearRight = activeRect.right > stripRect.right - edgeZone;
    if (!nearLeft && !nearRight) return;
    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const centered =
      strip.scrollLeft +
      (activeRect.left - stripRect.left) -
      (stripRect.width - activeRect.width) / 2;
    const nextScrollLeft = Math.max(0, Math.min(maxScroll, centered));
    if (Math.abs(nextScrollLeft - strip.scrollLeft) < 2) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    strip.scrollTo({
      left: nextScrollLeft,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [sampleIndex, demoItems]);

  // Scroll to a deep link on first load with the sticky-header offset applied.
  useEffect(() => {
    const rawHash = window.location.hash.slice(1);
    const hash = rawHash === "results" ? "showcase" : rawHash;
    if (!ANCHOR_IDS.includes(hash)) return undefined;
    const markScrolled = () => {
      if (initialAnchorRef.current) userScrolledRef.current = true;
    };
    window.addEventListener("wheel", markScrolled, { passive: true });
    window.addEventListener("touchmove", markScrolled, { passive: true });
    window.addEventListener("keydown", markScrolled);
    const timer = setTimeout(() => {
      scrollToId(hash, { smooth: false });
      initialAnchorRef.current = { id: hash, top: window.scrollY };
    }, 150);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("wheel", markScrolled);
      window.removeEventListener("touchmove", markScrolled);
      window.removeEventListener("keydown", markScrolled);
    };
  }, []);

  // Featured entries sort first, followed by the curated public gallery order. Showing
  // all published entries (not just the featured ones) lets the landing showcase
  // render a full multi-card grid; an empty response falls back to the CTA state.
  useEffect(() => {
    let cancelled = false;

    const loadResults = async () => {
      let items = [];
      try {
        const showcase = await api(`/api/showcase?limit=${LANDING_SHOWCASE_LIMIT}`);
        items = normalizeResultEntries(showcase?.items);
      } catch {
        items = [];
      }
      if (cancelled) return;
      setResults(items);
      setResultsStatus(items.length ? "ready" : "empty");
    };

    loadResults();
    return () => {
      cancelled = true;
    };
  }, []);

  // The public gallery grid changes height once it settles. If a deep link to a lower
  // section was scrolled before that happened, re-align it unless the visitor
  // has already scrolled away on their own.
  useEffect(() => {
    if (resultsStatus === "loading") return;
    const anchor = initialAnchorRef.current;
    initialAnchorRef.current = null;
    if (!anchor || anchor.id === "samples" || anchor.id === "showcase") return;
    if (window.location.hash !== `#${anchor.id}`) return;
    if (userScrolledRef.current) return;
    scrollToId(anchor.id, { smooth: false });
  }, [resultsStatus]);

  const goSignup = (location) => {
    track("cta_click", { path: "/", meta: { location, label: "start_free" } });
    navigate(signedIn ? "/" : "/signup");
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
    if (signedIn) {
      navigate(pack?.id ? `/billing?pack=${encodeURIComponent(pack.id)}` : "/billing");
      return;
    }
    navigate(pack?.id ? `/signup?pack=${encodeURIComponent(pack.id)}` : "/signup");
  };

  const goAllResults = (location = "results") => {
    track("cta_click", { path: "/", meta: { location, label: "see_all_results" } });
    navigate("/showcase");
  };

  const scrollToPricing = () => {
    track("pricing_view", { path: "/", meta: { location: "hero" } });
    scrollToId("pricing");
  };

  const scrollToResults = () => {
    track("cta_click", { path: "/", meta: { location: "hero", label: "see_results" } });
    scrollToId("showcase");
  };

  const selectSample = (id) => {
    userPickedSampleRef.current = true;
    setSampleId(id);
    setPosition(52);
  };

  const openHeroViewer = () => {
    if (!sample) return;
    setHeroViewerIndex(sampleIndex);
  };

  const handleHeroViewerIndex = useCallback((next) => {
    setHeroViewerIndex(next);
    const nextSample = demoItems[next];
    if (nextSample) {
      userPickedSampleRef.current = true;
      setSampleId(nextSample.id);
      setPosition(52);
    }
  }, [demoItems]);

  const closeHeroViewer = useCallback(() => setHeroViewerIndex(null), []);
  const closeResultViewer = useCallback(() => setResultViewerIndex(null), []);

  return (
    <div className="relative min-h-dvh">
      {/* Decorative background lives in its own clipped layer so the page root stays free of overflow-hidden. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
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

      <PublicHeader showAnchors signedIn={signedIn} />

      <main>
        {/* ── Hero ─────────────────────────────────────────────── */}
        <section id="samples" className="scroll-mt-24">
        <div className="grid w-full grid-cols-1 items-center gap-8 px-4 pb-12 pt-7 sm:gap-10 sm:px-6 sm:pb-14 sm:pt-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-12 lg:px-8 lg:pb-20 lg:pt-16 xl:gap-16 xl:px-10">
            <div className="min-w-0">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-orange-500/25 bg-orange-500/10 px-3 py-1 font-display text-[10px] uppercase tracking-[0.2em] text-orange-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
                Nano Banana 3 · True 8K PNG
              </div>
              <h1 className="font-display text-[2.35rem] font-bold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-[3.05rem] xl:text-[3.65rem]">
                Your phone photos, rebuilt at <span className="text-orange-500">8K.</span>
              </h1>
              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted-foreground sm:text-base">
                Upload an everyday shot and get DSLR-quality lighting, color and detail — with
                every face, object and detail exactly where you left it. Clean 8K PNG downloads
                on paid packs, no subscription, plus a public gallery where approved customer
                results are free to view and download in full resolution.
              </p>

              <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  size="lg"
                  onClick={() => goSignup("hero")}
                  className="h-12 rounded-xl px-7 text-sm shadow-[0_0_35px_rgba(249,115,22,0.25)]"
                >
                  {mainCtaLabel}
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={scrollToPricing}
                  className="h-12 rounded-xl px-6 text-sm"
                >
                  See pricing
                </Button>
              </div>
              <p
                data-testid="landing-trial-helper"
                className="mt-3 max-w-xl text-xs leading-relaxed text-muted-foreground"
              >
                {trialHelper}
              </p>

              <button
                type="button"
                onClick={scrollToResults}
                className="group mt-2 inline-flex min-h-11 items-center gap-1.5 rounded py-2 text-xs font-medium text-orange-300 underline-offset-4 transition-colors hover:text-orange-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60"
              >
                Explore the public gallery
                <ArrowDown className="h-3.5 w-3.5 transition-transform group-hover:translate-y-0.5" />
              </button>

              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
                {[
                  "Faces and composition preserved",
                  "True 8K PNG downloads",
                  "Usually ready in 1–3 minutes",
                ].map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-orange-400" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0">
              {sample ? (
                <>
                  <HeroCompare
                    sample={sample}
                    position={position}
                    onPosition={setPosition}
                    onOpen={openHeroViewer}
                  />
                  <PreviewDownscaleNotice className="mt-3" />

                  <div className="mt-4 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white">{sample.label}</p>
                      {sample.note && (
                        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                          {sample.note}
                        </p>
                      )}
                    </div>
                    <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap pt-0.5 text-[11px] text-muted-foreground sm:inline-flex">
                      <MoveHorizontal className="h-3.5 w-3.5 text-orange-400" />
                      Drag to compare
                    </span>
                  </div>

                  {demoItems.length > 1 && (
                    <div
                      ref={thumbStripRef}
                      className="mt-4 flex gap-2 overflow-x-auto pb-1.5"
                      role="group"
                      aria-label="Choose a demo sample"
                    >
                      {demoItems.map((item, index) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectSample(item.id)}
                          title={item.label}
                          aria-label={`Show ${item.label} before and after`}
                          aria-pressed={sampleId === item.id}
                          className={cn(
                            "relative aspect-[4/3] w-20 shrink-0 overflow-hidden rounded-lg border bg-black transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 sm:w-24",
                            sampleId === item.id
                              ? "border-orange-500 ring-2 ring-orange-500/30"
                              : "border-border opacity-60 hover:opacity-100"
                          )}
                        >
                          <img
                            src={item.afterThumb}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute left-1 top-1 rounded bg-black/65 px-1 font-display text-[9px] font-semibold leading-4 text-white/85">
                            {index + 1}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground/80">
                    Real 8image output, not mockups · images shown are downscaled previews,
                    full 8K is download-only · click the image for fullscreen with before, after
                    and side-by-side views
                  </p>
                </>
              ) : (
                <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/30 px-6 py-12 text-center">
                  <Images className="h-7 w-7 text-muted-foreground/50" />
                  <p className="font-display text-sm font-semibold text-white">
                    Fresh demo images are being curated
                  </p>
                  <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Check back soon, or try 8image with your own photo — the public gallery is
                    open below.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Detail spotlight (admin-curated zoomed crops) ────── */}
        <DetailSpotlightSection />

        {/* ── How it works (visual pipeline) + Why 8image (proof band) ─ */}
        <section className="border-y border-border/50 bg-card/25">
          <div className="w-full px-4 py-14 sm:px-6 sm:py-16 lg:px-8 xl:px-10">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                  How it works
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Three taps to 8K.
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-muted-foreground lg:text-right">
                No presets, no sliders, no editing skills.
              </p>
            </div>
            <div
              data-testid="landing-pipeline"
              className="mt-7 grid grid-cols-1 items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-2"
            >
              {steps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <Fragment key={step.title}>
                    <div
                      data-step={index + 1}
                      className="group relative min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-black/50 transition-colors hover:border-orange-500/40"
                    >
                      <div className="relative aspect-[16/9] overflow-hidden bg-black md:aspect-[16/10]">
                        <LoadingImage
                          src={step.image}
                          alt={step.imageAlt}
                          loading="lazy"
                          className={cn(
                            "absolute inset-0 h-full w-full",
                            step.zoom && "scale-[1.12]"
                          )}
                          imgClassName={cn(
                            "h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]",
                            step.imageClass
                          )}
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-black/40"
                        />
                        <span className="absolute left-3 top-3 z-10 rounded-full border border-white/15 bg-black/65 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-white backdrop-blur">
                          {step.tag}
                        </span>
                        <span className="absolute right-3 top-3 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/65 font-display text-[10px] font-bold text-orange-300 backdrop-blur">
                          0{index + 1}
                        </span>
                        {step.scan && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-gradient-to-b from-transparent via-orange-400/35 to-transparent opacity-0 motion-safe:animate-[landing-scan_5s_ease-in-out_infinite]"
                          />
                        )}
                        {step.crop && (
                          <>
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-[16%] z-10 border border-white/45"
                            >
                              {[
                                "-left-px -top-px border-l-2 border-t-2",
                                "-right-px -top-px border-r-2 border-t-2",
                                "-bottom-px -left-px border-b-2 border-l-2",
                                "-bottom-px -right-px border-b-2 border-r-2",
                              ].map((corner) => (
                                <span
                                  key={corner}
                                  className={cn(
                                    "absolute h-4 w-4 border-orange-400",
                                    corner
                                  )}
                                />
                              ))}
                            </div>
                            <span className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-[0.14em] text-black">
                              <Download className="h-3 w-3" />
                              8K PNG
                            </span>
                          </>
                        )}
                      </div>
                      <div className="p-4 sm:p-5">
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4 shrink-0 text-orange-400" />
                          <h3 className="font-display text-[15px] font-semibold text-white">
                            {step.title}
                          </h3>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
                          {step.body}
                        </p>
                      </div>
                    </div>
                    {index < steps.length - 1 && (
                      <div
                        aria-hidden="true"
                        className="hidden items-center justify-center md:flex"
                      >
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 text-orange-400">
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    )}
                  </Fragment>
                );
              })}
            </div>

            <div className="mt-12 border-t border-border/60 pt-10 sm:mt-14 sm:pt-12">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                    Why 8image
                  </p>
                  <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    Enhancement, not reinvention.
                  </h2>
                </div>
                <p className="max-w-sm text-sm leading-relaxed text-muted-foreground lg:text-right">
                  Same face. Same scene. Better light — and a true 8K file at the end of it.
                </p>
              </div>

              <div
                data-testid="landing-proof"
                className="mt-7 overflow-hidden rounded-2xl border border-border/70 bg-black/50"
              >
                <div className="flex flex-col gap-3 border-b border-border/60 bg-gradient-to-r from-orange-500/[0.12] via-orange-500/[0.03] to-transparent px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
                      <Camera className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="font-display text-sm font-semibold text-white">
                        Nothing moved. Nothing replaced.
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        Only light, color, clarity and texture are rebuilt.
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-orange-300">
                    <Lock className="h-3 w-3" />
                    Same face &amp; scene
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-px bg-border/60 lg:grid-cols-4">
                  {proofStats.map((stat) => {
                    const Icon = stat.icon;
                    return (
                      <div
                        key={stat.label}
                        data-stat={stat.label}
                        className="relative bg-black/80 px-4 py-5 transition-colors hover:bg-orange-500/[0.04] sm:px-5"
                      >
                        <Icon
                          className="absolute right-4 top-4 h-4 w-4 text-orange-400/50"
                          aria-hidden="true"
                        />
                        <p className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                          {stat.value}
                        </p>
                        <p className="mt-1.5 font-display text-[10px] font-semibold uppercase tracking-[0.12em] text-orange-300 sm:text-[11px] sm:tracking-[0.14em]">
                          {stat.label}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          {stat.detail}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Showcase (public gallery) ────────────────────────── */}
        <section id="showcase" className="scroll-mt-24">
          <div className="w-full px-4 py-14 sm:px-6 sm:py-16 lg:px-8 xl:px-10">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-3xl">
                <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                  Public gallery
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-4xl">
                  Real results in the public gallery
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                  Customers can submit eligible paid results for review, and every entry here
                  was approved. Anyone can view the before and after — and download the
                  full-resolution original and 8K result — no account needed.
                </p>
                <PreviewDownscaleNotice className="mt-4" />
              </div>
              {results.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => goAllResults("showcase")}
                  className="shrink-0 self-start sm:self-auto"
                >
                  View the public gallery
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>

            {resultsStatus === "loading" ? (
              <div
                className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:gap-6"
                aria-hidden="true"
              >
                {[0, 1, 2, 3].map((index) => (
                  <div
                    key={index}
                    className="overflow-hidden rounded-2xl border border-border/60 bg-card/30"
                  >
                    <div className="aspect-[4/3] animate-pulse bg-white/[0.04]" />
                    <div className="space-y-2.5 p-4">
                      <div className="h-3 w-28 animate-pulse rounded-full bg-white/[0.06]" />
                      <div className="h-4 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
                      <div className="h-3 w-full animate-pulse rounded-full bg-white/[0.04]" />
                      <div className="h-8 w-36 animate-pulse rounded-lg bg-white/[0.05]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : results.length > 0 ? (
            <div
              className={cn(
                "mt-8 grid grid-cols-1 gap-5 lg:gap-6",
                "md:grid-cols-2"
              )}
            >
                {results.map((entry, index) => {
                  // Use the larger display derivative now that the grid cards
                  // are bigger; the loading fade hides the fetch.
                  const beforeThumb =
                    entry.before?.display_url || entry.before?.thumb_url || "";
                  const afterThumb =
                    entry.after?.display_url || entry.after?.thumb_url || "";
                  const title = entry.display_name || entry.label || "Customer result";
                  const sceneLabel =
                    entry.display_name &&
                    entry.label &&
                    entry.label !== "Customer result"
                      ? entry.label
                      : "";
                  const caption = entry.caption || "";
                  return (
                    <article
                      key={entry.id || `result-${index}`}
                      className="flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-black/40 transition-colors hover:border-orange-500/30"
                    >
                      <BeforeAfterSlider
                        beforeSrc={beforeThumb}
                        afterSrc={afterThumb}
                        beforeAlt={`Before: ${title}`}
                        afterAlt={`After preview: ${title}`}
                        aspectClass="aspect-[4/3]"
                        onOpen={() => setResultViewerIndex(index)}
                        className="rounded-none border-0 shadow-none"
                      />
                      <div className="flex flex-1 flex-col border-t border-border/60 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-display text-[10px] font-semibold uppercase tracking-[0.18em] text-orange-300">
                            <BadgeCheck className="h-3.5 w-3.5" />
                            Customer result
                          </span>
                          {sceneLabel && (
                            <span className="truncate font-display text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
                              {sceneLabel}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2.5 font-display text-lg font-semibold text-white">
                          {title}
                        </h3>
                        {caption && (
                          <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
                            {caption}
                          </p>
                        )}
                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setResultViewerIndex(index)}
                            className="rounded-lg"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                            Open fullscreen
                          </Button>
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/80">
                            <Download className="h-3.5 w-3.5 text-orange-400/80" />
                            Preview downscaled · 8K download in viewer
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="mt-8 overflow-hidden rounded-3xl border border-border/70 bg-card/35 px-6 py-10 text-center sm:px-10 sm:py-12">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-500/25 bg-orange-500/10 text-orange-400">
                  <Images className="h-5 w-5" />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold text-white sm:text-2xl">
                  Fresh public gallery entries are being curated
                </h3>
                <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                  Approved customer enhancements will appear here, publicly viewable and
                  downloadable in full resolution. In the meantime, browse the gallery or try
                  it on one of your own photos.
                </p>
                <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => goAllResults("results_empty")}
                  >
                    View the public gallery
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                  <Button type="button" onClick={() => goSignup("results_empty")}>
                    {mainCtaLabel}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── Pricing ──────────────────────────────────────────── */}
        <section id="pricing" className="scroll-mt-24 border-y border-border/50 bg-card/25">
          <div className="w-full px-4 py-14 sm:px-6 sm:py-16 lg:px-8 xl:px-10">
            <div className="max-w-3xl">
              <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                Simple pricing
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Start free. Then pay only for what you use.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {hasFree
                  ? `New accounts can unlock up to ${freeCount} free watermarked ${
                      freeCount === 1 ? "image" : "images"
                    }${verifyPhrase}, no card required; free-trial availability is limited per account, device and network and isn't guaranteed. After that, one token per successful 8K image.`
                  : "One token per successful 8K image, no subscription."}{" "}
                Prepaid packs never expire — bigger packs cost less per image, down to{" "}
                <span className="font-medium text-foreground">{bestPrice}</span> per image.
                {hasFree
                  ? " Free trial credits stay with your account across browsers and devices."
                  : ""}
              </p>
            </div>

            <div className="mt-8 grid grid-cols-2 gap-3 sm:mt-9 sm:gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
              {packs.map((pack) => {
                const isPopular = pack.id === popularPack?.id;
                const isBest = pack.unit_price_usd <= bestNumeric + 0.0001 && packs.length > 2;
                const badge =
                  pack.badge || (isPopular ? "Most popular" : isBest ? "Best value" : null);
                return (
                  <div
                    key={pack.id}
                    className={cn(
                      "relative flex flex-col rounded-2xl border bg-black/40 p-3.5 sm:p-4",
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
                    <p className="mt-2 font-display text-2xl font-bold leading-none text-white sm:text-3xl">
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
                        className="w-full px-2.5 sm:px-3.5"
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
                {hasFree
                  ? `Up to ${freeCount} free ${freeCount === 1 ? "image" : "images"} first${
                      emailVerificationRequired ? " (after verification)" : ""
                    }`
                  : `Packs from ${entryPrice}`}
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
                className="inline-block py-1 text-orange-400/80 underline-offset-4 hover:text-orange-400 hover:underline"
              >
                Refund policy
              </button>
            </p>
          </div>
        </section>

        {/* ── FAQ ──────────────────────────────────────────────── */}
        <section id="faq" className="scroll-mt-24">
          <div className="w-full px-4 py-14 sm:px-6 sm:py-16 lg:px-8 xl:px-10">
            <div className="max-w-3xl">
              <p className="font-display text-[10px] font-medium uppercase tracking-[0.24em] text-orange-400">
                FAQ
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Questions, answered
              </h2>
            </div>
            <div className="mt-7 space-y-2.5">
              {faqs.map((item, index) => {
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
                className="inline-block py-1 text-orange-400 underline-offset-4 hover:underline"
              >
                Contact support
              </button>
            </p>
          </div>
        </section>

        {/* ── Final CTA ────────────────────────────────────────── */}
        <section className="w-full px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8 xl:px-10">
          <div className="relative overflow-hidden rounded-3xl border border-orange-500/25 bg-gradient-to-br from-orange-500/[0.12] via-card/70 to-black px-6 py-10 text-center sm:px-10 sm:py-12">
            <div className="pointer-events-none absolute left-1/2 top-0 h-40 w-72 -translate-x-1/2 rounded-full bg-orange-500/20 blur-3xl" />
            <h2 className="relative font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Your next photo could look like this.
            </h2>
            <p className="relative mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
              Upload a shot and see the difference in about 1–3 minutes.{" "}
              {hasFree
                ? `Start with up to ${freeCount} free watermarked ${
                    freeCount === 1 ? "enhancement" : "enhancements"
                  }${verifyPhrase} — no card, no subscription.`
                : `Get started with a prepaid pack from ${entryPrice} — no subscription.`}
            </p>
            <div className="relative mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
              <Button
                type="button"
                size="lg"
                onClick={() => goSignup("footer")}
                className="h-12 rounded-xl px-6 text-sm"
              >
                {signedIn ? "Open the app" : "Start free"}
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={() => navigate(signedIn ? "/history" : "/login")}
                className="h-12 rounded-xl px-6 text-sm"
              >
                {signedIn ? "View your history" : "Already have an account? Sign in"}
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

      {heroViewerIndex !== null && (
        <BeforeAfterViewer
          entries={heroViewerEntries}
          index={Math.min(heroViewerIndex, Math.max(0, heroViewerEntries.length - 1))}
          onIndexChange={handleHeroViewerIndex}
          onClose={closeHeroViewer}
          showDownloads={false}
        />
      )}
      {resultViewerIndex !== null && resultViewerEntries.length > 0 && (
        <BeforeAfterViewer
          entries={resultViewerEntries}
          index={Math.min(resultViewerIndex, resultViewerEntries.length - 1)}
          onIndexChange={setResultViewerIndex}
          onClose={closeResultViewer}
        />
      )}
    </div>
  );
}
