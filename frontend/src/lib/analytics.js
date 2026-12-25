import { api } from "@/lib/api";
import { getAttribution, getVisitorId } from "@/lib/attribution";

export function analyticsAllowed() {
  if (typeof window === "undefined") return false;
  if (window.navigator?.doNotTrack === "1" || window.doNotTrack === "1") return false;
  return true;
}

/**
 * Fire-and-forget first-party event. Skips Do Not Track browsers and never
 * throws into UI code. No cookies or third-party scripts are involved.
 */
export function track(name, { path, meta } = {}) {
  if (!analyticsAllowed()) return;
  const payload = {
    name,
    path: path || window.location.pathname,
    visitor_id: getVisitorId(),
    attribution: getAttribution(),
  };
  if (meta && Object.keys(meta).length) payload.meta = meta;
  api("/api/analytics/event", {
    method: "POST",
    body: payload,
    keepalive: true,
  }).catch(() => {});
}
