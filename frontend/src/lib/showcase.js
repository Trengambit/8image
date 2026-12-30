/**
 * Shared helpers for public-gallery media.
 *
 * Phase 2 public API shape for a gallery entry:
 *   entry.before — the original photo (never edited)
 *   entry.after  — the raw, unedited 8K result
 *   entry.edited — the creator's final geometry edit, served without branding
 *                  (legacy rows fall back to `after` on the server)
 *
 * Every displayed "after" image on public surfaces, landing and admin pair
 * previews must come from `edited` (falling back to `after` when an older
 * payload omits it). Downloads keep all three versions distinct: original
 * (`before`), raw 8K (`after`) and final edit (`edited`).
 */

export function publicEntryEdited(entry) {
  if (!entry || typeof entry !== "object") return null;
  if (entry.edited && typeof entry.edited === "object") return entry.edited;
  if (entry.after && typeof entry.after === "object") return entry.after;
  return null;
}

/** Width/height of the displayed final edit (falling back to the raw 8K). */
export function publicEntryEditedDimensions(entry) {
  const media = publicEntryEdited(entry) || {};
  const raw = entry?.after || {};
  return {
    width: Number(media.width) || Number(raw.width) || 0,
    height: Number(media.height) || Number(raw.height) || 0,
  };
}

/**
 * URL for the displayed final edit. `variant` is "display", "thumb" or
 * "download"; missing variants fall back to the closest available one.
 */
export function publicEntryEditedUrl(entry, variant = "display") {
  const pick = (source) => {
    if (!source || typeof source !== "object") return "";
    if (variant === "thumb") {
      return (
        source.thumb_url ||
        source.display_url ||
        source.download_url ||
        source.thumbUrl ||
        source.displayUrl ||
        ""
      );
    }
    if (variant === "download") {
      return (
        source.download_url ||
        source.display_url ||
        source.thumb_url ||
        ""
      );
    }
    return (
      source.display_url ||
      source.thumb_url ||
      source.download_url ||
      source.displayUrl ||
      source.thumbUrl ||
      ""
    );
  };
  const media = publicEntryEdited(entry);
  return pick(media) || pick(entry?.after);
}

/** The raw, unedited 8K download URL (never the final edit). */
export function publicEntryRawDownload(entry) {
  return entry?.after?.download_url || "";
}
