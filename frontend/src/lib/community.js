/**
 * Shared helpers for the 8image Community ("public gallery") experience:
 * the post-download use prompt, optional credit lines and clipboard copy.
 *
 * Keep `COMMUNITY_USE_TYPES` in sync with the backend use-report contract
 * (POST /api/showcase/<entry_id>/use-report accepts these ids only).
 */

export const COMMUNITY_USE_TYPES = [
  { id: "personal", label: "Personal use or wallpaper" },
  { id: "social", label: "Social media" },
  { id: "blog", label: "Blog, article or newsletter" },
  { id: "education", label: "School or research" },
  { id: "commercial", label: "Client or commercial project" },
  { id: "other", label: "Something else" },
];

/** Human-readable label for a use-report id; "" when the id is unknown. */
export function useTypeLabel(id) {
  const match = COMMUNITY_USE_TYPES.find((type) => type.id === id);
  return match ? match.label : "";
}

function communityOrigin() {
  if (typeof window === "undefined" || !window.location) return "";
  const origin = String(window.location.origin || "").replace(/\/+$/, "");
  return origin && origin !== "null" ? origin : "";
}

/**
 * Ready-to-paste credit line for a Community photo:
 *   Photo by Alex R. — 8image Community · https://example.com/showcase
 * Falls back to a generic Community line when the maker stayed anonymous.
 */
export function communityCreditLine(displayName) {
  const name = String(displayName || "").trim();
  const origin = communityOrigin();
  const link = origin ? `${origin}/showcase` : "/showcase";
  return name
    ? `Photo by ${name} — 8image Community · ${link}`
    : `Shared with the 8image Community · ${link}`;
}

/**
 * Legacy backend messages may still say "public gallery". Pass fresh wording
 * through unchanged, but swap such legacy strings for the Community fallback
 * so no old label leaks into the UI while the rename rolls out.
 */
export function communityMessage(text, fallback = "") {
  const value = String(text || "").trim();
  if (!value || /public[\s-]*gallery/i.test(value)) return fallback;
  return value;
}

/** Status notice after sharing a new Community post or updating an existing one. */
export function communityPostNotice(entry, update = false) {
  const published = entry?.status === "published";
  if (update) {
    return published
      ? "Your updated Community post is live."
      : "Update submitted for review — it will go live once approved.";
  }
  return published
    ? "Shared with the Community."
    : "Shared with the Community — pending admin review.";
}

/**
 * Copy text to the clipboard. Uses the async Clipboard API when available and
 * falls back to a temporary hidden textarea + execCommand for older browsers
 * or insecure contexts. Resolves to true only when the copy succeeded.
 */
export async function copyText(text) {
  const value = String(text ?? "");
  if (!value) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Permission denied or insecure context — try the DOM fallback below.
  }
  if (typeof document === "undefined") return false;
  try {
    const previousFocus = document.activeElement;
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.setAttribute("aria-hidden", "true");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    const ok = document.execCommand("copy");
    textarea.remove();
    if (previousFocus && typeof previousFocus.focus === "function") {
      try {
        previousFocus.focus({ preventScroll: true });
      } catch {
        previousFocus.focus();
      }
    }
    return !!ok;
  } catch {
    return false;
  }
}
