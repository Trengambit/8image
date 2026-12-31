import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  Download,
  Images,
  Infinity as InfinityIcon,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { PublicHeader, Footer } from "@/components/Shell";
import {
  BeforeAfterViewer,
  beforeAfterItemFromEntry,
} from "@/components/BeforeAfterViewer";
import CommunityUsePrompt from "@/components/CommunityUsePrompt";
import { DetailSpotlightSection } from "@/components/DetailSpotlightSection";
import { HeroSection } from "@/components/landing/HeroSection";
import { LandingMarquee } from "@/components/landing/Marquee";
import { PipelineSection } from "@/components/landing/PipelineSection";
import { ProofBand } from "@/components/landing/ProofBand";
import { GallerySection } from "@/components/landing/GallerySection";
import { PricingSection } from "@/components/landing/PricingSection";
import { FaqSection } from "@/components/landing/FaqSection";
import { FinalCta } from "@/components/landing/FinalCta";
import { api, navigate } from "@/lib/api";
import { formatUnitPrice } from "@/lib/editor";
import { track } from "@/lib/analytics";
import { publicEntryEditedUrl } from "@/lib/showcase";

const HEADER_OFFSET = 84;
const ANCHOR_IDS = ["samples", "details", "how-it-works", "showcase", "pricing", "faq"];
const LANDING_SHOWCASE_LIMIT = 12;

function scrollToId(id, { smooth = true } = {}) {
  const element = document.getElementById(id);
  if (!element) return;
  const top = Math.max(
    0,
    element.getBoundingClientRect().top + window.scrollY - HEADER_OFFSET
  );
  const reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: smooth && !reduceMotion ? "smooth" : "auto" });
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
      label: "Full-res library",
      detail: "Original + 8K kept. Re-crop and re-download in Edit & finalize.",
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
      label: "Community credit",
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
      a: `${trialStart} After that, each successful image costs 1 token. Prepaid packs start at ${entryPrice} for ${entryTokens} ${entryTokens === 1 ? "image" : "images"}, with lower per-image prices in larger packs (down to ${bestPrice} per image). There is no subscription. Approved customer Community entries also earn a quarter credit each, and 4 credits add 1 token to your account.`,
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
      a: `Paid generations are delivered as 8K PNG files, and paid/admin full-resolution files stay available in My photos for ${retentionDays} days. Downloads go through Edit & finalize: press Finalize to unlock Original, Raw 8K and Download final image; free-trial results keep their direct watermarked download. Images shown on the website (demo images and Community previews) are downscaled compressed previews so pages load quickly; full-resolution files are available through Download only. The editor lets you crop, resize, rotate, adjust perspective, zoom and brand for Instagram, YouTube, Shorts, stories and other formats — the original and clean 8K stay untouched, and the finalized edit is what gets shared with the Community.`,
    },
    {
      q: "Are the images displayed on the website full resolution?",
      a: "No. Demo images and Community previews are downscaled so the site loads quickly — displaying full-resolution files directly would be too heavy for normal browsing. Full resolution is download-only: the Community viewer offers the original, the raw 8K and the creator's final edit for any entry. For your own paid or admin results, open Edit & finalize and press Finalize to download the Original, Raw 8K or final image; free-trial results keep their direct watermarked download. Built-in demo images are illustrative previews; download real results from the Community or from your own finalized results.",
    },
    {
      q: "Will 8image change my face or the scene?",
      a: "No. The enhancement prompt is constrained to lighting, color, clarity and texture while preserving identity, objects, text and composition. AI output can still be imperfect, so always check your result before using it.",
    },
    {
      q: "What is the Community?",
      a: "It's a community of real 8image results that customers chose to share and our team approved. Each entry shows the creator's final edit (without branding) over the original photo. Successful paid or admin results can be shared while their full-resolution files are still available; free trial results aren't eligible. Approved customer entries earn a quarter Community credit, and 4 credits add 1 token to your account. Photographers can also see downloads and optional use notes on their posts under Community → Your Community posts. You can ask support to remove an entry: that stops future listing on 8image, but copies already downloaded can't be recalled.",
    },
    {
      q: "Can I use images from the Community?",
      a: "Yes. Approved Community photos are public and permanent: anyone can view, download the full-resolution original, raw 8K and final edit, share, modify and use them for any purpose including commercially, with no attribution. No credit is required — but you can copy a credit line from any post if you'd like to thank the photographer. Only submit photos you own or have the rights to use.",
    },
    {
      q: "How long are my images kept?",
      a: `Paid and admin results keep the full-resolution original and 8K PNG on 8image for ${retentionDays} days, so you can reopen Edit & finalize to edit, re-crop and download the Original, Raw 8K or final image in that window (free trial results are not stored at full resolution). After ${retentionDays} days those files are deleted and can no longer be downloaded. Approved Community posts are kept permanently under the Community terms.`,
    },
    {
      q: "Is 8image private?",
      a: `Your images stay private unless you choose to share them. Images are sent to Kie.ai for processing. Paid and admin full-resolution files are stored temporarily on 8image for ${retentionDays} days and deleted automatically; free trial results are not stored at full resolution. Files only become public if you share an eligible result with the Community and it is approved. Approved posts stay public permanently — removal via support stops future listing on 8image, but copies already downloaded can't be recalled. We use first-party, cookie-less analytics. Read the Privacy Policy for details.`,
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
      // The landing grid displays the creator's final edit (edited || after).
      const after = publicEntryEditedUrl(entry, "thumb");
      return Boolean(before && after);
    })
    .slice(0, LANDING_SHOWCASE_LIMIT);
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
  const [usePromptEntry, setUsePromptEntry] = useState(null);
  const [results, setResults] = useState([]);
  const [resultsStatus, setResultsStatus] = useState("loading");
  const initialAnchorRef = useRef(null);
  const userScrolledRef = useRef(false);
  const userPickedSampleRef = useRef(false);
  const thumbStripRef = useRef(null);
  const promptedIdsRef = useRef(new Set());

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
  const mainCtaLabel = signedIn ? "Enhance a photo" : trialCta;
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
  // The spotlight section and the gallery are fetched asynchronously, so retry
  // a few times until the target exists and the layout above it has settled
  // (the gallery-results effect below re-aligns once that fetch completes).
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
    let timer = null;
    let attempts = 0;
    const tryScroll = () => {
      if (userScrolledRef.current) return;
      attempts += 1;
      if (document.getElementById(hash)) {
        scrollToId(hash, { smooth: false });
        initialAnchorRef.current = { id: hash, top: window.scrollY };
      }
      if (attempts < 10) {
        timer = setTimeout(tryScroll, attempts < 4 ? 180 : 420);
      }
    };
    timer = setTimeout(tryScroll, 120);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("wheel", markScrolled);
      window.removeEventListener("touchmove", markScrolled);
      window.removeEventListener("keydown", markScrolled);
    };
  }, []);

  // Public gallery order is purely newest-published-first (server default). The
  // landing grid shows the latest 12 entries in that order; an empty response
  // falls back to the CTA state.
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
    if (!anchor) return;
    if (anchor.id === "samples" || anchor.id === "showcase") return;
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
      navigate(
        pack?.id
          ? `/account?tab=tokens&pack=${encodeURIComponent(pack.id)}`
          : "/account?tab=tokens"
      );
      return;
    }
    navigate(pack?.id ? `/signup?pack=${encodeURIComponent(pack.id)}` : "/signup");
  };

  const goAllResults = (location = "results") => {
    track("cta_click", { path: "/", meta: { location, label: "see_all_results" } });
    navigate("/showcase");
  };

  const goAccountOrLogin = () => {
    navigate(signedIn ? "/history" : "/login");
  };

  const goHelp = (location) => {
    track("cta_click", { path: "/", meta: { location, label: "open_help" } });
  };

  const scrollToPricing = () => {
    track("pricing_view", { path: "/", meta: { location: "hero" } });
    scrollToId("pricing");
  };

  const scrollToResults = () => {
    track("cta_click", { path: "/", meta: { location: "hero", label: "see_results" } });
    scrollToId("showcase");
  };

  const scrollToHowItWorks = () => {
    track("cta_click", {
      path: "/",
      meta: { location: "hero", label: "see_how_it_works" },
    });
    scrollToId("how-it-works");
  };

  const handleContact = () => {
    track("contact_click", { path: "/", meta: { location: "faq" } });
    navigate("/contact");
  };

  const toggleFaq = (index) => {
    const open = openFaq === index;
    setOpenFaq(open ? -1 : index);
    if (!open) {
      track("faq_open", { path: "/", meta: { index, question: faqs[index]?.q || "" } });
    }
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
  const closeUsePrompt = useCallback(() => setUsePromptEntry(null), []);
  // The landing result viewer shares the Community download prompt: each entry
  // asks at most once per visit and never blocks the file download itself.
  const openUsePrompt = useCallback((entry) => {
    const id = entry?.id;
    if (!id || promptedIdsRef.current.has(id)) return;
    promptedIdsRef.current.add(id);
    setUsePromptEntry({
      id,
      display_name: entry.display_name || "",
      caption: entry.caption || "",
    });
  }, []);
  const handleViewerDownload = useCallback(
    (item) => {
      if (!item?.id) return;
      const source = results.find((entry) => entry.id === item.id);
      openUsePrompt(
        source || {
          id: item.id,
          display_name: item.creditName || "",
          caption: item.note || "",
        }
      );
    },
    [results, openUsePrompt]
  );

  return (
    <div className="relative min-h-dvh">
      {/* Decorative background lives in its own clipped layer so the page root stays free of overflow-hidden. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-22rem] h-[46rem] w-[46rem] -translate-x-1/2 rounded-full bg-orange-500/[0.13] blur-[130px]" />
        <div className="absolute right-[-14rem] top-[58rem] h-[34rem] w-[34rem] rounded-full bg-orange-600/[0.08] blur-[150px]" />
        <div className="absolute left-[-16rem] top-[150rem] h-[34rem] w-[34rem] rounded-full bg-orange-600/[0.06] blur-[150px]" />
        <div
          className="absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)",
            backgroundSize: "72px 72px",
            maskImage: "radial-gradient(ellipse at 50% 0%, black, transparent 52%)",
            WebkitMaskImage: "radial-gradient(ellipse at 50% 0%, black, transparent 52%)",
          }}
        />
      </div>

      <PublicHeader signedIn={signedIn} />

      <main>
        {/* 01 — Hero: the pitch + live before/after reel */}
        <HeroSection
          sample={sample}
          sampleIndex={sampleIndex}
          demoItems={demoItems}
          sampleId={sampleId}
          position={position}
          onPosition={setPosition}
          onOpen={openHeroViewer}
          onSelectSample={selectSample}
          thumbStripRef={thumbStripRef}
          trialHelper={trialHelper}
          mainCtaLabel={mainCtaLabel}
          goSignup={goSignup}
          scrollToPricing={scrollToPricing}
          scrollToResults={scrollToResults}
          scrollToHowItWorks={scrollToHowItWorks}
          onHelp={() => goHelp("hero")}
        />

        <LandingMarquee />

        {/* 02 — Detail spotlight (admin-curated zoomed crops) */}
        <DetailSpotlightSection />

        {/* 03 — How it works: the visual 3-step pipeline */}
        <PipelineSection steps={steps} onHelp={() => goHelp("how-it-works")} />

        {/* 04 — Why 8image: the orange proof band */}
        <ProofBand stats={proofStats} />

        {/* 05 — Public gallery: the latest 12 results in newest-first server order */}
        <GallerySection
          results={results}
          resultsStatus={resultsStatus}
          goAllResults={goAllResults}
          goSignup={goSignup}
          setResultViewerIndex={setResultViewerIndex}
          mainCtaLabel={mainCtaLabel}
        />

        {/* 06 — Pricing: a spacious price list with the popular pack picked out */}
        <PricingSection
          packs={packs}
          popularPack={popularPack}
          bestNumeric={bestNumeric}
          bestPrice={bestPrice}
          entryPrice={entryPrice}
          freeCount={freeCount}
          hasFree={hasFree}
          emailVerificationRequired={emailVerificationRequired}
          verifyPhrase={verifyPhrase}
          goPricing={goPricing}
        />

        {/* 07 — FAQ: sticky intro + hairline accordion */}
        <FaqSection
          faqs={faqs}
          openFaq={openFaq}
          onToggle={toggleFaq}
          onContact={handleContact}
          onHelp={() => goHelp("faq")}
        />

        {/* Closing spread: final CTA over a real demo photograph */}
        <FinalCta
          signedIn={signedIn}
          hasFree={hasFree}
          freeCount={freeCount}
          verifyPhrase={verifyPhrase}
          entryPrice={entryPrice}
          goSignup={goSignup}
          goAccountOrLogin={goAccountOrLogin}
          onHelp={() => goHelp("footer")}
          imageSrc={demoItems[0]?.after || null}
        />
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
          onDownloadClick={handleViewerDownload}
        />
      )}
      <CommunityUsePrompt entry={usePromptEntry} onClose={closeUsePrompt} />
    </div>
  );
}
