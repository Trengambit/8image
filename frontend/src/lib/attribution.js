/**
 * First-touch marketing attribution stored locally (no cookies, no network).
 * Captures UTM parameters / external referrer once and keeps them for 30 days.
 */

const ATTR_KEY = "8image_attribution_v1";
const VISITOR_KEY = "8image_visitor_id_v1";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore private mode / storage-blocked browsers.
  }
}

function clean(value, max = 80) {
  return String(value || "").trim().slice(0, max);
}

export function captureAttribution() {
  if (typeof window === "undefined") return;
  try {
    const params = new URLSearchParams(window.location.search);
    let source = params.get("utm_source") || params.get("ref") || "";
    let medium = params.get("utm_medium") || "";
    let campaign = params.get("utm_campaign") || "";
    if (!source && params.get("gclid")) {
      source = "google";
      medium = medium || "cpc";
    }
    if (!source && params.get("fbclid")) {
      source = "facebook";
      medium = medium || "social";
    }
    let referrer = "";
    if (!source && document.referrer) {
      try {
        const host = new URL(document.referrer).hostname.toLowerCase();
        if (host && host !== window.location.hostname) referrer = host;
      } catch {
        // Ignore malformed referrers.
      }
    }
    const hasCampaign = source || medium || campaign || referrer;
    if (!hasCampaign) return;
    const existing = safeGet(ATTR_KEY);
    if (existing) {
      try {
        const parsed = JSON.parse(existing);
        if (parsed?.captured_at && Date.now() - parsed.captured_at < TTL_MS) return;
      } catch {
        // Overwrite corrupt entry.
      }
    }
    safeSet(
      ATTR_KEY,
      JSON.stringify({
        source: clean(source),
        medium: clean(medium),
        campaign: clean(campaign),
        referrer: clean(referrer, 120),
        captured_at: Date.now(),
      })
    );
  } catch {
    // Never let attribution break the page.
  }
}

export function getAttribution() {
  if (typeof window === "undefined") return {};
  try {
    const raw = safeGet(ATTR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.captured_at || Date.now() - parsed.captured_at > TTL_MS) return {};
    return {
      source: parsed.source || "",
      medium: parsed.medium || "",
      campaign: parsed.campaign || "",
      referrer: parsed.referrer || "",
    };
  } catch {
    return {};
  }
}

export function getVisitorId() {
  if (typeof window === "undefined") return "";
  try {
    if (window.navigator?.doNotTrack === "1" || window.doNotTrack === "1") return "";
    let id = safeGet(VISITOR_KEY);
    if (id && /^[A-Za-z0-9_-]{8,64}$/.test(id)) return id;
    if (window.crypto?.randomUUID) {
      id = window.crypto.randomUUID().replace(/-/g, "");
    } else {
      id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
    }
    safeSet(VISITOR_KEY, id);
    return id;
  } catch {
    return "";
  }
}
