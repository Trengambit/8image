/**
 * Client-side route metadata for SPA navigations.
 *
 * The server renders the correct initial title/description/canonical for the
 * first request (see app.py's ROUTE_META). Once the visitor navigates
 * client-side we keep the tab title, description, canonical URL and
 * OG/Twitter tags in sync with the active route, using the same strings as
 * the server map (including /showcase).
 */

export const PUBLIC_INDEX_PATHS = new Set([
  "/",
  "/login",
  "/signup",
  "/contact",
  "/report-abuse",
  "/terms",
  "/privacy",
  "/refunds",
  "/acceptable-use",
  "/showcase",
  "/help",
]);

const ROUTE_META = {
  "/": {
    title: "8image — Turn phone photos into DSLR-quality 8K images",
    description:
      "Turn phone photos into DSLR-quality 8K PNGs with 8image. 2 free watermarked enhancements (limited per account, device and network), no credit card, no subscription — then prepaid packs from $1. Browse real before/after photos in the Community and download full-resolution results.",
    ogTitle: "8image — Your phone photos, rebuilt at 8K.",
    ogDescription:
      "Upload a phone photo and get a DSLR-quality 8K PNG in minutes. 2 free watermarked enhancements, no credit card, no subscription — prepaid packs from $1. See real customer results in the Community.",
  },
  "/landing": {
    title: "8image — Turn phone photos into DSLR-quality 8K images",
    description:
      "Turn phone photos into DSLR-quality 8K PNGs with 8image. 2 free watermarked enhancements (limited per account, device and network), no credit card, no subscription — then prepaid packs from $1. Browse real before/after photos in the Community and download full-resolution results.",
    ogTitle: "8image — Your phone photos, rebuilt at 8K.",
    ogDescription:
      "Upload a phone photo and get a DSLR-quality 8K PNG in minutes. 2 free watermarked enhancements, no credit card, no subscription — prepaid packs from $1. See real customer results in the Community.",
  },
  "/showcase": {
    title: "Community — Real 8image before & after results",
    description:
      "Browse real 8image before/after results shared in the Community. Free to use, no attribution required — download the full-resolution original, enhanced 8K or final edit.",
    ogTitle: "Community — 8image before & after results",
    ogDescription:
      "See real before/after results enhanced with 8image and explore the Community.",
  },
  "/help": {
    title: "Help & tutorials — How to use 8image",
    description:
      "Learn 8image step by step: upload a photo, enhance it to 8K, crop, adjust, add branding, download and share with the Community — with desktop and phone demo videos, transcripts and a full control reference.",
    ogTitle: "Help & tutorials — How to use 8image",
    ogDescription:
      "Watch real desktop and phone demos, follow the written steps and look up every button in the 8image editor, My photos and the Community.",
  },
  "/login": {
    title: "Sign in — 8image",
    description:
      "Sign in to your 8image account to enhance photos to 8K, view your photos and manage your tokens.",
    ogTitle: "Sign in — 8image",
    ogDescription: "Sign in to your 8image account.",
  },
  "/signup": {
    title: "Create your 8image account — 8image",
    description:
      "Create a free 8image account to turn phone photos into DSLR-quality 8K PNGs. Free trial enhancements are limited per account, device and network; email verification may be required.",
    ogTitle: "Create your 8image account — 8image",
    ogDescription: "Turn phone photos into DSLR-quality 8K PNGs with 8image.",
  },
  "/contact": {
    title: "Contact 8image support — 8image",
    description:
      "Contact 8image support with questions about enhancements, billing, accounts or privacy.",
    ogTitle: "Contact 8image support",
    ogDescription: "Get help with 8image enhancements, billing, accounts or privacy.",
  },
  "/report-abuse": {
    title: "Report abuse — 8image",
    description:
      "Report abuse, infringing content or safety concerns about 8image or its Community.",
    ogTitle: "Report abuse — 8image",
    ogDescription: "Report abuse or safety concerns about 8image.",
  },
  "/terms": {
    title: "Terms of Service — 8image",
    description:
      "Terms of Service for 8image, the AI photo enhancement service operated by 8thfloorhq.",
    ogTitle: "Terms of Service — 8image",
    ogDescription: "Terms of Service for 8image.",
  },
  "/privacy": {
    title: "Privacy Policy — 8image",
    description:
      "How 8image handles personal data, images, analytics and third-party processors.",
    ogTitle: "Privacy Policy — 8image",
    ogDescription: "How 8image handles personal data and images.",
  },
  "/refunds": {
    title: "Refund Policy — 8image",
    description: "Refund Policy for 8image token packs and free trial enhancements.",
    ogTitle: "Refund Policy — 8image",
    ogDescription: "Refund Policy for 8image.",
  },
  "/acceptable-use": {
    title: "Acceptable Use Policy — 8image",
    description:
      "Acceptable Use Policy for 8image photo enhancement and the Community.",
    ogTitle: "Acceptable Use Policy — 8image",
    ogDescription: "Acceptable Use Policy for 8image.",
  },
  "/verify-email": {
    title: "Verify your email — 8image",
    description: "Verify your 8image email address.",
  },
  "/history": {
    title: "My photos — 8image",
    description: "View and download your recent 8image enhancements.",
  },
  "/billing": {
    title: "Billing & tokens — 8image",
    description: "Manage your 8image token balance and purchases.",
  },
  "/account": {
    title: "Your account — 8image",
    description:
      "Manage your 8image profile and security, tokens and billing, help and sign out.",
  },
  "/admin": {
    title: "Admin — 8image",
    description: "8image administration.",
  },
  "/reset-password": {
    title: "Reset your password — 8image",
    description: "Reset your 8image account password.",
  },
  "/testimonials": {
    title: "Community — Real 8image before & after results",
    description:
      "Browse real 8image before/after results shared in the Community.",
    ogTitle: "Community — 8image before & after results",
    ogDescription: "See real before/after results enhanced with 8image in the Community.",
  },
  "__not_found__": {
    title: "Page not found — 8image",
    description: "The page you requested could not be found on 8image.",
  },
};

export function routeMetaFor(path) {
  return ROUTE_META[path] || null;
}

function setMeta(selector, value) {
  const el = document.head?.querySelector(selector);
  if (el) el.setAttribute("content", value);
}

/**
 * Apply route-specific document title, description and social meta. Does not
 * touch robots directives (the server owns indexability, and app routes are
 * noindex in the HTML shell).
 */
export function applyRouteMeta(path) {
  if (typeof document === "undefined") return;
  const meta = routeMetaFor(path);
  if (!meta) return;
  document.title = meta.title;
  setMeta('meta[name="description"]', meta.description);
  const ogTitle = meta.ogTitle || meta.title;
  const ogDescription = meta.ogDescription || meta.description;
  setMeta('meta[property="og:title"]', ogTitle);
  setMeta('meta[property="og:description"]', ogDescription);
  setMeta('meta[name="twitter:title"]', ogTitle);
  setMeta('meta[name="twitter:description"]', ogDescription);

  const indexable = PUBLIC_INDEX_PATHS.has(path);
  const canonicalPath = indexable ? path : "/";
  if (typeof window !== "undefined" && window.location?.origin) {
    const url = `${window.location.origin}${canonicalPath}`;
    const canonical = document.head?.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute("href", url);
    setMeta('meta[property="og:url"]', url);
  }
}
